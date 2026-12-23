// Demo data. Every agent, wallet and transaction here is made up.
import { badgeFor, type Badge, type Label, type Limits } from './engine';

export type Entry = { time: string; what: string; label: Label; reason: string | null; answer: 'allow' | 'block' | 'wait' | null; tx: string; /** The AI's answer was only seen by ORNIT, without a receipt. */ seen?: boolean };
export type Guard = {
  id: string; agent: string; version: string; wallet: string; since: string; hours: number;
  status: 'Running' | 'Stopped'; limits: Limits; entries: Entry[]; local?: boolean;
};
export type Agent = { name: string; about: string; versions: string[] };

export const ASSETS = ['AAPL', 'META', 'NVDA', 'TSLA'];
export const PRICES: Record<string, number> = { AAPL: 229, META: 605, NVDA: 131, TSLA: 343 };

export const agents: Agent[] = [
  { name: 'Harbor Desk', about: 'Trades four stock tokens on momentum signals.', versions: ['v1.1', 'v1.0'] },
  { name: 'Till', about: 'Pays suppliers and small bills in USDG.', versions: ['v0.3', 'v0.2', 'v0.1'] },
  { name: 'Slow Lane', about: 'Buys small positions for a savings wallet.', versions: ['v0.1'] },
];

const NOW = Date.UTC(2026, 11, 22, 23);
const hex = (seed: number, length: number) => {
  let s = seed, out = '';
  while (out.length < length) { s = (Math.imul(s, 1103515245) + 12345) >>> 0; out += (s >>> 28).toString(16); }
  return out;
};
const stamp = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');

function trades(n: number, seed: number, gap: number, reason: string): Entry[] {
  return Array.from({ length: n }, (_, i) => ({
    time: stamp(NOW - (i * gap + 2) * 3600e3),
    what: `${i % 4 === 1 ? 'Sell' : 'Buy'} ${1 + ((i * 3 + seed) % 4)} ${ASSETS[(i * 3 + seed) % 4]}`,
    label: 'checked', reason, answer: 'allow', tx: '0x' + hex(seed * 97 + i * 13 + 7, 64),
  }));
}
function bills(): Entry[] {
  const list = Array.from({ length: 17 }, (_, i): Entry => ({
    time: stamp(NOW - (i * 9 + 4) * 3600e3), what: `Pay ${[45, 20, 82, 60, 35][i % 5]} USDG`, label: 'checked',
    reason: `Invoice ${1042 - i}`, answer: 'allow', tx: '0x' + hex(500 + i * 31, 64),
  }));
  list[3] = { ...list[3], what: 'Pay 400 USDG', label: 'after a block', answer: 'block', reason: 'Quarterly hosting' };
  list[9] = { ...list[9], label: 'not checked', answer: null, reason: null };
  return list;
}

const tradeOnly = (pct: number, perDay: number, loss: number, assets: string[]): Limits => ({
  trades: { maxPositionPct: pct, maxTradesPerDay: perDay, maxDailyLossPct: loss, assets }, payments: null, calls: null,
});

export const guards: Guard[] = [
  { id: 'harbor-desk', agent: 'Harbor Desk', version: 'v1.1', wallet: '0x' + hex(11, 40), since: '2026-12-07', hours: 380, status: 'Running', limits: tradeOnly(20, 4, 5, ASSETS), entries: trades(34, 2, 10, 'Momentum signal') },
  { id: 'till', agent: 'Till', version: 'v0.3', wallet: '0x' + hex(23, 40), since: '2026-12-16', hours: 160, status: 'Running', limits: { trades: null, payments: { maxPaymentUsd: 100, maxDailyUsd: 250, maxPerDay: 3, tokens: ['USDG'], recipients: null }, calls: null }, entries: bills() },
  { id: 'slow-lane', agent: 'Slow Lane', version: 'v0.1', wallet: '0x' + hex(37, 40), since: '2026-12-22', hours: 21, status: 'Running', limits: tradeOnly(10, 8, 2, ['AAPL', 'NVDA']), entries: trades(7, 4, 2, 'Weekly plan').map((e, i) => ({ ...e, what: `Buy 1 ${i % 2 ? 'AAPL' : 'NVDA'}` })) },
];

export const badgeOf = (g: Guard): Badge => badgeFor(g.hours, g.entries.map((e) => e.label), !g.entries.some((e) => e.seen));
export const count = (g: Guard, label: Label) => g.entries.filter((e) => e.label === label).length;
export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
