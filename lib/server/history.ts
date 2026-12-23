// Riwayat lengkap satu guard: halaman, filter, dan CSV.
import { describe } from './chain.ts';
import { query, type Row } from './db.ts';

export const SHOWS = { checks: ['all', 'allow', 'block', 'wait', 'test'], actions: ['all', 'checked', 'after a block', 'not approved', 'not checked', 'not read'] } as const;
export const PERIODS = { all: 0, '30d': 30, '7d': 7, '24h': 1 } as const;
export type Filter = { show: 'checks' | 'actions'; only: string; period: keyof typeof PERIODS };
export const PAGE = 25;

type Params = Record<string, string | string[] | undefined>;
/** Nilai yang tidak dikenal kembali ke bawaan, jadi alamat yang salah tetap terbuka. */
export function parseFilter(p: Params): Filter & { page: number } {
  const show = p.show === 'actions' ? 'actions' : 'checks';
  const only = typeof p.only === 'string' && (SHOWS[show] as readonly string[]).includes(p.only) ? p.only : 'all';
  const period = typeof p.period === 'string' && Object.hasOwn(PERIODS, p.period) ? (p.period as Filter['period']) : 'all';
  const n = Number(p.page);
  return { show, only, period, page: Number.isInteger(n) && n >= 1 && n <= 1e6 ? n : 1 };
}

function where(guardId: string, f: Filter) {
  const params: unknown[] = [guardId];
  const parts = ['t.guard_id = $1'];
  if (f.show === 'checks') {
    parts.push(f.only === 'test' ? 't.test' : 'not t.test');
    if (['allow', 'block', 'wait'].includes(f.only)) { params.push(f.only); parts.push(`t.decision = $${params.length}`); }
  } else if (f.only !== 'all') { params.push(f.only); parts.push(`t.label = $${params.length}`); }
  if (PERIODS[f.period]) { params.push(new Date(Date.now() - PERIODS[f.period] * 864e5)); parts.push(`t.${f.show === 'checks' ? 'created_at' : 'at'} >= $${params.length}`); }
  return { sql: parts.join(' and '), params };
}
const FROM = {
  checks: { cols: 't.id, t.action, t.usd, t.reason, t.decision, t.rules, t.problem, t.message, t.ai, t.test, t.created_at as at', from: 'checks t', order: ['t.created_at', 't.id'] },
  actions: { cols: 't.id, t.what, t.usd, t.label, t.tx_hash, t.at, c.reason, c.decision, c.ai, c.id as check_id', from: 'actions t left join checks c on c.id = t.check_id', order: ['t.at', 't.id'] },
};
const stamp = (d: Date | string) => new Date(d).toISOString().slice(0, 19).replace('T', ' ');
const target = (a: Row) => (a.action === 'payment' ? a.to : a.action === 'contract-call' ? a.contract : '');
export const why = (c: Row) => (c.rules.length ? c.rules.join(', ') : c.message);

export const proofOf = (ai: Row | null) => ({ verified: 'Signed receipt', seen: 'Seen by ORNIT', failed: 'Receipt failed', skipped: 'None' })[ai?.status as string] ?? 'None';

export type HistoryRow = { id: string; time: string; what: string; tag: string; test: boolean; reason: string | null; detail: string; proof: string; tx: string | null };
export async function history(guardId: string, f: Filter & { page: number }): Promise<{ rows: HistoryRow[]; total: number; page: number; pages: number }> {
  const { cols, from, order } = FROM[f.show];
  const w = where(guardId, f);
  const [{ total }] = await query(`select count(*)::int as total from ${f.show} t where ${w.sql}`, w.params);
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const page = Math.min(f.page, pages);
  const rows = await query(`select ${cols} from ${from} where ${w.sql} order by ${order.map((o) => `${o} desc`).join(', ')} limit ${PAGE} offset ${(page - 1) * PAGE}`, w.params);
  return {
    total, page, pages,
    rows: rows.map((r) => f.show === 'checks'
      ? { id: r.id, time: stamp(r.at), what: describe(r.action), tag: r.decision, test: r.test, reason: r.reason, detail: why(r), proof: proofOf(r.ai), tx: null }
      : { id: String(r.id), time: stamp(r.at), what: r.what, tag: r.label, test: false, reason: r.reason, detail: r.decision ?? 'None', proof: proofOf(r.ai), tx: r.tx_hash }),
  };
}

/** Tanda kutip ganda, dan awalan yang dibaca Excel sebagai rumus dinetralkan: alasan ditulis oleh agent. */
export function csvCell(v: unknown): string {
  if (typeof v === 'number') return String(v);
  const s = String(v ?? '');
  return `"${(/^[\s]*[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
}
const HEAD = {
  checks: ['time_utc', 'check_id', 'action', 'to_or_contract', 'usd', 'answer', 'rules', 'problem', 'message', 'reason', 'ai_status', 'ai_model', 'receipt_or_generation_id', 'test'],
  actions: ['time_utc', 'transaction', 'action', 'usd', 'label', 'check_id', 'answer', 'reason'],
};
const line = (show: Filter['show'], r: Row) => (show === 'checks'
  ? [stamp(r.at), r.id, describe(r.action), target(r.action), r.usd, r.decision, r.rules.join(' '), r.problem, r.message, r.reason, r.ai.step ? `failed: ${r.ai.step}` : r.ai.status, r.ai.model, r.ai.receiptId ?? r.ai.generation, r.test ? 'yes' : 'no']
  : [stamp(r.at), r.tx_hash.startsWith('0x') ? r.tx_hash : '', r.what, r.usd, r.label, r.check_id, r.decision, r.reason]).map(csvCell).join(',');

/** Dari yang terlama, dibaca bertahap agar riwayat panjang tidak memenuhi memori. */
export async function* csv(guardId: string, f: Filter, batch = 1000) {
  const { cols, from, order } = FROM[f.show];
  const w = where(guardId, f);
  yield `\uFEFF${HEAD[f.show].join(',')}\r\n`;
  for (let offset = 0; ; offset += batch) {
    const rows = await query(`select ${cols} from ${from} where ${w.sql} order by ${order.join(', ')} limit ${batch} offset ${offset}`, w.params);
    if (rows.length) yield rows.map((r) => `${line(f.show, r)}\r\n`).join('');
    if (rows.length < batch) return;
  }
}
