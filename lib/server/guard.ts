// Reading wallets, matching transactions to answers, and the /check decision.
import { randomBytes } from 'node:crypto';
import { enqueue } from './alerts.ts';
import { evaluate, type Account, type Action, type Decision, type Label, type Limits } from '../engine.ts';
import { describe, getHoldings, getMarket, head, observe, type Market, type Seen } from './chain.ts';
import { query, tx, type Query, type Row } from './db.ts';
import { ApiError } from './errors.ts';
import { near, verifyAi, type AiInput, type AiResult, type SeenAi } from './receipt.ts';

export const newId = () => randomBytes(9).toString('base64url');
export const today = (d = new Date()) => d.toISOString().slice(0, 10);
const WINDOW_MS = 15 * 60_000;
const DAILY_CHECKS = 2000;
/** The owner has one hour to answer. No answer means no. */
export const APPROVAL_MS = 60 * 60_000;
const MAX_WAITING = 10;

export type GuardRow = {
  id: string; version_id: string; agent_id: string; account_id: string; agent: string; version: string; wallet: string; limits: Limits; public_id: string | null;
  started_at: Date; stopped_at: Date | null; read_block: string; read_nonce: number; read_at: Date; day: string; day_start_usd: number; day_flow_usd: number;
};
export const GUARD = `select g.id, g.version_id, v.agent_id, a.account_id, a.name as agent, v.label as version, g.wallet, g.limits, g.public_id,
  g.started_at, g.stopped_at, g.read_block::text as read_block, g.read_nonce, g.read_at, to_char(g.day, 'YYYY-MM-DD') as day, g.day_start_usd, g.day_flow_usd
  from guards g join versions v on v.id = g.version_id join agents a on a.id = v.agent_id`;
export const guardById = async (id: string, q: Query = query) => (await q<GuardRow>(`${GUARD} where g.id = $1`, [id]))[0];

/** Whether this transaction is the action that was checked. */
export function sameAction(seen: Action, asked: Action): boolean {
  if (seen.action === 'trade') return asked.action === 'trade' && seen.side === asked.side && seen.asset === asked.asset && near(seen.quantity, asked.quantity, 0.05);
  if (seen.action === 'payment') return asked.action === 'payment' && seen.token === asked.token && seen.to.toLowerCase() === asked.to.toLowerCase() && near(seen.amount, asked.amount, 0.01);
  return asked.action === 'contract-call' && seen.contract.toLowerCase() === asked.contract.toLowerCase()
    && (seen.selector ?? '').toLowerCase() === (asked.selector ?? seen.selector ?? '').toLowerCase() && near(seen.valueEth ?? 0, asked.valueEth ?? 0, 0.01);
}

async function label(q: Query, guardId: string, s: Seen): Promise<{ label: Label; checkId: string | null }> {
  if (s.kind !== 'action') return { label: 'not read', checkId: null };
  const from = s.at.getTime() - WINDOW_MS, to = s.at.getTime() + 5000;
  const asked = await q(`select c.id, c.action, c.decision, c.approval, c.created_at, c.decided_at from checks c where c.guard_id = $1 and not c.test and c.created_at between $2 and $3
    and not exists (select 1 from actions x where x.check_id = c.id) order by c.created_at`, [guardId, new Date(from - APPROVAL_MS), new Date(to)]);
  // An answer counts from when it was given: for approvals, from when the owner answered.
  const same = asked.filter((c) => sameAction(s.action, c.action))
    .map((c): Row & { late: boolean; t: number } => ({ ...c, late: !!c.approval && (!c.decided_at || new Date(c.decided_at).getTime() > to), t: new Date(c.decided_at ?? c.created_at).getTime() }))
    .filter((c) => c.late || c.t >= from);
  const hit = same.find((c) => c.decision === 'allow' && !c.late) ?? same.at(-1);
  if (!hit) return { label: 'not checked', checkId: null };
  return { label: hit.late || ['declined', 'expired'].includes(hit.approval) ? 'not approved' : hit.decision === 'allow' ? 'checked' : 'after a block', checkId: hit.id };
}

/** Reads the wallet up to the latest block, labels what it finds, and returns the guard and its current balance. */
export async function sync(g: GuardRow) {
  const [m, to] = await Promise.all([getMarket(), head()]);
  const from = BigInt(g.read_block);
  if (to.block <= from) return { guard: g, market: m, ...(await getHoldings(g.wallet, m)) };
  const [{ seen, toNonce }, money] = await Promise.all([observe(g.wallet, from, g.read_nonce, to.block, m), getHoldings(g.wallet, m, to.block)]);
  await save(g, seen, to, toNonce, money.equityUsd);
  return { guard: (await guardById(g.id))!, market: m, ...money };
}

const FLAG = { 'after a block': 'It was sent after a block.', 'not approved': 'You had not approved it.', 'not checked': 'The agent never asked.', 'not read': 'This transaction could not be read.' };

export async function save(g: GuardRow, seen: Seen[], to: { block: bigint; at: Date }, toNonce: number, equityUsd: number) {
  await tx(async (q) => {
    const [now] = await q('select read_block::text as read_block, stopped_at from guards where id = $1 for update', [g.id]);
    if (!now || now.stopped_at || now.read_block !== g.read_block) return; // already read by another process, or stopped
    for (const s of seen) {
      if (s.kind === 'flow') continue;
      const { label: l, checkId } = await label(q, g.id, s);
      const added = await q('insert into actions (guard_id, tx_hash, kind, what, usd, label, check_id, at) values ($1,$2,$3,$4,$5,$6,$7,$8) on conflict do nothing returning id',
        [g.id, s.hash, s.kind === 'action' ? s.action.action : 'unread', s.what, s.usd, l, checkId, s.at]);
      if (added.length && l !== 'checked') await enqueue(q, g, 'action.flagged', `${g.agent} ${g.version}: ${s.what}. ${FLAG[l]}`,
        { transaction: { hash: s.hash.startsWith('0x') ? s.hash : null, what: s.what, usd: s.usd, label: l, checkId, at: s.at } });
    }
    const day = today(to.at);
    // New day: the starting value is the current balance, which already includes earlier flows.
    const fresh = day !== g.day;
    const flow = seen.reduce((sum, s) => sum + s.flowUsd, 0);
    await q('update guards set read_block = $2, read_nonce = $3, read_at = $4, day = $5, day_start_usd = $6, day_flow_usd = $7 where id = $1',
      [g.id, to.block.toString(), toNonce, to.at, day, fresh ? equityUsd : g.day_start_usd, fresh ? 0 : g.day_flow_usd + flow]);
  });
}

/** The account today: real transactions plus allows not yet seen on the chain. */
export async function accountFor(q: Query, g: GuardRow, m: Market, holdings: Record<string, number>, equityUsd: number): Promise<Account> {
  const start = `${today()}T00:00:00Z`;
  const done = await q('select kind, usd from actions where guard_id = $1 and at >= $2', [g.id, start]);
  const waiting = await q(`select c.action, c.usd from checks c where c.guard_id = $1 and not c.test and c.decision = 'allow' and coalesce(c.decided_at, c.created_at) >= $2 and coalesce(c.decided_at, c.created_at) > $3
    and not exists (select 1 from actions x where x.check_id = c.id)`, [g.id, start, new Date(new Date(g.read_at).getTime() - WINDOW_MS)]);
  const all = [...done, ...waiting.map((w) => ({ kind: w.action.action, usd: w.usd }))];
  const of = (kind: string) => all.filter((a) => a.kind === kind);
  const left = { ...holdings };
  for (const { action: a, usd } of waiting) {
    if (a.action === 'payment') left[a.token] = (left[a.token] ?? 0) - a.amount;
    if (a.action === 'trade' && a.side === 'buy') { left.USDG = (left.USDG ?? 0) - usd; left[a.asset] = (left[a.asset] ?? 0) + a.quantity; }
    if (a.action === 'trade' && a.side === 'sell') left[a.asset] = (left[a.asset] ?? 0) - a.quantity;
  }
  const base = g.day_start_usd + g.day_flow_usd;
  return {
    equityUsd, holdings: left,
    prices: Object.fromEntries([...m.bySymbol.values()].filter((t) => !t.halted).map((t) => [t.symbol, t.price])),
    dayLossPct: g.day_start_usd > 0 ? Math.max(0, ((base - equityUsd) / g.day_start_usd) * 100) : 0,
    tradesToday: of('trade').length, paymentsToday: of('payment').length, callsToday: of('contract-call').length,
    paidTodayUsd: of('payment').reduce((sum, a) => sum + a.usd, 0),
  };
}

const valueOf = (a: Action, prices: Record<string, number>) =>
  a.action === 'trade' ? a.quantity * (prices[a.asset] ?? 0) : a.action === 'payment' ? a.amount * (a.token === 'USDG' ? 1 : prices[a.token] ?? 0) : 0;

export type Input = { action: Action; reason: string | null; ai: AiInput | null };
/** The parts that read the outside world, kept apart so tests can replace them. */
export const world = { verifyAi: (ai: AiInput, a: Action): Promise<AiResult> => verifyAi(ai, a), sync, market: getMarket };

export async function dailyRoom(guardId: string, test: boolean) {
  const [{ n }] = await query('select count(*)::int as n from checks where guard_id = $1 and test = $3 and created_at >= $2', [guardId, `${today()}T00:00:00Z`, test]);
  if (n >= DAILY_CHECKS) throw new ApiError(429, 'daily_limit', `This guard answered ${DAILY_CHECKS} ${test ? 'test ' : ''}checks today.`);
}
const showAi = (ai: AiResult | SeenAi): Row => (ai.status === 'failed' ? { status: 'failed', step: ai.step }
  : ai.status === 'seen' ? { status: 'seen', provider: ai.provider, model: ai.model, generation: ai.generation }
  : { status: 'verified', provider: ai.provider, model: ai.model, release: ai.release, receiptId: ai.receiptId });
/** When an answer runs out: act before this (allow), or approve before this (wait). */
const expiry = (decision: string, since: Date) => (decision === 'allow' ? new Date(since.getTime() + WINDOW_MS) : decision === 'wait' ? new Date(since.getTime() + APPROVAL_MS) : null);
const answer = (id: string, test: boolean, d: Decision, ai: Row, a: Action, account: Account | null) => {
  const { prices, ...rest } = account ?? EMPTY;
  return { checkId: id, test, ...d, expiresAt: expiry(d.decision, new Date()), ai, referencePrice: account && a.action === 'trade' ? prices[a.asset] ?? null : null, account: account ? rest : null };
};

/** Pretend balance for test keys: $10,000 in USDG, nothing done today, and 10 units of the asset being sold. */
export const TEST_USD = 10_000;
/** Uses the real limits, but reads no wallet, uses up no receipt and counts nowhere. */
export async function checkTest(g: GuardRow, keyId: string, { action, reason, ai: sent }: Input, seen?: SeenAi) {
  await dailyRoom(g.id, true);
  const [m, ai] = await Promise.all([world.market(), seen ?? (sent ? world.verifyAi(sent, action) : null)]);
  const prices = Object.fromEntries([...m.bySymbol.values()].filter((t) => !t.halted).map((t) => [t.symbol, t.price]));
  const selling = action.action === 'trade' && action.side === 'sell' ? action.asset : null;
  const account: Account = { ...EMPTY, prices, holdings: { USDG: TEST_USD, ...(selling ? { [selling]: 10 } : {}) }, equityUsd: TEST_USD + (selling ? 10 * (prices[selling] ?? 0) : 0) };
  const failed = ai?.status === 'failed' ? ai : null;
  const d = evaluate(action, g.limits, account, failed ?? { status: 'verified' });
  const id = newId();
  const shown = ai ? showAi(ai) : { status: 'skipped' };
  await query('insert into checks (id, guard_id, key_id, action, usd, reason, decision, rules, problem, message, ai, test) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,true)',
    [id, g.id, keyId, JSON.stringify(action), valueOf(action, prices), reason, d.decision, JSON.stringify(d.rules), d.problem, d.message, JSON.stringify(shown)]);
  return answer(id, true, d, shown, action, failed ? null : account);
}

/** `seen`: the answer of an AI that ORNIT called itself. Without it, a receipt is required and must pass. */
export async function check(guard: GuardRow, keyId: string, input: Input, seen?: SeenAi) {
  await dailyRoom(guard.id, false);

  if (!seen && !input.ai) throw new ApiError(422, 'ai_receipt_required', 'ai must hold a receipt from phala.');
  let ai: AiResult | SeenAi = seen ?? await world.verifyAi(input.ai!, input.action);
  const live = ai.status !== 'failed' ? await world.sync(guard) : null;

  return tx(async (q) => {
    // Lock the guard: two checks at the same time must not both use the same remaining limit.
    await q('select id from guards where id = $1 for update', [guard.id]);
    const g = (await guardById(guard.id, q))!;
    if (g.stopped_at) throw new ApiError(410, 'guard_stopped', 'The owner stopped this guard.');
    let receiptId = ai.status === 'seen' ? null : ai.receiptId ?? null;
    if (receiptId && (await q('select 1 from checks where receipt_id = $1', [receiptId])).length) { ai = { status: 'failed', step: 'reused' }; receiptId = null; }

    const account = live && ai.status !== 'failed' ? await accountFor(q, g, live.market, live.holdings, live.equityUsd) : null;
    const decision: Decision = ai.status === 'failed'
      ? evaluate(input.action, g.limits, EMPTY, ai)
      : evaluate(input.action, g.limits, account!, { status: 'verified' });
    if (decision.decision === 'wait') {
      const [{ n }] = await q("select count(*)::int as n from checks where guard_id = $1 and approval = 'waiting' and created_at > $2", [g.id, new Date(Date.now() - APPROVAL_MS)]);
      if (n >= MAX_WAITING) throw new ApiError(429, 'too_many_waiting', `${MAX_WAITING} requests already wait for the owner.`);
    }
    const id = newId();
    const usd = account ? valueOf(input.action, account.prices) : 0;
    const shown = showAi(ai);
    await q(`insert into checks (id, guard_id, key_id, action, usd, reason, decision, rules, problem, message, ai, receipt_id, reply_hash, approval) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
      [id, g.id, keyId, JSON.stringify(input.action), usd, input.reason, decision.decision, JSON.stringify(decision.rules), decision.problem, decision.message, JSON.stringify(shown), receiptId, ai.status !== 'failed' ? ai.replyHash : null, decision.decision === 'wait' ? 'waiting' : null]);
    if (decision.decision === 'block') await enqueue(q, g, 'check.blocked', `${g.agent} ${g.version}: ${describe(input.action)} was blocked. ${decision.rules.length ? `Limits: ${decision.rules.join(', ')}.` : decision.message}`,
      { check: { id, action: input.action, rules: decision.rules, problem: decision.problem, message: decision.message } });
    if (decision.decision === 'wait') await enqueue(q, g, 'approval.needed', `${g.agent} ${g.version}: ${describe(input.action)} needs your approval within an hour.`,
      { check: { id, action: input.action, usd, reason: input.reason, expiresAt: expiry('wait', new Date()) } });
    return answer(id, false, decision, shown, input.action, account);
  });
}
const EMPTY: Account = { equityUsd: 0, holdings: {}, prices: {}, dayLossPct: 0, tradesToday: 0, paymentsToday: 0, callsToday: 0, paidTodayUsd: 0 };

// ---- owner approval
/** Requests older than an hour are closed as block. */
export const expire = (q: Query = query) => q(`update checks set decision = 'block', approval = 'expired', problem = 'not-approved', message = 'Nobody approved it within an hour.', decided_at = created_at + $1 * interval '1 millisecond'
  where approval = 'waiting' and created_at <= $2`, [APPROVAL_MS, new Date(Date.now() - APPROVAL_MS)]);
const close = (q: Query, id: string, message: string) =>
  q("update checks set decision = 'block', approval = 'declined', problem = 'not-approved', message = $2, decided_at = now() where id = $1 and approval = 'waiting' returning id", [id, message]);
const GONE = () => new ApiError(409, 'conflict', 'This request is no longer waiting.');

/** Called when a guard is stopped. */
export const closeWaiting = (guardId: string) => query("update checks set decision = 'block', approval = 'declined', problem = 'not-approved', message = 'The owner stopped this guard.', decided_at = now() where guard_id = $1 and approval = 'waiting'", [guardId]);

/** The owner's answer. On approval, limits are checked once more against the current balance and usage. */
export async function resolve(guard: GuardRow, checkId: string, approve: boolean): Promise<Pick<Decision, 'decision' | 'rules' | 'message'>> {
  await expire();
  const find = async (q: Query) => {
    const [c] = await q("select id, action from checks where id = $1 and guard_id = $2 and approval = 'waiting'", [checkId, guard.id]);
    if (!c) throw GONE();
    return c;
  };
  await find(query);
  if (!approve) {
    const message = 'The owner declined it.';
    if (!(await close(query, checkId, message)).length) throw GONE();
    return { decision: 'block', rules: [], message };
  }
  const live = await world.sync(guard); // if the chain can't be read, the request keeps waiting
  return tx(async (q) => {
    await q('select id from guards where id = $1 for update', [guard.id]);
    const g = await guardById(guard.id, q);
    if (!g || g.stopped_at) throw new ApiError(410, 'guard_stopped', 'This guard is stopped.');
    const c = await find(q);
    if ((await q('select 1 from actions where check_id = $1', [checkId])).length) {
      const message = 'It was sent before the owner approved it.';
      await close(q, checkId, message);
      return { decision: 'block', rules: [], message };
    }
    const account = await accountFor(q, g, live.market, live.holdings, live.equityUsd);
    const d = evaluate(c.action, { ...g.limits, approval: null }, account, { status: 'verified' });
    const message = d.decision === 'allow' ? 'The owner approved it.' : `The owner approved it, but it no longer fits. ${d.message}`;
    await q("update checks set decision = $2, rules = $3, problem = $4, message = $5, usd = $6, approval = 'approved', decided_at = now() where id = $1",
      [checkId, d.decision, JSON.stringify(d.rules), d.problem, message, valueOf(c.action, account.prices)]);
    return { decision: d.decision, rules: d.rules, message };
  });
}

/** The status of one check, for an agent that is waiting. An allow that ran out or was used is no longer answered with allow. */
export async function checkStatus(g: GuardRow, checkId: string, test: boolean) {
  await expire();
  const [c] = await query('select c.*, exists (select 1 from actions x where x.check_id = c.id) as used from checks c where c.id = $1 and c.guard_id = $2 and c.test = $3', [checkId, g.id, test]);
  if (!c) throw new ApiError(404, 'not_found', 'No such check for this key.');
  const until = expiry(c.decision, new Date(c.decided_at ?? c.created_at));
  const over = c.decision !== 'allow' ? null : c.used ? 'This allow was already used.' : g.stopped_at ? 'The owner stopped this guard.' : until! <= new Date() ? 'The 15 minutes to act have passed. Ask again.' : null;
  return {
    checkId: c.id, test: c.test, action: c.action,
    ...(over ? { decision: 'block', rules: [], problem: 'expired', message: over, expiresAt: null } : { decision: c.decision, rules: c.rules, problem: c.problem, message: c.message, expiresAt: until }),
    ai: c.ai, referencePrice: null, account: null,
  };
}
