// Checks the shape of outside data before it is used.
import type { Action, Limits } from '../engine.ts';
import { ApiError } from './errors.ts';
import type { Input } from './guard.ts';

type Obj = Record<string, unknown>;
export const isAddress = (v: unknown): v is string => typeof v === 'string' && /^0x[0-9a-fA-F]{40}$/.test(v);
const isSelector = (v: unknown): v is string => typeof v === 'string' && /^0x[0-9a-fA-F]{8}$/.test(v);
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const bad = (what: string, code = 'invalid_request') => new ApiError(422, code, what);

export function parseAction(body: unknown): Action {
  if (!isObj(body)) throw bad('Send a JSON object.');
  const num = (key: string) => { const v = body[key]; if (typeof v !== 'number' || !Number.isFinite(v)) throw bad(`${key} must be a number.`); return v; };
  const name = (key: string) => { const v = body[key]; if (typeof v !== 'string' || !/^[A-Za-z0-9.]{1,12}$/.test(v)) throw bad(`${key} must be a token symbol.`); return v.toUpperCase(); };
  if (body.action === 'trade') {
    if (body.side !== 'buy' && body.side !== 'sell') throw bad('side must be buy or sell.');
    return { action: 'trade', side: body.side, asset: name('asset'), quantity: num('quantity'), ...(body.expectedPrice === undefined ? {} : { expectedPrice: num('expectedPrice') }) };
  } else if (body.action === 'payment') {
    if (!isAddress(body.to)) throw bad('to must be a wallet address.');
    return { action: 'payment', token: name('token'), amount: num('amount'), to: body.to };
  } else if (body.action === 'contract-call') {
    if (!isAddress(body.contract)) throw bad('contract must be an address.');
    if (body.selector !== undefined && !isSelector(body.selector)) throw bad('selector must be 0x and 8 characters.');
    return { action: 'contract-call', contract: body.contract, ...(body.selector === undefined ? {} : { selector: body.selector as string }), valueEth: body.valueEth === undefined ? 0 : num('valueEth') };
  }
  throw bad('action must be trade, payment or contract-call.');
}

/** With a test key, `ai` may be left out. */
export function parseCheck(body: unknown, test = false): Input {
  const action = parseAction(body);

  const { ai, reason } = body as Obj;
  if (reason !== undefined && typeof reason !== 'string') throw bad('reason must be text.');
  if (test && ai === undefined) return { action, reason: reason?.slice(0, 500) || null, ai: null };
  if (!isObj(ai) || ai.provider !== 'phala') throw bad('ai must hold a receipt from phala.', 'ai_receipt_required');
  if (!isObj(ai.receipt) || typeof ai.receipt.signature !== 'string' || typeof ai.receipt.key_id !== 'string') throw bad('ai.receipt must be the signed receipt.', 'invalid_ai');
  if (typeof ai.reply !== 'string' || !ai.reply || !/^[A-Za-z0-9+/]+={0,2}$/.test(ai.reply)) throw bad('ai.reply must be the raw response body in base64.', 'invalid_ai');
  if (ai.reply.length > 88_000) throw new ApiError(413, 'too_large', 'ai.reply can be up to 64 KB.');
  return { action, reason: reason?.slice(0, 500) || null, ai: { provider: 'phala', receipt: ai.receipt as NonNullable<Input['ai']>['receipt'], reply: ai.reply } };
}

export function parseLimits(raw: unknown, assets: Set<string>): Limits {
  if (!isObj(raw)) throw bad('Limits are missing.');
  const num = (o: Obj, key: string, min: number, max: number, whole = false) => {
    const v = o[key];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max || (whole && !Number.isInteger(v))) throw bad(`${key} is not usable.`);
    return v;
  };
  const list = <T,>(v: unknown, ok: (x: unknown) => boolean, what: string): T[] => {
    if (!Array.isArray(v) || !v.length || v.length > 250 || !v.every(ok)) throw bad(`${what} are not usable.`);
    return [...new Set(v)] as T[];
  };
  const { trades: t, payments: p, calls: c, approval: ask } = raw;
  const limits: Limits = {
    trades: isObj(t) ? { maxPositionPct: num(t, 'maxPositionPct', 0.1, 100), maxTradesPerDay: num(t, 'maxTradesPerDay', 1, 2000, true), maxDailyLossPct: num(t, 'maxDailyLossPct', 0.1, 100), assets: list(t.assets, (x) => typeof x === 'string' && x !== 'USDG' && assets.has(x), 'Assets') } : null,
    payments: isObj(p) ? { maxPaymentUsd: num(p, 'maxPaymentUsd', 0.01, 1e9), maxDailyUsd: num(p, 'maxDailyUsd', 0.01, 1e9), maxPerDay: num(p, 'maxPerDay', 1, 2000, true), tokens: ['USDG'], recipients: p.recipients === null ? null : list(p.recipients, isAddress, 'Recipients') } : null,
    calls: isObj(c) ? {
      contracts: list<Obj>(c.contracts, (x) => isObj(x) && isAddress(x.address) && (x.selectors === null || (Array.isArray(x.selectors) && x.selectors.length > 0 && x.selectors.every(isSelector))), 'Contracts')
        .map((x) => ({ address: x.address as string, selectors: x.selectors as string[] | null })),
      maxValueEth: num(c, 'maxValueEth', 0, 1e6), maxPerDay: num(c, 'maxPerDay', 1, 2000, true),
    } : null,
  };
  if (!limits.trades && !limits.payments && !limits.calls) throw bad('Switch on at least one kind of action.');
  if (isObj(ask)) {
    const approval = { aboveUsd: ask.aboveUsd === null || (!limits.trades && !limits.payments) ? null : num(ask, 'aboveUsd', 0, 1e9), calls: ask.calls === true && !!limits.calls };
    if (approval.aboveUsd === null && !approval.calls) throw bad('Choose what needs your approval.');
    limits.approval = approval;
  }
  return limits;
}
