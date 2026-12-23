// node --experimental-strip-types --import ./tests/register.mjs tests/payments.test.mjs
// Online payments in the app (0087): parsing, choosing how to pay, asking the server after coming back, the example mode.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
globalThis.__ZAPIECEK_MODE__ = 'demo';
const { ApiError, functionError, initBackend } = await import('../src/backend.ts');
const P = await import('../src/payments.ts');
const V = await import('../src/vouchers.ts');
const K = await import('../src/passes.ts');
const { DOCS_VERSION } = await import('../src/config.ts');
await initBackend();

let ok = 0;
const t = async (name, fn) => { await fn(); ok++; console.log('ok', name); };
const fails = async (fn, re) => assert.rejects(fn, (e) => e instanceof ApiError && re.test(e.message));

await t('odpowiedź serwera: pełna, uboga i dziwna', () => {
  const p = P.parsePayment({ id: 'a', kind: 'pass', itemId: 'b', provider: 'payu', method: 'gpay', amount: 316, status: 'paid', problem: false, waiting: false, createdAt: 'x' });
  assert.deepEqual([p.kind, p.itemId, p.method, p.amount, p.status, p.problem], ['pass', 'b', 'gpay', 316, 'paid', false]);
  const q = P.parsePayment({ id: 'a', status: 'started' });
  assert.deepEqual([q.amount, q.waiting, q.problem, q.itemId, q.method], [null, false, false, null, 'any']);
  // an unknown word from a newer database is never „paid”
  assert.equal(P.parsePayment({ id: 'a', status: 'settled' }).status, 'started');
  assert.equal(P.parsePayment(null), null);
  assert.equal(P.parsePayment({}), null);
});

await t('klient akceptuje tę wersję regulaminu, która jest na stronie', () => {
  const day = `${new Intl.DateTimeFormat('pl-PL', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${DOCS_VERSION}T12:00:00Z`))} r.`;
  for (const page of ['regulamin', 'bony-i-karnety'])
    assert.ok(readFileSync(new URL(`../../site/${page}/index.html`, import.meta.url), 'utf8').includes(`<p class="date">Wersja z ${day}`), `${page}: ${day}`);
});

await t('lista operatorów: tylko znani, stara baza nie podaje nic', () => {
  assert.deepEqual(P.parseProviders(['payu', 'nowy', 7, 'p24']), ['payu', 'p24']);
  for (const v of [undefined, null, 'payu', {}]) assert.deepEqual(P.parseProviders(v), []);
});

await t('wybór sposobu: domyślnie BLIK, a bez płatności online „na miejscu”', () => {
  const all = { online: ['payu'], transfer: true };
  assert.equal(P.payWay(null, all), 'blik');
  assert.equal(P.payWay('gpay', all), 'gpay');
  assert.equal(P.payWay('transfer', all), 'transfer');
  assert.equal(P.payWay(null, { online: [], transfer: true }), 'onsite');
  // the owner has switched something off in the meantime
  assert.equal(P.payWay('blik', { online: [], transfer: true }), 'onsite');
  assert.equal(P.payWay('transfer', { online: ['payu'], transfer: false }), 'blik');
  assert.equal(P.payWay('blik', { ...all, onsiteOnly: true }), 'onsite');
  assert.ok(P.isOnline('any') && !P.isOnline('onsite') && !P.isOnline('transfer'));
});

await t('co pokazuje ekran płatności', () => {
  const p = (x) => P.parsePayment({ id: 'a', status: 'started', ...x });
  assert.equal(P.payPhase(p({}), 0), 'checking');
  assert.equal(P.payPhase(p({}), 3), 'unfinished');
  assert.equal(P.payPhase(p({ waiting: true }), 9), 'bank');
  assert.equal(P.payPhase(p({ status: 'paid' }), 1), 'paid');
  assert.equal(P.payPhase(p({ status: 'paid', problem: true }), 1), 'problem');
  assert.equal(P.payPhase(p({ status: 'cancelled' }), 1), 'refused');
  assert.equal(P.payPhase(p({ status: 'failed' }), 1), 'refused');
});

await t('pytanie serwera: najpierw często, potem rzadziej, na końcu wcale', () => {
  const gaps = []; for (let n = 1; P.nextCheck(n) !== null; n++) gaps.push(P.nextCheck(n));
  const total = gaps.reduce((a, b) => a + b, 0);
  assert.ok(gaps[0] <= 3000 && gaps.at(-1) >= 8000, 'odstępy rosną');
  assert.ok(gaps.length <= 40 && total >= 120000 && total <= 600000, `razem ${total} ms, ${gaps.length} pytań`);
});

await t('strona operatora: tylko https, otwiera się sama raz, potem na przycisk', () => {
  for (const bad of ['http://pay.example', 'javascript:alert(1)', 'saunazapiecek://x', '', null, 5]) { P.keepPage('zly', bad); assert.equal(P.hasPage('zly'), false, String(bad)); }
  P.keepPage('a', 'https://pay.example/1');
  assert.equal(P.firstOpen('a'), true);
  assert.equal(P.firstOpen('a'), false);
  assert.equal(P.hasPage('a'), true);
  P.dropPage('a');
  assert.equal(P.hasPage('a'), false);
  assert.equal(P.firstOpen('a'), false);
});

await t('strona Przelewy24 jest na jeden raz: po otwarciu znika przycisk, nieudane otwarcie ją zostawia', async () => {
  const opened = []; let broken = true;
  globalThis.__OPENED__ = (url) => { if (broken) throw new Error('brak przeglądarki'); opened.push(url); };
  const warn = console.warn; console.warn = () => {};
  P.keepPage('r', 'https://p24.example/1', 'p24');
  await fails(() => P.openPage('r'), /Nie udało się otworzyć strony/);
  assert.equal(P.hasPage('r'), true);
  broken = false; console.warn = warn;
  await P.openPage('r');
  assert.equal(P.hasPage('r'), false);
  await P.openPage('r'); // nie ma już czego otwierać
  P.keepPage('s', 'https://payu.example/1', 'payu');
  await P.openPage('s');
  assert.equal(P.hasPage('s'), true, 'strona PayU otworzy się jeszcze raz');
  assert.deepEqual(opened, ['https://p24.example/1', 'https://payu.example/1']);
  P.dropPage('s'); delete globalThis.__OPENED__;
});

await t('do kiedy czeka zamówienie', () => {
  const until = P.payUntil('2026-12-23T18:00:00Z', 48);
  assert.equal(until.toISOString(), '2026-12-25T18:00:00.000Z');
  assert.equal(P.payUntil('', 48), null);
  assert.equal(P.payUntil('2026-12-23T18:00:00Z', null), null);
  assert.equal(P.hoursText(1), '1 godzinę');
  assert.equal(P.hoursText(24), '24 godziny');
  assert.equal(P.hoursText(48), '48 godzin');
});

await t('błąd funkcji serwerowej: zdanie z serwera, a nie kod', async () => {
  const http = (status, body) => ({ message: 'Edge Function returned a non-2xx status code', context: { status, json: async () => body } });
  assert.equal((await functionError(http(400, { error: 'To zamówienie jest już opłacone.' }))).message, 'To zamówienie jest już opłacone.');
  for (const e of [http(404, { code: 'NOT_FOUND' }), http(500, { error: 'path' }), { message: 'x', context: { status: 502, json: async () => { throw new Error('html'); } } }])
    assert.match((await functionError(e)).message, /chwilowo niedostępn/);
  assert.match((await functionError({ message: 'Failed to send a request to the Edge Function', context: new TypeError('Network request failed') })).message, /Brak połączenia/);
});

await V.loadShop(); await K.loadPassShop();
const form = { offerId: null, amount: '120', recipientName: '', fromName: '', message: '', payChoice: 'online' };
let bon;
await t('przykład: sklepy podają operatora i czas na zapłatę', () => {
  assert.deepEqual(V.getVoucherState().shop.payOnline, ['payu']);
  assert.equal(V.getVoucherState().shop.payHours, 48);
  assert.deepEqual(K.getPassState().payOnline, ['payu']);
  assert.equal(K.getPassState().payHours, 48);
});
await t('przykład: bon „Zapłać teraz” staje się aktywny dopiero po potwierdzeniu', async () => {
  bon = await V.orderVoucher(form);
  assert.deepEqual([bon.payChoice, bon.state, bon.code], ['online', 'pending', null]);
  assert.equal(P.termsAccepted(bon.id), false);
  await fails(() => P.beginPayment('voucher', bon.id, 'payu', 'blik'), /Zaznacz zgodę na regulamin/);
  P.acceptTerms(bon.id);
  assert.equal(P.termsAccepted(bon.id), true);
  let p = await P.beginPayment('voucher', bon.id, 'payu', 'blik');
  assert.deepEqual([p.status, p.amount, p.itemId], ['started', 120, bon.id]);
  let n = 0;
  while (p.status === 'started' && n < 10) { p = await P.checkPayment(p.id); n++; }
  assert.ok(n >= 2, 'nie od razu');
  assert.equal(p.status, 'paid');
  await V.loadMyVouchers(true);
  const mine = V.getVoucherState().mine.find((x) => x.id === bon.id);
  assert.deepEqual([mine.state, mine.paidWith, !!mine.code], ['active', 'blik', true]);
});
await t('przykład: drugi raz tego samego nie da się opłacić', () => fails(() => P.beginPayment('voucher', bon.id, 'payu', 'card'), /już opłacone/));
await t('przykład: nie ma płatności za cudze, anulowane i nieznane', async () => {
  P.acceptTerms('nie-ma');
  await fails(() => P.beginPayment('voucher', 'nie-ma', 'payu', 'blik'), /Nie ma takiego zamówienia/);
  const v = await V.orderVoucher(form);
  await V.cancelMyOrder(v.id); P.acceptTerms(v.id);
  await fails(() => P.beginPayment('voucher', v.id, 'payu', 'blik'), /anulowane/);
  await fails(() => P.checkPayment('nie-ma'), /Nie ma takiej płatności/);
});
await t('przykład: bon i karnet u masażysty tylko na miejscu', async () => {
  await V.voucherAdmin.setOfferVisible('vo-ania-150', true);
  await fails(() => V.orderVoucher({ ...form, offerId: 'vo-ania-150' }), /na miejscu/);
  const id = await K.passAdmin.saveOffer({ title: 'Karnet u Ani', description: '', serviceId: 's-relaks', variantId: null, entries: 5, price: '700', validMonths: 3, visible: true, providerId: 't-ania' });
  await fails(() => K.orderPass(id, 'online'), /na miejscu/);
  await fails(() => K.orderPass(id, 'transfer'), /u masażysty opłacisz na miejscu/);
});
await t('przykład: karnet opłacony Google Pay', async () => {
  const k = await K.orderPass('po-sauna-5', 'online');
  P.acceptTerms(k.id);
  let p = await P.beginPayment('pass', k.id, 'payu', 'gpay');
  // „płatność w toku” is visible on the pass before the bank answers
  p = await P.checkPayment(p.id);
  await K.loadMyPasses(true);
  assert.equal(K.getPassState().mine.find((x) => x.id === k.id).payment?.id, p.id);
  for (let n = 0; p.status === 'started' && n < 10; n++) p = await P.checkPayment(p.id);
  await K.loadMyPasses(true);
  const mine = K.getPassState().mine.find((x) => x.id === k.id);
  assert.deepEqual([p.status, mine.state, mine.paidWith, mine.payment], ['paid', 'active', 'card', null]);
});

await t('przykład: „zapłacę jednak na miejscu”, ale nie wtedy, gdy bank już pracuje', async () => {
  const v = await V.orderVoucher(form);
  await P.payOnsite('voucher', v.id);
  await V.loadMyVouchers(true);
  assert.equal(V.getVoucherState().mine.find((x) => x.id === v.id).payChoice, 'onsite');
  P.acceptTerms(v.id);
  const p = await P.beginPayment('voucher', v.id, 'payu', 'blik');
  await P.checkPayment(p.id);
  await fails(() => P.payOnsite('voucher', v.id), /w toku/);
  await fails(() => P.payOnsite('voucher', bon.id), /nie czeka już/);
  await V.cancelMyOrder(v.id);
});

await t('Panel: stan wpłaty jednym zdaniem', async () => {
  const x = (o) => P.paymentState({ ...P.parseAdminPayment({ id: '1', status: 'paid', amount: 80.5 }), ...o });
  assert.deepEqual(x({}), { text: 'Zapłacone', tone: 'ok' });
  assert.equal(x({ problem: 'double' }).text, 'Do wyjaśnienia');
  assert.equal(x({ problem: 'double', resolvedAt: '2026-12-23' }).text, 'Zapłacone · wyjaśnione');
  assert.equal(x({ problem: 'double', refundStatus: 'requested', refundAmount: 20 }).text, 'Zwrot 20 zł w trakcie');
  assert.equal(x({ refundStatus: 'done' }).text, 'Zwrócono 80,50 zł');
  assert.equal(x({ problem: 'double', refundStatus: 'failed' }).text, 'Do wyjaśnienia');
  assert.match(x({ status: 'started' }).text, /nie dokończył/);
  assert.deepEqual(['onsite', 'transfer', 'online', null].map(P.choiceText), ['płatność na miejscu', 'przelew', 'płatność online', 'płatność na miejscu']);
});

await t('Panel: potwierdzenie zakupu e-mailem', () => {
  const x = (o) => P.receiptState(P.parseAdminPayment({ id: '1', status: 'paid', amount: 80, ...o }));
  assert.equal(x({}), null, 'stara baza i wpłaty bez potwierdzenia: nic nie piszemy');
  assert.equal(x({ receipt: 'cos-nowego' }), null);
  assert.deepEqual(x({ receipt: 'sent' }), { text: 'Potwierdzenie zakupu wysłane e-mailem', bad: false, again: true });
  assert.deepEqual(x({ receipt: 'waiting' }), { text: 'Potwierdzenie zakupu wyślemy e-mailem za kilka minut', bad: false, again: false });
  assert.match(x({ receipt: 'waiting', receiptError: 'Serwer poczty nie odpowiada.' }).text, /jeszcze nie wyszło: Serwer poczty nie odpowiada\. Spróbujemy ponownie/);
  const f = x({ receipt: 'failed', receiptError: 'Adres e-mail klienta nie działa.' });
  assert.match(f.text, /nie wyszło: Adres e-mail klienta nie działa\. Wyślij je/); assert.deepEqual([f.bad, f.again], [true, true]);
});
await t('Panel: stan operatorów i poczty z serwera, każdy osobno', () => {
  const none = { ready: false, sandbox: false, rejected: false, down: false };
  assert.deepEqual(P.parseServer({ payu: { ready: true, sandbox: true }, p24: { ready: false, down: true }, mail: 'ok' }),
    { payu: { ...none, ready: true, sandbox: true }, p24: { ...none, down: true }, mail: 'ok' });
  for (const [mail, want] of [['rejected', 'rejected'], ['none', 'none'], ['down', 'down'], ['cos', 'none'], [undefined, 'none']]) assert.equal(P.parseServer({ mail }).mail, want);
  for (const v of [null, undefined, {}, { payu: null, p24: 'tak' }]) assert.deepEqual(P.parseServer(v), { payu: none, p24: none, mail: 'none' });
});
await t('Panel: ustawienia z bazy, także starszej, bez Przelewy24', () => {
  assert.deepEqual(P.parseSettings({ payu: 'on', p24: 'test', expireHours: 24 }), { payu: 'on', p24: 'test', expireHours: 24 });
  assert.deepEqual(P.parseSettings({ payu: 'on', expireHours: 24 }), { payu: 'on', p24: 'off', expireHours: 24 });
  for (const v of [null, {}, { payu: true, p24: 'tak' }]) assert.deepEqual(P.parseSettings(v), { payu: 'off', p24: 'off', expireHours: 48 });
});

await t('Panel: klientom nie da się włączyć płatności, które nie zadziałają', () => {
  const none = { ready: false, sandbox: false, rejected: false, down: false }, ok = { ...none, ready: true };
  for (const [id, name] of [['payu', 'PayU'], ['p24', 'Przelewy24']]) {
    const says = (mode, op, re, app) => { const m = P.modeBlock(id, mode, op, app); assert.match(m, re); assert.ok(m.includes(name), m); };
    assert.equal(P.modeBlock(id, 'on', ok), null);
    assert.equal(P.modeBlock(id, 'test', { ...ok, sandbox: true }), null);
    says('on', { ...ok, sandbox: true }, /na niby/);
    says('on', null, /Sprawdź połączenie/);
    says('test', { ...none, down: true }, /Sprawdź połączenie/);
    says('test', { ...none, rejected: true }, /kluczy/);
    says('test', none, /nie jest jeszcze podłączone/);
    assert.equal(P.modeBlock(id, 'off', null), null);
    // the preview works on the live database but cannot ask the operator; the example has nothing to protect
    says('on', none, /w aplikacji na telefonie/, 'preview');
    assert.equal(P.modeBlock(id, 'off', null, 'preview'), null);
    assert.equal(P.modeBlock(id, 'on', { ...ok, sandbox: true }, 'demo'), null);
  }
  assert.match(P.modeBlock('p24', 'on', { ...none, rejected: true }), /„Adres IP”/);
  assert.doesNotMatch(P.modeBlock('payu', 'on', { ...none, rejected: true }), /Adres IP/);
});

await t('Panel: wpłata z bazy ze wszystkimi polami i bez nich', () => {
  assert.deepEqual([true, false, undefined, 'tak'].map((refundStuck) => P.parseAdminPayment({ id: '1', refundStuck }).refundStuck), [true, false, false, false]);
  const a = P.parseAdminPayment({ id: '1', kind: 'voucher', label: 'Bon nr 5', provider: 'payu', amount: '80.5', method: 'blik', status: 'paid', problem: 'double', refundStatus: 'failed', refundError: 'Brak środków', balance: 20 });
  assert.deepEqual([a.amount, a.problem, a.refundStatus, a.refundError, a.balance, a.client, a.sandbox], [80.5, 'double', 'failed', 'Brak środków', 20, null, false]);
  assert.match(P.problemText(a), /już opłacone/);
  assert.ok(P.problemText({ ...a, problem: 'cos-nowego' }).length > 10, 'nieznany powód też ma opis');
  for (const x of ['amount', 'missing', 'double', 'cancelled', 'activation', 'item_cancelled']) assert.ok(P.problemText({ ...a, problem: x }).length > 10, x);
});
await t('Panel: bon już ważny, a wpłata czeka → nie każemy go drugi raz opłacać', () => {
  const a = P.parseAdminPayment({ id: '1', kind: 'voucher', amount: 100, status: 'paid', problem: 'activation' });
  assert.match(P.problemText(a), /Oznacz go jako opłacony/);
  for (const itemStatus of ['active', 'used']) for (const problem of ['activation', 'amount']) assert.match(P.problemText({ ...a, itemStatus, problem }), /już opłacony.*Załatwione inaczej/);
  assert.equal(P.parseAdminPayment({ id: '1', itemStatus: 'active' }).itemStatus, 'active');
});
await t('Panel: proponowany zwrot to niewykorzystana część bonu', () => {
  const a = P.parseAdminPayment({ id: '1', kind: 'voucher', amount: 200, status: 'paid', problem: 'item_cancelled', balance: 80 });
  assert.equal(P.refundHint(a), 80);
  assert.equal(P.refundHint({ ...a, balance: null }), 200);
  assert.equal(P.refundHint({ ...a, problem: 'double' }), 200); // the second payment for the same voucher goes back whole
  assert.equal(P.refundHint({ ...a, balance: 0 }), null); // everything used: no amount is suggested, the owner decides
  const k = P.parseAdminPayment({ id: '2', kind: 'pass', amount: 765, status: 'paid', problem: 'item_cancelled', balance: 153, entries: 5, left: 1 });
  assert.deepEqual([P.refundHint(k), k.entries, k.left], [153, 5, 1]);
  assert.match(P.usedText(k), /Wykorzystano 4 z 5 wejść.*153 zł/);
  assert.match(P.usedText(a), /Na bonie zostało 80 zł/);
  assert.match(P.usedText({ ...a, balance: 0 }), /w całości/);
  assert.equal(P.usedText({ ...a, balance: 200 }), null);
  assert.equal(P.usedText({ ...a, problem: 'double' }), null);
  assert.deepEqual(P.parseRefund('80,50', 200), { amount: 80.5 });
  for (const bad of ['', '0', 'abc', '201', '-5', '1,234']) assert.ok(P.parseRefund(bad, 200).error, bad);
});
await t('Panel, przykład: wyłączenie chowa płatności w sklepach, złe godziny odrzucone', async () => {
  await P.paymentAdmin.load();
  assert.equal(P.getPayments().admin.settings.payu, 'on');
  await fails(() => P.paymentAdmin.saveSettings({ expireHours: 0 }), /od 1 do 720/);
  await P.paymentAdmin.saveSettings({ payu: 'off', expireHours: 24 });
  await V.loadShop(); await K.loadPassShop();
  assert.deepEqual([V.getVoucherState().shop.payOnline, K.getPassState().payOnline, K.getPassState().payHours], [[], [], 24]);
  await fails(() => V.orderVoucher(form), /chwilowo niedostępna/);
  await P.paymentAdmin.saveSettings({ payu: 'on', p24: 'on' });
  await V.loadShop(); await K.loadPassShop();
  assert.deepEqual([V.getVoucherState().shop.payOnline, K.getPassState().payOnline], [['payu', 'p24'], ['payu', 'p24']]);
  await P.paymentAdmin.saveSettings({ p24: 'off' });
  await V.loadShop();
  assert.deepEqual([V.getVoucherState().shop.payOnline, P.getPayments().admin.settings.payu], [['payu'], 'on']);
});
await t('Panel, przykład: zwrot i „Załatwione” zdejmują wpłatę z listy', async () => {
  await P.paymentAdmin.load();
  const before = P.getPayments().admin.review;
  assert.ok(before.length >= 2);
  assert.equal(await P.paymentAdmin.waiting(), before.length);
  await fails(() => P.paymentAdmin.refund(before[0].id, before[0].amount + 1), /Zwrot: od/);
  assert.equal((await P.paymentAdmin.refund(before[0].id, before[0].amount)).status, 'done');
  await P.paymentAdmin.resolve(before[1].id, 'Oddane gotówką');
  await P.paymentAdmin.load();
  assert.equal(P.getPayments().admin.review.length, before.length - 2);
  assert.equal(P.getPayments().waiting, before.length - 2);
  const done = P.getPayments().admin.recent.find((x) => x.id === before[1].id);
  assert.equal(done.resolvedNote, 'Oddane gotówką');
});
await t('Panel, przykład: anulowanie opłaconego online bonu trafia do wyjaśnienia', async () => {
  await V.voucherAdmin.cancel(bon.id, 'Zwrot');
  const items = await P.paymentAdmin.forItem(bon.id);
  assert.equal(items.length, 1);
  await P.paymentAdmin.load();
  assert.ok(P.getPayments().admin.review.some((x) => x.itemId === bon.id && x.problem === 'item_cancelled'));
});

console.log(`payments: ${ok} OK`);
