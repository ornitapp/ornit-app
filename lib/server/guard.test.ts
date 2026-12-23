import test from 'node:test';
import assert from 'node:assert/strict';
process.env.LOCAL_DB = 'memory://';
delete process.env.DATABASE_URL;
const { query } = await import('./db.ts');
const { check, checkStatus, checkTest, closeWaiting, expire, guardById, resolve, sameAction, save, world, today } = await import('./guard.ts');
const { classify } = await import('./chain.ts');
import { badgeFor, type Action, type Limits } from '../engine.ts';
import type { Market, RawTx, Seen, Token } from './chain.ts';

const W = '0x' + 'aa'.repeat(20), B = '0x' + 'bb'.repeat(20), R = '0x' + 'cc'.repeat(20);
const usdg: Token = { symbol: 'USDG', address: '0x' + '01'.repeat(20), decimals: 6, price: 1, halted: false };
const nvda: Token = { symbol: 'NVDA', address: '0x' + '02'.repeat(20), decimals: 18, price: 130, halted: false };
const m: Market = { bySymbol: new Map([['USDG', usdg], ['NVDA', nvda]]), byAddress: new Map([[usdg.address, usdg], [nvda.address, nvda]]) };
const move = (t: Token, from: string, to: string, n: number) => ({ token: t.address, from, to, value: BigInt(Math.round(n * 1e6)) * 10n ** BigInt(t.decimals - 6) });
const raw = (x: Partial<RawTx>): RawTx => ({ hash: '0x1', from: W, to: R, input: '0x12345678', valueEth: 0, ok: true, at: new Date(), transfers: [], ...x });
const see = (x: Partial<RawTx>) => classify(raw(x), W, m);
const kind = (s: Seen | null) => (s?.kind === 'action' ? s.action : s?.kind ?? null);

test('reads what a transaction did', () => {
  assert.deepEqual(kind(see({ transfers: [move(usdg, W, R, 260), move(nvda, R, W, 2)] })), { action: 'trade', side: 'buy', asset: 'NVDA', quantity: 2 });
  assert.deepEqual(kind(see({ to: usdg.address, input: '0xa9059cbb', transfers: [move(usdg, W, B, 45)] })), { action: 'payment', token: 'USDG', amount: 45, to: B });
  assert.deepEqual(kind(see({ from: R, transfers: [move(usdg, W, B, 45)] })), { action: 'payment', token: 'USDG', amount: 45, to: B });
  assert.deepEqual(kind(see({})), { action: 'contract-call', contract: R, selector: '0x12345678', valueEth: 0 });
  assert.equal(see({ transfers: [move(usdg, W, R, 45)] })?.flowUsd, -45);
  assert.equal(kind(see({ from: B, transfers: [move(usdg, B, W, 45)] })), 'flow');
  assert.equal(kind(see({ input: '0x', valueEth: 1 })), 'unread');
  assert.equal(kind(see({ to: usdg.address, transfers: [move(usdg, W, B, 1), move(usdg, W, R, 1)] })), 'unread');
  assert.equal(see({ to: usdg.address, input: '0x095ea7b3' }), null);
  assert.equal(see({ ok: false }), null);
  // Fake tokens and zero-value transfers from others must not pollute the record.
  assert.equal(see({ from: B, transfers: [{ token: B, from: W, to: B, value: 9n }, move(usdg, W, B, 0)] }), null);
});
test('matches a transaction to a check within tolerance', () => {
  const p = (amount: number, to = B): Action => ({ action: 'payment', token: 'USDG', amount, to });
  assert.ok(sameAction(p(100.9), p(100)));
  assert.ok(!sameAction(p(102), p(100)));
  assert.ok(!sameAction(p(100, R), p(100)));
  const t = (quantity: number): Action => ({ action: 'trade', side: 'buy', asset: 'NVDA', quantity });
  assert.ok(sameAction(t(2.09), t(2)) && !sameAction(t(2.2), t(2)));
});

// ---- the full flow with a database, without a network
const limits: Limits = { trades: null, calls: null, payments: { maxPaymentUsd: 100, maxDailyUsd: 150, maxPerDay: 5, tokens: ['USDG'], recipients: null } };
await query("insert into accounts (id, wallet) values ('ac', 'w')");
await query("insert into agents (id, account_id, name) values ('ag', 'ac', 'Till')");
await query("insert into versions (id, agent_id, label) values ('ve', 'ag', 'v1')");
await query("insert into agent_keys (id, agent_id, key_hash, hint) values ('ke', 'ag', 'h', 'x')");
let made = 0;
async function guard() {
  const id = `g${++made}`;
  await query(`insert into guards (id, version_id, wallet, limits, proof_message, proof_signature, started_at, read_block, read_nonce, read_at, day, day_start_usd) values ($1,'ve',$2,$3,'','',now(),100,0,now(),$4,900)`, [id, id, JSON.stringify(limits), today()]);
  return (await guardById(id))!;
}
let receipt = 0;
world.verifyAi = async (ai) => ({ status: 'verified', provider: 'phala', receiptId: ai.reply, model: 'm', release: 'r', replyHash: 'h' });
world.sync = async (g) => ({ guard: g, market: m, holdings: { USDG: 900 }, equityUsd: 900 });
const ask = async (id: string, amount: number, reply = `r${++receipt}`) =>
  check((await guardById(id))!, 'ke', { action: { action: 'payment', token: 'USDG', amount, to: B }, reason: 'Invoice', ai: { provider: 'phala', receipt: {} as any, reply } });
const paid = (amount: number, at = new Date(), hash = `0x${Math.random()}`): Seen => ({ kind: 'action', action: { action: 'payment', token: 'USDG', amount, to: B }, what: `Pay ${amount} USDG`, usd: amount, flowUsd: -amount, hash, at });
const labels = async (id: string) => (await query('select label from actions where guard_id = $1 order by id', [id])).map((r) => r.label);

test('two checks at once cannot both use the last of a limit', async () => {
  const g = await guard();
  const answers = await Promise.all([ask(g.id, 90), ask(g.id, 90)]);
  assert.deepEqual(answers.map((a) => a.decision).sort(), ['allow', 'block']);
  assert.deepEqual(answers.find((a) => a.decision === 'block')!.rules, ['daily-total']);
});
test('a receipt counts once, on any guard', async () => {
  const [a, b] = [await guard(), await guard()];
  assert.equal((await ask(a.id, 10, 'same')).decision, 'allow');
  const again = await ask(b.id, 10, 'same');
  assert.equal(again.problem, 'ai-not-verified');
  assert.equal(again.ai.step, 'reused');
});
test('labels: checked, after a block, not checked, and one check covers one action', async () => {
  const g = await guard();
  await ask(g.id, 40); await ask(g.id, 400);
  await save(g, [paid(40), paid(40), paid(400), paid(7)], { block: 200n, at: new Date() }, 4, 413);
  assert.deepEqual(await labels(g.id), ['checked', 'not checked', 'after a block', 'not checked']);
  const after = (await guardById(g.id))!;
  assert.equal(after.read_block, '200');
  assert.equal(after.day_flow_usd, -487);
  // A second read from an old cursor must not write twice.
  await save(g, [paid(40)], { block: 300n, at: new Date() }, 5, 413);
  assert.equal((await labels(g.id)).length, 4);
});
test('an allowed check is counted once, before and after it reaches the chain', async () => {
  const g = await guard();
  assert.equal((await ask(g.id, 60)).decision, 'allow');
  await save(g, [paid(60)], { block: 200n, at: new Date() }, 1, 840);
  const next = await ask(g.id, 90);
  assert.equal(next.decision, 'allow');
  assert.equal(next.account!.paidTodayUsd, 60);
  assert.equal(next.account!.paymentsToday, 1);
});
test('payments are not a loss, falling prices are', async () => {
  const g = await guard();
  await save(g, [paid(400)], { block: 200n, at: new Date() }, 1, 500);
  world.sync = async (x) => ({ guard: x, market: m, holdings: { USDG: 455 }, equityUsd: 455 });
  assert.equal((await ask(g.id, 1)).account!.dayLossPct, 5);
});
test('a stopped guard refuses', async () => {
  const g = await guard();
  await query('update guards set stopped_at = now() where id = $1', [g.id]);
  await assert.rejects(ask(g.id, 1), { code: 'guard_stopped' });
});
test('test checks use the limits but count nowhere', async () => {
  world.sync = async (x) => ({ guard: x, market: m, holdings: { USDG: 900 }, equityUsd: 900 });
  world.market = async () => m;
  const g = await guard();
  const trial = (amount: number, ai: any = null) => checkTest(g, 'ke', { action: { action: 'payment', token: 'USDG', amount, to: B }, reason: null, ai });
  for (let i = 0; i < 4; i++) { const a = await trial(90); assert.deepEqual([a.decision, a.test, a.ai.status], ['allow', true, 'skipped']); }
  assert.deepEqual((await trial(120)).rules, ['payment-size']);
  // A receipt used in a test can still be used for real.
  assert.equal((await trial(10, { provider: 'phala', receipt: {}, reply: 'trial' })).ai.status, 'verified');
  const real = await ask(g.id, 90, 'trial');
  assert.deepEqual([real.decision, real.test, real.account!.paidTodayUsd], ['allow', false, 0]);
  // A transaction that was only ever tested is still recorded as not checked.
  await save(g, [paid(90), paid(90), paid(120)], { block: 200n, at: new Date() }, 3, 600);
  assert.deepEqual(await labels(g.id), ['checked', 'not checked', 'not checked']);
});
test('a block and an unchecked transaction are queued for the owner, a clean one is not', async () => {
  await query("insert into webhooks (account_id, url, secret, on_block, on_action) values ('ac', 'https://example.com/', 's', true, true)");
  const g = await guard();
  await ask(g.id, 40); await ask(g.id, 400);
  await checkTest(g, 'ke', { action: { action: 'payment', token: 'USDG', amount: 999, to: B }, reason: null, ai: null });
  await save(g, [paid(40), paid(7)], { block: 200n, at: new Date() }, 2, 850);
  const list = await query('select event, payload from deliveries order by created_at, event desc');
  assert.deepEqual(list.map((d) => d.payload.text), ['Till v1: Pay 400 USDG was blocked. Limits: payment-size, daily-total.', 'Till v1: Pay 7 USDG. The agent never asked.']);
});
test('an answer ORNIT saw itself is checked the same, but never reaches Trusted', async () => {
  const seen = { status: 'seen', provider: 'openrouter', model: 'x/y', generation: 'gen-1', replyHash: 'h' } as const;
  const g = await guard();
  const go = (amount: number) => check(g, 'ke', { action: { action: 'payment', token: 'USDG', amount, to: B }, reason: null, ai: null }, seen);
  const a = await go(40);
  assert.deepEqual([a.decision, a.ai.status, a.ai.model], ['allow', 'seen', 'x/y']);
  assert.deepEqual((await go(400)).rules, ['payment-size', 'daily-total']);
  assert.deepEqual((await go(90)).account!.paidTodayUsd, 40);
  await assert.rejects(check(g, 'ke', { action: { action: 'payment', token: 'USDG', amount: 1, to: B }, reason: null, ai: null }), { code: 'ai_receipt_required' });
  await save(g, [paid(40)], { block: 200n, at: new Date() }, 1, 860);
  assert.deepEqual(await labels(g.id), ['checked']);
  const { listGuards } = await import('./views.ts');
  assert.equal((await listGuards('ac')).find((x) => x.id === g.id)!.entries[0].seen, true);
  const ten = Array(10).fill('checked');
  assert.deepEqual([badgeFor(99, ten), badgeFor(99, ten, false)], ['Trusted', 'Verified']);
});

// ---- owner approval
async function asking() {
  const g = await guard();
  await query('update guards set limits = $2 where id = $1', [g.id, JSON.stringify({ ...limits, approval: { aboveUsd: 50, calls: true } })]);
  world.sync = async (x) => ({ guard: x, market: m, holdings: { USDG: 900 }, equityUsd: 900 });
  return (await guardById(g.id))!;
}
const soon = (min: number) => new Date(Date.now() + min * 60_000);
const back = (id: string, min: number) => query("update checks set created_at = created_at - $2 * interval '1 minute', decided_at = decided_at - $2 * interval '1 minute' where id = $1", [id, min]);

test('above the amount an action waits, below it does not, and a broken limit still blocks', async () => {
  const g = await asking();
  assert.equal((await ask(g.id, 50)).decision, 'allow');
  assert.equal((await ask(g.id, 101)).decision, 'block');
  const w = await ask(g.id, 60);
  assert.equal(w.decision, 'wait');
  assert.equal((await checkStatus(g, w.checkId, false)).decision, 'wait');
  await assert.rejects(checkStatus(g, w.checkId, true), { code: 'not_found' }); // test key
  // A waiting request uses none of the daily limit: 50 + 90 is still under 150.
  assert.equal((await ask(g.id, 90)).decision, 'wait');
  const [d] = await query("select payload from deliveries where event = 'approval.needed' order by created_at limit 1");
  assert.match(d.payload.text, /Pay 60 USDG needs your approval/);
});
test('approving checks the limits again, and only once', async () => {
  const g = await asking();
  const [a, b] = [await ask(g.id, 90), await ask(g.id, 90)];
  const both = await Promise.all([resolve(g, a.checkId, true), resolve(g, b.checkId, true)]);
  assert.deepEqual(both.map((x) => x.decision).sort(), ['allow', 'block']);
  assert.deepEqual(both.find((x) => x.decision === 'block')!.rules, ['daily-total']);
  await assert.rejects(resolve(g, a.checkId, true), { code: 'conflict' });
  const c = await ask(g.id, 55);
  const twice = await Promise.allSettled([resolve(g, c.checkId, true), resolve(g, c.checkId, false)]);
  assert.equal(twice.filter((x) => x.status === 'fulfilled').length, 1);
});
test('a declined, expired, foreign or stopped request can never become an allow', async () => {
  const g = await asking(), other = await asking();
  const a = await ask(g.id, 60);
  await assert.rejects(resolve(other, a.checkId, true), { code: 'conflict' });
  assert.equal((await resolve(g, a.checkId, false)).decision, 'block');
  assert.equal((await checkStatus(g, a.checkId, false)).problem, 'not-approved');
  await assert.rejects(resolve(g, a.checkId, true), { code: 'conflict' });
  const b = await ask(g.id, 60);
  await back(b.checkId, 61);
  await assert.rejects(resolve(g, b.checkId, true), { code: 'conflict' });
  assert.match((await checkStatus(g, b.checkId, false)).message, /within an hour/);
  const c = await ask(g.id, 60);
  await query('update guards set stopped_at = now() where id = $1', [g.id]);
  await assert.rejects(resolve(g, c.checkId, true), { code: 'guard_stopped' });
  await closeWaiting(g.id);
  assert.equal((await checkStatus(g, c.checkId, false)).decision, 'block');
});
test('the 15 minutes start at the approval, and an old allow is not repeated', async () => {
  const g = await asking();
  const a = await ask(g.id, 60);
  await back(a.checkId, 40);
  await resolve(g, a.checkId, true);
  assert.equal((await checkStatus(g, a.checkId, false)).decision, 'allow');
  await save(g, [paid(60, soon(10))], { block: 200n, at: new Date() }, 1, 840);
  assert.deepEqual(await labels(g.id), ['checked']);
  assert.equal((await checkStatus(g, a.checkId, false)).problem, 'expired');
  const b = await ask(g.id, 60);
  await resolve(g, b.checkId, true);
  await back(b.checkId, 16);
  assert.equal((await checkStatus(g, b.checkId, false)).problem, 'expired');
});
test('a payment sent before the approval, or after a no, is marked not approved', async () => {
  const g = await asking();
  const a = await ask(g.id, 60);
  await save(g, [paid(60)], { block: 200n, at: new Date() }, 1, 840);
  assert.deepEqual(await labels(g.id), ['not approved']);
  assert.match((await resolve((await guardById(g.id))!, a.checkId, true)).message, /before the owner approved/);
  // Sent first, approved later, and only then is the wallet read.
  const h = await asking();
  const b = await ask(h.id, 60);
  await query("update checks set created_at = created_at - interval '10 minutes' where id = $1", [b.checkId]);
  await resolve(h, b.checkId, true);
  await save(h, [paid(60, soon(-5))], { block: 200n, at: new Date() }, 1, 840);
  const c = await ask(h.id, 70);
  await resolve(h, c.checkId, false);
  await save((await guardById(h.id))!, [paid(70)], { block: 300n, at: new Date() }, 2, 770);
  assert.deepEqual(await labels(h.id), ['not approved', 'not approved']);
});
test('no more than ten requests wait, and the refused receipt can be used later', async () => {
  const g = await asking();
  for (let i = 0; i < 10; i++) assert.equal((await ask(g.id, 60)).decision, 'wait');
  await assert.rejects(ask(g.id, 60, 'eleventh'), { code: 'too_many_waiting' });
  await query("update checks set created_at = now() - interval '2 hours' where guard_id = $1", [g.id]);
  await expire();
  assert.equal((await ask(g.id, 60, 'eleventh')).decision, 'wait');
});
test('app calls wait only when asked for', async () => {
  const { evaluate } = await import('../engine.ts');
  const call: Action = { action: 'contract-call', contract: R, valueEth: 0 };
  const l = (calls: boolean): Limits => ({ trades: null, payments: null, calls: { contracts: [{ address: R, selectors: null }], maxValueEth: 0, maxPerDay: 5 }, approval: { aboveUsd: 0, calls } });
  const none = { equityUsd: 0, holdings: {}, prices: {}, dayLossPct: 0, tradesToday: 0, paymentsToday: 0, callsToday: 0, paidTodayUsd: 0 };
  assert.deepEqual([true, false].map((c) => evaluate(call, l(c), none, { status: 'verified' }).decision), ['wait', 'allow']);
});

// ---- account and site
test('the data copy holds everything of one account and no secrets; deleting needs a fresh signature', async () => {
  const { exportAll, deleteAccount, deleteMessage, accountInfo } = await import('./account.ts');
  const { newNonce } = await import('./auth.ts');
  const { generatePrivateKey, privateKeyToAccount } = await import('viem/accounts');
  const me = privateKeyToAccount(generatePrivateKey()), thief = privateKeyToAccount(generatePrivateKey());
  const mine = { id: 'ac', wallet: me.address.toLowerCase() };
  await query("insert into accounts (id, wallet) values ('zz', 'z')");
  await query("insert into agents (id, account_id, name) values ('za', 'zz', 'Stranger')");
  await query("insert into sessions values ('session-hash', 'ac', now() + interval '1 day')");
  await query("update agent_keys set key_hash = 'KEYHASH'"); await query("update webhooks set secret = 'WHSECRET'");
  const parts: string[] = [];
  for await (const p of exportAll(mine, 3)) parts.push(p);
  const text = parts.join('');
  const data = JSON.parse(text);
  const [{ n }] = await query('select count(*)::int as n from checks');
  assert.equal(data.checks.length, n);
  assert.equal(new Set(data.checks.map((c: any) => c.id)).size, n);
  assert.ok(data.transactions.length && data.alerts.length && data.guards.length);
  for (const s of ['KEYHASH', 'WHSECRET', 'session-hash', 'Stranger']) assert.ok(!text.includes(s), s);
  assert.equal((await accountInfo('ac')).sessions, 1);

  const msg = deleteMessage(mine.wallet, await newNonce());
  await assert.rejects(deleteAccount(mine, msg, await thief.signMessage({ message: msg })), { code: 'invalid' });
  await assert.rejects(deleteAccount(mine, msg + ' ', await me.signMessage({ message: msg + ' ' })), { code: 'invalid' });
  const old = deleteMessage(mine.wallet, 'a'.repeat(32));
  await assert.rejects(deleteAccount(mine, old, await me.signMessage({ message: old })), { code: 'invalid' });
  await deleteAccount(mine, msg, await me.signMessage({ message: msg }));
  for (const t of ['guards', 'checks', 'actions', 'agent_keys', 'sessions', 'webhooks', 'deliveries']) assert.equal((await query(`select count(*)::int as n from ${t}`))[0].n, 0, t);
  assert.equal((await query('select name from agents')).length, 1);
});
test('admin links accept only the right sites', async () => {
  const { parseSite, saveSite, getSite } = await import('./site.ts');
  const ok = parseSite({ ca: ` ${B} `, x: 'x.com/ornit', github: 'http://github.com/ornit' });
  assert.deepEqual(ok, { ca: B, x: 'https://x.com/ornit', github: 'https://github.com/ornit' });
  for (const bad of [{ ca: '0x12' }, { x: 'javascript:alert(1)' }, { x: 'https://x.com.evil.io/a' }, { x: 'https://x.com@evil.io/a' }, { github: 'https://x.com/a' }, { x: 'https://x.com/' }]) assert.throws(() => parseSite(bad), JSON.stringify(bad));
  await saveSite(ok); await saveSite({ ...ok, github: '' });
  assert.deepEqual(await getSite(), { ...ok, github: '' });
});
