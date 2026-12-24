// Numer zapisu nadany przez telefon (0090): po zerwanej sieci „jeszcze raz” wysyła ten sam numer, więc nic nie zrobi się podwójnie,
// a nowa sprzedaż ma nowy. Komunikat nie twierdzi, że się nie udało, bo tego nie wiemy.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/request-id.test.mjs
import assert from 'node:assert/strict';
import { all, asked, check, count, db, done, open, press, routes, sent, signInOwner, text, type, yes } from './panel.mjs';

const UNSURE = 'Nie wiemy, czy się zapisało. Sprawdź na liście. Możesz też spróbować jeszcze raz: bez zmian w formularzu nie zrobi się podwójnie.';
const UUID4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const PASS = { id: 'k1', number: 501, title: 'Karnet 5 wejść', serviceId: 's1', kind: 'sauna', entries: 5, left: 5, price: 316, state: 'active', validUntil: '2099-01-01', paidAt: '2026-12-01T10:00:00Z',
  createdAt: '2026-12-01T10:00:00Z', source: 'admin', holderName: 'Ewa', uses: [], refundAmount: 316, futureVisits: 0, paidOnline: false };
const passOffer = { id: 'po1', title: 'Karnet 5 wejść', description: '', serviceId: 's1', kind: 'sauna', entries: 5, price: 316, validMonths: 3, visible: true };
await signInOwner({ admin_payments: { payments: [] }, admin_item_payments: [],
  admin_pass_offers: [passOffer], admin_pass: PASS, admin_sell_pass: PASS, admin_use_pass: PASS, order_pass: { ...PASS, state: 'pending' }, app_pass_shop: { offers: [passOffer], settings: {} }, app_my_passes: [] });
const ids = (fn, pick) => db.calls.filter((c) => c.fn === fn).map((c) => pick(c.args));
const p = (a) => a.p.requestId, req = (a) => a.p_request;
/** Dotyka przycisku przy zerwanej sieci i jeszcze raz, gdy wróciła; wynik = numery obu prób. */
async function twice(view, fn, pick, tap) {
  db.calls = [];
  db.fail.add(fn);
  await tap();
  db.fail.delete(fn);
  assert.deepEqual([asked().title, asked().message], ['Brak połączenia', UNSURE]);
  await tap();
  const [a, b] = ids(fn, pick);
  assert.match(String(a), UUID4);
  assert.equal(b, a, 'ponowienie z tym samym numerem');
  return a;
}

await check('sprzedaż karnetu: ponowienie ma ten sam numer, zmieniony formularz i następna sprzedaż nowy', async () => {
  const view = await open('admin/karnet-nowy');
  await press(view, 'Karnet 5 wejść · 316 zł');
  type(view, 'Imię i nazwisko', 'Ewa');
  const first = await twice(view, 'admin_sell_pass', p, () => press(view, 'Sprzedaj · 316 zł'));
  assert.deepEqual(routes, [{ replace: { pathname: '/admin/karnet', params: { id: 'k1' } } }]);
  await press(view, 'Sprzedaj · 316 zł');
  const second = sent('admin_sell_pass').p.requestId;
  assert.match(second, UUID4); assert.notEqual(second, first, 'taka sama sprzedaż po udanym zapisie to nowa sprzedaż');
  db.fail.add('admin_sell_pass');
  await press(view, 'Sprzedaj · 316 zł');
  const third = sent('admin_sell_pass').p.requestId;
  db.fail.clear();
  type(view, 'Imię i nazwisko', 'Ewa Lis');
  await press(view, 'Sprzedaj · 316 zł');
  assert.notEqual(sent('admin_sell_pass').p.requestId, third, 'poprawiony formularz to inny zapis');
});
await check('odbicie wejścia: ponowienie ma ten sam numer, następne wejście nowy', async () => {
  const view = await open('admin/karnet', { id: 'k1' });
  const tap = async () => { await press(view, 'Odbij 1 wejście'); await yes(view); };
  const first = await twice(view, 'admin_use_pass', req, tap);
  await tap();
  assert.notEqual(sent('admin_use_pass').p_request, first);
});
// historia z bazy oddaje numery zapisów (0090): po zgubionej odpowiedzi ekran sam sprawdza, czy zapis doszedł
await check('odbicie, na które nie doszła odpowiedź: ekran sprawdza historię, mówi prawdziwe saldo, a następne takie samo wejście ma nowy numer', async () => {
  const view = await open('admin/karnet', { id: 'k1' });
  let uses = [];
  db.answers.admin_pass = () => ({ ...PASS, left: 5 - uses.length, uses: uses.map((requestId, i) => ({ id: i + 1, entries: 1, at: '2026-12-23T10:00:00Z', undone: false, requestId })) });
  db.fail.add('admin_use_pass');
  const rpc = globalThis.__FAKE__.rpc; // baza zapisała, tylko odpowiedź przepadła
  globalThis.__FAKE__.rpc = (fn, args) => { if (fn === 'admin_use_pass') uses.push(args.p_request); return rpc(fn, args); };
  const tap = async () => { await press(view, 'Odbij 1 wejście'); await yes(view); };
  await tap();
  assert.deepEqual([asked().title, asked().message], ['Odbite', 'Na karnecie zostały 4 wejścia.']);
  await tap();
  assert.deepEqual([asked().title, asked().message], ['Odbite', 'Na karnecie zostały 3 wejścia.']);
  globalThis.__FAKE__.rpc = rpc; db.fail.clear(); db.answers.admin_pass = PASS;
  assert.equal(new Set(uses).size, 2);
});
await check('saldo w komunikacie jest z bazy: ktoś inny odbił wejście chwilę wcześniej', async () => {
  const view = await open('admin/karnet', { id: 'k1' });
  db.answers.admin_use_pass = { ...PASS, left: 3 };
  await press(view, 'Odbij 1 wejście'); await yes(view);
  db.answers.admin_use_pass = PASS;
  assert.equal(asked().message, 'Na karnecie zostały 3 wejścia.');
});
await check('numer widoczny już w historii jest załatwiony; bez historii ponowienie ma stary numer', async () => {
  const { newSaver } = await import('../src/request-id.ts');
  const { ApiError } = await import('../src/backend.ts');
  const once = newSaver(), used = [], lost = async (id) => { used.push(id); throw new ApiError('brak sieci', 'network'); };
  const none = async () => { throw new ApiError('brak sieci', 'network'); };
  await assert.rejects(once('x', lost, { check: none, seen: [] }), { code: 'unsure' });
  await assert.rejects(once('x', lost, { check: async () => null, seen: ['inny', null, undefined] }), { code: 'unsure' });
  assert.equal(await once('x', async (id) => { used.push(id); return 'ok'; }, { seen: [used[0]] }), 'ok');
  assert.equal(used[1], used[0]); assert.notEqual(used[2], used[0]);
});
await check('zamówienie karnetu przez klienta: po błędzie lista „Moje karnety” wczytuje się od nowa', async () => {
  const view = await open('karnety');
  await press(view, all(view(), 'Pressable').map((x) => x.props.accessibilityLabel).find((l) => l?.startsWith('Wybierz Karnet 5 wejść'))); // dalej w etykiecie bywa cena i opis
  await twice(view, 'order_pass', p, () => press(view, 'Zamawiam · 316 zł'));
  assert.ok(db.calls.findIndex((c) => c.fn === 'app_my_passes') < db.calls.findLastIndex((c) => c.fn === 'order_pass'), 'świeża lista jeszcze przed ponowieniem');
});
// numer zostaje w telefonie po zerwanej odpowiedzi; gdy tamto zamówienie klient w międzyczasie opłacił, baza oddaje je zamiast nowego
await check('drugi taki sam zakup po opłaceniu zamówienia, na które nie doszła odpowiedź: mówimy prawdę, a następne dotknięcie zamawia', async () => {
  const again = 'To zamówienie doszło przy poprzedniej próbie i jest już zapłacone. Chcesz kupić drugi taki sam? Dotknij przycisku jeszcze raz.';
  const fn = 'order_pass', label = 'Zamawiam · 316 zł', view = await open('karnety');
  await press(view, all(view(), 'Pressable').map((x) => x.props.accessibilityLabel).find((l) => l?.startsWith('Wybierz Karnet 5 wejść')));
  db.calls = []; db.fail.add(fn);
  await press(view, label);
  db.fail.delete(fn);
  const before = db.answers[fn], moves = routes.length;
  db.answers[fn] = { ...PASS, state: 'active' };
  await press(view, label);
  assert.deepEqual([asked().title, asked().message], ['Ten karnet jest już opłacony', again]);
  assert.equal(routes.length, moves, 'zostajemy przy zakupie');
  db.answers[fn] = before;
  await press(view, label);
  const [a, b, c] = ids(fn, p);
  assert.equal(b, a); assert.match(String(c), UUID4); assert.notEqual(c, a, 'nowe zamówienie');
});
await check('inny błąd niż sieć zostaje swoim tekstem', async () => {
  const { newSaver, failTitle } = await import('../src/request-id.ts');
  const { ApiError } = await import('../src/backend.ts');
  const once = newSaver(), seen = [];
  const refuse = new ApiError('Na karnecie nie ma już wejść.', 'P0001');
  await assert.rejects(once('x', async (id) => { seen.push(id); throw refuse; }), refuse);
  assert.equal(failTitle(refuse), 'Nie udało się');
  assert.equal(failTitle(refuse, 'Nie udało się zamówić'), 'Nie udało się zamówić');
  assert.equal(await once('x', async (id) => { seen.push(id); return 'ok'; }), 'ok');
  assert.equal(seen[1], seen[0], 'odmowa bazy niczego nie zapisała, numer może zostać');
});
await check('funkcje bez numeru wysyłają to samo co dawniej (stara baza)', async () => {
  const { orderPass, passAdmin } = await import('../src/passes.ts');
  db.calls = [];
  await passAdmin.sell({ offerId: 'po1', clientId: null, holderName: 'Ewa', holderPhone: '', note: '', paid: true, paidWith: 'cash' }); await passAdmin.use('k1', 1, ''); await orderPass('po1', 'onsite');
  assert.equal(db.calls.filter((c) => /request/i.test(JSON.stringify(c.args ?? {}))).length, 0);
  assert.deepEqual(['admin_sell_pass', 'admin_use_pass', 'order_pass'].map(count), [1, 1, 1]);
});
await check('uuid v4 i za każdym razem inny', async () => {
  const { uuid4 } = await import('../src/request-id.ts');
  const list = Array.from({ length: 500 }, uuid4);
  assert.ok(list.every((x) => UUID4.test(x)));
  assert.equal(new Set(list).size, 500);
});
done();
