// Sauna na wyłączność: kalkulator ceny (te same przypadki co supabase/tests/private_sauna.sql), godziny, tryb przykładowy.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/rental.test.mjs
import assert from 'node:assert/strict';
globalThis.__ZAPIECEK_MODE__ = 'demo';
const { initBackend } = await import('../src/backend.ts');
await initBackend();
const r = await import('../src/rental.ts');
const { warsawAt, warsawDay, warsawHM } = await import('../src/closures.ts');
const ok = (n) => console.log('OK', n);
// dzień za n dni w Polsce: prośba na miniony dzień jest odrzucana (0085), więc daty próśb nie mogą być wpisane na stałe
const dayIn = (n) => warsawDay(new Date(+warsawAt(warsawDay(new Date()), '12:00') + n * 86_400_000));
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
const res = await r.submitRental({ packages: ['dry'], people: 11, whisks: 0, date: dayIn(20), time: '17:00', name: 'Ala', phone: '600700800', email: '', message: '' });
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
// „Usuń” przy odwołanych i odrzuconych (uwaga nr 39): znika tylko u klienta
{
  assert.deepEqual(['new', 'offer_sent', 'accepted', 'rejected', 'cancelled'].map((status) => r.canRemove({ status })), [false, false, false, true, true]);
  await r.submitRental({ packages: ['dry'], people: 4, whisks: 0, date: dayIn(21), time: '17:00', name: 'Ala', phone: '600700800', email: '', message: '' });
  const id = r.getRentalState().mine[0].id, before = r.getRentalState().mine.length;
  await assert.rejects(r.hideMyRental(id), /Najpierw wycofaj/);
  await r.cancelMyRental(id);
  await r.hideMyRental(id);
  assert.ok(!r.getRentalState().mine.some((x) => x.id === id)); assert.equal(r.getRentalState().mine.length, before - 1);
  ok('29 usunięcie odwołanego wynajmu z Moich wizyt');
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
const { getSaunaState, saunaAdmin } = await import('../src/sauna.ts');
const ev = getSaunaState().events[0];
assert.ok(ev && r.overlaps(r.getRentalState().busy, ev.start, ev.end));
const p2 = (x) => String(x).padStart(2, '0');
await assert.rejects(r.submitRental({ packages: ['jacuzzi'], people: 2, whisks: 0, date: warsawDay(ev.start),
  time: warsawHM(ev.start), name: 'Ala', phone: '600700800', email: '', message: '' }), /jest wydarzenie/); ok('18 w godzinach wydarzenia wynajem niedostępny');
const adm = await r.loadRentalAdmin();
adm.packages[2].price = 350;
await r.saveRentalAdmin(adm);
assert.equal(r.getRentalState().settings.packages[2].price, 350);
await assert.rejects(r.saveRentalAdmin({ ...adm, packages: [{ ...adm.packages[0], name: 'X' }] }), /od 2 do 60/); ok('17 cennik właściciela: zmiana ceny, walidacja');
// godziny pracy sauny dla gości NIE ograniczają wynajmu (0085, uwaga nr 46): blokuje wydarzenie w swoim czasie i dzień zamknięty ręcznie
{
  const free = [30, 31, 32, 33, 34, 35, 36].map(dayIn).filter((d) => !getSaunaState().events.some((e) => +e.start < +r.startOf(d, '24:00') && +r.startOf(d, '00:00') < +e.end));
  const [d1, d2, d3] = free;
  const ask = (date, time) => r.submitRental({ packages: ['jacuzzi'], people: 2, whisks: 0, date, time, name: 'Ala', phone: '600700800', email: '', message: '' });
  const times = (date, hours = 3, earliest = 0) => r.freeTimes(r.getRentalState().settings, hours, date, r.getRentalState().busy, earliest);
  const why = (date) => r.dayReason(r.getRentalState().settings, 3, date, r.getRentalState().busy, 0, getSaunaState().events);
  const allDay = r.startTimes(S, 3);
  await r.loadRental();
  assert.deepEqual(times(d1), allDay); // zwykły tydzień 17–23, wynajem 10–23
  assert.deepEqual(times(d1, 3, +r.startOf(d1, '17:30')), ['18:00', '19:00', '20:00']);
  await saunaAdmin.setHours(d1, ['12:00', '16:00']); await r.loadRental();
  assert.deepEqual(times(d1), allDay); // własne godziny dnia też nie zawężają
  assert.equal((await ask(d1, '10:00')).total, 350); assert.equal((await ask(d1, '20:00')).total, 350);
  await assert.rejects(ask(d1, '21:00'), /wynajem jest możliwy w godzinach 10:00–23:00/); // godziny wynajmu dalej obowiązują
  // dzień zamknięty ręcznie blokuje cały dzień, otwarty z powrotem — nie
  await saunaAdmin.setEvening(d2, false); await r.loadRental();
  assert.deepEqual(times(d2), []); assert.equal(why(d2), 'closed'); assert.deepEqual(times(d1), allDay);
  await assert.rejects(ask(d2, '18:00'), { message: 'Tego dnia sauna jest zamknięta — wybierz inny dzień.' });
  await saunaAdmin.setEvening(d2, true); await r.loadRental();
  assert.deepEqual(times(d2), allDay); assert.equal((await ask(d2, '10:00')).total, 350);
  // tydzień bez godzin dla gości nie blokuje wynajmu
  const week = { ...getSaunaState().sauna.hours };
  await saunaAdmin.saveSettings({ hours: {} }); await r.loadRental();
  assert.deepEqual(times(d3), allDay); assert.equal((await ask(d3, '10:00')).total, 350);
  await saunaAdmin.saveSettings({ hours: week });
  // wydarzenie blokuje tylko swój czas, nie cały dzień
  assert.ok(await saunaAdmin.saveEvent({ id: null, typeId: getSaunaState().types[0].id, title: 'Noc saunowa', description: '', start: r.startOf(d1, '18:00'), end: r.startOf(d1, '20:00'), capacity: 10, price: null }));
  await r.loadRental();
  assert.deepEqual(times(d1), ['10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '20:00']); assert.equal(why(d1), null);
  assert.equal((await ask(d1, '15:00')).total, 350); await assert.rejects(ask(d1, '17:00'), /jest wydarzenie/);
  // te same wyniki z filtrem dnia i bez niego
  const all = r.getRentalState().busy;
  for (const d of free) for (const t of allDay) { const a = r.startOf(d, t), b = new Date(+a + 3 * 3_600_000); assert.equal(r.overlaps(r.busyOn(all, d), a, b), r.overlaps(all, a, b)); }
  ok('30 godziny dla gości nie ograniczają wynajmu; blokuje dzień zamknięty ręcznie i wydarzenie w swoim czasie');
}
// prośby na dany dzień do cutoffTime dnia poprzedniego, czas polski (0085, uwaga nr 47)
{
  const first = (iso, cutoffTime = '22:00') => r.firstRentalDay({ ...S, cutoffTime }, new Date(iso));
  const tz = process.env.TZ;
  try {
    for (const zone of ['Europe/Warsaw', 'America/New_York', 'Asia/Tokyo']) {
      process.env.TZ = zone;
      assert.equal(first('2026-12-22T20:30:00Z'), '2026-12-23', zone); // przykład Pawła: 22.12 o 21:30 → 23.12
      assert.equal(first('2026-12-22T20:59:59Z'), '2026-12-23', zone); assert.equal(first('2026-12-22T21:00:00Z'), '2026-12-24', zone); // 21:59 i 22:00
      assert.equal(first('2026-12-22T23:30:00Z'), '2026-12-24', zone); // 23.12 o 00:30 → jutro = 24.12
      assert.equal(first('2026-12-22T07:59:00Z', '09:00'), '2026-12-23', zone); assert.equal(first('2026-12-22T08:00:00Z', '09:00'), '2026-12-24', zone);
      assert.equal(first('2026-12-22T11:00:00Z', '00:00'), '2026-12-24', zone); // 00:00 = zawsze pojutrze
      assert.equal(first('2026-12-31T21:00:00Z'), '2027-01-02', zone); // przez Nowy Rok
      assert.equal(first('2027-03-27T21:30:00Z'), '2027-03-29', zone); // przez zmianę czasu na letni (28.03)
      assert.equal(first('2026-10-24T19:59:00Z'), '2026-10-25', zone); assert.equal(first('2026-10-24T20:00:00Z'), '2026-10-26', zone); // i na zimowy (25.10)
      assert.equal(new Date(r.earliestRentalStart(S, new Date('2026-12-22T20:59:00Z'))).toISOString(), '2026-12-22T23:00:00.000Z', zone);
    }
  } finally {
    if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz;
  }
  const earliest = r.earliestRentalStart(S, new Date('2026-12-22T20:30:00Z'));
  assert.deepEqual(r.freeTimes(S, 3, '2026-12-22', [], earliest), []); assert.deepEqual(r.freeTimes(S, 3, '2026-12-23', [], earliest), r.startTimes(S, 3)); // jutro każda godzina
  ok('35 pierwszy dzień wynajmu: jutro do 22:00, potem pojutrze; własna godzina, zmiana czasu, telefon w innej strefie');

  assert.equal(S.cutoffTime, '22:00');
  for (const bad of [undefined, null, '', 'abc', '24:00', '9:00', '22:60', 22]) assert.equal(r.parseSettings({ cutoffTime: bad }).cutoffTime, '22:00', String(bad));
  for (const good of ['00:00', '09:30', '23:59']) assert.equal(r.parseSettings({ cutoffTime: good }).cutoffTime, good);
  assert.equal(r.parseSettings(null).cutoffTime, '22:00');
  ok('36 odczyt cutoffTime: tylko GG:MM 00:00–23:59, inaczej 22:00');

  const a = await r.loadRentalAdmin();
  for (const bad of ['abc', '24:00', '']) await assert.rejects(r.saveRentalAdmin({ ...a, cutoffTime: bad }), { message: 'Godzinę przyjmowania próśb wpisz jak 22:00.' });
  assert.equal((await r.loadRentalAdmin()).cutoffTime, '22:00');
  const ask = (date) => r.submitRental({ packages: ['jacuzzi'], people: 2, whisks: 0, date, time: '10:00', name: 'Ala', phone: '600700800', email: '', message: '' });
  const late = (c) => ({ message: `Prośby o wynajem przyjmujemy najpóźniej dzień wcześniej, do ${c}. Na ten dzień jest już za późno — wybierz inny dzień.` });
  await assert.rejects(ask(dayIn(0)), late('22:00'));
  assert.equal((await r.saveRentalAdmin({ ...a, cutoffTime: '00:00' })).cutoffTime, '00:00');
  await assert.rejects(ask(dayIn(1)), late('00:00')); assert.equal((await ask(dayIn(2))).total, 350);
  await r.saveRentalAdmin(a);
  ok('37 zapis cutoffTime w Panelu i prośba za późno: te same teksty co w bazie');
}
// package linked to a resource (0081): a missing key must stay missing (the database then keeps the stored link), null clears it
{
  const raw = { key: 'dry', name: 'Sucha', price: 240 };
  assert.equal(r.parsePackage({ ...raw, resourceId: 'abc' }).resourceId, 'abc'); assert.equal(r.parsePackage({ ...raw, resourceId: null }).resourceId, null);
  assert.ok(!('resourceId' in r.parsePackage(raw)));
  ok('31 pozycja cennika pamięta powiązany zasób');
  const a = await r.loadRentalAdmin(), total = r.quote(a, ['dry'], 11, 0).total;
  const link = async (resourceId) => { // undefined = no key
    const s = await r.saveRentalAdmin({ ...a, packages: a.packages.map(({ resourceId: _, ...p }) => (p.key === 'dry' && resourceId !== undefined ? { ...p, resourceId } : p)) });
    assert.equal(r.quote(s, ['dry'], 11, 0).total, total);
    return s.packages.find((p) => p.key === 'dry').resourceId;
  };
  assert.equal(await link('sauna-sucha'), 'sauna-sucha'); assert.equal(await link(undefined), 'sauna-sucha'); assert.equal(await link(null), null);
  await assert.rejects(link('abc'), { message: 'Wybierz saunę albo jacuzzi z listy zasobów.' });
  ok('32 powiązanie jak w bazie: brak klucza zostawia, null czyści, nieznany zasób odrzucony; cena bez zmian');
}
// godziny wynajmu na dni tygodnia (0073): klucz '1'..'7' = ISO, brak = ogólne, null = bez wynajmu
{
  assert.deepEqual(r.WEEKDAYS.map((w) => w.key), ['1', '2', '3', '4', '5', '6', '7']);
  assert.equal(r.WEEKDAYS[0].name, 'poniedziałek'); assert.equal(r.WEEKDAYS[6].name, 'niedziela'); assert.equal(r.WEEKDAYS[0].short, 'pon'); assert.equal(r.WEEKDAYS[6].short, 'nd');
  assert.equal(r.isoWeekday('2026-12-21'), '1'); assert.equal(r.isoWeekday('2026-12-22'), '2'); assert.equal(r.isoWeekday('2026-12-26'), '6');
  assert.equal(r.isoWeekday('2026-12-27'), '7'); assert.equal(r.isoWeekday('2027-01-01'), '5'); assert.equal(r.isoWeekday('2024-02-29'), '4');
  ok('22 dzień tygodnia ISO: poniedziałek 1, niedziela 7, z samych cyfr daty');
  const H = { ...S, hoursByDay: { '6': ['12:00', '20:00'], '7': null } };
  assert.deepEqual(r.hoursFor(H, '2026-12-22'), ['10:00', '23:00']); // wtorek — bez klucza = ogólne
  assert.deepEqual(r.hoursFor(H, '2026-12-26'), ['12:00', '20:00']); // sobota — własne
  assert.equal(r.hoursFor(H, '2026-12-27'), null); // niedziela — nie wynajmujemy
  assert.deepEqual(r.hoursFor(S, '2026-12-27'), ['10:00', '23:00']);
  ok('23 godziny dnia: brak klucza = ogólne, własne, null = nie wynajmujemy');
  const sat = r.startTimes(H, 3, '2026-12-26');
  assert.equal(sat[0], '12:00'); assert.equal(sat.at(-1), '17:00'); assert.equal(sat.length, 6);
  assert.deepEqual(r.startTimes(H, 3, '2026-12-27'), []);
  assert.deepEqual(r.startTimes(H, 3, '2026-12-22'), r.startTimes(H, 3)); assert.equal(r.startTimes(H, 3).at(-1), '20:00'); assert.equal(r.startTimes(H, 3)[0], '10:00');
  ok('24 godziny początku z datą: sobota 12:00–17:00, niedziela pusto, bez daty jak dotąd');
  assert.equal(r.dayHoursLabel(H, '6'), '12:00–20:00'); assert.equal(r.dayHoursLabel(H, '7'), 'nie wynajmujemy'); assert.equal(r.dayHoursLabel(H, '1'), 'jak ogólne (10:00–23:00)');
  assert.equal(r.rentalDayNote(H, '2026-12-26'), null); assert.equal(r.rentalDayNote(H, '2026-12-27'), 'W niedzielę nie wynajmujemy.');
  assert.equal(r.rentalDayNote(H, '2026-12-22'), null); assert.equal(r.rentalDayNote({ ...S, hoursByDay: { '2': null } }, '2026-12-22'), 'We wtorek nie wynajmujemy.');
  ok('25 opisy: Panel („jak ogólne”, „nie wynajmujemy”) i zdanie dla klienta („we wtorek”, „w sobotę”)');
  const parsed = r.parseSettings({ hoursByDay: { '1': ['12:00', '20:00'], '2': null, '3': ['12:00'], '4': 'x', '5': ['25:00', '20:00'], '6': [12, 20], '7': ['20:00', '12:00'], '8': ['10:00', '12:00'] } });
  assert.deepEqual(parsed.hoursByDay, { '1': ['12:00', '20:00'], '2': null });
  assert.deepEqual(r.parseSettings({}).hoursByDay, {}); assert.deepEqual(r.parseSettings({ hoursByDay: [1, 2] }).hoursByDay, {}); assert.deepEqual(r.parseSettings(null).hoursByDay, {});
  assert.deepEqual(r.DEFAULT_RENTAL.hoursByDay, {});
  // 24:00 = północ jako koniec dnia wolno; 24:30 ani 24:00 jako początek to nie godzina (baza by odrzuciła)
  assert.deepEqual(r.parseSettings({ hoursByDay: { '1': ['10:00', '24:00'], '2': ['10:00', '24:30'], '3': ['24:00', '24:00'], '4': ['23:59', '24:00'] } }).hoursByDay,
    { '1': ['10:00', '24:00'], '4': ['23:59', '24:00'] });
  ok('26 odczyt z bazy: zepsute wartości pominięte (= godziny ogólne), brak = puste');
  assert.deepEqual(r.clampHoursByDay({ '1': ['09:00', '21:00'], '2': ['12:00', '23:30'], '3': null, '4': ['06:00', '09:30'], '5': ['12:00', '20:00'] }, '10:00', '23:00'),
    { '1': ['10:00', '21:00'], '2': ['12:00', '23:00'], '3': null, '5': ['12:00', '20:00'] });
  assert.deepEqual(r.clampHoursByDay({}, '10:00', '23:00'), {});
  ok('27 zmiana godzin ogólnych przycina dni; dzień całkiem poza nimi wraca do ogólnych, dzień bez wynajmu zostaje');
  // zapis właściciela i prośba klienta w trybie przykładowym — te same komunikaty co baza (admin_save_rental_settings, rental_check_day_hours)
  const adm2 = await r.loadRentalAdmin();
  await assert.rejects(r.saveRentalAdmin({ ...adm2, hoursByDay: { '6': ['09:00', '20:00'] } }), /Godziny dla dnia „sobota” muszą mieścić się w ogólnych godzinach wynajmu 10:00–23:00\./);
  await assert.rejects(r.saveRentalAdmin({ ...adm2, hoursByDay: { '3': ['20:00', '12:00'] } }), /Godziny dla dnia „środa” są nieprawidłowe/);
  await r.saveRentalAdmin({ ...adm2, hoursByDay: { '6': ['12:00', '20:00'], '7': null } });
  assert.deepEqual(r.getRentalState().settings.hoursByDay, { '6': ['12:00', '20:00'], '7': null });
  assert.deepEqual((await r.loadRentalAdmin()).hoursByDay, { '6': ['12:00', '20:00'], '7': null });
  const satIn = [40, 41, 42, 43, 44, 45, 46].find((n) => r.isoWeekday(dayIn(n)) === '6');
  const ask = (date, time) => r.submitRental({ packages: ['jacuzzi'], people: 2, whisks: 0, date, time, name: 'Ala', phone: '600700800', email: '', message: '' });
  await assert.rejects(ask(dayIn(satIn + 1), '12:00'), /nie wynajmujemy/); // niedziela
  await assert.rejects(ask(dayIn(satIn), '10:00'), /12:00–20:00/); // sobota przed otwarciem
  await assert.rejects(ask(dayIn(satIn), '18:00'), /12:00–20:00/); // sobota: 3 h skończyłyby się po 20:00
  assert.equal((await ask(dayIn(satIn), '12:00')).total, 350); // sobota w godzinach (jacuzzi po zmianie ceny w teście 17)
  ok('28 godziny na dni: walidacja zapisu jak w bazie, klient widzi je od razu, prośba poza godzinami dnia odrzucona');
}
// Dlaczego dnia nie da się wybrać (uwagi Pawła nr 44–45): powód zamiast samego „brak”; zasady z 0085. Teraz 2.03 o 18:09, wynajem 11–22:
// 3.03 wydarzenie 18–23, 4.03 zamknięte ręcznie, 5.03 wolne, 6.03 wydarzenie 11:00–00:00, 7.03 wynajem 11–22, 8.03 wynajem 13:00–00:00
{
  const at = (day, h, m = 0) => r.startOf(`2027-03-${p2(day)}`, `${p2(h)}:${p2(m)}`); // czas polski, niezależnie od strefy komputera (0083)
  const span = (a, b) => ({ start: a, end: b });
  const S3 = { ...S, openFrom: '11:00', openTo: '22:00' };
  const events = [span(at(3, 18), at(3, 23)), span(at(6, 11), at(7, 0))];
  const all = [...events, span(at(4, 0), at(5, 0)), span(at(7, 11), at(7, 22)), span(at(8, 13), at(9, 0))];
  const earliest = r.earliestRentalStart(S3, at(2, 18, 9));
  const why = (d, hours = 3, ev = events) => r.dayReason(S3, hours, `2027-03-${p2(d)}`, all, earliest, ev);
  assert.equal(why(2), 'late'); // dziś nie przyjmujemy
  assert.equal(why(3), null); assert.deepEqual(r.freeTimes(S3, 3, '2027-03-03', all, earliest), ['11:00', '12:00', '13:00', '14:00', '15:00']); // jutro, przed wydarzeniem
  assert.equal(r.dayReason(S3, 3, '2027-03-03', all, r.earliestRentalStart(S3, at(2, 22)), events), 'late'); // od 22:00 już nie na jutro
  assert.equal(why(4), 'closed'); assert.equal(why(5), null);
  assert.equal(why(6), 'event'); assert.equal(why(6, 3, []), 'taken'); // bez listy wydarzeń nie da się go odróżnić od wynajmu
  assert.equal(why(7), 'taken'); assert.equal(why(8), 'taken'); assert.equal(why(8, 2), null); // wynajem do północy to „zajęte”, nie „za krótko”
  const own = (h) => r.dayReason({ ...S3, hoursByDay: { '5': h } }, 3, '2027-03-05', all, earliest, events);
  assert.equal(own(['17:00', '19:00']), 'short'); assert.equal(own(['17:00', '20:00']), null); assert.equal(own(null), 'off');
  assert.deepEqual(['off', 'closed', 'late', 'event', 'taken', 'short'].map((k) => r.DAY_REASON_LABEL[k]), ['nieczynne', 'nieczynne', 'za późno', 'wydarzenie', 'zajęte', 'za krótko']);
  assert.equal(r.dayReasonText({ ...S3, hoursByDay: { '7': null } }, 3, '2027-03-07', 'off'), 'W niedzielę nie wynajmujemy. Wybierz inny dzień.');
  assert.equal(r.dayReasonText({ ...S3, cutoffTime: '21:30' }, 3, '2027-03-02', 'late'), 'Prośby o wynajem przyjmujemy najpóźniej dzień wcześniej, do 21:30. Na ten dzień jest już za późno — wybierz inny dzień.');
  assert.match(r.dayReasonText(S3, 3, '2027-03-04', 'closed'), /nieczynna/); assert.match(r.dayReasonText(S3, 3, '2027-03-06', 'event'), /wydarzenie/);
  assert.match(r.dayReasonText(S3, 3, '2027-03-07', 'taken'), /już wynajęta/); assert.equal(r.dayReasonText(S3, 4, '2027-03-08', 'short'), 'Godziny wynajmu tego dnia są za krótkie na 4 h — wybierz inny dzień.');
  assert.equal(r.dayReasonText(S3, 3, '2027-03-05', null), null);
  ok('33 powód dnia bez godzin: za późno / nieczynne / wydarzenie / zajęte / za krótko / nie wynajmujemy, z tekstem pod kalendarzem');
  // odświeżanie po powrocie do aplikacji: świeże dane dopiero po maxAgeMs
  await r.loadRental();
  const before = r.getRentalState();
  await r.refreshRentalIfStale(60_000); assert.equal(r.getRentalState(), before);
  await r.refreshRentalIfStale(0); assert.notEqual(r.getRentalState(), before); assert.equal(r.getRentalState().error, null);
  ok('34 refreshRentalIfStale: nic przed upływem czasu, potem ponowne pobranie');
}
// telefon w innej strefie (0083): godziny wynajmu, zajęte terminy i prośba zawsze w czasie polskim
{
  const tz = process.env.TZ;
  const span = (a, b) => ({ start: new Date(a), end: new Date(b) });
  // 28.12.2026 w Polsce: zajęte od północy do 17:00, wydarzenie 20:00–23:00
  const taken = [span('2026-12-27T23:00:00Z', '2026-12-28T16:00:00Z'), span('2026-12-28T19:00:00Z', '2026-12-28T22:00:00Z'), span('2026-12-28T22:00:00Z', '2026-12-28T23:00:00Z')];
  const want = r.freeTimes(S, 3, '2026-12-28', taken);
  try {
    for (const zone of ['Europe/Warsaw', 'America/New_York', 'Asia/Tokyo']) {
      process.env.TZ = zone;
      assert.equal(r.startOf('2026-12-28', '17:00').toISOString(), '2026-12-28T16:00:00.000Z', zone);
      assert.equal(r.startOf('2027-07-10', '24:00').toISOString(), '2027-07-10T22:00:00.000Z', zone); // czas letni, północ na końcu dnia
      assert.equal(r.busyOn(taken, '2026-12-28').length, 3, zone);
      assert.equal(r.busyOn(taken, '2026-12-27').length, 0, zone);
      assert.deepEqual(r.freeTimes(S, 3, '2026-12-28', taken), ['17:00'], zone);
      // koniec zajętego odcinka o niepełnej godzinie: 17:30 czasu polskiego
      assert.deepEqual(r.freeTimes(S, 3, '2026-12-28', [span('2026-12-27T23:00:00Z', '2026-12-28T16:30:00Z')]), ['17:30', '18:00', '19:00', '20:00'], zone);
      assert.deepEqual(want, ['17:00'], zone);
      // tryb przykładowy: godziny soboty te same w każdej strefie
      await r.loadRental();
      const open = r.freeTimes(r.getRentalState().settings, 3, '2027-02-06', []);
      assert.deepEqual(open, ['12:00', '13:00', '14:00', '15:00', '16:00', '17:00'], zone);
    }
  } finally {
    if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz;
  }
  ok('31 wynajem w czasie polskim także na telefonie w innej strefie');
}
// wynajem do północy (0083): 24:00 jako koniec godzin ogólnych i dnia tygodnia
{
  const N = { ...S, openTo: '24:00', hoursByDay: { '6': ['12:00', '24:00'] } };
  assert.equal(r.startTimes(N, 3).at(-1), '21:00'); assert.equal(r.startTimes(N, 3, '2026-12-26').at(-1), '21:00');
  assert.equal(r.RENTAL_END_MAX, 24 * 60);
  const adm3 = await r.loadRentalAdmin();
  const saved = await r.saveRentalAdmin({ ...adm3, openTo: '24:00', hoursByDay: { '6': ['12:00', '24:00'] } });
  assert.equal(saved.openTo, '24:00'); assert.deepEqual(saved.hoursByDay, { '6': ['12:00', '24:00'] });
  ok('32 wynajem do 24:00: zapis i ostatnia godzina początku');
}
// klucz pozycji cennika łączy ją z prośbami klientów i z zasobem: nowa pozycja nie może dostać klucza usuniętej
{
  const add = async (s, name) => (await r.saveRentalAdmin({ ...s, packages: [...s.packages, { ...S.packages[0], key: '', name, resourceId: null }] })).packages;
  const before = (await r.loadRentalAdmin()).packages.map((p) => p.key);
  const first = await add(await r.loadRentalAdmin(), 'Namiot');
  const old = first.at(-1).key;
  await r.saveRentalAdmin({ ...(await r.loadRentalAdmin()), packages: first.slice(0, -1) });
  const second = await add(await r.loadRentalAdmin(), 'Balia');
  const now = second.at(-1).key;
  assert.notEqual(now, old, 'nowa pozycja przejęła klucz usuniętej');
  assert.match(now, /^[a-z0-9-]{1,20}$/); // taki klucz przyjmuje baza
  assert.deepEqual(second.slice(0, -1).map((p) => p.key), before);
  assert.equal(new Set((await add(await r.loadRentalAdmin(), 'Grill')).map((p) => p.key)).size, before.length + 2);
  ok('35 nowa pozycja cennika ma losowy klucz, stare klucze zostają');
}
