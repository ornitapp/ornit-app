// Data untuk tampilan, dalam bentuk yang sama dengan demo.
import type { Agent, Entry, Guard } from '../demo.ts';
import { query } from './db.ts';
import { APPROVAL_MS, expire, GUARD, type GuardRow } from './guard.ts';
import { proofOf, why } from './history.ts';

const stamp = (d: Date | string) => new Date(d).toISOString().slice(0, 16).replace('T', ' ');
export type LiveGuard = Guard & { publicId: string | null; readAt: string; checks: { id: string; time: string; what: string; decision: 'allow' | 'block' | 'wait'; why: string; test: boolean; proof: string }[] };
export type LiveAgent = Agent & { id: string; versionId: string; keys: { id: string; hint: string; since: string; test: boolean }[]; guards: { id: string; since: string }[] };

export type WaitingRow = { id: string; guardId: string; agent: string; what: string; target: string | null; usd: number; reason: string | null; until: string };
/** Yang menunggu jawaban pemilik, dari yang paling dekat batas waktunya. */
export async function waitingFor(accountId: string, guardId?: string): Promise<WaitingRow[]> {
  await expire();
  const { describe } = await import('./chain.ts');
  const rows = await query(`select c.id, c.guard_id, c.action, c.usd, c.reason, c.created_at, a.name, v.label from checks c join guards g on g.id = c.guard_id join versions v on v.id = g.version_id join agents a on a.id = v.agent_id
    where c.approval = 'waiting' and a.account_id = $1 and ($2::text is null or g.id = $2) order by c.created_at limit 100`, [accountId, guardId ?? null]);
  return rows.map((r) => ({
    id: r.id, guardId: r.guard_id, agent: `${r.name} ${r.label}`, what: describe(r.action), usd: r.usd, reason: r.reason, until: stamp(new Date(new Date(r.created_at).getTime() + APPROVAL_MS)).slice(11),
    // Alamat ditulis utuh: ini yang harus diperiksa sebelum menyetujui.
    target: r.action.action === 'payment' ? `to ${r.action.to}` : r.action.action === 'contract-call' ? `${r.action.contract} function ${r.action.selector ?? 'not given'}, ${r.action.valueEth ?? 0} ETH` : null,
  }));
}

async function toGuard(g: GuardRow): Promise<Guard> {
  const entries = await query(`select a.tx_hash, a.what, a.label, a.at, c.reason, c.decision, c.ai->>'status' as ai from actions a left join checks c on c.id = a.check_id where a.guard_id = $1 order by a.at desc, a.id desc`, [g.id]);
  return {
    id: g.id, agent: g.agent, version: g.version, wallet: g.wallet, limits: g.limits, since: stamp(g.started_at).slice(0, 10),
    // Jam dihitung sampai pembacaan terakhir, bukan sampai sekarang.
    hours: Math.max(0, Math.floor((new Date(g.read_at).getTime() - new Date(g.started_at).getTime()) / 3600e3)),
    status: g.stopped_at ? 'Stopped' : 'Running',
    entries: entries.map((e): Entry => ({ time: stamp(e.at), what: e.what, label: e.label, reason: e.reason, answer: e.decision ?? null, tx: e.tx_hash, ...(e.ai === 'seen' ? { seen: true } : {}) })),
  };
}
export const listGuards = async (accountId: string) =>
  Promise.all((await query<GuardRow>(`${GUARD} where a.account_id = $1 order by g.started_at desc`, [accountId])).map(toGuard));

export async function liveGuard(id: string, accountId: string): Promise<LiveGuard | null> {
  const [g] = await query<GuardRow>(`${GUARD} where g.id = $1 and a.account_id = $2`, [id, accountId]);
  if (!g) return null;
  const { describe } = await import('./chain.ts');
  const checks = await query('select id, action, decision, rules, message, test, ai, created_at from checks where guard_id = $1 order by created_at desc limit 10', [id]);
  return {
    ...(await toGuard(g)), publicId: g.public_id, readAt: stamp(g.read_at),
    checks: checks.map((c) => ({ id: c.id, time: stamp(c.created_at), what: describe(c.action), decision: c.decision, why: why(c), test: c.test, proof: proofOf(c.ai) })),
  };
}
export async function publicGuard(publicId: string) {
  const [g] = await query<GuardRow>(`${GUARD} where g.public_id = $1`, [publicId]);
  return g ? toGuard(g) : null;
}
export async function listAgents(accountId: string): Promise<LiveAgent[]> {
  const [agents, versions, keys, guards] = await Promise.all([
    query('select id, name, about from agents where account_id = $1 order by created_at desc', [accountId]),
    query('select v.id, v.agent_id, v.label from versions v join agents a on a.id = v.agent_id where a.account_id = $1 order by v.created_at desc', [accountId]),
    query('select k.id, k.agent_id, k.hint, k.test, k.created_at from agent_keys k join agents a on a.id = k.agent_id where a.account_id = $1 and k.revoked_at is null order by k.created_at desc', [accountId]),
    query<GuardRow>(`${GUARD} where a.account_id = $1 and g.stopped_at is null order by g.started_at desc`, [accountId]),
  ]);
  return agents.map((a) => {
    const mine = versions.filter((v) => v.agent_id === a.id);
    return {
      id: a.id, name: a.name, about: a.about, versions: mine.map((v) => v.label), versionId: mine[0].id,
      keys: keys.filter((k) => k.agent_id === a.id).map((k) => ({ id: k.id, hint: k.hint, test: k.test, since: stamp(k.created_at).slice(0, 10) })),
      guards: guards.filter((g) => g.agent_id === a.id).map((g) => ({ id: g.id, since: stamp(g.started_at).slice(0, 10) })),
    };
  });
}
