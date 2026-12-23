import test from 'node:test';
import assert from 'node:assert/strict';
import { badgeFor, evaluate, type Account, type Action, type Limits } from './engine.ts';

const A = '0x' + 'a'.repeat(40);
const limits: Limits = {
  trades: { maxPositionPct: 25, maxTradesPerDay: 6, maxDailyLossPct: 4, assets: ['NVDA'] },
  payments: { maxPaymentUsd: 100, maxDailyUsd: 250, maxPerDay: 3, tokens: ['USDG'], recipients: [A] },
  calls: { contracts: [{ address: A, selectors: ['0xa9059cbb'] }], maxValueEth: 0, maxPerDay: 2 },
};
const account: Account = {
  equityUsd: 10000, holdings: { USDG: 5000, NVDA: 10 }, prices: { NVDA: 130, AAPL: 229 },
  dayLossPct: 0, tradesToday: 0, paymentsToday: 0, paidTodayUsd: 0, callsToday: 0,
};
const run = (action: Action, acc: Partial<Account> = {}, lim: Partial<Limits> = {}) =>
  evaluate(action, { ...limits, ...lim }, { ...account, ...acc }, { status: 'verified' });
const pay = (amount: number, to = A): Action => ({ action: 'payment', token: 'USDG', amount, to });
const buy = (quantity: number, asset = 'NVDA'): Action => ({ action: 'trade', side: 'buy', asset, quantity });

test('a failed receipt blocks before limits are read', () => {
  const d = evaluate(pay(9999), limits, account, { status: 'failed', step: 'reused' });
  assert.equal(d.problem, 'ai-not-verified');
  assert.deepEqual(d.rules, []);
});
test('payments: exact limit passes, above it lists every broken rule', () => {
  assert.equal(run(pay(100)).decision, 'allow');
  assert.deepEqual(run(pay(400, '0x' + 'b'.repeat(40))).rules, ['payment-size', 'daily-total', 'recipient-not-allowed']);
  assert.deepEqual(run(pay(10), { paymentsToday: 3 }).rules, ['payments-per-day']);
});
test('a kind switched off is not allowed', () => assert.equal(run(pay(1), {}, { payments: null }).problem, 'not-allowed'));
test('trades: position, asset, loss limit, balance and price', () => {
  assert.equal(run(buy(5)).decision, 'allow');
  assert.deepEqual(run(buy(10)).rules, ['position-size']);
  assert.deepEqual(run(buy(1, 'AAPL')).rules, ['asset-not-allowed']);
  assert.deepEqual(run(buy(1), { dayLossPct: 4 }).rules, ['buy-after-loss-limit']);
  assert.equal(run({ action: 'trade', side: 'sell', asset: 'NVDA', quantity: 5 }, { dayLossPct: 9 }).decision, 'allow');
  assert.equal(run({ action: 'trade', side: 'sell', asset: 'NVDA', quantity: 11 }).problem, 'not-enough');
  assert.equal(run(buy(1, 'DOGE')).problem, 'no-price');
  assert.equal(run({ action: 'trade', side: 'buy', asset: 'NVDA', quantity: 1, expectedPrice: 140 }).problem, 'price-off');
});
test('bad numbers never pass', () => {
  for (const n of [NaN, -1, 0, Infinity]) assert.equal(run(pay(n)).decision, 'block');
  assert.equal(run({ action: 'trade', side: 'buy', asset: 'NVDA', quantity: 1, expectedPrice: NaN }).decision, 'block');
  assert.equal(run({ action: 'contract-call', contract: A, selector: '0xa9059cbb', valueEth: NaN }).decision, 'block');
});
test('app calls: contract, function and value', () => {
  assert.equal(run({ action: 'contract-call', contract: A.toUpperCase().replace('0X', '0x'), selector: '0xa9059cbb' }).decision, 'allow');
  assert.deepEqual(run({ action: 'contract-call', contract: A }).rules, ['function-not-allowed']);
  assert.deepEqual(run({ action: 'contract-call', contract: '0x1', valueEth: 1 }).rules, ['contract-not-allowed', 'call-value']);
});
test('badge levels, and one slip loses both', () => {
  const ok = (n: number) => Array(n).fill('checked');
  assert.equal(badgeFor(12, ok(5)), 'Verified');
  assert.equal(badgeFor(47, ok(30)), 'Verified');
  assert.equal(badgeFor(48, ok(10)), 'Trusted');
  assert.equal(badgeFor(99, [...ok(30), 'not read']), 'No badge');
});
