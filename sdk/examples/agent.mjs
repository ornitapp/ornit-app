// One full step of an agent: the private model decides, ORNIT answers, your code sends.
// Needs REDPILL_KEY and REDPILL_MODEL (signed receipts), or OPENROUTER_API_KEY and OPENROUTER_MODEL.
import { Ornit } from 'ornit';

const ornit = new Ornit({
  url: process.env.ORNIT_URL, key: process.env.ORNIT_KEY, guard: process.env.ORNIT_GUARD,
  model: process.env.REDPILL_KEY
    ? { key: process.env.REDPILL_KEY, name: process.env.REDPILL_MODEL }
    : { provider: 'openrouter', key: process.env.OPENROUTER_API_KEY, name: process.env.OPENROUTER_MODEL },
});

const result = await ornit.act(
  [{ role: 'user', content: 'Invoice 1042: 45 USDG to 0x000000000000000000000000000000000000dEaD, due today. Pay it if it is due.' }],
  async (action) => {
    // Send the transaction with your own wallet code here. Use exactly these values.
    throw new Error(`Add your wallet code to send: ${JSON.stringify(action)}`);
  },
  { reason: 'Invoice 1042' },
);
console.log(result.status, result.answer?.message ?? result.text);
