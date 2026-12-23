import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
process.env.LOCAL_DB = 'memory://';
process.env.WEBHOOK_ALLOW_LOCAL = '1';
delete process.env.DATABASE_URL;
const { query } = await import('./db.ts');
const { alertsOf, enqueue, flush, isPublicIp, parseTarget, post, saveAlerts, sendTest } = await import('./alerts.ts');
const { verifyWebhook } = await import('../../sdk/src/index.ts');
const { csv, csvCell, history, parseFilter } = await import('./history.ts');

const got: { body: string; sig: string }[] = [];
let code = 200;
const server = createServer((req, res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { got.push({ body: b, sig: req.headers['x-ornit-signature'] as string }); res.writeHead(code, code === 302 ? { location: 'http://localhost:1/' } : {}).end('ignored'); }); });
await new Promise<void>((r) => server.listen(0, () => r()));
after(() => { server.close(); server.closeAllConnections(); });
const URL_ = `http://localhost:${(server.address() as AddressInfo).port}/hook`;

await query("insert into accounts (id, wallet) values ('ac', 'w'), ('b', 'w2')");
await query("insert into agents (id, account_id, name) values ('ag', 'ac', 'Till')");
await query("insert into versions (id, agent_id, label) values ('ve', 'ag', 'v1')");
await query("insert into guards (id, version_id, wallet, limits, proof_message, proof_signature, started_at, read_block, read_nonce, read_at, day, day_start_usd) values ('g','ve','w','{}','','',now(),1,0,now(),now(),1)");
const g = { id: 'g', account_id: 'ac', agent: 'Till', version: 'v1', wallet: 'w' };
const due = () => query("update deliveries set next_at = now() where delivered_at is null");

test('refuses private and unusual addresses', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255', '::1', '::', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '64:ff9b::7f00:1', '2002:7f00:1::', '2001:db8::1', 'x']) assert.ok(!isPublicIp(ip), ip);
  for (const ip of ['1.1.1.1', '8.8.8.8', '172.32.0.1', '2606:4700::1111']) assert.ok(isPublicIp(ip), ip);
  for (const u of ['http://example.com', 'https://127.0.0.1/', 'https://[::1]/', 'https://2130706433/', 'https://0x7f.1/', 'https://localhost/', 'https://a.internal/', 'https://example.com:8443/', 'https://u:p@example.com/', 'ftp://example.com', 'nope', '', 5]) assert.throws(() => parseTarget(u), { status: 422 }, String(u));
  assert.equal(parseTarget(' https://example.com/a?b=1#c '), 'https://example.com/a?b=1');
});
test('the local exception never works next to a real database', () => {
  assert.ok(parseTarget(URL_));
  process.env.DATABASE_URL = 'postgres://x';
  try { assert.throws(() => parseTarget(URL_)); } finally { delete process.env.DATABASE_URL; }
});
test('nothing is queued without a webhook or with the switch off', async () => {
  await enqueue(query, g, 'check.blocked', 't', {});
  const secret = await saveAlerts('ac', URL_, { onBlock: false, onApproval: true, onAction: true });
  assert.match(secret!, /^whsec_/);
  await enqueue(query, g, 'check.blocked', 't', {});
  assert.equal((await alertsOf('ac')).deliveries.length, 0);
  assert.equal(await saveAlerts('ac', URL_, { onBlock: true, onApproval: true, onAction: true }), null); // secret lama tetap dipakai dan tidak ditampilkan lagi
  await query('update webhooks set secret = $1', ['whsec_known']);
});
test('sends once, signed, even when two flushes run together', async () => {
  await enqueue(query, g, 'check.blocked', 'Till v1: Pay 400 USDG was blocked.', { check: { id: 'c' } });
  await Promise.all([flush(), flush()]);
  assert.equal(got.length, 1);
  assert.ok(await verifyWebhook(got[0].body, got[0].sig, 'whsec_known'));
  assert.equal(JSON.parse(got[0].body).event, 'check.blocked');
  assert.equal((await alertsOf('ac')).deliveries[0].state, 'Delivered');
  assert.equal((await alertsOf('b')).deliveries.length, 0);
});
test('a failing address is tried 6 times, not at once, and redirects are not followed', async () => {
  got.length = 0; code = 302;
  await enqueue(query, g, 'action.flagged', 'x', {});
  await flush(); await flush();
  assert.equal(got.length, 1);
  for (let i = 0; i < 8; i++) { await due(); await flush(1); }
  assert.equal(got.length, 6);
  const [d] = (await alertsOf('ac')).deliveries;
  assert.deepEqual([d.state, d.status], ['Failed', 'HTTP 302']);
  code = 200;
});
test('test alerts report the result and are limited', async () => {
  assert.deepEqual(await sendTest('ac'), { ok: true, status: 'HTTP 200' });
  await assert.rejects(sendTest('b'), { status: 422 });
  for (let i = 0; i < 4; i++) await sendTest('ac');
  await assert.rejects(sendTest('ac'), { status: 429 });
  assert.equal((await post('http://localhost:1/', '{}', {})).status, 'Could not connect');
});

test('history: pages, filters, and a CSV that is safe to open', async () => {
  for (let i = 0; i < 60; i++) await query("insert into checks (id, guard_id, action, reason, decision, rules, message, ai, test, created_at) values ($1,'g',$2,$3,$4,'[]','m','{\"status\":\"verified\"}',$5, now() - $6 * interval '1 hour')",
    [`c${i}`, JSON.stringify({ action: 'payment', token: 'USDG', amount: i, to: '0xb' }), i ? 'ok' : '=HYPERLINK("x"),\n"y"', i % 3 ? 'allow' : 'block', i >= 50, i]);
  const at = (p: object) => history('g', parseFilter(p as any));
  const first = await at({});
  assert.deepEqual([first.total, first.pages, first.rows.length, first.rows[0].id], [50, 2, 25, 'c0']);
  const last = await at({ page: '99' });
  assert.deepEqual([last.page, last.rows.at(-1)!.id], [2, 'c49']);
  assert.equal((await at({ only: 'block' })).total, 17);
  assert.equal((await at({ only: 'test' })).total, 10);
  assert.equal((await at({ period: '24h' })).total, 24);
  assert.equal((await at({ show: 'actions' })).total, 0);
  assert.deepEqual(parseFilter({ show: 'x', only: "a' or 1=1", period: 'constructor', page: '-4' }), { show: 'checks', only: 'all', period: 'all', page: 1 });
  let out = '';
  for await (const part of csv('g', parseFilter({}), 7)) out += part;
  assert.equal(out.match(/\r\n/g)!.length, 51);
  assert.ok(out.includes(`"'=HYPERLINK(""x""),\n""y"""`));
  assert.equal(new Set(out.match(/"c\d+"/g)).size, 50);
  assert.deepEqual([csvCell(-5), csvCell(' +1'), csvCell(null)], ['-5', `"' +1"`, '""']);
});
