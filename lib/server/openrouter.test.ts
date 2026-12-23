import test from 'node:test';
import assert from 'node:assert/strict';
import { askOpenRouter, openRouterKey, parseQuestion } from './openrouter.ts';

const TO = '0x' + 'bb'.repeat(20);
const q = parseQuestion({ model: 'a/b:free', messages: [{ role: 'user', content: 'x' }], reason: 'r' });
const answer = (content: unknown, extra: object = {}, status = 200) => (async () => Response.json({ id: 'gen-1', model: 'a/b', choices: [{ finish_reason: 'stop', message: { content } }], ...extra }, { status })) as unknown as typeof fetch;
const ask = (f: typeof fetch) => askOpenRouter(q, 'sk-or-v1-secretsecretsecretsecret', f);

test('reads the decision, or none', async () => {
  const d = await ask(answer(`{"action":"pay","token":"USDG","amount":45,"to":"${TO}"}`));
  assert.deepEqual(d.action, { action: 'payment', token: 'USDG', amount: 45, to: TO });
  assert.deepEqual([d.ai.status, d.ai.model, d.ai.generation], ['seen', 'a/b', 'gen-1']);
  assert.equal((await ask(answer('{"action":"none"}'))).action, null);
});
test('a reply that is not a full, usable decision is an error', async () => {
  for (const c of ['hi', null, '{"action":"pay","token":"USDG","amount":45,"to":"0x12"}', '{"action":"pay","token":"USDG","amount":"45","to":"x"}', '{"action":"burn"}']) await assert.rejects(ask(answer(c)), { status: 422 });
  await assert.rejects(ask(answer('{"action":"none"}', { choices: [{ finish_reason: 'length', message: { content: '{"action":"none"}' } }] })), { code: 'no_decision' });
});
test('OpenRouter failures never look like a decision, and never repeat the key', async () => {
  for (const [s, code] of [[401, 'openrouter_refused'], [402, 'openrouter_refused'], [404, 'openrouter_refused'], [429, 'ai_provider_unavailable'], [500, 'ai_provider_unavailable']] as const) {
    await assert.rejects(ask(answer('{"action":"none"}', {}, s)), (e: any) => e.code === code && !e.message.includes('sk-or'));
    await assert.rejects(ask(answer('{"action":"none"}', { error: { code: s } })), { code });
  }
  await assert.rejects(ask((async () => { throw new Error('sk-or-v1-secret'); }) as any), { message: 'OpenRouter did not answer.' });
});
test('refuses unusable questions and keys', () => {
  for (const b of [null, [], { model: 'a b', messages: [] }, { model: 'a/b', messages: [] }, { model: 'a/b', messages: [{ role: 'tool', content: 'x' }] }, { model: 'a/b', messages: [null] }, { model: 'a/b', messages: [{ role: 'user', content: [] }] }]) assert.throws(() => parseQuestion(b), { status: 422 });
  for (const h of [{}, { 'x-openrouter-key': 'abc' }]) assert.throws(() => openRouterKey(new Request('http://x', { headers: h as any })), { code: 'openrouter_key_required' });
});
