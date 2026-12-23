// Contract address and links set from /admin, and the admin sign-in.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { cookies, headers } from 'next/headers.js';
import { query, tx } from './db.ts';
import { ApiError } from './errors.ts';

export type Site = { ca: string; x: string; github: string };
const EMPTY: Site = { ca: '', x: '', github: '' };
let last = EMPTY;
/** If the database can't be read, the last values are used so pages still open. The build never touches the database. */
export async function getSite(): Promise<Site> {
  if (process.env.NEXT_PHASE === 'phase-production-build') return EMPTY;
  try {
    const rows = await query('select key, value from site');
    last = { ...EMPTY, ...Object.fromEntries(rows.map((r) => [r.key, r.value])) };
  } catch (e) { console.error('site', (e as Error).message); }
  return last;
}

const bad = (m: string) => new ApiError(422, 'invalid', m);
function link(raw: unknown, hosts: string[], what: string) {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!s) return '';
  let u: URL;
  try { u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`); } catch { throw bad(`Enter a full ${what} address.`); }
  if (!hosts.includes(u.hostname.replace(/^www\./, '')) || u.username || u.password || u.port || u.pathname.length < 2 || s.length > 200) throw bad(`Enter a ${what} address, such as https://${hosts[0]}/name.`);
  u.protocol = 'https:';
  return u.href;
}
export function parseSite(raw: { ca?: unknown; x?: unknown; github?: unknown }): Site {
  const ca = typeof raw.ca === 'string' ? raw.ca.trim() : '';
  if (ca && !/^0x[0-9a-fA-F]{40}$/.test(ca)) throw bad('The CA must be 0x and 40 characters.');
  return { ca, x: link(raw.x, ['x.com', 'twitter.com'], 'X'), github: link(raw.github, ['github.com'], 'GitHub') };
}
export const saveSite = (s: Site) => tx(async (q) => {
  for (const [k, v] of Object.entries(s)) await q('insert into site values ($1, $2) on conflict (key) do update set value = excluded.value', [k, v]);
});

// ---- admin
const COOKIE = 'ornit_admin';
const HOURS = 12;
const TRIES = 20; // per 15 minutes, shared by all visitors
const digest = (s: string) => createHash('sha256').update(s).digest();
// The password is part of the hash: changing it ends every admin session at once.
const tokenHash = (token: string) => digest(`${token}.${process.env.ADMIN_PASSWORD}`).toString('hex');

export async function adminEnter(password: unknown) {
  const real = process.env.ADMIN_PASSWORD;
  if (!real) throw new ApiError(503, 'closed', 'Set ADMIN_PASSWORD on the server first.');
  await query("delete from admin_tries where at < now() - interval '15 minutes'");
  await query('insert into admin_tries default values');
  const [{ n }] = await query('select count(*)::int as n from admin_tries');
  if (n > TRIES) throw new ApiError(429, 'rate_limited', 'Too many tries. Wait 15 minutes.');
  if (typeof password !== 'string' || !timingSafeEqual(digest(password), digest(real))) throw new ApiError(401, 'unauthorized', 'Wrong password.');
  const token = randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + HOURS * 3600e3);
  await query('delete from admin_tries');
  await query('delete from admin_sessions where expires_at < now()');
  await query('insert into admin_sessions values ($1, $2)', [tokenHash(token), expires]);
  const host = (await headers()).get('host') ?? '';
  (await cookies()).set(COOKIE, token, { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production' && !/^localhost(:|$)/.test(host), path: '/admin', expires });
}
export async function isAdmin() {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token || !process.env.ADMIN_PASSWORD) return false;
  return (await query('select 1 from admin_sessions where token_hash = $1 and expires_at > now()', [tokenHash(token)])).length === 1;
}
export async function adminLeave() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await query('delete from admin_sessions where token_hash = $1', [tokenHash(token)]);
  jar.delete({ name: COOKIE, path: '/admin' });
}
