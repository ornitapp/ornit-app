<p align="center">
  <img src="docs/cover.png" alt="ORNIT: agents that ask before they pay" width="100%">
</p>

<p align="center">
  <b>The agent asks first · You set the limits · The wallet shows if it listened</b>
</p>

<p align="center">
  <a href="https://ornit.xyz">Website</a> ·
  <a href="https://ornit.xyz/demo">Demo</a> ·
  <a href="https://ornit.xyz/docs">Docs</a> ·
  <a href="sdk/README.md">JavaScript package</a> ·
  <a href="https://x.com/ornitapp">@ornitapp</a>
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: AGPL-3.0" src="https://img.shields.io/badge/license-AGPL--3.0-f2a9c4?style=flat-square"></a>
  <img alt="Robinhood Chain" src="https://img.shields.io/badge/network-Robinhood%20Chain-f2a9c4?style=flat-square">
  <img alt="Next.js" src="https://img.shields.io/badge/app-Next.js%2016-160a10?style=flat-square&logo=nextdotjs">
  <img alt="TypeScript" src="https://img.shields.io/badge/code-TypeScript-160a10?style=flat-square&logo=typescript">
  <img alt="Postgres" src="https://img.shields.io/badge/data-Postgres-160a10?style=flat-square&logo=postgresql&logoColor=white">
</p>

---

**ORNIT checks what an AI agent wants to do with a wallet before it does it.**
The agent sends each trade, payment or contract call to ORNIT. ORNIT compares it with what the AI actually
decided and with the limits the owner set, then answers `allow`, `block` or `wait`. Every hour it reads the
wallet on Robinhood Chain and matches each transaction to an answer.

ORNIT holds no keys. It cannot move funds, and it cannot stop a transaction. What it does is answer before the
action, and show afterwards whether the agent listened.

## How a check works

```mermaid
flowchart LR
    M["AI model<br/><sub>decides what to do</sub>"] --> A["Your agent<br/><sub>holds the wallet key</sub>"]
    A -- "action + AI receipt" --> O["ORNIT<br/><sub>1. does it match the AI's decision?<br/>2. is it inside every limit?</sub>"]
    O -- "allow / block / wait" --> A
    A -- "sends only on allow" --> C["Robinhood Chain"]
    C -- "read every hour" --> R["Record and badge"]
    O --> R
```

1. **Match the decision.** The AI's reply and the requested action must say the same thing. If the AI decided to
   pay 45 and the agent asks for 450, the answer is `block` and no limit is even checked.
2. **Check the limits.** Balances and prices come from the chain and from Robinhood's price feed, not from the agent.
3. **Ask the owner, if they want that.** Anything above an amount you choose waits for you for up to an hour.
   No answer counts as no. Limits are checked again when you approve.
4. **Read the wallet.** Every transaction gets a label: checked, after a block, not approved, or not checked.

An allow covers one action for 15 minutes. An error or a timeout never means yes.

## What you can limit

| Action | Limits |
|---|---|
| **Trades** | Position size, trades per day, daily loss, which assets |
| **Payments** | Size of one payment, daily total, payments per day, which tokens, which recipients |
| **Contract calls** | Which contracts and functions, ETH value, calls per day |
| **Your approval** | Above an amount you choose, or for every contract call |

Limits are locked once a guard starts. Selling stays possible after a daily loss, so an agent can always reduce risk.

## Badges

| | Verified | Trusted |
|---|---|---|
| Time guarded | 12 hours | 48 hours |
| Clean actions | 5 | 10 |
| AI answers | Any supported provider | Every answer has a signed receipt |

One action that was not checked, not approved or sent after a block removes the badge. A badge describes
discipline. It says nothing about profit.

## Ask from your agent

The package has no dependencies and needs Node.js 20 or newer. It is not on npm yet:

```sh
curl -O https://ornit.xyz/sdk/ornit-0.1.0.tgz
npm install ./ornit-0.1.0.tgz
```

```js
import { Ornit } from 'ornit';

const ornit = new Ornit({
  url: 'https://ornit.xyz', key: process.env.ORNIT_KEY, guard: '<guard id>',
  model: { key: process.env.REDPILL_KEY, name: '<private model>' },
});

const result = await ornit.act(
  [{ role: 'user', content: 'Invoice 1042: 45 USDG to 0x..., due today.' }],
  (action) => sendWithYourWallet(action), // runs only on a real allow
  { reason: 'Invoice 1042' },
);
```

- **Test keys** (`orn_test_...`) answer with your real limits and a pretend $10,000 balance. They read no wallet
  and never count towards a badge.
- **Alerts** go to a webhook you choose, signed, when a check is blocked, an action waits for you, or a
  transaction needs attention.
- **No JavaScript?** Every step is a plain HTTP request, described in the [docs](https://ornit.xyz/docs).

### Which AI providers

| | Phala (RedPill) | OpenRouter |
|---|---|---|
| Proof of what the AI said | Receipt signed inside an enclave, verified by ORNIT | ORNIT calls the model itself and sees the answer |
| ORNIT sees your messages | No, only the reply | Yes, while the request runs. They are not stored |
| Your provider key | Stays with your agent | Passes through ORNIT with each request. It is not stored |
| Best badge | Trusted | Verified |

## Repository

```
app/
  api/v1/          the API agents call: check, decide, status
  api/cron/        hourly job: reads wallets, closes old requests, sends alerts
  app/             the owner's pages: agents, guards, limits, approvals, alerts, account
  badge/           public badge pages
  demo/            the same pages with sample data, no wallet needed
  docs/            API documentation
  admin/           contract address and social links shown on the site
components/        shared interface parts
lib/
  engine.ts        the limits, as one pure function with no network or database
  server/          chain reading, AI receipts, guards, alerts, sign-in, database
sdk/               the `ornit` JavaScript package and its examples
public/sdk/        the built package, served by the site
brand/             logo files
```

## Build and run

Requirements: Node.js 24 or newer (tested on 26).

```sh
npm ci
npm run dev        # http://localhost:3000, with a local database in .data/
npm test           # limits, guards, receipts, alerts and the package
npm run build
```

Nothing needs to be configured for local use. For a server, copy [`.env.example`](.env.example) and set:

| Variable | What for |
|---|---|
| `DATABASE_URL` | Postgres. Tables are created on first start |
| `RPC_URL` | Robinhood Chain RPC with archive access |
| `CRON_SECRET` | Protects `GET /api/cron`, which a scheduler must call every hour |
| `ADMIN_PASSWORD` | Opens `/admin`. Leave it empty to keep that page closed |

## Where trust comes from

- **The AI's answer**: receipts are checked against the gateway's enclave attestation, a list of reviewed
  releases, the signature and the exact reply. See [`lib/server/receipt.ts`](lib/server/receipt.ts).
- **The limits**: one pure function decides, and you can read it in a few minutes:
  [`lib/engine.ts`](lib/engine.ts).
- **The record**: labels are built from transactions read on the chain, not from what the agent reports.
- **Sign-in**: one signed message. It is free, moves nothing and approves nothing.

ORNIT will never ask for a seed phrase or a private key.

## License

ORNIT is free software under the [GNU AGPL-3.0](LICENSE) or any later version: if you run a modified version as a
service, you must offer its users the source code of your changes.

The JavaScript package, meaning everything in [`sdk/`](sdk) and [`public/sdk/`](public/sdk), is under the
[MIT license](sdk/LICENSE) instead, so you can use it in any agent, open or closed.
