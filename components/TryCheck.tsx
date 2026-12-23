'use client';
import { useState } from 'react';
import { Decode } from './Motion';
import { Pix } from './ui';
import { evaluate, type Account, type Limits, type Receipt } from '@/lib/engine';

const TO = '0x' + '4c'.repeat(20);
const LIMITS: Limits = { trades: null, calls: null, payments: { maxPaymentUsd: 100, maxDailyUsd: 250, maxPerDay: 3, tokens: ['USDG'], recipients: null } };
const ACCOUNT: Account = { equityUsd: 900, holdings: { USDG: 900 }, prices: {}, dayLossPct: 0, tradesToday: 0, paymentsToday: 1, paidTodayUsd: 50, callsToday: 0 };
const RECEIPTS: [string, Receipt][] = [
  ['Fresh', { status: 'verified' }],
  ['Used before', { status: 'failed', step: 'reused' }],
  ['Other amount', { status: 'failed', step: 'mismatch' }],
];
const STEP_TEXT: Record<string, string> = { reused: 'Already used for another check', mismatch: 'The AI decided a different amount' };

export function TryCheck() {
  const [amount, setAmount] = useState(45);
  const [pick, setPick] = useState(0);
  const receipt = RECEIPTS[pick][1];
  const result = evaluate({ action: 'payment', token: 'USDG', amount, to: TO }, LIMITS, ACCOUNT, receipt);
  const ok = receipt.status === 'verified';
  const lines: [string, string, boolean | null][] = [
    ['AI receipt', ok ? 'Signed, recent, matches' : STEP_TEXT[receipt.step], ok],
    ['This payment', `$${amount} of $100`, ok ? !result.rules.includes('payment-size') : null],
    ['Today, with this one', `$${50 + amount} of $250`, ok ? !result.rules.includes('daily-total') : null],
    ['Payments today', '2 of 3', ok ? !result.rules.includes('payments-per-day') : null],
  ];
  return (
    <div className="try">
      <div className="try-in">
        <label htmlFor="amount">Agent wants to pay</label>
        <output htmlFor="amount">${amount}</output>
        <input id="amount" type="range" min={5} max={400} step={5} value={amount} onChange={(e) => setAmount(+e.target.value)} style={{ '--fill': `${((amount - 5) / 395) * 100}%` } as React.CSSProperties} />
        <fieldset>
          <legend>AI receipt</legend>
          <div className="seg">
            {RECEIPTS.map(([label], i) => (
              <label key={label}><input type="radio" name="receipt" checked={pick === i} onChange={() => setPick(i)} /><span>{label}</span></label>
            ))}
          </div>
        </fieldset>
      </div>
      <div className={`try-out ${result.decision}`} aria-live="polite">
        <p className="verdict"><Decode ms={320}>{result.decision}</Decode></p>
        <ul>
          {lines.map(([name, value, pass], i) => (
            <li key={`${name}${pass}`} style={{ animationDelay: `${i * 70}ms` }} data-pass={pass ?? 'skip'}><Pix name={pass ? 'check' : 'cross'} size={15} /><span>{name}</span><b>{pass === null ? 'Not checked' : value}</b></li>
          ))}
        </ul>
        <code>{JSON.stringify({ decision: result.decision, rules: result.rules, problem: result.problem })}</code>
      </div>
    </div>
  );
}
