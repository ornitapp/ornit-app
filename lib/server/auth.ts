// Wallet sign-in (Sign-In with Ethereum) and the session in an HttpOnly cookie.
import { createHash, randomBytes } from 'node:crypto';
import { cookies, headers } from 'next/headers.js';
import { recoverMessageAddress, type Address, type Hex } from 'viem';
import { parseSiweMessage, validateSiweMessage } from 'viem/siwe';
import { CHAIN_ID, client } from './chain.ts';
import { query } from './db.ts';
import { ApiError } from './errors.ts';
import { newId } from './guard.ts';

const COOKIE = 'ornit_session';
const DAYS = 7;
export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

export async function newNonce() {
  await query('delete from nonces where expires_at < now()');
  const nonce = randomBytes(16).toString('hex');
  await query('insert into nonces values ($1, $2)', [nonce, new Date(Date.now() + 10 * 60_000)]);
  return nonce;
}
/** Each nonce works only once. */
export const useNonce = async (nonce: string) => (await query('delete from nonces where nonce = $1 and expires_at > now() returning nonce', [nonce])).length === 1;

/** Signatures of ordinary wallets are checked here; smart wallets through their contract on the chain. */
export async function signedBy(address: string, message: string, signature: string) {
  if (!/^0x[0-9a-fA-F]+$/.test(signature) || signature.length > 20_000) return false;
  try { if ((await recoverMessageAddress({ message, signature: signature as Hex })).toLowerCase() === address.toLowerCase()) return true; } catch {}
  try { return await client.verifyMessage({ address: address as Address, message, signature: signature as Hex }); } catch { return false; }
}

export async function signIn(message: string, signature: string) {
  const m = parseSiweMessage(message);
  const host = (await headers()).get('host') ?? '';
  const valid = m.address && m.nonce && m.chainId === CHAIN_ID && validateSiweMessage({ message: m, domain: host, address: m.address });
  if (!valid || !(await useNonce(m.nonce!)) || !(await signedBy(m.address!, message, signature))) throw new ApiError(401, 'unauthorized', 'The signature could not be verified. Try again.');
  const [account] = await query('insert into accounts (id, wallet) values ($1, $2) on conflict (wallet) do update set wallet = excluded.wallet returning id', [newId(), m.address!.toLowerCase()]);
  const token = randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + DAYS * 864e5);
  await query('delete from sessions where expires_at < now()');
  await query('insert into sessions values ($1, $2, $3)', [sha256(token), account.id, expires]);
  (await cookies()).set(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production' && !/^localhost(:|$)/.test(host), path: '/', expires });
}
export async function signOut() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await query('delete from sessions where token_hash = $1', [sha256(token)]);
  jar.delete(COOKIE);
}

export async function getAccount(): Promise<{ id: string; wallet: string } | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const [a] = await query<{ id: string; wallet: string }>('select a.id, a.wallet from sessions s join accounts a on a.id = s.account_id where s.token_hash = $1 and s.expires_at > now()', [sha256(token)]);
  return a ?? null;
}

/** The owner of the agent key, from the Authorization header. */
export async function keyFrom(request: Request) {
  const token = request.headers.get('authorization')?.match(/^Bearer (\S{20,100})$/)?.[1];
  const [key] = token ? await query<{ id: string; agent_id: string; test: boolean }>('select id, agent_id, test from agent_keys where key_hash = $1 and revoked_at is null', [sha256(token)]) : [];
  if (!key) throw new ApiError(401, 'unauthorized', 'The agent key is missing or not valid.');
  return key;
}
