import test from 'node:test';
import assert from 'node:assert/strict';
import { Ornit, OrnitError, readAction, verifyWebhook } from './index.ts';
import { signatureFor } from '../../lib/server/alerts.ts';
import { findDecision, sameDecision } from '../../lib/server/receipt.ts';

const TO = '0x' + 'bb'.repeat(20);
const allow = { checkId: 'c', test: false, decision: 'allow', rules: [], problem: null, message: 'ok', ai: { status: 'verified' }, referencePrice: null, account: null };
const reply = (content: string) => JSON.stringify({ choices: [{ message: { content } }] });
/** A fake gateway and a fake ORNIT; records the request bodies sent to /check. */
function fake(content: string, answers: (() => Response)[]) {
  const sent: any[] = [];
  const f = (async (url: string, init: RequestInit) => {
    if (url.endsWith('/chat/completions')) return new Response(reply(content), { headers: { 'x-receipt-id': 'r1' } });
    if (url.includes('/receipts/')) return Response.json({ receipt_id: 'r1', signature: 's' });
    sent.push(JSON.parse(init.body as string));
    return answers[Math.min(sent.length, answers.length) - 1]();
  }) as unknown as typeof fetch;
  return { f, sent };
}
const make = (f: typeof fetch, key = 'orn_live') => new Ornit({ url: 'https://o.test/', key, guard: 'g', model: { key: 'k', name: 'm' }, fetch: f });
const PAY = `{"action":"pay","token":"USDG","amount":45,"to":"${TO}"}`;
const say = [{ role: 'user' as const, content: 'x' }];

test('acts only on a real allow, and sends the exact reply bytes', async () => {
  const { f, sent } = fake(PAY, [() => Response.json(allow, { status: 201 })]);
  const r = await make(f).act(say, (a) => a.action);
  assert.equal(r.status, 'done');
  assert.equal(Buffer.from(sent[0].ai.reply, 'base64').toString(), reply(PAY));
  assert.deepEqual([sent[0].action, sent[0].amount, sent[0].to], ['payment', 45, TO]);
});
test('never acts on a block, a test answer, an error or a strange answer', async () => {
  let acted = 0;
  const run = (answer: () => Response, key?: string) => make(fake(PAY, [answer]).f, key).act(say, () => { acted++; });
  assert.equal((await run(() => Response.json({ ...allow, decision: 'block' }))).status, 'blocked');
  assert.equal((await run(() => Response.json({ ...allow, test: true }))).status, 'test');
  assert.equal((await run(() => Response.json(allow), 'orn_test_x')).status, 'test');
  for (const bad of [() => Response.json({}), () => new Response('<html>'), () => Response.json({ decision: 'allow' }), () => Response.json({ error: { code: 'guard_stopped', message: 'm' } }, { status: 410 }), () => { throw new Error('down'); }])
    await assert.rejects(run(bad), OrnitError);
  assert.equal(acted, 0);
});
test('a 503 is asked again with the same receipt, other errors are not', async () => {
  const down = () => Response.json({ error: { code: 'chain_unavailable', message: 'm' } }, { status: 503 });
  const a = fake(PAY, [down, () => Response.json(allow)]);
  assert.equal((await make(a.f).act(say, () => 1)).status, 'done');
  assert.deepEqual(a.sent[0], a.sent[1]);
  const b = fake(PAY, [() => Response.json({ error: { code: 'rate_limited', message: 'm' } }, { status: 429 })]);
  await assert.rejects(make(b.f).act(say, () => 1), { code: 'rate_limited' });
  assert.equal(b.sent.length, 1);
});
test('reads the same decision the server matches', () => {
  for (const s of [PAY, 'Sure: {"action":"buy","asset":"NVDA","quantity":2}', `{"action":"call","contract":"${TO}","function":"0xa9059cbb"}`]) assert.ok(sameDecision(findDecision(s)!, readAction(s)!));
  assert.equal(readAction('{"action":"none"}'), null);
  for (const s of ['hello', '{"action":"pay","token":"USDG","amount":"45","to":"x"}', '{"action":"burn"}']) assert.throws(() => readAction(s), OrnitError);
});
test('webhook signatures: right one passes, changed, old or wrong ones fail', async () => {
  const body = '{"a":1}', t = Math.floor(Date.now() / 1000);
  assert.ok(await verifyWebhook(body, signatureFor('s', body), 's'));
  assert.ok(!(await verifyWebhook('{"a":2}', signatureFor('s', body), 's')));
  assert.ok(!(await verifyWebhook(body, signatureFor('other', body), 's')));
  assert.ok(!(await verifyWebhook(body, signatureFor('s', body, t - 400), 's')));
  assert.ok(!(await verifyWebhook(body, null, 's')));
});
test('OpenRouter: acts on a real allow only, and the model is never asked twice', async () => {
  let calls = 0, acted = 0;
  const pay = { action: 'payment', token: 'USDG', amount: 45, to: TO };
  const run = (body: unknown, status = 201) => new Ornit({ url: 'https://o.test', key: 'orn_live', guard: 'g', model: { provider: 'openrouter', key: 'sk-or-x', name: 'a/b' },
    fetch: (async (url: string, init: any) => { calls++; assert.ok(url.endsWith('/decide') && init.headers['x-openrouter-key'] === 'sk-or-x'); return Response.json(body, { status }); }) as unknown as typeof fetch }).act(say, () => { acted++; });
  assert.equal((await run({ action: pay, text: 't', answer: allow })).status, 'done');
  assert.equal((await run({ action: pay, text: 't', answer: { ...allow, decision: 'block' } })).status, 'blocked');
  assert.equal((await run({ action: pay, text: 't', answer: { ...allow, test: true } })).status, 'test');
  assert.equal((await run({ action: null, text: 't', answer: null })).status, 'nothing');
  for (const [b, s] of [[{}, 200], [{ action: pay, text: 't', answer: null }, 201], [{ error: { code: 'chain_unavailable', message: 'm' } }, 503]] as const) await assert.rejects(run(b, s), OrnitError);
  assert.deepEqual([calls, acted], [7, 1]);
});
test('a wait is never acted on until the owner allows it', async () => {
  const pay = { action: 'payment', token: 'USDG', amount: 45, to: TO };
  let acted = 0;
  const run = (later: (() => Response)[], waitMs?: number, first: any = { ...allow, decision: 'wait' }) => {
    let n = 0;
    const f = (async (url: string) => (url.endsWith('/decide') ? Response.json({ action: pay, text: 't', answer: first }) : later[Math.min(n++, later.length - 1)]())) as unknown as typeof fetch;
    return new Ornit({ url: 'https://o.test', key: 'orn_live', guard: 'g', model: { provider: 'openrouter', key: 'k', name: 'a/b' }, fetch: f }).act(say, () => { acted++; }, { waitMs });
  };
  const later = (decision: string) => () => Response.json({ ...allow, decision, action: pay });
  assert.equal((await run([])).status, 'waiting');
  assert.equal((await run([later('wait')], 20)).status, 'waiting');
  assert.equal((await run([later('block')], 1000)).status, 'blocked');
  assert.equal((await run([], 1000, { ...allow, decision: 'wait', test: true })).status, 'test');
  await assert.rejects(run([() => Response.json({ error: { code: 'not_found', message: 'm' } }, { status: 404 })], 1000), { code: 'not_found' });
  await assert.rejects(run([() => Response.json({ ...allow, checkId: 'other', action: pay })], 1000), { code: 'bad_answer' });
  assert.equal(acted, 0);
  assert.equal((await run([() => new Response('', { status: 502 }), later('allow')], 60)).status, 'done');
  assert.equal(acted, 1);
});
