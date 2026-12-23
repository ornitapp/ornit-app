// Notifikasi webhook. Kejadian ditulis ke tabel `deliveries` dalam transaksi yang sama dengan catatannya,
// lalu dikirim setelah jawaban selesai. Yang gagal dicoba lagi saat cron atau check berikutnya.
import { createHmac, randomBytes } from 'node:crypto';
import { lookup as resolveDns, type LookupAddress } from 'node:dns';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { BlockList, isIP } from 'node:net';
import { query, type Query, type Row } from './db.ts';
import { ApiError } from './errors.ts';

export type EventName = 'check.blocked' | 'approval.needed' | 'action.flagged' | 'test';
const newId = () => randomBytes(9).toString('base64url');
export const newSecret = () => `whsec_${randomBytes(24).toString('base64url')}`;

// ---- tujuan yang aman
/** Alamat lokal hanya untuk mencoba di komputer sendiri, tidak pernah bersama DATABASE_URL. */
const localAllowed = () => !process.env.DATABASE_URL && (process.env.NODE_ENV === 'development' || process.env.WEBHOOK_ALLOW_LOCAL === '1');

const closed = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3]] as const) closed.addSubnet(net, bits, 'ipv4');
const openV6 = new BlockList();
openV6.addSubnet('2000::', 3, 'ipv6');
for (const [net, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]] as const) closed.addSubnet(net, bits, 'ipv6');
/** Hanya alamat internet umum. IPv6 di luar 2000::/3 (loopback, lokal, IPv4 terbungkus) ditolak. */
export const isPublicIp = (ip: string) => {
  const v = isIP(ip);
  return v === 4 ? !closed.check(ip, 'ipv4') : v === 6 ? openV6.check(ip, 'ipv6') && !closed.check(ip, 'ipv6') : false;
};

export function parseTarget(raw: unknown): string {
  const bad = (m: string) => new ApiError(422, 'invalid', m);
  if (typeof raw !== 'string' || raw.length > 500) throw bad('Enter a web address of up to 500 characters.');
  let u: URL;
  try { u = new URL(raw.trim()); } catch { throw bad('Enter a full address that starts with https://.'); }
  if (u.username || u.password) throw bad('Leave the user name and password out of the address.');
  u.hash = '';
  if (localAllowed() && u.protocol === 'http:' && u.hostname === 'localhost') return u.href;
  if (u.protocol !== 'https:') throw bad('The address must start with https://.');
  if (u.port) throw bad('Use the standard https port.');
  if (isIP(u.hostname.replace(/^\[|\]$/g, '')) || !u.hostname.includes('.') || /\.(local|localhost|internal)\.?$/.test(u.hostname)) throw bad('Use a public domain name.');
  return u.href;
}

type Sent = { ok: boolean; status: string };
/** IP diperiksa di dalam lookup koneksi itu sendiri, jadi DNS tidak bisa berganti di antaranya. Redirect tidak diikuti. */
export function post(target: string, body: string, headers: Record<string, string>): Promise<Sent> {
  return new Promise((done) => {
    let u: URL;
    try { u = new URL(parseTarget(target)); } catch { return done({ ok: false, status: 'Address refused' }); }
    const local = u.protocol === 'http:';
    const lookup = (host: string, options: any, cb: any) => resolveDns(host, { ...options, all: true }, (e, list) => {
      if (e) return cb(e);
      const usable = (list as unknown as LookupAddress[]).filter((a) => local || isPublicIp(a.address));
      if (!usable.length) return cb(new Error('refused address'));
      return options.all ? cb(null, usable) : cb(null, usable[0].address, usable[0].family);
    });
    let settled = false;
    const end = (r: Sent) => { if (settled) return; settled = true; clearTimeout(timer); done(r); req.destroy(); };
    const req = (local ? httpRequest : httpsRequest)(u, { method: 'POST', lookup, agent: false, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), 'user-agent': 'ORNIT-Webhook/1', ...headers } },
      (res) => end({ ok: res.statusCode! >= 200 && res.statusCode! < 300, status: `HTTP ${res.statusCode}` }));
    const timer = setTimeout(() => end({ ok: false, status: 'No answer in 8 seconds' }), 8000);
    req.on('error', () => end({ ok: false, status: 'Could not connect' }));
    req.end(body);
  });
}

export const signatureFor = (secret: string, body: string, t = Math.floor(Date.now() / 1000)) =>
  `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}`;

// ---- antrean
type About = { id: string; account_id: string; agent: string; version: string; wallet: string };
/** Menaruh satu kejadian di antrean bila pemilik guard memintanya. */
export async function enqueue(q: Query, g: About, event: Exclude<EventName, 'test'>, text: string, data: Row) {
  const id = newId();
  const payload = { id, event, at: new Date().toISOString(), text, guard: { id: g.id, agent: g.agent, version: g.version, wallet: g.wallet }, ...data };
  await q(`insert into deliveries (id, account_id, event, payload) select $1, w.account_id, $3, $4 from webhooks w where w.account_id = $2 and ${{ 'check.blocked': 'w.on_block', 'approval.needed': 'w.on_approval', 'action.flagged': 'w.on_action' }[event]}`,
    [id, g.account_id, event, JSON.stringify(payload)]);
}

export const MAX_TRIES = 6;
// Jeda sebelum percobaan berikutnya, dalam menit: 1, 10, 60, 360, 1440.
const WAIT = `(array[1, 10, 60, 360, 1440, 1440])[d.attempts + 1] * interval '1 minute'`;
const CLAIM = (where: string, limit: number) => `update deliveries d set attempts = d.attempts + 1, next_at = now() + ${WAIT} from webhooks w
  where w.account_id = d.account_id and d.id in (select id from deliveries where ${where} and delivered_at is null and attempts < ${MAX_TRIES} order by next_at limit ${limit} for update skip locked)
  returning d.id, d.event, d.payload, w.url, w.secret`;

async function send(d: Row): Promise<Sent> {
  const body = JSON.stringify(d.payload);
  const r = await post(d.url, body, { 'x-ornit-event': d.event, 'x-ornit-delivery': d.id, 'x-ornit-signature': signatureFor(d.secret, body) });
  await query('update deliveries set status = $2, delivered_at = case when $3 then now() end where id = $1', [d.id, r.status, r.ok]);
  return r;
}
/** Mengirim yang sudah waktunya. Aman dipanggil bersamaan: baris yang diambil terkunci dan dijadwal ulang dulu. */
export async function flush(rounds = 3) {
  for (let i = 0; i < rounds; i++) {
    const due = await query(CLAIM('next_at <= now()', 20));
    if (!due.length) return;
    await Promise.all(due.map(send));
  }
}
export const flushQuietly = () => flush().catch((e) => console.error('webhooks', (e as Error).message));
export const tidy = () => query("delete from deliveries where created_at < now() - interval '30 days'");

export async function sendTest(accountId: string): Promise<Sent> {
  const [{ n }] = await query("select count(*)::int as n from deliveries where account_id = $1 and event = 'test' and created_at > now() - interval '1 minute'", [accountId]);
  if (n >= 5) throw new ApiError(429, 'rate_limited', 'Up to 5 test alerts a minute. Wait a moment.');
  const id = newId();
  const payload = { id, event: 'test', at: new Date().toISOString(), text: 'ORNIT test alert. Your webhook works.' };
  // Percobaan tidak diulang otomatis: hasilnya langsung terlihat.
  await query(`insert into deliveries (id, account_id, event, payload, attempts) select $1, account_id, 'test', $3, ${MAX_TRIES - 1} from webhooks where account_id = $2`, [id, accountId, JSON.stringify(payload)]);
  const [d] = await query(CLAIM(`id = '${id}'`, 1));
  if (!d) throw new ApiError(422, 'invalid', 'Save an address first.');
  return send(d);
}

// ---- pengaturan
export type AlertSettings = { url: string; onBlock: boolean; onApproval: boolean; onAction: boolean } | null;
export type Delivery = { id: string; time: string; text: string; state: 'Delivered' | 'Trying again' | 'Failed'; status: string };
export async function alertsOf(accountId: string): Promise<{ settings: AlertSettings; deliveries: Delivery[] }> {
  const [[w], list] = await Promise.all([
    query('select url, on_block, on_approval, on_action from webhooks where account_id = $1', [accountId]),
    query('select id, payload, status, attempts, delivered_at, created_at from deliveries where account_id = $1 order by created_at desc, id limit 20', [accountId]),
  ]);
  return {
    settings: w ? { url: w.url, onBlock: w.on_block, onApproval: w.on_approval, onAction: w.on_action } : null,
    deliveries: list.map((d) => ({
      id: d.id, time: new Date(d.created_at).toISOString().slice(0, 16).replace('T', ' '), text: d.payload.text,
      state: d.delivered_at ? 'Delivered' : d.attempts >= MAX_TRIES ? 'Failed' : 'Trying again', status: d.status ?? 'Not sent yet',
    })),
  };
}
/** Menyimpan alamat. Secret dikembalikan hanya saat baru dibuat. */
export async function saveAlerts(accountId: string, url: string, on: { onBlock: boolean; onApproval: boolean; onAction: boolean }): Promise<string | null> {
  const secret = newSecret();
  const [w] = await query(`insert into webhooks (account_id, url, secret, on_block, on_approval, on_action) values ($1,$2,$3,$4,$5,$6)
    on conflict (account_id) do update set url = excluded.url, on_block = excluded.on_block, on_approval = excluded.on_approval, on_action = excluded.on_action returning secret`, [accountId, url, secret, on.onBlock, on.onApproval, on.onAction]);
  return w.secret === secret ? secret : null;
}
