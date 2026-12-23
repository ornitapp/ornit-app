// Tries the limits with a test key. Needs no AI key and sends nothing.
// ORNIT_URL=http://localhost:3000 ORNIT_KEY=orn_test_... ORNIT_GUARD=... node test-key.mjs
import { Ornit } from 'ornit';

const ornit = new Ornit({ url: process.env.ORNIT_URL, key: process.env.ORNIT_KEY, guard: process.env.ORNIT_GUARD });
if (!ornit.test) throw new Error('Use a test key here.');

for (const amount of [5, 5_000]) {
  const a = await ornit.check({ action: 'payment', token: 'USDG', amount, to: '0x000000000000000000000000000000000000dEaD' }, { reason: 'Trying the limits' });
  console.log(`$${amount}: ${a.decision}`, a.rules.join(', ') || a.message);
}
