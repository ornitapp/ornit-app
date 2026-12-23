// The limits engine: pure functions, used by the demo on the home page and the /check API.
// AI receipts are verified in lib/server/receipt.ts; the result comes in through `receipt`.

export type TradeLimits = { maxPositionPct: number; maxTradesPerDay: number; maxDailyLossPct: number; assets: string[] };
export type PaymentLimits = { maxPaymentUsd: number; maxDailyUsd: number; maxPerDay: number; tokens: string[]; recipients: string[] | null };
export type CallLimits = { contracts: { address: string; selectors: string[] | null }[]; maxValueEth: number; maxPerDay: number };
/** When the owner must approve first: trades and payments above this value, or every app call. */
export type Approval = { aboveUsd: number | null; calls: boolean };
export type Limits = { trades: TradeLimits | null; payments: PaymentLimits | null; calls: CallLimits | null; approval?: Approval | null };

export type Action =
  | { action: 'trade'; side: 'buy' | 'sell'; asset: string; quantity: number; expectedPrice?: number }
  | { action: 'payment'; token: string; amount: number; to: string }
  | { action: 'contract-call'; contract: string; selector?: string; valueEth?: number };

export type ReceiptStep = 'attestation' | 'signature' | 'reply' | 'stale' | 'reused' | 'no-decision' | 'mismatch';
export type Receipt = { status: 'verified' } | { status: 'failed'; step: ReceiptStep };

/** The wallet's state as read from the chain, not as reported by the agent. */
export type Account = {
  equityUsd: number;
  holdings: Record<string, number>; // token amounts
  prices: Record<string, number>; // current prices, USD
  dayLossPct: number;
  tradesToday: number;
  paymentsToday: number;
  paidTodayUsd: number;
  callsToday: number;
};

export type Problem = 'ai-not-verified' | 'not-allowed' | 'no-price' | 'price-off' | 'not-enough' | 'invalid-order' | 'not-approved' | 'expired';
export type Decision = { decision: 'allow' | 'block' | 'wait'; rules: string[]; problem: Problem | null; message: string };

const PRICE_TOLERANCE = 0.02;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const positive = (n: number) => Number.isFinite(n) && n > 0;
const stop = (problem: Problem, message: string): Decision => ({ decision: 'block', rules: [], problem, message });

export function evaluate(action: Action, limits: Limits, account: Account, receipt: Receipt): Decision {
  // The receipt always comes first. If it fails, limits are not checked.
  if (receipt.status === 'failed') return stop('ai-not-verified', `The AI receipt failed at: ${receipt.step}.`);

  const rules: string[] = [];
  let usd = 0;

  if (action.action === 'trade') {
    const l = limits.trades;
    if (!l) return stop('not-allowed', 'Trades are switched off for this guard.');
    if (!positive(action.quantity)) return stop('invalid-order', 'Quantity must be above zero.');
    const price = account.prices[action.asset];
    if (!price) return stop('no-price', `No recent price for ${action.asset}.`);
    if (action.expectedPrice !== undefined && !(Math.abs(action.expectedPrice - price) / price <= PRICE_TOLERANCE))
      return stop('price-off', 'Expected price is more than 2% from the current price.');
    const held = account.holdings[action.asset] ?? 0;
    const cost = usd = action.quantity * price;
    if (action.side === 'sell' && action.quantity > held) return stop('not-enough', `The wallet holds ${held} ${action.asset}.`);
    if (action.side === 'buy' && cost > (account.holdings.USDG ?? 0)) return stop('not-enough', 'Not enough USDG in the wallet.');

    if (account.tradesToday + 1 > l.maxTradesPerDay) rules.push('trades-per-day');
    // Selling stays allowed so the agent can reduce risk.
    if (action.side === 'buy') {
      if (!l.assets.includes(action.asset)) rules.push('asset-not-allowed');
      if (((held * price + cost) / account.equityUsd) * 100 > l.maxPositionPct) rules.push('position-size');
      if (account.dayLossPct >= l.maxDailyLossPct) rules.push('buy-after-loss-limit');
    }
  } else if (action.action === 'payment') {
    const l = limits.payments;
    if (!l) return stop('not-allowed', 'Payments are switched off for this guard.');
    if (!positive(action.amount)) return stop('invalid-order', 'Amount must be above zero.');
    const price = action.token === 'USDG' ? 1 : account.prices[action.token];
    if (!price) return stop('no-price', `No recent price for ${action.token}.`);
    if (action.amount > (account.holdings[action.token] ?? 0)) return stop('not-enough', `Not enough ${action.token} in the wallet.`);

    usd = action.amount * price;
    if (usd > l.maxPaymentUsd) rules.push('payment-size');
    if (account.paidTodayUsd + usd > l.maxDailyUsd) rules.push('daily-total');
    if (account.paymentsToday + 1 > l.maxPerDay) rules.push('payments-per-day');
    if (!l.tokens.includes(action.token)) rules.push('token-not-allowed');
    if (l.recipients && !l.recipients.some((r) => same(r, action.to))) rules.push('recipient-not-allowed');
  } else {
    const l = limits.calls;
    if (!l) return stop('not-allowed', 'App calls are switched off for this guard.');
    const value = action.valueEth ?? 0;
    if (!(Number.isFinite(value) && value >= 0)) return stop('invalid-order', 'ETH value must be zero or more.');
    const contract = l.contracts.find((c) => same(c.address, action.contract));
    if (!contract) rules.push('contract-not-allowed');
    else if (contract.selectors && !contract.selectors.some((s) => same(s, action.selector ?? ''))) rules.push('function-not-allowed');
    if (value > l.maxValueEth) rules.push('call-value');
    if (account.callsToday + 1 > l.maxPerDay) rules.push('calls-per-day');
  }

  if (rules.length) return { decision: 'block', rules, problem: null, message: `Breaks ${rules.length === 1 ? 'one limit' : `${rules.length} limits`}.` };
  // Only actions inside every limit are put to the owner.
  const ask = limits.approval;
  if (ask && (action.action === 'contract-call' ? ask.calls : ask.aboveUsd !== null && usd > ask.aboveUsd))
    return { decision: 'wait', rules, problem: null, message: 'The owner must approve this first.' };
  return { decision: 'allow', rules, problem: null, message: 'Within every limit.' };
}

export type Label = 'checked' | 'after a block' | 'not approved' | 'not checked' | 'not read';
export type Badge = 'Trusted' | 'Verified' | 'No badge';

/** One action that is not clean costs the guard its badge. Trusted only when every AI answer has a signed receipt. */
export function badgeFor(hours: number, labels: Label[], signed = true): Badge {
  if (labels.some((l) => l !== 'checked')) return 'No badge';
  if (signed && hours >= 48 && labels.length >= 10) return 'Trusted';
  if (hours >= 12 && labels.length >= 5) return 'Verified';
  return 'No badge';
}
