import type { Metadata } from 'next';
import { Footer, Nav } from '@/components/ui';
import { brand } from '@/lib/brand';

export const metadata: Metadata = { title: 'Docs', description: 'API for checking an agent action before it happens.' };

const REQUEST = `curl -X POST https://<host>/api/v1/guards/<guard id>/check \\
  -H "Authorization: Bearer ${brand.keyPrefix}..." \\
  -H "Content-Type: application/json" \\
  -d '{
    "action": "payment",
    "token": "USDG",
    "amount": 45,
    "to": "0x...",
    "reason": "Invoice 1042",
    "ai": { "provider": "phala", "receipt": {}, "reply": "<base64>" }
  }'`;
const RESPONSE = `{
  "checkId": "...",
  "test": false,
  "decision": "block",
  "expiresAt": null,
  "rules": ["payment-size", "daily-total"],
  "problem": null,
  "message": "Breaks 2 limits.",
  "ai": { "status": "verified", "provider": "phala", "model": "...", "release": "...", "receiptId": "..." },
  "referencePrice": null,
  "account": { "equityUsd": 900, "holdings": { "USDG": 900 }, "paymentsToday": 1, "paidTodayUsd": 50 }
}`;
const DECISIONS = `{"action":"buy","asset":"NVDA","quantity":2}
{"action":"pay","token":"USDG","amount":45,"to":"0x..."}
{"action":"call","contract":"0x...","function":"0xa9059cbb","value":0}`;
const INSTALL = `curl -O https://<host>/sdk/ornit-0.1.0.tgz
npm install ./ornit-0.1.0.tgz`;
const TRY = `import { Ornit } from 'ornit';

const ornit = new Ornit({
  url: 'https://<host>',
  key: '${brand.keyPrefix}test_...',
  guard: '<guard id>',
});
const answer = await ornit.check({
  action: 'payment', token: 'USDG', amount: 45, to: '0x...',
});
console.log(answer.decision, answer.rules);`;
const LIVE = `const ornit = new Ornit({
  url: 'https://<host>', key: '${brand.keyPrefix}...', guard: '<guard id>',
  model: { key: process.env.REDPILL_KEY, name: '<private model>' },
});
const result = await ornit.act(
  [{ role: 'user', content: 'Invoice 1042: 45 USDG to 0x..., due today.' }],
  (action) => sendWithYourWallet(action),
  { reason: 'Invoice 1042' },
);`;
const OPENROUTER = `model: {
  provider: 'openrouter',
  key: process.env.OPENROUTER_API_KEY,
  name: '<model id>',
}`;
const WAIT = `const result = await ornit.act(messages, send, { waitMs: 60 * 60_000 });

// Or later, from any process with the agent key:
const answer = await ornit.status(checkId);
if (answer.decision === 'allow') await send(answer.action);`;
const EVENT = `{
  "id": "...",
  "event": "check.blocked",
  "at": "2026-12-23T09:00:00.000Z",
  "text": "Till v0.1: Pay 400 USDG was blocked. Limits: payment-size.",
  "guard": { "id": "...", "agent": "Till", "version": "v0.1", "wallet": "0x..." },
  "check": { "id": "...", "action": {}, "rules": ["payment-size"], "problem": null, "message": "Breaks one limit." }
}`;
const VERIFY = `import { verifyWebhook } from 'ornit';

const body = await request.text();
const signature = request.headers.get('x-ornit-signature');
if (!(await verifyWebhook(body, signature, process.env.ORNIT_WEBHOOK_SECRET)))
  return new Response(null, { status: 401 });`;
const STEPS = [
  ['attestation', 'The gateway or its release is not one we reviewed.'],
  ['signature', 'The receipt was changed or signed by another key.'],
  ['stale', 'The reply is more than 10 minutes old.'],
  ['reply', 'The reply is not the one the receipt was signed for.'],
  ['no-decision', 'The reply holds no JSON object with an action.'],
  ['mismatch', 'The AI decided something else. Amounts may differ by 1%.'],
  ['reused', 'The receipt was already used for a check.'],
] as const;
const ERRORS = [
  ['400, 413, 422', 'The request can’t be read. Nothing was saved.'],
  ['401, 404', 'The key is wrong, or the guard is not this agent’s.'],
  ['410', 'The owner stopped this guard.'],
  ['429', 'Over 120 checks a minute per key, 2,000 a day per guard, or 10 waiting for the owner.'],
  ['503', 'The AI provider or the chain can’t be read. Send the same receipt again.'],
] as const;
const RULES = [
  ['Trades', 'position-size, trades-per-day, buy-after-loss-limit, asset-not-allowed'],
  ['Payments', 'payment-size, daily-total, payments-per-day, token-not-allowed, recipient-not-allowed'],
  ['App calls', 'contract-not-allowed, function-not-allowed, call-value, calls-per-day'],
] as const;
const PROBLEMS = [
  ['ai-not-verified', 'The receipt failed. Limits were not checked.'],
  ['not-allowed', 'The owner switched this kind of action off.'],
  ['no-price', 'There is no price for the asset, or trading is halted.'],
  ['price-off', 'Expected price is more than 2% from the current price.'],
  ['not-enough', 'The wallet balance is too low.'],
  ['invalid-order', 'A number in the request is not usable.'],
  ['not-approved', 'The owner declined, or nobody answered in an hour.'],
  ['expired', 'This allow was used, or its 15 minutes passed. Ask again.'],
] as const;

export default function Docs() {
  return (
    <>
      <Nav />
      <main id="main" className="wrap docs">
        <h1>Check an action</h1>
        <p className="lede">Send one request before each action. Act only when the decision is <code>allow</code>. An error or a timeout means don’t act.</p>
        <h2>Try it with a test key</h2>
        <p>The JavaScript package needs Node 20 or newer. It is not on npm yet, so download it from this site first:</p>
        <pre tabIndex={0}>{INSTALL}</pre>
        <p>Create a test key under Agents. It checks your real limits without an AI receipt.</p>
        <pre tabIndex={0}>{TRY}</pre>
        <p>A test key answers as if the wallet held $10,000 in USDG and 10 units of any asset being sold, with nothing done today. It never reads the wallet or counts towards a badge, and the answer says <code>&quot;test&quot;: true</code>. Never act on a test answer.</p>
        <h2>Go live</h2>
        <pre tabIndex={0}>{LIVE}</pre>
        <p><code>act()</code> asks the private model, collects its receipt, asks {brand.name}, and calls your function only on a real allow. Any failure throws. The receipt and request steps further down are what it does for you.</p>
        <h2>Approve actions yourself</h2>
        <p>Under Set limits, switch on Your approval and choose an amount. An action above it that is inside the limits gets <code>wait</code> instead of <code>allow</code>, and shows up on your Guards page. You have an hour, and no answer counts as no.</p>
        <pre tabIndex={0}>{WAIT}</pre>
        <p>Without the package, read <code>/api/v1/guards/&lt;guard id&gt;/checks/&lt;checkId&gt;</code> with the agent key every few seconds. Limits are checked again when you approve, so the answer can still be <code>block</code>. After an approval the agent has 15 minutes to act. A transaction sent before that is marked as not approved.</p>
        <p>A waiting request holds no share of the limits. A test key can answer <code>wait</code> too, but nobody is asked.</p>
        <h2>Use OpenRouter</h2>
        <pre tabIndex={0}>{OPENROUTER}</pre>
        <p>OpenRouter gives no signed receipt, so {brand.name} calls the model itself and marks the answer <code>seen</code>. Your messages and OpenRouter key pass through {brand.name} with each request and are not stored. A guard with such answers can reach Verified, not Trusted.</p>
        <p>Without the package, send <code>model</code>, <code>messages</code> and <code>reason</code> to <code>/api/v1/guards/&lt;guard id&gt;/decide</code>, with your OpenRouter key in <code>X-OpenRouter-Key</code>. The reply holds <code>action</code>, <code>text</code> and <code>answer</code>. When the model chose to do nothing, <code>action</code> is null.</p>
        <h2>Get the receipt</h2>
        <p>Call a private model through Phala’s gateway at <code>api.redpill.ai</code>, without streaming, and ask it to answer with one JSON line:</p>
        <pre tabIndex={0}>{DECISIONS}</pre>
        <p>Keep the response body as raw bytes. Then fetch <code>/v1/aci/receipts/&lt;x-receipt-id&gt;</code> from the same gateway and send both.</p>
        <h2>Request</h2><pre tabIndex={0}>{REQUEST}</pre>
        <h2>Answer</h2><pre tabIndex={0}>{RESPONSE}</pre>
        <p>The answer uses HTTP 201 for every decision, so read <code>decision</code>. An allowed check covers one action for 15 minutes and holds its share of the limits until then.</p>
        <h2>Rules</h2><dl className="facts">{RULES.map(([k, v]) => <div key={k}><dt>{k}</dt><dd className="mono">{v}</dd></div>)}</dl>
        <h2>Problems</h2><dl className="facts">{PROBLEMS.map(([k, v]) => <div key={k}><dt className="mono">{k}</dt><dd>{v}</dd></div>)}</dl>
        <h2>Receipt steps</h2><dl className="facts">{STEPS.map(([k, v]) => <div key={k}><dt className="mono">{k}</dt><dd>{v}</dd></div>)}</dl>
        <h2>Errors</h2><p>An error looks like <code>{'{ "error": { "code", "message" } }'}</code> and never means yes.</p><dl className="facts">{ERRORS.map(([k, v]) => <div key={k}><dt className="mono">{k}</dt><dd>{v}</dd></div>)}</dl>
        <h2>Alerts</h2>
        <p>Set a webhook under Alerts. <code>check.blocked</code> is sent when a check is blocked, <code>approval.needed</code> when an action waits for you, and <code>action.flagged</code> when a transaction was not checked, was not approved, came after a block, or can’t be read.</p>
        <pre tabIndex={0}>{EVENT}</pre>
        <p>Answer with any 2xx status within 8 seconds. A failed alert is tried up to 5 more times over about a day. One alert can arrive twice, so use <code>id</code> to skip repeats.</p>
        <p>Check the signature on the raw body before you trust it:</p>
        <pre tabIndex={0}>{VERIFY}</pre>
      </main>
      <Footer />
    </>
  );
}
