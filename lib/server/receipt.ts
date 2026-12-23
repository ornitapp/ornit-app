// Memeriksa receipt private AI dari Phala (gateway RedPill): enclave, rilis, tanda tangan, balasan, umur, dan keputusannya.
import { randomBytes } from 'node:crypto';
import { checkResponseBodyHash, findEvent, hashBody, verifyComposeMeasurement, verifyQuote, verifyReceipt, verifyReportBinding, type AttestationReport, type ReceiptEnvelope, type WorkloadKeyset } from '@phala/aci-verifier';
import type { Action, ReceiptStep } from '../engine.ts';
import { Unavailable } from './errors.ts';

export type AiInput = { provider: 'phala'; receipt: ReceiptEnvelope; reply: string };
/** Jawaban yang dilihat ORNIT sendiri, tanpa tanda tangan penyedia. */
export type SeenAi = { status: 'seen'; provider: 'openrouter'; model: string; generation: string | null; replyHash: string };
export type AiResult =
  | { status: 'verified'; receiptId: string; provider: 'phala'; model: string | null; release: string; replyHash: string }
  | { status: 'failed'; step: ReceiptStep; receiptId?: string };

const GATEWAY = 'https://api.redpill.ai';
// sha256(app_compose.json) dari rilis GitHub Dstack-TEE/private-ai-gateway, dihitung ulang 23 Des 2026.
// Tambah hash baru di sini setiap ada rilis gateway-stable, sebelum rilis itu berjalan.
const RELEASES: Record<string, string> = {
  '13af36ec0cfa0862bed46d765e7a0a9e2a77e18e91f084922677b250cb146641': 'gateway-stable-2026-12-19',
  '0acd86e35af49e92375f05529ca28378819183f94e08cd107218b86c9ff3ce8a': 'gateway-stable-2026-12-28',
};
const MAX_AGE_S = 600;

export type Attested = { keyset: WorkloadKeyset; release: string };
const attested = new Map<string, Attested>();
let refreshing: Promise<void> | null = null;
let refreshedAt = 0;

async function attest() {
  const nonce = randomBytes(32).toString('hex');
  let report: AttestationReport;
  try {
    const r = await fetch(`${GATEWAY}/v1/aci/attestation?nonce=${nonce}`, { cache: 'no-store', signal: AbortSignal.timeout(15_000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    report = (await r.json()) as AttestationReport;
  } catch (e) { throw new Unavailable('ai_provider_unavailable', `Could not read the AI gateway attestation (${(e as Error).message}).`); }
  const binding = await verifyReportBinding(report, nonce);
  const compose = await verifyComposeMeasurement(report);
  const release = compose.composeHash && RELEASES[compose.composeHash];
  if (!binding.ok || !compose.ok || !release) { console.error('attestation refused', binding.checks, compose.composeHash); return; }
  let quote;
  try { quote = await verifyQuote(report); }
  catch (e) { throw new Unavailable('ai_provider_unavailable', `Could not verify the hardware quote (${(e as Error).message}).`); }
  if (!quote.ok) { console.error('quote refused', quote.detail); return; }
  attested.set(binding.workloadKeysetDigest!, { keyset: binding.keyset!, release });
}

/** Keyset yang terbukti berasal dari enclave dengan rilis yang sudah ditinjau. */
export async function resolveKeyset(digest: string): Promise<Attested | null> {
  const now = Date.now();
  for (const [d, a] of attested) if (a.keyset.not_after * 1000 < now) attested.delete(d);
  if (!attested.has(digest) && now - refreshedAt > 30_000) {
    // Gateway punya beberapa instance dengan keyset berbeda, jadi ambil tiga laporan sekaligus.
    refreshing ??= Promise.allSettled([attest(), attest(), attest()]).then((all) => {
      if (all.every((r) => r.status === 'rejected')) throw (all[0] as PromiseRejectedResult).reason;
      refreshedAt = Date.now();
    }).finally(() => { refreshing = null; });
    await refreshing;
  }
  return attested.get(digest) ?? null;
}

type Decided = Record<string, unknown> & { action: string };

/** Objek JSON pertama dengan `action` di pesan model. */
export function findDecision(text: string): Decided | null {
  for (let start = text.indexOf('{'); start >= 0; start = text.indexOf('{', start + 1)) {
    for (let end = text.indexOf('}', start), tries = 0; end >= 0 && tries < 20; end = text.indexOf('}', end + 1), tries++) {
      try {
        const v = JSON.parse(text.slice(start, end + 1));
        if (typeof v?.action === 'string') return v;
        break;
      } catch {}
    }
  }
  return null;
}

const text = (v: unknown) => (typeof v === 'string' ? v.toLowerCase() : '');
export const near = (a: unknown, b: number, part: number) => typeof a === 'number' && Number.isFinite(a) && Math.abs(a - b) <= Math.abs(b) * part + 1e-12;

export function sameDecision(d: Decided, a: Action): boolean {
  if (a.action === 'trade') return d.action === a.side && text(d.asset) === text(a.asset) && near(d.quantity, a.quantity, 0.01);
  if (a.action === 'payment') return d.action === 'pay' && text(d.token) === text(a.token) && text(d.to) === text(a.to) && near(d.amount, a.amount, 0.01);
  return d.action === 'call' && text(d.contract) === text(a.contract) && text(d.function) === text(a.selector) && near(d.value ?? 0, a.valueEth ?? 0, 0.01);
}

export async function verifyAi(ai: AiInput, action: Action, resolve = resolveKeyset, now = Date.now()): Promise<AiResult> {
  const fail = (step: ReceiptStep, receiptId?: string): AiResult => ({ status: 'failed', step, receiptId });
  const digest = ai.receipt.workload_keyset_digest;
  const known = typeof digest === 'string' ? await resolve(digest) : null;
  if (!known) return fail('attestation');

  let checked;
  try { checked = await verifyReceipt(ai.receipt, known.keyset, digest as string); } catch { return fail('signature'); }
  const p = checked.payload;
  if (!checked.ok || !p || typeof p.receipt_id !== 'string') return fail('signature');
  const id = p.receipt_id; // Baru dipercaya setelah tanda tangannya cocok.

  const upstream = findEvent(p, 'upstream.verified');
  if (upstream?.result !== 'verified') return fail('attestation', id);
  const age = now / 1000 - p.served_at;
  if (!(age <= MAX_AGE_S && age >= -60)) return fail('stale', id);
  const raw = Buffer.from(ai.reply, 'base64');
  if (!(await checkResponseBodyHash(p, raw))) return fail('reply', id);

  let decision: Decided | null = null;
  try {
    const content = JSON.parse(raw.toString('utf8'))?.choices?.[0]?.message?.content;
    if (typeof content === 'string') decision = findDecision(content);
  } catch {}
  if (!decision) return fail('no-decision', id);
  if (!sameDecision(decision, action)) return fail('mismatch', id);
  const model = p.model ?? upstream.model_id;
  return { status: 'verified', receiptId: id, provider: 'phala', model: typeof model === 'string' ? model : null, release: known.release, replyHash: await hashBody(raw) };
}
