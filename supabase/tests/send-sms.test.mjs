// node --experimental-strip-types supabase/tests/send-sms.test.mjs
// Testy funkcji serwerowej send-sms (logika z sms.ts) z udawaną bramką SMSGate (telefon) i SMSAPI (zapas).
import assert from 'node:assert/strict';
import { handle, polishNumber } from '../functions/send-sms/sms.ts';

let ok = 0;
const t = async (name, fn) => { await fn(); ok++; console.log('ok', name); };

const SECRET = 's3kret-'.padEnd(40, 'x');
const req = (body, secret = SECRET) => new Request('http://x/send-sms', {
  method: 'POST', headers: { 'x-sync-secret': secret, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});
const res = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

// Udawany internet: lista [warunek, odpowiedź]; zapisuje wszystkie wywołania.
function fakeNet(routes) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method ?? 'GET', headers: init.headers ?? {}, body: init.body });
    for (const [match, reply] of routes) if (match(String(url), init)) return typeof reply === 'function' ? reply(String(url), init) : reply();
    throw new Error('unexpected ' + url);
  };
  return { fetch, calls };
}
const deps = (net, env = {}) => ({
  fetch: net.fetch, checkSecret: async (s) => s === SECRET, sleep: async () => {},
  env: { smsgateUser: 'ZAPIEC', smsgatePass: 'haslo', waitMs: 6, pollMs: 2, ...env },
});
const isSend = (u, i) => u.endsWith('/3rdparty/v1/messages') && i.method === 'POST';
const isState = (u, i) => /\/messages\/m1$/.test(u) && (i.method ?? 'GET') === 'GET';
const isCancel = (u, i) => /\/messages\/m1$/.test(u) && i.method === 'DELETE';
const isSmsApi = (u) => u === 'https://api.smsapi.pl/sms.do';
const BODY = { phone: '48600100200', text: 'Sauna Zapiecek - kod logowania: 123456. Nie podawaj go nikomu.' };

await t('numer: tylko polskie +48 i 9 cyfr', () => {
  assert.equal(polishNumber('48600100200'), '+48600100200');
  assert.equal(polishNumber('+48 600 100 200'), '+48600100200');
  assert.equal(polishNumber('+4860010020'), null);
  assert.equal(polishNumber('+447700900123'), null);
  assert.equal(polishNumber(''), null);
});

await t('zły sekret → 401, nic nie wysyła', async () => {
  const net = fakeNet([]);
  const r = await handle(req(BODY, 'zly'.padEnd(40, 'y')), deps(net));
  assert.equal(r.status, 401);
  assert.equal(net.calls.length, 0);
});

await t('zagraniczny numer → 400, nic nie wysyła', async () => {
  const net = fakeNet([]);
  const r = await handle(req({ ...BODY, phone: '+447700900123' }), deps(net));
  assert.equal(r.status, 400);
  assert.equal(net.calls.length, 0);
});

await t('telefon od razu przyjął → 200 przez smsgate, poprawne zapytanie', async () => {
  const net = fakeNet([[isSend, () => res(202, { id: 'm1', state: 'Processed' })]]);
  const r = await handle(req(BODY), deps(net));
  const b = await r.json();
  assert.equal(r.status, 200);
  assert.equal(b.via, 'smsgate');
  const c = net.calls[0];
  assert.equal(c.url, 'https://api.sms-gate.app/3rdparty/v1/messages');
  assert.equal(c.headers.Authorization, 'Basic ' + btoa('ZAPIEC:haslo'));
  const sent = JSON.parse(c.body);
  assert.deepEqual(sent.phoneNumbers, ['+48600100200']);
  assert.equal(sent.textMessage.text, BODY.text);
  assert.equal(sent.ttl, 300);
});

await t('telefon przyjął po chwili (Pending → Sent) → 200, bez zapasu', async () => {
  let n = 0;
  const net = fakeNet([
    [isSend, () => res(202, { id: 'm1', state: 'Pending' })],
    [isState, () => res(200, { id: 'm1', state: ++n >= 2 ? 'Sent' : 'Pending' })],
  ]);
  const r = await handle(req(BODY), deps(net, { smsapiToken: 'tok' }));
  const b = await r.json();
  assert.equal(r.status, 200);
  assert.equal(b.via, 'smsgate');
  assert.ok(!net.calls.some((c) => isSmsApi(c.url)));
});

await t('telefon nie odpowiada + jest zapas → anuluje w telefonie i wysyła przez SMSAPI', async () => {
  const net = fakeNet([
    [isSend, () => res(202, { id: 'm1', state: 'Pending' })],
    [isState, () => res(200, { id: 'm1', state: 'Pending' })],
    [isCancel, () => new Response(null, { status: 204 })],
    [isSmsApi, () => res(200, { count: 1, list: [{ id: 'x9' }] })],
  ]);
  const r = await handle(req(BODY), deps(net, { smsapiToken: 'tok', smsapiFrom: 'Zapiecek' }));
  const b = await r.json();
  assert.equal(r.status, 200);
  assert.equal(b.via, 'smsapi');
  assert.ok(net.calls.some((c) => c.method === 'DELETE'), 'anulowanie w telefonie');
  const api = net.calls.find((c) => isSmsApi(c.url));
  assert.equal(api.headers.Authorization, 'Bearer tok');
  assert.equal(api.body.get('to'), '48600100200');
  assert.equal(api.body.get('from'), 'Zapiecek');
});

await t('telefon nie odpowiada, BEZ zapasu → zostaje w kolejce telefonu (200, Pending), bez anulowania', async () => {
  const net = fakeNet([
    [isSend, () => res(202, { id: 'm1', state: 'Pending' })],
    [isState, () => res(200, { id: 'm1', state: 'Pending' })],
  ]);
  const r = await handle(req(BODY), deps(net));
  const b = await r.json();
  assert.equal(r.status, 200);
  assert.equal(b.state, 'Pending');
  assert.ok(!net.calls.some((c) => c.method === 'DELETE'));
});

await t('bramka telefonu błąd 401 (złe hasło) + zapas → SMSAPI', async () => {
  const net = fakeNet([[isSend, () => res(401, { message: 'unauthorized' })], [isSmsApi, () => res(200, { count: 1, list: [{ id: 'x1' }] })]]);
  const r = await handle(req(BODY), deps(net, { smsapiToken: 'tok' }));
  assert.equal((await r.json()).via, 'smsapi');
});

await t('nic nie działa → 502 z opisem prób', async () => {
  const net = fakeNet([[isSend, () => res(500, {})], [isSmsApi, () => res(200, { error: 101, message: 'Authorization failed' })]]);
  const r = await handle(req(BODY), deps(net, { smsapiToken: 'zly' }));
  const b = await r.json();
  assert.equal(r.status, 502);
  assert.equal(b.tries.length, 2);
  assert.match(b.tries[1].error, /101/);
});

await t('brak konfiguracji telefonu, jest zapas → SMSAPI', async () => {
  const net = fakeNet([[isSmsApi, () => res(200, { count: 1, list: [{ id: 'x2' }] })]]);
  const r = await handle(req(BODY), deps(net, { smsgateUser: undefined, smsgatePass: undefined, smsapiToken: 'tok' }));
  assert.equal((await r.json()).via, 'smsapi');
});

await t('test konfiguracji: nie wysyła SMS-a, mówi co jest ustawione', async () => {
  const net = fakeNet([]);
  const r = await handle(req({ test: true }), deps(net));
  assert.deepEqual(await r.json(), { ok: true, smsgate: true, smsapi: false });
  assert.equal(net.calls.length, 0);
});

console.log(`\n${ok} OK`);
