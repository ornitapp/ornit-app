import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { hashBody, jcsBytes } from '@phala/aci-verifier';
import type { Action } from '../engine.ts';
import { findDecision, verifyAi, type Attested } from './receipt.ts';

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const raw = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('hex');
const DIGEST = 'sha256:' + 'ab'.repeat(32);
const known: Attested = { release: 'test', keyset: { not_after: 4e9, receipt_signing_keys: [{ key_id: 'k', algo: 'ed25519', public_key: raw }], e2ee_public_keys: [] } };
const resolve = async (d: string) => (d === DIGEST ? known : null);
const NOW = Date.UTC(2026, 11, 23);
const TO = '0x' + '4c'.repeat(20);
const pay = { action: 'payment', token: 'USDG', amount: 45, to: TO } satisfies Action;

async function make(content: string, change: Record<string, unknown> = {}, upstream = 'verified') {
  const body = JSON.stringify({ choices: [{ message: { content } }] });
  const doc = {
    api_version: 'aci/1', receipt_id: 'rcpt-1', key_id: 'k', workload_keyset_digest: DIGEST, endpoint: '/v1/chat/completions', method: 'POST', served_at: NOW / 1000 - 30,
    event_log: [{ type: 'upstream.verified', result: upstream, model_id: 'm' }, { type: 'response.returned', body_hash: await hashBody(body) }], ...change,
  };
  const signature = sign(null, jcsBytes(doc), privateKey).toString('hex');
  return { provider: 'phala' as const, receipt: { ...doc, signature }, reply: Buffer.from(body).toString('base64') };
}
const good = `Sure. {"action":"pay","token":"USDG","amount":45,"to":"${TO.toUpperCase().replace('0X', '0x')}"}`;
const run = async (ai: Awaited<ReturnType<typeof make>>, a: Action = pay) => { const r = await verifyAi(ai, a, resolve, NOW); return r.status === 'verified' ? 'verified' : r.step; };

test('a genuine receipt passes', async () => {
  const r = await verifyAi(await make(good), pay, resolve, NOW);
  assert.equal(r.status, 'verified');
  assert.equal(r.status === 'verified' && r.model, 'm');
});
test('each defect stops at its own step', async () => {
  assert.equal(await run(await make(good, { workload_keyset_digest: 'sha256:00' })), 'attestation');
  assert.equal(await run(await make(good, {}, 'failed')), 'attestation');
  const forged = await make(good); forged.receipt.served_at = NOW / 1000;
  assert.equal(await run(forged), 'signature');
  assert.equal(await run(await make(good, { served_at: NOW / 1000 - 601 })), 'stale');
  assert.equal(await run(await make(good, { served_at: NOW / 1000 + 120 })), 'stale');
  assert.equal(await run(await make(good, { served_at: 'soon' })), 'signature');
  assert.equal(await run({ ...(await make(good)), reply: (await make(good + ' ')).reply }), 'reply');
  assert.equal(await run(await make('I would rather not.')), 'no-decision');
});
test('the action must be the one the AI decided', async () => {
  const ai = await make(good);
  assert.equal(await run(ai, { ...pay, amount: 45.4 }), 'verified');
  assert.equal(await run(ai, { ...pay, amount: 46 }), 'mismatch');
  assert.equal(await run(ai, { ...pay, to: '0x' + '4d'.repeat(20) }), 'mismatch');
  assert.equal(await run(ai, { action: 'trade', side: 'buy', asset: 'NVDA', quantity: 45 }), 'mismatch');
  const call = await make('{"action":"call","contract":"0x1","value":0}');
  assert.equal(await run(call, { action: 'contract-call', contract: '0x1' }), 'verified');
  assert.equal(await run(call, { action: 'contract-call', contract: '0x1', selector: '0xa9059cbb' }), 'mismatch');
});
test('finds the first object with an action', () => {
  assert.equal(findDecision('{"note":{"x":1}} then {"action":"buy","meta":{"a":1}}')?.action, 'buy');
  assert.equal(findDecision('{broken {"action":"sell"}')?.action, 'sell');
  assert.equal(findDecision('{'.repeat(5000)), null);
});
