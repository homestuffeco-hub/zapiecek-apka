// Sauna na wyłączność: kalkulator ceny (te same przypadki co supabase/tests/private_sauna.sql), godziny, tryb przykładowy.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/rental.test.mjs
import assert from 'node:assert/strict';
globalThis.__ZAPIECEK_MODE__ = 'demo';
const { initBackend } = await import('../src/backend.ts');
await initBackend();
const r = await import('../src/rental.ts');
const ok = (n) => console.log('OK', n);
const S = r.DEFAULT_RENTAL;
const t = (keys, people, whisks = 0) => r.quote(S, keys, people, whisks).total;

assert.equal(t(['dry'], 4), 240); assert.equal(t(['dry'], 5), 300); assert.equal(t(['dry'], 10), 600); ok('1 sucha: 4 os. 240 zł, każda kolejna +60');
assert.equal(t(['dry'], 11), 600); assert.equal(t(['dry'], 12), 660); assert.equal(t(['dry'], 15), 840); ok('2 sucha: 11. osoba gratis, 15 os. = 840 zł');
assert.equal(t(['dry'], 15, 5), 840); assert.ok(r.quote(S, ['dry'], 4, 0).items[0].whisksFree); ok('3 sucha: witki zawsze gratis');
assert.throws(() => t(['dry'], 16), /najwyżej 15 osób/); ok('4 sucha: najwyżej 15 osób');
assert.equal(t(['wet'], 4), 250); assert.equal(t(['wet'], 4, 2), 300); assert.equal(t(['wet'], 4, 5), 330); ok('5 mokra: 250 zł, 2 witki +50, kolejna +10');
assert.equal(t(['wet'], 6, 20), 250); assert.equal(r.quote(S, ['wet'], 6, 0).hours, 4); assert.equal(r.quote(S, ['wet'], 5, 0).hours, 3);
ok('6 mokra w komplecie: 4 h i witki gratis');
assert.throws(() => t(['wet'], 7), /najwyżej 6 osób/); ok('7 mokra: najwyżej 6 osób');
assert.equal(t(['jacuzzi'], 1), 300); assert.equal(t(['jacuzzi'], 30), 300); ok('8 jacuzzi: 300 zł bez względu na liczbę osób');
assert.equal(t(['dry', 'jacuzzi'], 8), 780); assert.equal(r.quote(S, ['dry', 'wet'], 6, 0).hours, 4); ok('9 kilka pozycji: suma, czas najdłuższej');
assert.equal(t(['wet', 'jacuzzi'], 4, 3), 610); ok('10 jak w teście bazy: mokra + 3 witki + jacuzzi = 610 zł');
assert.throws(() => t([], 4), /Wybierz/); assert.throws(() => t(['dry', 'dry'], 4), /raz/); ok('11 błędy: nic nie wybrane, ta sama pozycja dwa razy');
assert.equal(t(['wet'], 4, 3), 310); assert.equal(t(['dry'], 5), 300); assert.equal(t(['jacuzzi'], 2), 300);
ok('21 wynajem wpisany z telefonu (uwaga nr 37): podpowiedź ceny jak w teście bazy rental_owner_add.sql');
assert.deepEqual(r.startTimes(S, 3).slice(0, 2), ['10:00', '11:00']); assert.equal(r.startTimes(S, 3).at(-1), '20:00'); assert.equal(r.startTimes(S, 4).at(-1), '19:00');
ok('12 godziny początku: 10:00–20:00 (przy 4 h do 19:00)');
assert.match(r.packageSummary(S.packages[0]), /240 zł · 3 h · do 4 os., każda kolejna \+60 zł · 11. osoba gratis · najwyżej 15 os. · witki gratis/);
assert.match(r.packageSummary(S.packages[1]), /w komplecie \(6 os.\) 4 h/); ok('13 opis cennika jednym zdaniem');
assert.match(r.itemLine(r.quote(S, ['dry'], 11, 0).items[0], S), /240 zł \+ 6 os. × 60 zł = 600 zł \(1 osoba gratis, witki gratis\)/); ok('14 linijka rachunku');
const busy = [{ start: new Date(2027, 0, 5, 12), end: new Date(2027, 0, 5, 15) }];
assert.ok(r.overlaps(busy, new Date(2027, 0, 5, 14), new Date(2027, 0, 5, 17)) && !r.overlaps(busy, new Date(2027, 0, 5, 15), new Date(2027, 0, 5, 18)));
ok('15 zajęty termin: nakładanie bez stykania');
// tryb przykładowy: prośba → Moje prośby → wycofanie; zmiana cennika
await r.loadRental();
assert.equal(r.getRentalState().settings.packages.length, 3);
const res = await r.submitRental({ packages: ['dry'], people: 11, whisks: 0, date: '2027-01-12', time: '16:00', name: 'Ala', phone: '600700800', email: '', message: '' });
assert.equal(res.total, 600);
assert.equal(r.getRentalState().mine[0].status, 'new');
await r.cancelMyRental(r.getRentalState().mine[0].id);
assert.equal(r.getRentalState().mine[0].status, 'cancelled'); ok('16 prośba (demo) → Moje prośby → wycofana');
// Konto → Moje wizyty (uwaga nr 24): tylko trwające i przyszłe, bez wycofanych, najbliższe pierwsze
{
  const at = (day, h) => new Date(2027, 0, day, h), now = at(5, 13);
  const one = (id, status, day) => ({ id, status, items: [], quote: 240, price: null, start: at(day, 12), end: at(day, 15), people: 4, whisks: null, createdAt: '' });
  const list = [one('pozniej', 'new', 9), one('trwa', 'accepted', 5), one('bylo', 'accepted', 4), one('wycofana', 'cancelled', 8), one('odmowa', 'rejected', 7), { ...one('bez-terminu', 'new', 6), end: null }];
  assert.deepEqual(r.upcomingRentals(list, now).map((x) => x.id), ['trwa', 'odmowa', 'pozniej']);
  assert.deepEqual(['new', 'offer_sent', 'accepted', 'rejected', 'cancelled'].map((status) => r.canWithdraw({ status })), [true, true, false, false, false]);
  const off = { ...one('odwolana', 'cancelled', 6), cancelledByOwner: true };
  assert.deepEqual(r.upcomingRentals([...list, off], now).map((x) => x.id), ['trwa', 'odwolana', 'odmowa', 'pozniej']);
  assert.equal(r.rentalLabel(off), 'Odwołane przez Zapiecek'); assert.equal(r.rentalLabel(list[3]), 'Wycofane'); assert.ok(!r.canWithdraw(off));
  ok('19 wynajmy w Moich wizytach');
}
// Wynajem → Moje prośby (uwaga nr 36): tylko aktywne — czekające i potwierdzone, dopóki termin się nie skończył
{
  const at = (day, h) => new Date(2027, 0, day, h), now = at(5, 13);
  const one = (id, status, day) => ({ id, status, items: [], quote: 240, price: null, start: at(day, 12), end: at(day, 15), people: 4, whisks: null, createdAt: '' });
  const list = [one('nowa', 'new', 9), one('odpowiedz', 'offer_sent', 8), one('przyjeta', 'accepted', 7), one('trwa', 'accepted', 5), one('po-terminie', 'accepted', 4),
    one('odmowa', 'rejected', 7), one('wycofana', 'cancelled', 8), { ...one('odwolana', 'cancelled', 6), cancelledByOwner: true }, one('czekala-po-terminie', 'new', 3)];
  assert.deepEqual(r.activeRentals(list, now).map((x) => x.id), ['nowa', 'odpowiedz', 'przyjeta', 'trwa']);
  assert.deepEqual(r.activeRentals([], now), []);
  ok('20 Moje prośby w Wynajmie: bez odmów, wycofanych, odwołanych i minionych');
}
// wydarzenie zajmuje saunę i jacuzzi (0055)
const { getSaunaState } = await import('../src/sauna.ts');
const ev = getSaunaState().events[0];
assert.ok(ev && r.overlaps(r.getRentalState().busy, ev.start, ev.end));
const p2 = (x) => String(x).padStart(2, '0');
await assert.rejects(r.submitRental({ packages: ['jacuzzi'], people: 2, whisks: 0, date: `${ev.start.getFullYear()}-${p2(ev.start.getMonth() + 1)}-${p2(ev.start.getDate())}`,
  time: `${p2(ev.start.getHours())}:${p2(ev.start.getMinutes())}`, name: 'Ala', phone: '600700800', email: '', message: '' }), /jest wydarzenie/); ok('18 w godzinach wydarzenia wynajem niedostępny');
const adm = await r.loadRentalAdmin();
adm.packages[2].price = 350;
await r.saveRentalAdmin(adm);
assert.equal(r.getRentalState().settings.packages[2].price, 350);
await assert.rejects(r.saveRentalAdmin({ ...adm, packages: [{ ...adm.packages[0], name: 'X' }] }), /od 2 do 60/); ok('17 cennik właściciela: zmiana ceny, walidacja');
