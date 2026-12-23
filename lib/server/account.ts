// Account settings: sessions, a copy of the data, and deleting the account.
import { signedBy, useNonce } from './auth.ts';
import { query } from './db.ts';
import { ApiError } from './errors.ts';

export async function accountInfo(id: string) {
  const [a] = await query(`select created_at, (select count(*)::int from sessions where account_id = $1 and expires_at > now()) as sessions,
    (select count(*)::int from agents where account_id = $1) as agents,
    (select count(*)::int from guards g join versions v on v.id = g.version_id join agents x on x.id = v.agent_id where x.account_id = $1) as guards,
    (select count(*)::int from guards g join versions v on v.id = g.version_id join agents x on x.id = v.agent_id where x.account_id = $1 and g.stopped_at is null) as running
    from accounts where id = $1`, [id]);
  return { since: new Date(a.created_at).toISOString().slice(0, 10), sessions: a.sessions as number, agents: a.agents as number, guards: a.guards as number, running: a.running as number };
}
export const endSessions = (id: string) => query('delete from sessions where account_id = $1', [id]);

// No secrets: key hashes, session tokens and signing secrets are left out.
const MINE = 'from guards g join versions v on v.id = g.version_id join agents a on a.id = v.agent_id';
const TABLES: [string, string][] = [
  ['agents', 'select id, name, about, created_at from agents where account_id = $1 order by id'],
  ['versions', 'select v.id, v.agent_id, v.label, v.created_at from versions v join agents a on a.id = v.agent_id where a.account_id = $1 order by v.id'],
  ['keys', 'select k.id, k.agent_id, k.hint as ends_with, k.test, k.created_at, k.revoked_at from agent_keys k join agents a on a.id = k.agent_id where a.account_id = $1 order by k.id'],
  ['guards', `select g.id, g.version_id, g.wallet, g.limits, g.proof_message, g.proof_signature, g.public_id, g.started_at, g.stopped_at, g.read_at ${MINE} where a.account_id = $1 order by g.id`],
  ['checks', `select c.id, c.guard_id, c.key_id, c.action, c.usd, c.reason, c.decision, c.rules, c.problem, c.message, c.ai, c.receipt_id, c.test, c.approval, c.decided_at, c.created_at ${MINE} join checks c on c.guard_id = g.id where a.account_id = $1 order by c.created_at, c.id`],
  ['transactions', `select x.id::text as id, x.guard_id, x.tx_hash, x.kind, x.what, x.usd, x.label, x.check_id, x.at ${MINE} join actions x on x.guard_id = g.id where a.account_id = $1 order by x.at, x.id`],
  ['webhook', 'select url, on_block, on_approval, on_action, created_at from webhooks where account_id = $1'],
  ['alerts', 'select id, event, payload, status, attempts, delivered_at, created_at from deliveries where account_id = $1 order by created_at, id'],
];
/** One JSON file, read in steps so a long history does not fill the memory. */
export async function* exportAll(account: { id: string; wallet: string }, batch = 500) {
  yield `{"exportedAt":${JSON.stringify(new Date())},"wallet":${JSON.stringify(account.wallet)}`;
  for (const [name, sql] of TABLES) {
    yield `,\n"${name}":[`;
    for (let offset = 0; ; offset += batch) {
      const rows = await query(`${sql} limit ${batch} offset ${offset}`, [account.id]);
      if (rows.length) yield (offset ? ',\n' : '\n') + rows.map((r) => JSON.stringify(r)).join(',\n');
      if (rows.length < batch) break;
    }
    yield ']';
  }
  yield '}\n';
}

export const deleteMessage = (wallet: string, nonce: string) =>
  `ORNIT delete account\nWallet: ${wallet}\nThis deletes my agents, keys, guards, records and badges for good.\nNonce: ${nonce}`;
/** Needs a new signature from the owner's wallet; a browser session is not enough. */
export async function deleteAccount(account: { id: string; wallet: string }, message: string, signature: string) {
  const nonce = message.match(/\nNonce: ([0-9a-f]{32})$/)?.[1] ?? '';
  if (message !== deleteMessage(account.wallet, nonce)) throw new ApiError(422, 'invalid', 'The signed message is not the one shown here.');
  if (!(await signedBy(account.wallet, message, signature))) throw new ApiError(422, 'invalid', 'Sign with the wallet of this account.');
  if (!(await useNonce(nonce))) throw new ApiError(422, 'invalid', 'The message expired. Sign again.');
  await query('delete from accounts where id = $1', [account.id]);
}
