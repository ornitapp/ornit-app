# ornit

Ask ORNIT before an AI agent moves money. No dependencies, Node 20 or newer.

## Install

The package is not on npm yet. Download it from your ORNIT host first:

```bash
curl -O https://<host>/sdk/ornit-0.1.0.tgz
npm install ./ornit-0.1.0.tgz
```

## Try the limits with a test key

Create a test key under Agents. It needs no AI receipt, reads no wallet and never counts towards a badge.

```js
import { Ornit } from 'ornit';

const ornit = new Ornit({ url: 'https://<host>', key: 'orn_test_...', guard: '<guard id>' });
const answer = await ornit.check({ action: 'payment', token: 'USDG', amount: 45, to: '0x...' });
console.log(answer.decision, answer.rules);
```

A test key answers as if the wallet held $10,000 in USDG, 10 units of any asset being sold, and had done nothing today.

## Go live

```js
const ornit = new Ornit({
  url: 'https://<host>', key: 'orn_...', guard: '<guard id>',
  model: { key: process.env.REDPILL_KEY, name: '<private model>' },
});

const result = await ornit.act(
  [{ role: 'user', content: 'Invoice 1042: 45 USDG to 0x..., due today.' }],
  (action) => sendWithYourWallet(action),
  { reason: 'Invoice 1042' },
);
```

`act()` asks the model, collects its signed receipt, asks ORNIT, and calls your function only on a real allow. `result.status` is `done`, `blocked`, `waiting`, `test` or `nothing`.

### When you approve actions yourself

A guard can ask its owner before some actions. The answer is then `wait`, for up to an hour. Pass `waitMs` to let `act()` wait for you:

```js
await ornit.act(messages, send, { reason: 'Invoice 1042', waitMs: 60 * 60_000 });
```

Without it, `act()` returns `waiting`. Keep `result.answer.checkId` and read it later with `ornit.status(checkId)`. Act only when `decision` is `allow`, and send exactly the `action` it returns.

### With OpenRouter

```js
model: { provider: 'openrouter', key: process.env.OPENROUTER_API_KEY, name: '<model id>' }
```

OpenRouter gives no signed receipt, so ORNIT calls the model itself and records that it saw the answer. ORNIT then sees your messages, and your OpenRouter key passes through it with each request. Neither is stored. A guard with such answers can reach Verified, not Trusted.

Every failure throws an `OrnitError` with a `code`. If it throws, don't act.

## Receive alerts

```js
import { verifyWebhook } from 'ornit';

const body = await request.text();
if (!(await verifyWebhook(body, request.headers.get('x-ornit-signature'), process.env.ORNIT_WEBHOOK_SECRET))) return new Response(null, { status: 401 });
const event = JSON.parse(body); // event.event is check.blocked, approval.needed, action.flagged or test
```

An alert can arrive twice. Use `event.id` to skip repeats.

## License

GNU AGPL-3.0 or any later version.
