'use server';
import { randomBytes } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { after } from 'next/server';
import { brand } from '@/lib/brand';
import { deleteAccount, deleteMessage, endSessions } from '@/lib/server/account';
import { attempt } from '@/lib/server/attempt';
import { flushQuietly, newSecret, parseTarget, saveAlerts, sendTest } from '@/lib/server/alerts';
import { getAccount, newNonce, sha256, signedBy, signIn, signOut, useNonce } from '@/lib/server/auth';
import { getHoldings, getMarket, head, nonceAt, onChain } from '@/lib/server/chain';
import { query } from '@/lib/server/db';
import { ApiError } from '@/lib/server/errors';
import { closeWaiting, guardById, newId, resolve, sync, today } from '@/lib/server/guard';
import { isAddress, parseLimits } from '@/lib/server/parse';

async function me() {
  const account = await getAccount();
  if (!account) throw new ApiError(401, 'unauthorized', 'You are signed out. Sign in again.');
  return account;
}
const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '');
const owned = async (guardId: string) => {
  const account = await me();
  const g = await guardById(String(guardId));
  if (!g || g.account_id !== account.id) throw new ApiError(404, 'not_found', 'Guard not found.');
  return g;
};
const ownAgent = async (agentId: string) => {
  const account = await me();
  if (!(await query('select 1 from agents where id = $1 and account_id = $2', [String(agentId), account.id])).length) throw new ApiError(404, 'not_found', 'Agent not found.');
};

export const getNonce = async () => attempt(async () => ({ nonce: await newNonce() }));
export const enter = async (message: string, signature: string) => attempt(async () => { await signIn(String(message), String(signature)); revalidatePath('/app', 'layout'); return {}; });
export const leave = async () => attempt(async () => { await signOut(); revalidatePath('/app', 'layout'); return {}; });

export const addAgent = async (name: string, about: string, version: string) => attempt(async () => {
  const account = await me();
  const n = clean(name, 40), v = clean(version, 20);
  if (!n || !v) throw new ApiError(422, 'invalid', 'Enter a name and a version.');
  const [{ total }] = await query('select count(*)::int as total from agents where account_id = $1', [account.id]);
  if (total >= 50) throw new ApiError(422, 'invalid', 'An account can hold 50 agents.');
  const id = newId();
  await query('with a as (insert into agents (id, account_id, name, about) values ($1, $2, $3, $4) returning id) insert into versions (id, agent_id, label) select $5, a.id, $6 from a', [id, account.id, n, clean(about, 200), newId(), v]);
  revalidatePath('/app', 'layout');
  return {};
});
export const addVersion = async (agentId: string, label: string) => attempt(async () => {
  await ownAgent(agentId);
  const v = clean(label, 20);
  if (!v) throw new ApiError(422, 'invalid', 'Enter a version.');
  if (!(await query('insert into versions (id, agent_id, label) values ($1, $2, $3) on conflict do nothing returning id', [newId(), agentId, v])).length) throw new ApiError(422, 'invalid', 'This version already exists.');
  revalidatePath('/app', 'layout');
  return {};
});
export const addKey = async (agentId: string, test: boolean) => attempt(async () => {
  await ownAgent(agentId);
  const key = brand.keyPrefix + (test === true ? 'test_' : '') + randomBytes(24).toString('base64url');
  await query('insert into agent_keys (id, agent_id, key_hash, hint, test) values ($1, $2, $3, $4, $5)', [newId(), agentId, sha256(key), key.slice(-4), test === true]);
  revalidatePath('/app', 'layout');
  return { key };
});
export const revokeKey = async (keyId: string) => attempt(async () => {
  const account = await me();
  await query('update agent_keys k set revoked_at = now() from agents a where a.id = k.agent_id and k.id = $1 and a.account_id = $2 and k.revoked_at is null', [String(keyId), account.id]);
  revalidatePath('/app', 'layout');
  return {};
});

const PROOF = /^ORNIT guard\nWallet: (0x[0-9a-f]{40})\nAgent version: (\S+)\nI control this wallet\. ORNIT may read its activity and show it to this agent's owner\.\nNonce: ([0-9a-f]{32})$/;
export const startProof = async (versionId: string, wallet: string) => attempt(async () => {
  await me();
  if (!isAddress(wallet)) throw new ApiError(422, 'invalid', 'Enter a wallet address.');
  return { message: `ORNIT guard\nWallet: ${wallet.toLowerCase()}\nAgent version: ${versionId}\nI control this wallet. ORNIT may read its activity and show it to this agent's owner.\nNonce: ${await newNonce()}` };
});
export const startGuard = async (rawLimits: unknown, message: string, signature: string) => attempt(async () => {
  const account = await me();
  const [, wallet, versionId, nonce] = String(message).match(PROOF) ?? [];
  if (!wallet) throw new ApiError(422, 'invalid', 'The signed message is not the one shown here.');
  if (!(await query('select 1 from versions v join agents a on a.id = v.agent_id where v.id = $1 and a.account_id = $2', [versionId, account.id])).length) throw new ApiError(404, 'not_found', 'Agent not found.');
  const market = await getMarket();
  const limits = parseLimits(rawLimits, new Set(market.bySymbol.keys()));
  // Agent yang memegang wallet login bisa masuk ke sini dan menyetujui permintaannya sendiri.
  if (limits.approval && wallet === account.wallet) throw new ApiError(422, 'invalid', 'To approve actions yourself, the agent needs its own wallet, not the one you sign in with.');
  if ((await query('select 1 from guards where wallet = $1 and stopped_at is null', [wallet])).length) throw new ApiError(409, 'conflict', 'This wallet already has a running guard. Stop it first.');
  if (!(await signedBy(wallet, message, String(signature)))) throw new ApiError(422, 'invalid', 'This signature was not made by that wallet.');
  if (!(await useNonce(nonce))) throw new ApiError(422, 'invalid', 'The message expired. Sign again.');
  const at = await head();
  const [txCount, money] = await onChain(() => Promise.all([nonceAt(wallet, at.block), getHoldings(wallet, market, at.block)]));
  const id = newId();
  await query(`insert into guards (id, version_id, wallet, limits, proof_message, proof_signature, started_at, read_block, read_nonce, read_at, day, day_start_usd) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$7,$10,$11)`,
    [id, versionId, wallet, JSON.stringify(limits), message, signature, at.at, at.block.toString(), txCount, today(at.at), money.equityUsd]);
  revalidatePath('/app', 'layout');
  return { id };
});
export const readNow = async (guardId: string) => attempt(async () => {
  const g = await owned(guardId);
  if (!g.stopped_at) { after(flushQuietly); await sync(g); }
  revalidatePath('/app', 'layout');
  return {};
});
export const stopGuard = async (guardId: string) => attempt(async () => {
  const g = await owned(guardId);
  // Baca sekali lagi agar aksi terakhir masuk catatan. Bila chain tidak terbaca, guard tetap dihentikan.
  after(flushQuietly);
  if (!g.stopped_at) await sync(g).catch((e) => console.error('last read', (e as Error).message));
  await query('update guards set stopped_at = now() where id = $1 and stopped_at is null', [g.id]);
  await closeWaiting(g.id);
  revalidatePath('/app', 'layout');
  return {};
});
export const shareGuard = async (guardId: string, on: boolean) => attempt(async () => {
  const g = await owned(guardId);
  await query('update guards set public_id = $2 where id = $1', [g.id, on ? g.public_id ?? newId() : null]);
  revalidatePath('/badge/[id]', 'page');
  revalidatePath('/app', 'layout');
  return {};
});

/** Menyetujui atau menolak satu permintaan yang menunggu. */
export const answerCheck = async (guardId: string, checkId: string, approve: boolean) => attempt(async () => {
  const g = await owned(guardId);
  after(flushQuietly);
  const r = await resolve(g, String(checkId), approve === true);
  revalidatePath('/app', 'layout');
  return r;
});

export const leaveAll = async () => attempt(async () => {
  await endSessions((await me()).id);
  await signOut();
  revalidatePath('/app', 'layout');
  return {};
});
export const startRemoval = async () => attempt(async () => ({ message: deleteMessage((await me()).wallet, await newNonce()) }));
export const removeAccount = async (message: string, signature: string) => attempt(async () => {
  await deleteAccount(await me(), String(message), String(signature));
  await signOut();
  revalidatePath('/badge/[id]', 'page');
  revalidatePath('/app', 'layout');
  return {};
});

export const setAlerts = async (url: string, on: { onBlock: boolean; onApproval: boolean; onAction: boolean }) => attempt(async () => {
  const account = await me();
  const secret = await saveAlerts(account.id, parseTarget(url), { onBlock: on?.onBlock === true, onApproval: on?.onApproval === true, onAction: on?.onAction === true });
  revalidatePath('/app/alerts');
  return { secret };
});
export const renewSecret = async () => attempt(async () => {
  const account = await me();
  const secret = newSecret();
  if (!(await query('update webhooks set secret = $2 where account_id = $1 returning 1', [account.id, secret])).length) throw new ApiError(422, 'invalid', 'Save an address first.');
  return { secret };
});
export const removeAlerts = async () => attempt(async () => {
  const account = await me();
  await query('delete from webhooks where account_id = $1', [account.id]);
  revalidatePath('/app/alerts');
  return {};
});
export const testAlert = async () => attempt(async () => {
  const sent = await sendTest((await me()).id);
  revalidatePath('/app/alerts');
  return { sent };
});
