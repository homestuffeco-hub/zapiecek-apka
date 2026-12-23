// node --experimental-strip-types supabase/tests/payments.test.mjs
// Testy funkcji serwerowej payments (payments.ts + payu.ts + p24.ts) z udawanym PayU, udawanym Przelewy24 i udawaną bazą.
// Zasady księgowania w bazie sprawdza payments.sql.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { ForPerson, handle } from '../functions/payments/payments.ts';
import { readFileSync } from 'node:fs';
import { p24 } from '../functions/payments/p24.ts';
import { paidWith, payu } from '../functions/payments/payu.ts';
import { letter, mailProblem, pageBody, PAGES, plain } from '../functions/payments/receipt.ts';

let ok = 0;
const t = async (name, fn) => { await fn(); ok++; console.log('ok', name); };
const res = (status, body) => new Response(body === undefined ? '' : JSON.stringify(body), { status });
const ENV = { env: 'sandbox', posId: '1001', clientSecret: 'tajne', secondKey: 'drugi-klucz' };
const SECRET = 's3kret-'.padEnd(40, 'x');

// Udawane PayU: zamówienia w pamięci, dziennik wywołań, możliwość psucia.
function fakePayu() {
  const p = { orders: {}, calls: [], logins: 0, down: false, expireToken: false, off: [], slowCancel: 0, refundError: null, seq: 0 };
  p.fetch = async (url, init = {}) => {
    const u = new URL(url); const m = init.method ?? 'GET';
    p.calls.push(`${m} ${u.pathname}`); p.last = { url, init, body: init.body };
    if (p.down) throw new Error('ECONNRESET');
    if (u.pathname.endsWith('/oauth/authorize')) { p.logins++; return String(init.body).includes('client_secret=tajne') ? res(200, { access_token: `T${p.logins}`, expires_in: 43199 }) : res(401, {}); }
    if (p.expireToken && init.headers.Authorization === 'Bearer T1') return res(401, { status: { statusCode: 'UNAUTHORIZED' } });
    const [, id, sub] = /\/api\/v2_1\/orders(?:\/([^/]+))?(?:\/(\w+))?$/.exec(u.pathname) ?? [];
    if (m === 'POST' && !id) {
      const b = JSON.parse(init.body);
      if (p.off.includes(b.payMethods?.payMethod.value)) return res(400, { status: { statusCode: 'ERROR_VALUE_INVALID' } });
      if (Object.values(p.orders).some((o) => o.extOrderId === b.extOrderId)) return res(400, { status: { statusCode: 'ERROR_ORDER_NOT_UNIQUE' } });
      const orderId = `PU${++p.seq}`;
      p.orders[orderId] = { ...b, orderId, status: b.payMethods?.payMethod.value === 'blik' ? 'PENDING' : 'NEW', refunds: [], value: b.payMethods?.payMethod.value ?? 'm' };
      return new Response(JSON.stringify({ status: { statusCode: 'SUCCESS' }, orderId, redirectUri: `https://payu.example/${orderId}` }), { status: 302, headers: { Location: `https://payu.example/${orderId}` } });
    }
    const o = p.orders[id];
    if (!o) return res(404, { status: { statusCode: 'DATA_NOT_FOUND' } });
    if (sub === 'transactions') return res(200, { transactions: [{ payMethod: { value: o.value }, paymentFlow: o.flow ?? '' }] });
    if (sub === 'refunds' && m === 'POST') {
      const r = JSON.parse(init.body).refund;
      if (p.refundError) return res(400, { status: { statusCode: 'BUSINESS_ERROR', code: p.refundError, codeLiteral: 'X' } });
      if (!o.refunds.some((x) => x.extRefundId === r.extRefundId)) o.refunds.push({ ...r, status: 'PENDING' });
      return res(200, { refund: r });
    }
    if (sub === 'refunds') return res(200, p.bareList ? o.refunds : { refunds: o.refunds });
    if (m === 'DELETE') {
      if (o.status === 'COMPLETED') return res(400, { status: { statusCode: 'ERROR_INCONSISTENT_CURRENCIES' } });
      if (p.slowCancel > 0) o.closing = p.slowCancel; else o.status = 'CANCELED';
      return res(200, { status: { statusCode: 'SUCCESS' } });
    }
    const reply = res(200, { orders: [{ orderId: id, extOrderId: o.extOrderId, status: o.status, totalAmount: o.totalAmount, currencyCode: o.currencyCode }] });
    if (o.closing && --o.closing === 0) o.status = 'CANCELED';
    return reply;
  };
  return p;
}

// Udawane Przelewy24: transakcje pod NASZYM numerem, wpłata czeka na zatwierdzenie, anulować się nie da.
const P24 = { env: 'sandbox', merchantId: '2002', apiKey: 'klucz-api', crc: 'crc-tajne' };
const hash = (o) => createHash('sha384').update(JSON.stringify(o)).digest('hex');
function fakeP24() {
  const p = { tx: {}, calls: [], down: false, refundsOff: false, seq: 5_000_000_000, verifyError: null, refundError: null, lost: null,
    methods: [{ id: 154, name: 'BLIK', group: 'Blik', status: true }, { id: 218, name: 'Karta', group: 'Credit Card', status: true },
      { id: 265, name: 'Google Pay', group: 'Wallet', status: true }, { id: 25, name: 'mTransfer', group: 'FastTransfers', status: true }] };
  p.pay = (id, method = 154, status = 1) => Object.assign(p.tx[id], { status, paymentMethod: method, orderId: ++p.seq });
  p.fetch = async (url, init = {}) => {
    const u = new URL(url); const m = init.method ?? 'GET'; const path = u.pathname.replace('/api/v1', '');
    p.calls.push(`${m} ${path}`); p.last = { url, init, body: init.body ? JSON.parse(init.body) : null };
    if (p.down) throw new Error('ECONNRESET');
    if (init.headers.Authorization !== `Basic ${btoa('2002:klucz-api')}`) return res(401, { error: 'Incorrect authentication', code: 401 });
    const b = p.last.body;
    if (path === '/testAccess') return res(200, { data: true, error: '' });
    if (path === '/payment/methods/pl') return p.methods ? res(200, { data: p.methods, agreements: [], responseCode: '' }) : res(500, null);
    if (path === '/transaction/register') {
      p.registers = [...(p.registers ?? []), b];
      if (p.badChannel === b.channel) return res(400, { error: 'Invalid input data', code: 400 });
      if (b.email.length > 50) return res(400, { error: 'Invalid email', code: 400 });
      if (b.sign !== hash({ sessionId: b.sessionId, merchantId: 2002, amount: b.amount, currency: 'PLN', crc: 'crc-tajne' })) return res(400, { error: 'Incorrect CRC value', code: 400 });
      p.tx[b.sessionId] = { sessionId: b.sessionId, amount: b.amount, currency: b.currency, refunds: [] };
      return res(200, { data: { token: `TK-${b.sessionId}` }, responseCode: 0 });
    }
    if (path === '/transaction/verify') {
      const t = p.tx[b.sessionId];
      if (p.verifyError) { const e = p.verifyError; p.verifyError = null; if (e === 'race') t.status = 2; return res(400, { error: 'Error call 2', code: 400 }); }
      if (b.sign !== hash({ sessionId: b.sessionId, orderId: t.orderId, amount: t.amount, currency: t.currency, crc: 'crc-tajne' })) return res(400, { error: 'Incorrect CRC value', code: 400 });
      t.status = 2; t.verified = (t.verified ?? 0) + 1;
      return res(200, { data: { status: 'success' }, responseCode: 0 });
    }
    if (path.startsWith('/transaction/by/sessionId/')) {
      const t = p.tx[decodeURIComponent(path.split('/').pop())];
      return t?.status === undefined ? res(404, { error: 'Transaction not found', responseCode: 0 }) : res(200, { data: { ...t, refunds: undefined }, responseCode: 0 });
    }
    if (path === '/transaction/refund') {
      const x = b.refunds[0], t = Object.values(p.tx).find((y) => y.orderId === x.orderId && y.sessionId === x.sessionId);
      if (p.refundError) return res(...p.refundError);
      if (b.refundsUuid.length > 35 || b.requestId.length > 45 || x.description.length > 35) return res(400, { error: 'Invalid input parameters', code: 400 });
      if (t.refunds.some((y) => y.requestId === b.requestId)) return res(400, { error: 'Request already exists', code: 400 });
      t.refunds.push({ requestId: b.requestId, amount: x.amount, description: x.description, status: 2 });
      if (p.lost) { p.lost = null; throw new Error('timeout'); }
      return res(201, { data: [{ ...x, status: true, message: 'success' }], responseCode: 0 });
    }
    if (path.startsWith('/refund/by/orderId/')) {
      if (p.refundsOff) return res(401, { error: 'Incorrect authentication', code: 401 });
      const t = Object.values(p.tx).find((y) => String(y.orderId) === path.split('/').pop());
      return t?.refunds.length ? res(200, { data: { orderId: t.orderId, sessionId: t.sessionId, refunds: t.refunds }, responseCode: 0 }) : res(404, { error: 'Transaction not found', responseCode: 0 });
    }
    throw new Error('unexpected ' + path);
  };
  return p;
}

// Udawana baza: tylko tyle, ile trzeba funkcji.
function fakeDb() {
  const db = { rows: {}, calls: [], pay: null, started: { ok: true }, due: [], receipts: [], results: {}, seq: 0 };
  const pub = (r) => ({ id: r.id, kind: r.kind, itemId: r.itemId, provider: r.provider, method: r.method, status: r.status, problem: !!r.problem });
  db.add = (x) => (db.rows[x.id] = { kind: 'voucher', itemId: 'V1', provider: 'payu', method: 'blik', status: 'started', problem: false, externalId: null, sandbox: true, grosze: 10000, currency: 'PLN', description: 'Bon podarunkowy nr 1001 · Sauna Zapiecek', refund: null, ...x });
  db.rpc = async (name, a, user) => {
    db.calls.push([name, a, user]);
    if (name === 'start_online_payment') {
      if (user !== 'ala') throw new ForPerson('Nie ma takiego zamówienia.');
      const close = Object.values(db.rows).filter((r) => r.status === 'started');
      const row = db.add({ id: `P${++db.seq}`, status: 'new', sandbox: false, kind: a.p.kind, itemId: a.p.id, provider: a.p.provider, method: a.p.method ?? 'any' });
      return { ...row, close, email: 'ala@example.com' };
    }
    if (name === 'payment_started') { const r = db.rows[a.p_id]; if (db.started.ok) Object.assign(r, { status: 'started', externalId: a.p_external, sandbox: a.p_sandbox }); return db.started; }
    if (name === 'payment_failed') { const r = db.rows[a.p_id]; if (r.status === 'new') Object.assign(r, { status: 'failed', error: a.p_error }); return null; }
    if (name === 'app_payment') { const r = db.rows[a.p_id]; if (user !== 'ala' || !r) throw new ForPerson('Nie ma takiej płatności.'); return pub(r); }
    if (name === 'payment_find') return db.rows[a.p.id] ?? Object.values(db.rows).find((r) => r.externalId === a.p.externalId) ?? null;
    if (name === 'payment_settle') { const r = db.rows[a.p_id]; r.settled = a.p; if (r.status !== 'paid') r.status = a.p.state === 'paid' ? 'paid' : a.p.state === 'cancelled' ? 'cancelled' : r.status; return pub(r); }
    if (name === 'payment_refund_result') { const r = db.rows[a.p_id]; r.refundResult = a.p; r.refund = { ...(r.refund ?? {}), status: a.p.state }; return r; }
    if (name === 'admin_refund_begin') { if (user !== 'pawel') throw new ForPerson('Tylko właściciel'); const r = db.rows[a.p_id]; r.refund = { status: 'requested', ref: 'R1', grosze: a.p_amount ? a.p_amount * 100 : r.grosze }; return r; }
    if (name === 'admin_payments_waiting') { if (user !== 'pawel') throw new ForPerson('Tylko właściciel'); return 0; }
    if (name === 'payments_due') return db.due;
    if (name === 'payment_receipts_due') { const r = db.receipts; db.receipts = []; return r; }
    if (name === 'payment_receipt_result') { db.results[a.p_id] = [a.p_ok, a.p_error, a.p_stop]; return null; }
    throw new Error('unexpected rpc ' + name);
  };
  return db;
}
// Prawdziwe strony z `site/`, udawana skrzynka.
const site = (path) => readFileSync(new URL(`../../site${path}index.html`, import.meta.url), 'utf8');
function world(env = ENV, env24 = {}) {
  const p = fakePayu(); const z = fakeP24(); const db = fakeDb(); const logs = []; const slept = [];
  const box = { sent: [], open: 0, on: true, error: null, siteDown: false };
  const d = { rpc: db.rpc, operator: (x) => (x === 'payu' ? payu(env, p.fetch, () => world.clock) : x === 'p24' ? p24(env24, z.fetch, () => world.clock) : null), checkSecret: async (s) => s === SECRET,
    mailer: async () => { if (!box.on) return null; box.open++; return { send: async (m) => { if (box.error) throw box.error; box.sent.push(m); }, check: async () => { if (box.error) throw box.error; }, close: () => { box.open--; } }; },
    page: async (path) => { if (box.siteDown) throw new Error('503'); return site(path); },
    sleep: async (ms) => { slept.push(ms); }, log: (m) => logs.push(m), returnUrl: 'https://strona.example/platnosc/', selfUrl: 'https://fn.example/payments' };
  const call = async (path, body, user, headers = {}) => {
    const r = await handle(new Request(`http://x/payments${path}`, { method: 'POST', headers: { ...(user ? { Authorization: `Bearer ${user}` } : {}), ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body ?? {}) }), d);
    return { http: r.status, ...(await r.json()) };
  };
  return { p, z, db, d, logs, slept, box, call };
}
world.clock = 1_000_000;
const fresh = () => { world.clock += 1e9; }; // stary token z poprzedniego testu wygasa
const sign = (raw, key = 'drugi-klucz', alg = 'MD5') => ({ 'OpenPayu-Signature': `sender=checkout;signature=${createHash(alg === 'MD5' ? 'md5' : 'sha256').update(raw + key).digest('hex')};algorithm=${alg};content=DOCUMENT` });

await t('start: kwota, opis, adresy i BLIK trafiają do operatora, klient dostaje link', async () => {
  fresh(); const w = world();
  const r = await w.call('/start', { kind: 'voucher', id: 'V1', provider: 'payu', method: 'blik', grosze: 1 }, 'ala', { 'x-forwarded-for': '203.0.113.7, 10.0.0.1' });
  assert.equal(r.http, 200); assert.equal(r.url, 'https://payu.example/PU1'); assert.equal(r.payment.id, 'P1'); assert.equal(r.payment.status, 'started');
  const o = w.p.orders.PU1;
  assert.deepEqual([o.totalAmount, o.currencyCode, o.extOrderId, o.customerIp, o.merchantPosId, o.payMethods.payMethod.value, o.validityTime], ['10000', 'PLN', 'P1', '203.0.113.7', '1001', 'blik', '3600']);
  assert.equal(o.continueUrl, 'https://strona.example/platnosc/?id=P1'); assert.equal(o.notifyUrl, 'https://fn.example/payments/notify/payu');
  assert.deepEqual(o.buyer, { email: 'ala@example.com', language: 'pl' });
  assert.equal(w.db.rows.P1.externalId, 'PU1'); assert.equal(w.db.rows.P1.sandbox, true);
});
await t('start: wersja regulaminu trafia do bazy; adres IPv6 zamieniony, bo operator go nie przyjmuje', async () => {
  fresh(); const w = world();
  await w.call('/start', { kind: 'voucher', id: 'V1', provider: 'payu', terms: '2026-12-23' }, 'ala', { 'x-forwarded-for': '2a02:a31a:e13f::1' });
  assert.equal(w.db.calls[0][1].p.terms, '2026-12-23'); assert.equal(w.p.orders.PU1.customerIp, '127.0.0.1');
});
await t('start: Google Pay i karta idą wprost na swoją stronę, „inaczej” na listę wszystkich', async () => {
  for (const [m, v] of [['gpay', 'ap'], ['card', 'c'], ['any', undefined]]) {
    fresh(); const w = world(); await w.call('/start', { kind: 'pass', id: 'K1', provider: 'payu', method: m }, 'ala');
    assert.equal(w.p.orders.PU1.payMethods?.payMethod.value, v);
  }
});
await t('start: metoda wyłączona u operatora → strona ze wszystkimi metodami', async () => {
  fresh(); const w = world(); w.p.off = ['ap'];
  const r = await w.call('/start', { kind: 'voucher', id: 'V1', provider: 'payu', method: 'gpay' }, 'ala');
  assert.equal(r.http, 200); assert.equal(w.p.orders.PU1.payMethods, undefined);
});
await t('start: bez logowania 401, komunikat z bazy trafia do klienta, brak kluczy = „zapłać na miejscu”', async () => {
  fresh(); const w = world();
  assert.equal((await w.call('/start', {})).http, 401);
  const r = await w.call('/start', { kind: 'voucher', id: 'V1', provider: 'payu' }, 'obcy');
  assert.equal(r.http, 400); assert.equal(r.error, 'Nie ma takiego zamówienia.');
  for (const env of [{}, { ...ENV, secondKey: '' }]) {
    const n = world(env); const x = await n.call('/start', { kind: 'voucher', id: 'V1', provider: 'payu' }, 'ala');
    assert.equal(x.http, 400); assert.match(x.error, /zapłać na miejscu/); assert.equal(n.db.calls.length, 0);
  }
  assert.match((await w.call('/start', { provider: 'p24' }, 'ala')).error, /zapłać na miejscu/);
});
await t('start: operator nie odpowiada → próba zamknięta, zdanie dla klienta bez szczegółów', async () => {
  fresh(); const w = world(); w.p.down = true;
  const r = await w.call('/start', { kind: 'voucher', id: 'V1', provider: 'payu' }, 'ala');
  assert.equal(r.http, 502); assert.match(r.error, /nie odpowiada/); assert.doesNotMatch(JSON.stringify(r), /ECONNRESET|tajne/);
  assert.equal(w.db.rows.P1.status, 'failed'); assert.match(w.logs.join(), /ECONNRESET/); assert.doesNotMatch(w.logs.join(), /tajne|drugi-klucz/);
});
await t('start: baza odmawia (nowsza próba, środowisko testowe) → zamówienie u operatora zamknięte', async () => {
  for (const [reason, text] of [['newer', /drugi raz/], ['sandbox', /w próbach/], ['item', /nie czeka już/]]) {
    fresh(); const w = world(); w.db.started = { ok: false, reason };
    const r = await w.call('/start', { kind: 'voucher', id: 'V1', provider: 'payu' }, 'ala');
    assert.equal(r.http, 400); assert.match(r.error, text); assert.equal(r.url, undefined); assert.equal(w.p.orders.PU1.status, 'CANCELED');
  }
});
await t('druga próba: poprzednia zamknięta u operatora, zanim powstanie nowa (także gdy zamyka się z opóźnieniem)', async () => {
  fresh(); const w = world(); w.p.slowCancel = 1;
  await w.call('/start', { kind: 'voucher', id: 'V1', provider: 'payu', method: 'blik' }, 'ala');
  const r = await w.call('/start', { kind: 'voucher', id: 'V1', provider: 'payu', method: 'card' }, 'ala');
  assert.equal(r.url, 'https://payu.example/PU2'); assert.equal(w.db.rows.P1.status, 'cancelled'); assert.equal(w.db.rows.P2.status, 'started');
  assert.deepEqual(w.slept, [700, 1500]);
  assert.ok(w.p.calls.indexOf('DELETE /api/v2_1/orders/PU1') < w.p.calls.lastIndexOf('POST /api/v2_1/orders'));
});
await t('druga próba, a pierwsza właśnie opłacona → bez nowej płatności', async () => {
  fresh(); const w = world();
  await w.call('/start', { kind: 'voucher', id: 'V1', provider: 'payu', method: 'blik' }, 'ala');
  w.p.orders.PU1.status = 'COMPLETED';
  const r = await w.call('/start', { kind: 'voucher', id: 'V1', provider: 'payu', method: 'blik' }, 'ala');
  assert.equal(r.url, undefined); assert.equal(r.payment.id, 'P1'); assert.equal(r.payment.status, 'paid');
  assert.equal(w.db.rows.P2.status, 'failed'); assert.equal(Object.keys(w.p.orders).length, 1);
});
await t('druga próba, a operator nie potwierdza zamknięcia pierwszej → nie otwieramy drugiej', async () => {
  fresh(); const w = world();
  await w.call('/start', { kind: 'voucher', id: 'V1', provider: 'payu' }, 'ala'); w.p.down = true;
  const r = await w.call('/start', { kind: 'voucher', id: 'V1', provider: 'payu' }, 'ala');
  assert.equal(r.http, 502); assert.equal(w.db.rows.P1.status, 'started'); assert.equal(w.db.rows.P2.status, 'failed');
});
await t('druga próba, a operator dalej trzyma pierwszą otwartą → nie otwieramy drugiej, potem już tak', async () => {
  fresh(); const w = world(); w.p.slowCancel = 99;
  await w.call('/start', { kind: 'voucher', id: 'V1', provider: 'payu', method: 'blik' }, 'ala');
  const r = await w.call('/start', { kind: 'voucher', id: 'V1', provider: 'payu', method: 'card' }, 'ala');
  assert.equal(r.http, 400); assert.match(r.error, /jeszcze się zamyka/); assert.equal(r.url, undefined);
  assert.deepEqual([w.db.rows.P1.status, w.db.rows.P2.status, w.db.rows.P2.error], ['started', 'failed', 'previous-open']); assert.equal(Object.keys(w.p.orders).length, 1);
  w.p.orders.PU1.status = 'CANCELED';
  assert.equal((await w.call('/start', { kind: 'voucher', id: 'V1', provider: 'payu', method: 'card' }, 'ala')).url, 'https://payu.example/PU2');
});
await t('druga próba, a pierwsza opłacona, lecz do wyjaśnienia → bez nowej płatności', async () => {
  fresh(); const w = world(); await w.call('/start', { kind: 'voucher', id: 'V1', provider: 'payu' }, 'ala');
  w.p.orders.PU1.status = 'COMPLETED'; w.db.rows.P1.problem = 'activation';
  const r = await w.call('/start', { kind: 'voucher', id: 'V1', provider: 'payu' }, 'ala');
  assert.deepEqual([r.url, r.payment.id, r.payment.status, r.payment.problem], [undefined, 'P1', 'paid', true]); assert.equal(Object.keys(w.p.orders).length, 1);
});
await t('check: operator milczy → klient, który zapłacił, nie czyta „zapłać na miejscu”', async () => {
  fresh(); const w = world(); w.db.add({ id: 'P1', externalId: 'PU1' }); w.p.down = true;
  const r = await w.call('/check', { id: 'P1' }, 'ala');
  assert.equal(r.http, 502); assert.match(r.error, /Sprawdzimy płatność sami/); assert.doesNotMatch(r.error, /na miejscu/);
});
await t('klucze testowe nie ruszają prawdziwej wpłaty', async () => {
  fresh(); const w = world(); w.db.add({ id: 'P1', externalId: 'PRAWDZIWA', sandbox: false });
  const c = await w.call('/check', { id: 'P1' }, 'ala');
  assert.equal(c.payment.status, 'started'); assert.equal(c.payment.externalId, undefined, 'telefon nie dostaje danych operatora');
  Object.assign(w.db.rows.P1, { status: 'paid' });
  const r = await w.call('/refund', { id: 'P1' }, 'pawel');
  assert.deepEqual([r.refund.status, r.later, w.db.rows.P1.refundResult, w.p.calls.length], ['requested', true, undefined, 0]);
  fresh(); const n = world(); n.db.add({ id: 'P1', externalId: 'PRAWDZIWA', sandbox: false }); await n.call('/start', { kind: 'voucher', id: 'V1', provider: 'payu' }, 'ala');
  assert.equal(Object.keys(n.p.orders).length, 0, 'otwarta prawdziwa płatność blokuje nową');
});
await t('zwrot wpłaty próbnej po wpisaniu prawdziwych kluczy: od razu zdanie, co zrobić', async () => {
  fresh(); const w = world({ ...ENV, env: 'production' }); w.db.add({ id: 'P1', externalId: 'PROBNA', status: 'paid', sandbox: true });
  const r = await w.call('/refund', { id: 'P1' }, 'pawel');
  assert.equal(r.refund.status, 'failed'); assert.match(w.db.rows.P1.refundResult.error, /na próbę.*Załatwione inaczej/); assert.equal(w.p.calls.length, 0);
});
await t('zwrot wpłaty, której to konto PayU nie zna: nie wisi bez końca; inny błąd ponawiamy', async () => {
  fresh(); const w = world({ ...ENV, env: 'production' }); w.db.add({ id: 'P1', externalId: 'Z-INNEGO-KONTA', status: 'paid', sandbox: false });
  const r = await w.call('/refund', { id: 'P1' }, 'pawel');
  assert.equal(r.refund.status, 'failed'); assert.match(w.db.rows.P1.refundResult.error, /nie zna tej wpłaty/); assert.ok(!w.p.calls.some((c) => c.startsWith('POST') && c.endsWith('/refunds')));
});
await t('check: pyta operatora i księguje jego kwotę i metodę; cudzej nie sprawdzi', async () => {
  fresh(); const w = world();
  await w.call('/start', { kind: 'voucher', id: 'V1', provider: 'payu', method: 'blik' }, 'ala');
  assert.equal((await w.call('/check', { id: 'P1' }, 'ala')).payment.status, 'started');
  Object.assign(w.p.orders.PU1, { status: 'COMPLETED', totalAmount: '9900' });
  assert.equal((await w.call('/check', { id: 'P1' }, 'obcy')).http, 400);
  assert.equal((await w.call('/check', { id: 'P1' }, 'ala')).payment.status, 'paid');
  assert.deepEqual(w.db.rows.P1.settled, { state: 'paid', grosze: 9900, currency: 'PLN', with: 'blik', opStatus: 'COMPLETED', opMethod: 'blik', externalId: 'PU1' });
  const n = w.p.calls.length; await w.call('/check', { id: 'P1' }, 'ala'); assert.equal(w.p.calls.length, n, 'opłaconej nie sprawdzamy drugi raz');
});
await t('metody operatora → sposób płatności w aplikacji (Google Pay = karta)', async () => {
  assert.deepEqual(['blik', 'c', 'ap', 'jp', 'm', 'o', 'dpp', ''].map(paidWith), ['blik', 'card', 'card', 'card', 'transfer', 'transfer', 'other', 'other']);
  fresh(); const w = world(); w.db.add({ id: 'P1', externalId: 'PU1' });
  w.p.orders.PU1 = { extOrderId: 'P1', status: 'COMPLETED', totalAmount: '10000', currencyCode: 'PLN', value: 'c', flow: 'GOOGLE_PAY_TOKENIZED', refunds: [] };
  await w.call('/check', { id: 'P1' }, 'ala'); assert.equal(w.db.rows.P1.settled.opMethod, 'ap'); assert.equal(w.db.rows.P1.settled.with, 'card');
});
await t('zamówienie o cudzym numerze niczego nie opłaci', async () => {
  fresh(); const w = world(); w.db.add({ id: 'P1', externalId: 'PU1' });
  w.p.orders.PU1 = { extOrderId: 'KTOS-INNY', status: 'COMPLETED', totalAmount: '10000', currencyCode: 'PLN', refunds: [] };
  assert.equal((await w.call('/check', { id: 'P1' }, 'ala')).http, 502); assert.equal(w.db.rows.P1.status, 'started');
});
await t('powiadomienie: zły podpis, brak podpisu i podrobiona treść nic nie robią', async () => {
  fresh(); const w = world(); w.db.add({ id: 'P1', externalId: 'PU1' });
  const raw = JSON.stringify({ order: { orderId: 'PU1', extOrderId: 'P1', status: 'COMPLETED', totalAmount: '10000' } });
  for (const h of [{}, sign(raw, 'zly'), sign(raw + ' '), { 'OpenPayu-Signature': 'signature=;algorithm=MD5' }, { 'OpenPayu-Signature': 'signature=abc;algorithm=CRC32' }]) {
    assert.equal((await w.call('/notify/payu', raw, null, h)).http, 401);
  }
  assert.equal(w.db.calls.length, 0); assert.equal((await w.call('/notify/inny', raw, null, sign(raw))).http, 404);
});
await t('powiadomienie: dobrze podpisane „opłacone” i tak sprawdzamy u operatora', async () => {
  fresh(); const w = world(); await w.call('/start', { kind: 'voucher', id: 'V1', provider: 'payu', method: 'blik' }, 'ala');
  const raw = JSON.stringify({ order: { orderId: 'PU1', extOrderId: 'P1', status: 'COMPLETED', totalAmount: '10000' } });
  assert.equal((await w.call('/notify/payu', raw, null, sign(raw))).http, 200); assert.equal(w.db.rows.P1.status, 'started');
  w.p.orders.PU1.status = 'COMPLETED';
  assert.equal((await w.call('/notify/payu', raw, null, sign(raw, 'drugi-klucz', 'SHA-256'))).http, 200); assert.equal(w.db.rows.P1.status, 'paid');
});
await t('powiadomienie szybsze niż zapis numeru operatora: znajdujemy po naszym numerze', async () => {
  fresh(); const w = world({ ...ENV, env: 'production' }); w.db.add({ id: 'P1', status: 'new', sandbox: false });
  w.p.orders.PU9 = { extOrderId: 'P1', status: 'COMPLETED', totalAmount: '10000', currencyCode: 'PLN', value: 'blik', refunds: [] };
  const raw = JSON.stringify({ order: { orderId: 'PU9', extOrderId: 'P1', status: 'COMPLETED' } });
  await w.call('/notify/payu', raw, null, sign(raw)); assert.equal(w.db.rows.P1.status, 'paid'); assert.equal(w.db.rows.P1.settled.externalId, 'PU9');
});
await t('klucze testowe zna każdy: powiadomienie o zamówieniu, którego sami tam nie otworzyliśmy, nic nie znaczy', async () => {
  fresh(); const w = world(); w.db.add({ id: 'P1', status: 'new', sandbox: false });
  w.p.orders.PU9 = { extOrderId: 'P1', status: 'COMPLETED', totalAmount: '10000', currencyCode: 'PLN', value: 'blik', refunds: [] };
  const raw = JSON.stringify({ order: { orderId: 'PU9', extOrderId: 'P1', status: 'COMPLETED' } });
  assert.equal((await w.call('/notify/payu', raw, null, sign(raw))).http, 200);
  assert.equal(w.db.rows.P1.status, 'new'); assert.equal(w.db.rows.P1.settled, undefined); assert.equal(w.p.calls.length, 0);
});
await t('powiadomienie: nieznane zamówienie → 200, awaria → błąd, żeby operator ponowił', async () => {
  fresh(); const w = world(); const raw = JSON.stringify({ order: { orderId: 'X', extOrderId: 'Y' } });
  assert.equal((await w.call('/notify/payu', raw, null, sign(raw))).http, 200);
  w.db.add({ id: 'Y', externalId: 'X' }); w.p.down = true;
  assert.ok((await w.call('/notify/payu', raw, null, sign(raw))).http >= 500);
});
await t('zegar: tylko z sekretem; niepotrzebne zamyka, jedna awaria nie zatrzymuje reszty', async () => {
  fresh(); const w = world(); assert.equal((await w.call('/tick', {})).http, 401);
  const mk = (id, status) => { w.p.orders[`PU-${id}`] = { extOrderId: id, status, totalAmount: '10000', currencyCode: 'PLN', value: 'blik', refunds: [] }; return w.db.add({ id, externalId: `PU-${id}` }); };
  w.db.due = [{ ...mk('A', 'COMPLETED'), close: false }, { ...mk('B', 'PENDING'), close: true }, { ...mk('C', 'NEW'), close: false }, { ...mk('D', 'NEW'), close: false }, { ...mk('E', 'CANCELED'), close: false }, { ...mk('F', 'COMPLETED'), close: true }];
  w.p.orders['PU-D'].extOrderId = 'obce';
  const r = await w.call('/tick', {}, null, { 'x-sync-secret': SECRET });
  assert.deepEqual([r.http, r.checked, r.failed], [200, 6, 1]);
  assert.deepEqual('ABCDEF'.split('').map((x) => w.db.rows[x].status), ['paid', 'cancelled', 'started', 'started', 'cancelled', 'paid']);
  assert.equal(w.p.orders['PU-F'].status, 'COMPLETED');
});
await t('zwrot: tylko właściciel; zlecony, potem potwierdzony przez zegar', async () => {
  fresh(); const w = world(); w.db.add({ id: 'P1', externalId: 'PU1', status: 'paid' }); w.p.orders.PU1 = { extOrderId: 'P1', status: 'COMPLETED', refunds: [] };
  assert.equal((await w.call('/refund', { id: 'P1' }, 'ala')).http, 400);
  const r = await w.call('/refund', { id: 'P1', amount: 25.5 }, 'pawel');
  assert.equal(r.refund.status, 'pending'); assert.deepEqual([w.p.orders.PU1.refunds[0].amount, w.p.orders.PU1.refunds[0].extRefundId, w.p.orders.PU1.refunds[0].currencyCode], ['2550', 'R1', 'PLN']);
  w.p.orders.PU1.refunds[0].status = 'FINALIZED'; w.p.bareList = true;
  w.db.rows.P1.refund = { status: 'pending', ref: 'R1', grosze: 2550 }; w.db.due = [{ ...w.db.rows.P1, close: false }];
  await w.call('/tick', {}, null, { 'x-sync-secret': SECRET });
  assert.deepEqual(w.db.rows.P1.refundResult, { state: 'done', grosze: 2550 }); assert.equal(w.p.orders.PU1.refunds.length, 1);
});
await t('zwrot: brak środków → zdanie po polsku; awaria sieci → ponowi zegar z tym samym numerem', async () => {
  fresh(); const w = world(); w.db.add({ id: 'P1', externalId: 'PU1', status: 'paid' }); w.p.orders.PU1 = { extOrderId: 'P1', status: 'COMPLETED', refunds: [] };
  w.p.refundError = '9102'; await w.call('/refund', { id: 'P1' }, 'pawel'); assert.match(w.db.rows.P1.refundResult.error, /Za mało środków/);
  w.p.refundError = null; w.p.down = true; delete w.db.rows.P1.refundResult;
  const r = await w.call('/refund', { id: 'P1' }, 'pawel'); assert.equal(r.later, true); assert.equal(w.db.rows.P1.refundResult, undefined);
  w.p.down = false; w.db.due = [{ ...w.db.rows.P1, close: false }]; await w.call('/tick', {}, null, { 'x-sync-secret': SECRET });
  assert.equal(w.p.orders.PU1.refunds[0].extRefundId, 'R1'); assert.equal(w.db.rows.P1.refundResult.state, 'pending');
});
await t('zwrot: PayU jeszcze rozlicza wpłatę, nieznany kod, brak kluczy', async () => {
  fresh(); const w = world(); w.db.add({ id: 'P1', externalId: 'PU1', status: 'paid' }); w.p.orders.PU1 = { extOrderId: 'P1', status: 'COMPLETED', refunds: [] };
  w.p.refundError = '9113'; await w.call('/refund', { id: 'P1' }, 'pawel'); assert.match(w.db.rows.P1.refundResult.error, /jeszcze rozlicza/);
  w.p.refundError = '9999'; await w.call('/refund', { id: 'P1' }, 'pawel'); assert.match(w.db.rows.P1.refundResult.error, /kod 9999.*panelu PayU/);
  const n = world({}); n.db.add({ id: 'P1', externalId: 'PU1', status: 'paid' });
  const r = await n.call('/refund', { id: 'P1' }, 'pawel'); assert.equal(r.http, 400); assert.match(r.error, /nie jest podłączone.*Załatwione inaczej/);
  assert.ok(!n.db.calls.some(([name]) => name === 'admin_refund_begin'), 'zwrot nie zawisa jako „w trakcie”');
});
await t('zwrot zrobiony wprost w panelu PayU: zapisany po powiadomieniu', async () => {
  fresh(); const w = world(); w.db.add({ id: 'P1', externalId: 'PU1', status: 'paid' });
  w.p.orders.PU1 = { extOrderId: 'P1', status: 'COMPLETED', refunds: [{ status: 'FINALIZED', amount: 4000 }, { status: 'CANCELED', amount: '100' }, { status: 'FINALIZED', amount: '6000' }] };
  const raw = JSON.stringify({ orderId: 'PU1', extOrderId: 'P1', refund: { status: 'FINALIZED' } });
  await w.call('/notify/payu', raw, null, sign(raw)); assert.deepEqual(w.db.rows.P1.refundResult, { state: 'done', grosze: 10000 });
});
await t('zwroty w panelu PayU w kilku częściach i obok naszego: zawsze suma', async () => {
  fresh(); const w = world(); const raw = JSON.stringify({ orderId: 'PU1', extOrderId: 'P1', refund: { status: 'FINALIZED' } });
  w.db.add({ id: 'P1', externalId: 'PU1', status: 'paid', refund: { status: 'done', ref: null, grosze: 5000 } });
  w.p.orders.PU1 = { extOrderId: 'P1', status: 'COMPLETED', refunds: [{ status: 'FINALIZED', amount: 5000 }, { status: 'FINALIZED', amount: 15000 }] };
  await w.call('/notify/payu', raw, null, sign(raw)); assert.deepEqual(w.db.rows.P1.refundResult, { state: 'done', grosze: 20000 });
  Object.assign(w.db.rows.P1, { refund: { status: 'failed', ref: 'R1', grosze: 10000 } }); delete w.db.rows.P1.refundResult;
  w.p.orders.PU1.refunds = [{ extRefundId: 'R1', status: 'CANCELED', amount: 10000 }, { status: 'FINALIZED', amount: 4000 }];
  await w.call('/notify/payu', raw, null, sign(raw)); assert.deepEqual(w.db.rows.P1.refundResult, { state: 'done', grosze: 4000 });
  w.p.orders.PU1.refunds.pop(); w.db.rows.P1.refund.status = 'failed'; delete w.db.rows.P1.refundResult;
  await w.call('/notify/payu', raw, null, sign(raw)); assert.equal(w.db.rows.P1.refundResult, undefined, 'o tym samym nieudanym zwrocie nie piszemy drugi raz');
});
await t('powiadomienie ze złym podpisem zostawia ślad w dzienniku (bez treści)', async () => {
  fresh(); const w = world(); const raw = JSON.stringify({ order: { orderId: 'PU1' } });
  await w.call('/notify/payu', raw, null, {}); assert.equal(w.logs.length, 0, 'byle kto nie zapcha dziennika');
  await w.call('/notify/payu', raw, null, sign(raw, 'zly')); assert.deepEqual(w.logs, ['notify payu: bad signature']);
});
await t('token operatora: jeden na wiele pytań, odnawiany po wygaśnięciu i po odrzuceniu', async () => {
  fresh(); const w = world(); w.db.add({ id: 'P1', externalId: 'PU1' }); w.p.orders.PU1 = { extOrderId: 'P1', status: 'NEW', refunds: [] };
  await w.call('/check', { id: 'P1' }, 'ala'); await w.call('/check', { id: 'P1' }, 'ala'); assert.equal(w.p.logins, 1);
  w.p.expireToken = true; assert.equal((await w.call('/check', { id: 'P1' }, 'ala')).http, 200); assert.equal(w.p.logins, 2);
  world.clock += 43200 * 1000; await w.call('/check', { id: 'P1' }, 'ala'); assert.equal(w.p.logins, 3);
});
await t('stan dla właściciela: brak kluczy, złe klucze, gotowe; klient nie zobaczy', async () => {
  fresh(); assert.equal((await world().call('/status', {}, 'ala')).http, 400);
  assert.deepEqual((await world({}).call('/status', {}, 'pawel')).payu, { ready: false });
  const m = world(); assert.equal((await m.call('/status', {}, 'pawel')).mail, 'ok'); assert.equal(m.box.open, 0, 'połączenie z pocztą zamknięte');
  m.box.error = Object.assign(new Error('535 ala@example.com'), { code: 'EAUTH' }); assert.equal((await m.call('/status', {}, 'pawel')).mail, 'rejected');
  m.box.error = new Error('timeout ala@example.com'); assert.equal((await m.call('/status', {}, 'pawel')).mail, 'down'); assert.doesNotMatch(m.logs.join(), /example\.com/);
  m.box.on = false; const none = await m.call('/status', {}, 'pawel'); assert.equal(none.mail, 'none'); assert.equal(none.payu.ready, true);
  assert.deepEqual((await world({ ...ENV, clientSecret: 'zle' }).call('/status', {}, 'pawel')).payu, { ready: false, sandbox: true, rejected: true });
  assert.deepEqual((await world().call('/status', {}, 'pawel')).payu, { ready: true, sandbox: true });
  fresh(); const w = world(); w.p.down = true; const r = await w.call('/status', {}, 'pawel'); // the keys may be fine: do not make anybody change them
  assert.deepEqual([r.http, r.payu], [200, { ready: false, sandbox: true, down: true }]);
  assert.equal(payu({ ...ENV, env: 'production' }, fetch).sandbox, false);
  for (const e of [undefined, '', 'prod', 'PRODUCTION']) assert.equal(payu({ ...ENV, env: e }, fetch).sandbox, true);
});
await t('środowisko prawdziwe i testowe mają inne adresy', async () => {
  fresh(); const w = world({ ...ENV, env: 'production' }); await w.call('/start', { kind: 'voucher', id: 'V1', provider: 'payu' }, 'ala');
  assert.match(w.p.last.url, /^https:\/\/secure\.payu\.com\//); assert.equal(w.db.rows.P1.sandbox, false);
});
// ---------- Przelewy24 ----------
const shop = () => { fresh(); return world({}, P24); };
const buy = (w, method = 'blik', id = 'V1') => w.call('/start', { kind: 'voucher', id, provider: 'p24', method, terms: '2026-12-24' }, 'ala');
const wire = (t, extra = {}) => { const o = { merchantId: 2002, posId: 2002, sessionId: t.sessionId, amount: t.amount, originAmount: t.amount, currency: 'PLN', orderId: t.orderId, methodId: t.paymentMethod, statement: 'p24-ż/1', ...extra }; return JSON.stringify({ ...o, sign: hash({ ...o, crc: 'crc-tajne' }) }); };
const told = (t, extra = {}) => { const o = { orderId: t.orderId, sessionId: t.sessionId, refundsUuid: 'R1', merchantId: 2002, amount: t.amount, currency: 'PLN', status: 0, ...extra }; return JSON.stringify({ ...o, requestId: 'R1', timestamp: 1, sign: hash({ ...o, crc: 'crc-tajne' }) }); };
await t('Przelewy24, start: kwota, podpis, adresy i BLIK; klient dostaje link', async () => {
  const w = shop(); const r = await buy(w);
  assert.equal(r.http, 200); assert.equal(r.url, 'https://sandbox.przelewy24.pl/trnRequest/TK-P1'); assert.equal(r.payment.provider, 'p24');
  const o = w.z.registers[0];
  assert.deepEqual([o.merchantId, o.posId, o.sessionId, o.amount, o.currency, o.email, o.country, o.language, o.channel, o.timeLimit, o.waitForResult], [2002, 2002, 'P1', 10000, 'PLN', 'ala@example.com', 'PL', 'pl', 8192, 15, true]);
  assert.equal(o.urlReturn, 'https://strona.example/platnosc/?id=P1'); assert.equal(o.urlStatus, 'https://fn.example/payments/notify/p24');
  assert.deepEqual([w.db.rows.P1.externalId, w.db.rows.P1.sandbox], ['P1', true]);
});
await t('Przelewy24, start: Google Pay, karta i „inny sposób”; bez przelewu tradycyjnego', async () => {
  for (const [m, c] of [['gpay', 131072], ['card', 4096], ['any', 8195]]) { const w = shop(); await buy(w, m); assert.equal(w.z.registers[0].channel, c); }
});
await t('Przelewy24, start: metoda niewłączona, odrzucona albo lista nie działa', async () => {
  let w = shop(); w.z.methods = w.z.methods.filter((x) => x.id !== 265); await buy(w, 'gpay'); assert.equal(w.z.registers[0].channel, 8195);
  w = shop(); w.z.methods.find((x) => x.id === 218).status = false; await buy(w, 'card'); assert.equal(w.z.registers[0].channel, 8195);
  w = shop(); w.z.badChannel = 131072; assert.equal((await buy(w, 'gpay')).http, 200); assert.deepEqual(w.z.registers.map((x) => x.channel), [131072, 8195]);
  w = shop(); w.z.methods = null; await buy(w, 'gpay'); assert.equal(w.z.registers[0].channel, 131072);
});
await t('Przelewy24, start: brak adresu e-mail i za długi adres (nigdy go nie skracamy)', async () => {
  for (const email of [null, `${'a'.repeat(45)}@example.com`]) {
    const w = shop(); const old = w.d.rpc; w.d.rpc = async (n, a, u) => { const r = await old(n, a, u); return n === 'start_online_payment' ? { ...r, email } : r; };
    assert.equal((await buy(w)).http, 200); assert.equal(w.z.registers[0].email, 'saunazapiecek@gmail.com');
  }
});
await t('Przelewy24, start: zły klucz, zły CRC, awaria → zdanie dla klienta, sekrety nie trafiają do dziennika', async () => {
  for (const env of [{ ...P24, apiKey: 'zly' }, { ...P24, crc: 'zly' }]) {
    fresh(); const w = world({}, env); const r = await buy(w); assert.equal(r.http, 502); assert.match(r.error, /nie odpowiada/); assert.equal(w.db.rows.P1.status, 'failed');
    assert.match(w.logs.join(), /p24 register: http 40[01] Incorrect/); assert.doesNotMatch(w.logs.join() + JSON.stringify(r), /klucz-api|crc-tajne|zly/);
  }
  for (const env of [{ ...P24, crc: '' }, { ...P24, apiKey: undefined }, { ...P24, merchantId: '20o2' }, {}]) { fresh(); const w = world({}, env); assert.match((await buy(w)).error, /zapłać na miejscu/); }
  fresh(); assert.equal(p24({ ...P24, env: 'production' }, fetch).sandbox, false); assert.equal(p24({ ...P24, env: 'prod' }, fetch).sandbox, true);
});
await t('Przelewy24, wpłata: zatwierdzona raz, zaksięgowana z kwotą i metodą', async () => {
  for (const [id, w_] of [[154, 'blik'], [218, 'card'], [265, 'card'], [25, 'transfer'], [999, 'other']]) {
    const w = shop(); await buy(w); assert.equal((await w.call('/check', { id: 'P1' }, 'ala')).payment.status, 'started');
    w.z.pay('P1', id); assert.equal((await w.call('/check', { id: 'P1' }, 'ala')).payment.status, 'paid');
    assert.deepEqual(w.db.rows.P1.settled, { state: 'paid', grosze: 10000, currency: 'PLN', with: w_, opStatus: 'PAID', opMethod: String(id), externalId: 'P1' }); assert.equal(w.z.tx.P1.verified, 1);
  }
  const w = shop(); w.z.methods = null; await buy(w); w.z.pay('P1', 181); await w.call('/check', { id: 'P1' }, 'ala'); assert.equal(w.db.rows.P1.settled.with, 'blik', 'bez listy metod BLIK i tak rozpoznany');
});
await t('Przelewy24, wpłata niezatwierdzona nie opłaca bonu; próbujemy dalej', async () => {
  let w = shop(); await buy(w); w.z.pay('P1'); w.z.verifyError = 'no';
  assert.equal((await w.call('/check', { id: 'P1' }, 'ala')).http, 502); assert.equal(w.db.rows.P1.status, 'started');
  assert.equal((await w.call('/check', { id: 'P1' }, 'ala')).payment.status, 'paid');
  w = shop(); await buy(w); w.z.pay('P1'); w.z.verifyError = 'race'; // telefon i powiadomienie w tej samej chwili
  assert.equal((await w.call('/check', { id: 'P1' }, 'ala')).payment.status, 'paid');
  w = shop(); await buy(w); w.z.pay('P1', 154, 2); await w.call('/check', { id: 'P1' }, 'ala'); assert.equal(w.db.rows.P1.status, 'paid', 'zaksięgowana ręcznie w panelu'); assert.equal(w.z.tx.P1.verified, undefined);
});
await t('Przelewy24, bez wpłaty: czekamy, a po dwóch godzinach próba się kończy; oddane pieniądze to nie wpłata', async () => {
  const w = shop(); await buy(w); w.db.rows.P1.startedAt = new Date(world.clock).toISOString();
  world.clock += 119 * 60_000; await w.call('/check', { id: 'P1' }, 'ala'); assert.deepEqual([w.db.rows.P1.status, w.db.rows.P1.settled.opStatus], ['started', 'NEW']);
  w.z.tx.P1.status = 0; await w.call('/check', { id: 'P1' }, 'ala'); assert.equal(w.db.rows.P1.status, 'started');
  world.clock += 2 * 60_000; await w.call('/check', { id: 'P1' }, 'ala'); assert.deepEqual([w.db.rows.P1.status, w.db.rows.P1.settled.opStatus], ['cancelled', 'EXPIRED']);
  const x = shop(); await buy(x); x.z.pay('P1', 154, 3); await x.call('/check', { id: 'P1' }, 'ala'); assert.deepEqual([x.db.rows.P1.status, x.db.rows.P1.settled.opStatus], ['cancelled', 'RETURNED']);
});
await t('Przelewy24, druga próba: otwartej nie da się zamknąć, ale najpierw pytamy, czy nie jest opłacona', async () => {
  let w = shop(); await buy(w); const r = await buy(w, 'card');
  assert.equal(r.url, 'https://sandbox.przelewy24.pl/trnRequest/TK-P2'); assert.deepEqual([w.db.rows.P1.status, w.db.rows.P2.status, w.slept.length], ['started', 'started', 0]);
  w = shop(); await buy(w); w.z.pay('P1'); const p = await buy(w, 'card');
  assert.deepEqual([p.url, p.payment.id, p.payment.status, w.db.rows.P2.status], [undefined, 'P1', 'paid', 'failed']);
  w = shop(); await buy(w); w.z.down = true; assert.equal((await buy(w)).http, 502); assert.equal(Object.keys(w.z.tx).length, 1, 'bez odpowiedzi nie otwieramy drugiej');
  w = shop(); w.db.add({ id: 'P0', provider: 'p24', externalId: 'P0', sandbox: false }); w.db.seq = 5; // prawdziwa wpłata, a wpisane są klucze testowe
  assert.match((await buy(w)).error, /jeszcze się zamyka/);
  w = shop(); w.db.add({ id: 'P0', provider: 'payu', externalId: 'PU1' }); w.db.seq = 5; assert.match((await buy(w)).error, /jeszcze się zamyka/, 'PayU bez kluczy: nie wiemy, czy opłacona');
});
await t('Przelewy24, powiadomienie: tylko dobrze podpisane, a wpłatę i tak sprawdzamy u operatora', async () => {
  const w = shop(); await buy(w); w.z.pay('P1', 154, 0); const good = wire(w.z.tx.P1);
  for (const raw of ['', 'x', '{}', '[]', 'null', good.replace('10000', '1'), good.replace(/"sign":".{6}/, '"sign":"000000'), good.replace(/"sign":".+"/, '"sign":7')]) assert.equal((await w.call('/notify/p24', raw, null)).http, 401, raw);
  assert.ok(w.logs.includes('notify p24: bad signature')); assert.equal(w.db.rows.P1.settled, undefined);
  assert.equal((await w.call('/notify/p24', good, null)).http, 200); assert.equal(w.db.rows.P1.status, 'started');
  w.z.tx.P1.status = 1; assert.equal((await w.call('/notify/p24', good, null)).http, 200); assert.equal(w.db.rows.P1.status, 'paid'); assert.equal(w.z.tx.P1.verified, 1);
  await w.call('/notify/p24', good, null); assert.equal(w.z.tx.P1.verified, 1, 'powtórka nic nie zmienia');
});
await t('Przelewy24, powiadomienie szybsze niż zapis numeru i wpłata po czasie', async () => {
  fresh(); const w = world({}, { ...P24, env: 'production' }); w.db.add({ id: 'P1', provider: 'p24', status: 'new', sandbox: false });
  w.z.tx.P1 = { sessionId: 'P1', amount: 10000, currency: 'PLN', refunds: [] }; w.z.pay('P1');
  assert.equal((await w.call('/notify/p24', wire(w.z.tx.P1), null)).http, 200); assert.equal(w.db.rows.P1.status, 'paid'); assert.match(w.z.last.url, /^https:\/\/secure\.przelewy24\.pl\//);
  const x = shop(); await buy(x); x.db.rows.P1.status = 'cancelled'; x.z.pay('P1'); await x.call('/notify/p24', wire(x.z.tx.P1), null);
  assert.equal(x.db.rows.P1.settled.state, 'paid', 'o spóźnionych pieniądzach decyduje baza');
});
await t('Przelewy24, zwrot: zlecony raz, potwierdzony przez zegar, odrzucony i zrobiony w panelu', async () => {
  const w = shop(); await buy(w); w.z.pay('P1'); await w.call('/check', { id: 'P1' }, 'ala');
  const row = w.db.rows.P1; const tick = async () => { w.db.due = [{ ...row, close: false }]; await w.call('/tick', {}, null, { 'x-sync-secret': SECRET }); };
  assert.equal((await w.call('/refund', { id: 'P1' }, 'ala')).http, 400);
  assert.equal((await w.call('/refund', { id: 'P1', amount: 40 }, 'pawel')).refund.status, 'pending');
  assert.deepEqual([w.z.last.body.requestId, w.z.last.body.refundsUuid, w.z.last.body.urlStatus], ['R1', 'R1', 'https://fn.example/payments/notify/p24']);
  assert.deepEqual(w.z.last.body.refunds, [{ orderId: w.z.tx.P1.orderId, sessionId: 'P1', amount: 4000, description: 'Zwrot Bon podarunkowy nr 1001' }]);
  row.refund = { status: 'pending', ref: 'R1', grosze: 4000 }; await tick(); assert.deepEqual(row.refundResult, { state: 'pending' });
  w.z.tx.P1.refunds[0].status = 1; w.z.tx.P1.refunds.push({ requestId: '', amount: 1000, status: 1 }); await tick(); assert.deepEqual(row.refundResult, { state: 'done', grosze: 5000 }); // razem z panelem
  w.z.tx.P1.refunds = [{ requestId: 'R1', amount: 4000, status: 4 }]; row.refund = { status: 'pending', ref: 'R1', grosze: 4000 }; await tick(); assert.equal(row.refundResult.state, 'failed');
  assert.equal(w.z.calls.filter((c) => c === 'POST /transaction/refund').length, 1);
});
await t('Przelewy24, zwrot: zgubiona odpowiedź nie oddaje pieniędzy dwa razy', async () => {
  for (const refundsOff of [false, true]) {
    const w = shop(); await buy(w); w.z.pay('P1'); await w.call('/check', { id: 'P1' }, 'ala'); Object.assign(w.z, { refundsOff, lost: true });
    assert.equal((await w.call('/refund', { id: 'P1' }, 'pawel')).later, true); w.db.due = [{ ...w.db.rows.P1, close: false }];
    await w.call('/tick', {}, null, { 'x-sync-secret': SECRET }); assert.equal(w.z.tx.P1.refunds.length, 1); assert.deepEqual(w.db.rows.P1.refundResult, { state: 'pending' });
  }
});
await t('Przelewy24, zwrot bez włączonej usługi podglądu: wynik z podpisanego powiadomienia', async () => {
  const w = shop(); await buy(w); w.z.pay('P1'); await w.call('/check', { id: 'P1' }, 'ala'); w.z.refundsOff = true; const row = w.db.rows.P1; const tx = w.z.tx.P1;
  const posts = () => w.z.calls.filter((c) => c === 'POST /transaction/refund').length;
  await w.call('/refund', { id: 'P1' }, 'pawel'); assert.deepEqual(row.refundResult, { state: 'pending' }); assert.equal(posts(), 1);
  row.refund = { status: 'pending', ref: 'R1', grosze: 10000 }; delete row.refundResult; w.db.due = [{ ...row, close: false }];
  await w.call('/tick', {}, null, { 'x-sync-secret': SECRET }); assert.equal(row.refundResult, undefined); assert.equal(posts(), 1, 'czekamy, nie zlecamy drugi raz');
  assert.equal((await w.call('/notify/p24', told(tx).replace('"status":0', '"status":1'), null)).http, 401); assert.equal(row.refundResult, undefined);
  await w.call('/notify/p24', told(tx, { status: 1 }), null); assert.equal(row.refundResult.state, 'failed');
  row.refund = { status: 'pending', ref: 'R1', grosze: 10000 }; await w.call('/notify/p24', told(tx), null); assert.deepEqual(row.refundResult, { state: 'done', grosze: 10000 });
  tx.status = 3; row.refund = { status: 'pending', ref: 'R1', grosze: 10000 }; delete row.refundResult; w.db.due = [{ ...row, close: false }]; // powiadomienie zginęło
  await w.call('/tick', {}, null, { 'x-sync-secret': SECRET }); assert.deepEqual(row.refundResult, { state: 'done', grosze: 10000 });
});
await t('Przelewy24, wpłata po czasie i awaria przy zapisie: operator już milczy, więc zegar pyta sam', async () => {
  for (const lost of ['settle', 'verify']) {
    const w = shop(); await buy(w); const row = w.db.rows.P1; row.status = 'cancelled'; w.z.pay('P1');
    if (lost === 'verify') w.z.verifyError = 'no';
    else { const old = w.d.rpc; let broken = true; w.d.rpc = (n, a, u) => { if (n === 'payment_settle' && broken) { broken = false; throw new Error('deadlock'); } return old(n, a, u); }; }
    assert.ok((await w.call('/notify/p24', wire(w.z.tx.P1), null)).http >= 500); assert.equal(row.settled, undefined);
    if (lost === 'verify') w.z.tx.P1.status = 2; // przyjęli nasze potwierdzenie, tylko odpowiedź zginęła
    assert.equal(w.z.tx.P1.status, 2);
    w.db.due = [{ ...row, close: false }]; const r = await w.call('/tick', {}, null, { 'x-sync-secret': SECRET });
    assert.deepEqual([r.checked, r.failed, row.settled?.state, row.settled?.grosze], [1, 0, 'paid', 10000], lost);
  }
});
await t('Przelewy24, wynik zwrotu przychodzi, gdy operator akurat nie odpowiada: podpisana wiadomość wystarcza', async () => {
  for (const [status, state] of [[0, 'done'], [1, 'failed']]) {
    const w = shop(); await buy(w); w.z.pay('P1'); await w.call('/check', { id: 'P1' }, 'ala'); const row = w.db.rows.P1;
    row.refund = { status: 'pending', ref: 'R1', grosze: 4000 }; const raw = told(w.z.tx.P1, { status, amount: 4000 }); w.z.down = true;
    assert.equal((await w.call('/notify/p24', raw, null)).http, 200); assert.equal(row.refundResult.state, state);
  }
  const w = shop(); await buy(w); w.z.pay('P1'); await w.call('/check', { id: 'P1' }, 'ala'); w.db.rows.P1.refund = { status: 'pending', ref: 'R1', grosze: 4000 };
  w.db.due = [{ ...w.db.rows.P1, close: false }]; w.z.down = true;
  assert.equal((await w.call('/tick', {}, null, { 'x-sync-secret': SECRET })).failed, 1); assert.equal(w.db.rows.P1.refundResult, undefined, 'bez wiadomości awaria nic nie zmienia');
});
await t('Przelewy24, zwrot: „zwrócona” u operatora nie zastępuje zwrotu, którego jeszcze nie zleciliśmy', async () => {
  const w = shop(); await buy(w); w.z.pay('P1'); await w.call('/check', { id: 'P1' }, 'ala'); Object.assign(w.z, { refundsOff: true }); w.z.tx.P1.status = 3;
  await w.call('/refund', { id: 'P1' }, 'pawel');
  assert.equal(w.z.calls.filter((c) => c === 'POST /transaction/refund').length, 1); assert.deepEqual(w.db.rows.P1.refundResult, { state: 'pending' });
});
await t('Przelewy24, zwrot: brak środków, za duża kwota, nieznany powód, obce konto, brak kluczy', async () => {
  const no = (message) => [409, { error: [{ orderId: 1, status: false, message }], code: 409 }];
  for (const [answer, text] of [[no('Insufficient funds available'), /Za mało środków/], [no('The amount of refund exceeds available amount for the transaction'), /za duża/], [no('Transaction in wrong status - cannot refund'), /nie może teraz/],
    [[401, { error: 'Incorrect authentication', code: 401 }], /panelu Przelewy24.*Załatwione inaczej/], [[400, { error: 'Invalid input parameters', code: 400 }], /kod 400/]]) {
    const w = shop(); await buy(w); w.z.pay('P1'); await w.call('/check', { id: 'P1' }, 'ala'); w.z.refundError = answer; await w.call('/refund', { id: 'P1' }, 'pawel'); assert.match(w.db.rows.P1.refundResult.error, text);
  }
  const w = shop(); w.db.add({ id: 'P7', provider: 'p24', externalId: 'P7', status: 'paid' }); await w.call('/refund', { id: 'P7' }, 'pawel'); assert.match(w.db.rows.P7.refundResult.error, /nie zna tej wpłaty/);
  fresh(); const n = world(ENV, {}); n.db.add({ id: 'P1', provider: 'p24', externalId: 'P1', status: 'paid' }); assert.match((await n.call('/refund', { id: 'P1' }, 'pawel')).error, /Konto Przelewy24 nie jest podłączone/);
});
await t('Przelewy24, stan dla właściciela: osobno dla każdego operatora', async () => {
  fresh(); const s = async (env, env24, set = () => {}) => { const w = world(env, env24); set(w); return await w.call('/status', {}, 'pawel'); };
  let r = await s({}, P24); assert.deepEqual([r.payu, r.p24], [{ ready: false }, { ready: true, sandbox: true }]);
  r = await s(ENV, { ...P24, apiKey: 'zly' }); assert.deepEqual([r.payu, r.p24], [{ ready: true, sandbox: true }, { ready: false, sandbox: true, rejected: true }]);
  r = await s(ENV, P24, (w) => { w.z.down = true; }); assert.deepEqual([r.http, r.payu.ready, r.p24], [200, true, { ready: false, sandbox: true, down: true }]);
});
const BUY = { id: 'P1', kind: 'voucher', provider: 'payu', sandbox: false, amount: 200, paidAt: '2026-12-23T23:30:00Z', terms: '2026-12-24', email: 'ola@example.com', name: 'Ola Lis',
  number: 1023, title: 'Bon <200>', validUntil: '2027-06-24', paidWith: 'blik', service: null, people: 1 };
const DOCS = PAGES.map((p) => pageBody(site(p), p));
await t('potwierdzenie zakupu: dane zakupu i pełna treść dokumentów, bez kodu bonu', async () => {
  const m = letter(BUY, DOCS);
  assert.equal(m.replyTo, 'saunazapiecek@gmail.com'); // the letter invites to answer it
  assert.equal(m.to, 'ola@example.com'); assert.equal(m.subject, 'Potwierdzenie zakupu: bon podarunkowy nr 1023');
  for (const x of ['Cześć, Ola!', 'Bon podarunkowy nr 1023: Bon <200>', '200,00 zł', '24 grudnia 2026 r., BLIK, operator PayU', 'do 24 czerwca 2027 r.', 'co najmniej do 7 stycznia 2027 r.', 'wersji z 24 grudnia 2026 r.',
    'NIP 5273097538', 'ul. Podgórna 11', '793 463 105', 'Regulamin aplikacji i usług', 'Zasady bonów i karnetów', 'Reklamacje']) assert.ok(m.text.replaceAll('\u00a0', ' ').includes(x), x);
  assert.ok(m.html.includes('Bon &lt;200&gt;') && !m.html.includes('<200>'));
  assert.doesNotMatch(m.text, /<\/?[a-z]+>|&(nbsp|amp|lt);/); assert.doesNotMatch(m.html, /<script|class=|href="[/#]|undefined|null/);
  assert.ok(Buffer.byteLength(m.html) < 100000, 'dłuższy list Gmail ucina'); assert.ok(m.html.includes('href="https://sauna-zapiecek.expo.app/reklamacje/'));
});
await t('potwierdzenie zakupu: bon na usługę, karnet, próba', async () => {
  assert.match(letter({ ...BUY, title: 'Masaż', service: 'Masaż relaksacyjny', people: 2 }, DOCS).text, /Na co: Masaż relaksacyjny, dla 2 osób, jedna wizyta/);
  assert.match(letter({ ...BUY, title: 'Relaks dla dwojga', service: 'Masaż relaksacyjny', minutes: 60, people: 2, evening: true }, DOCS).text,
    /Na co: Masaż relaksacyjny, 60 min, dla 2 osób, jedna wizyta, razem z wejściem na saunę tego samego dnia/);
  assert.match(letter({ ...BUY, kind: 'pass', service: 'Masaż relaksacyjny', minutes: 60, entries: 5 }, DOCS).text, /5 wejść: Masaż relaksacyjny, 60 min/);
  // an evening in the sauna cannot be booked in the app
  assert.match(letter({ ...BUY, kind: 'pass', service: 'Wieczór w saunie', entries: 5 }, DOCS).text.split('Poniżej jest pełna treść')[0], /wejścia do sauny wykorzystasz na miejscu/);
  const k = letter({ ...BUY, kind: 'pass', number: 501, title: '5 masaży', service: 'Masaż relaksacyjny', entries: 5, paidWith: 'card', sandbox: true }, DOCS);
  assert.equal(k.subject, '[PRÓBA] Potwierdzenie zakupu: karnet nr 501'); assert.match(k.text, /5 wejść: Masaż relaksacyjny/); assert.match(k.text, /To była próba/); assert.match(k.text, /Moje karnety/);
  for (const [n, x] of [[2, '2 wejścia'], [12, '12 wejść'], [22, '22 wejścia'], [25, '25 wejść']]) assert.ok(letter({ ...BUY, kind: 'pass', entries: n }, DOCS).text.includes(x), x);
});
await t('strona bez treści (awaria, pusty plik) nie trafia do listu', async () => {
  for (const x of ['', '<h1>404</h1>', '<main>krótko</main>']) assert.throws(() => pageBody(x, '/regulamin/'), /no text/);
  assert.equal(plain('<p>a&nbsp;b &amp; c</p><ul><li>raz</li></ul><a href="https://x.pl/">tu</a>'), 'a b & c\n\n- raz\ntu (https://x.pl/)');
});
await t('zegar wysyła potwierdzenia i zapisuje wynik każdego osobno', async () => {
  fresh(); const w = world(); w.db.receipts = [BUY, { ...BUY, id: 'P2', email: null }, { ...BUY, id: 'P3', email: 'iza@example.com' }];
  const r = await w.call('/tick', {}, null, { 'x-sync-secret': SECRET });
  assert.deepEqual([r.http, r.sent], [200, 2]); assert.deepEqual(w.box.sent.map((m) => m.to), ['ola@example.com', 'iza@example.com']); assert.equal(w.box.open, 0);
  assert.deepEqual(w.db.results, { P1: [true, null, false], P2: [false, 'Klient nie ma adresu e-mail.', true], P3: [true, null, false] });
});
await t('potwierdzenie nie idzie, gdy na stronie jest inna wersja regulaminu niż zaakceptowana', async () => {
  fresh(); const w = world(); w.db.receipts = [{ ...BUY, terms: '2026-11-01' }, { ...BUY, id: 'P2' }];
  const r = await w.call('/tick', {}, null, { 'x-sync-secret': SECRET });
  assert.deepEqual([r.sent, w.box.sent.length], [1, 1]);
  assert.deepEqual(w.db.results, { P1: [false, 'Regulamin na stronie ma inną datę niż ten, który klient zaakceptował.', false], P2: [true, null, false] });
});
await t('Gmail chwilowo nie wpuszcza (454): to nie jest złe hasło', async () => {
  const busy = { code: 'EAUTH', responseCode: 454, response: '454 4.7.0 Too many login attempts, please try again later' };
  assert.deepEqual(mailProblem(busy), { text: 'Poczta na razie nie przyjmuje więcej wiadomości.', stop: false });
  assert.equal(mailProblem({ code: 'EAUTH', responseCode: 535 }).text, 'Poczta odrzuciła hasło aplikacji.');
  fresh(); const w = world(); w.box.error = Object.assign(new Error('454'), busy); assert.equal((await w.call('/status', {}, 'pawel')).mail, 'down');
});
await t('potwierdzenia: brak poczty, złe hasło, zły adres, strona nie działa; płatności sprawdzane dalej', async () => {
  const tick = async (set) => {
    fresh(); const w = world(); set(w); w.db.receipts = [BUY]; w.p.orders.PU1 = { extOrderId: 'A', status: 'COMPLETED', totalAmount: '10000', currencyCode: 'PLN', value: 'blik', refunds: [] };
    w.db.due = [{ ...w.db.add({ id: 'A', externalId: 'PU1' }), close: false }]; const r = await w.call('/tick', {}, null, { 'x-sync-secret': SECRET });
    assert.equal(r.http, 200); assert.equal(w.db.rows.A.status, 'paid'); assert.equal(w.box.open, 0); assert.doesNotMatch(w.logs.join(), /example\.com/); return w.db.results.P1;
  };
  assert.deepEqual(await tick((w) => { w.box.on = false; }), [false, 'Poczta aplikacji nie jest podłączona.', false]);
  assert.deepEqual(await tick((w) => { w.box.error = Object.assign(new Error('535'), { code: 'EAUTH' }); }), [false, 'Poczta odrzuciła hasło aplikacji.', false]);
  assert.deepEqual(await tick((w) => { w.box.error = Object.assign(new Error('ola@example.com'), { code: 'EENVELOPE', responseCode: 550, response: '550 5.1.1 no such user ola@example.com' }); }), [false, 'Adres e-mail klienta nie działa.', true]);
  assert.deepEqual(await tick((w) => { w.box.siteDown = true; }), [false, 'Nie udało się pobrać regulaminu ze strony.', false]);
  assert.equal(await tick((w) => { const old = w.d.rpc; w.d.rpc = async (n, ...a) => { if (n === 'payment_receipts_due') throw new Error('db'); return old(n, ...a); }; }), undefined);
  assert.deepEqual(mailProblem({ code: 'EENVELOPE', response: '550 5.4.5 Daily user sending limit exceeded' }), { text: 'Poczta na razie nie przyjmuje więcej wiadomości.', stop: false });
});
await t('zła metoda, zła ścieżka, zła treść, zapytanie wstępne przeglądarki', async () => {
  const w = world();
  assert.equal((await handle(new Request('http://x/payments/start'), w.d)).status, 405);
  const o = await handle(new Request('http://x/payments/start', { method: 'OPTIONS' }), w.d); assert.equal(o.status, 204); assert.match(o.headers.get('access-control-allow-headers'), /authorization/);
  assert.equal((await w.call('/nic', {}, 'ala')).http, 404); assert.equal((await w.call('/start', 'nie-json', 'ala')).http, 400);
});
console.log(`payments: ${ok} OK`);
