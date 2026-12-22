// Wieczory w saunie i wydarzenia w trybie przykładowym (bez bazy): te same zasady, co pilnuje baza.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/sauna.test.mjs
import assert from 'node:assert/strict';
globalThis.__ZAPIECEK_MODE__ = 'demo';
const { initBackend } = await import('../src/backend.ts');
await initBackend();
const s = await import('../src/sauna.ts');
const { isoDate } = await import('../src/slots.ts');
const ok = (n) => console.log('OK', n);
const day = (n) => { const t = new Date(); return isoDate(new Date(t.getFullYear(), t.getMonth(), t.getDate() + n)); };
const ev = (n) => s.getSaunaState().sauna.evenings.find((e) => e.date === day(n));
const dow = (n) => { const t = new Date(); return String(new Date(t.getFullYear(), t.getMonth(), t.getDate() + n).getDay()); };

await s.reloadSauna();
await s.reloadEvents();
assert.equal(s.getSaunaState().sauna.evenings.length, 14); ok('1 14 wieczorów od dziś');
assert.equal(ev(3).status, 'full'); assert.equal(ev(3).left, 0); ok('2 komplet: 23 z 23');
assert.equal(ev(4).status, 'open'); assert.equal(ev(4).left, 23); ok('3 pusty wieczór: 23 wolne miejsca');
assert.deepEqual(s.includedList(s.getSaunaState().sauna).slice(0, 2), ['Sauna sucha — do 15 osób', 'Sauna mokra — do 8 osób']); ok('4 lista „co w cenie”');

await s.bookEvening(day(4), 2);
assert.equal(ev(4).left, 21); assert.equal(ev(4).mine, 2); ok('5 rezerwacja zabiera miejsca i jest „moja”');
await assert.rejects(s.bookEvening(day(4), 21), /od 1 do 20 osób/); ok('6 najwyżej 20 osób w jednej rezerwacji');
await assert.rejects(s.bookEvening(day(3), 1), /Brak wolnych miejsc/); ok('7 pełny wieczór odrzuca rezerwację');
await s.bookEvening(day(4), 19);
await assert.rejects(s.bookEvening(day(4), 3), /Wolnych miejsc: 2/); ok('8 nadsprzedaż zablokowana (zostały 2)');

await assert.rejects(s.saunaAdmin.setEvening(day(4), false), /najpierw odwołaj/); ok('9 wieczoru z gośćmi nie da się zamknąć');
await assert.rejects(s.saunaAdmin.setEvening(day(4), true, 10), /nie może być mniejszy/); ok('10 limit nie mniejszy niż liczba gości');
await s.saunaAdmin.setEvening(day(8), false);
assert.equal(ev(8).status, 'closed'); assert.equal(ev(8).override, true); ok('11 właściciel zamyka pusty wieczór');
await assert.rejects(s.bookEvening(day(8), 1), /nieczynna/); ok('12 zamknięty wieczór: brak rezerwacji');
await s.saunaAdmin.setEvening(day(9), true, 30);
assert.equal(ev(9).capacity, 30); ok('13 limit na jeden wieczór');

// grafik: dzień tygodnia jak day(10) zamknięty; day(3) ma ten sam dzień tygodnia i gości → zostaje otwarty
const hours = { ...s.getSaunaState().sauna.hours };
delete hours[dow(10)];
const kept = await s.saunaAdmin.saveSettings({ price: 79, capacity: 25, description: 'Sauna\nBasen', hours });
assert.deepEqual(kept, { keptWithGuests: 1, keptByHand: 0 }); ok('14 zamknięcie dnia w grafiku: wieczór z gośćmi zostaje otwarty');
assert.equal(ev(10).status, 'closed'); assert.equal(ev(3).status, 'open'); assert.equal(ev(3).capacity, 25); ok('15 pusty dzień zamknięty, nowy limit 25');
assert.equal(ev(4).price, 79); assert.deepEqual(s.includedList(s.getSaunaState().sauna), ['Sauna', 'Basen']); ok('16 nowa cena i opis');
assert.equal(ev(9).capacity, 30); ok('17 ręcznie ustawiony limit zostaje');
// dzień z ręcznym limitem zostaje otwarty po zamknięciu dnia tygodnia: właściciel dowiaduje się o tym (0083)
{
  const was = { ...s.getSaunaState().sauna.hours }, without = { ...was };
  delete without[dow(9)];
  assert.equal((await s.saunaAdmin.saveSettings({ capacity: 25 })).keptByHand, 0);
  assert.equal((await s.saunaAdmin.saveSettings({ hours: without })).keptByHand, 1);
  assert.equal(ev(9).status, 'open'); // nic nie zamyka się samo
  assert.equal((await s.saunaAdmin.saveSettings({ hours: without })).keptByHand, 0); // dzień tygodnia był już zamknięty
  await s.saunaAdmin.saveSettings({ hours: was });
  const none = s.weekSavedText({ keptWithGuests: 0, keptByHand: 0 });
  assert.match(none, /^Dni z własnymi godzinami i potwierdzone wynajmy zostają bez zmian\.$/);
  assert.equal(s.weekSavedText({ keptWithGuests: 0, keptByHand: 1 }), '1 dzień ustawiony ręcznie zostaje otwarty. Żeby zamknąć, użyj przełącznika przy dniu.');
  assert.match(s.weekSavedText({ keptWithGuests: 0, keptByHand: 3 }), /^3 dni ustawione ręcznie zostają otwarte\./);
  assert.match(s.weekSavedText({ keptWithGuests: 0, keptByHand: 5 }), /^5 dni ustawionych ręcznie zostaje otwartych\./);
  const both = s.weekSavedText({ keptWithGuests: 2, keptByHand: 1 });
  assert.match(both, /^2 dni z zapisanymi gośćmi zostają otwarte\. .*odwołaj rezerwacje\.\n\n1 dzień ustawiony ręcznie/s);
  ok('17a zamknięty dzień tygodnia: ile dni z ręcznym limitem zostaje otwartych');
}

// własne godziny jednego dnia (0075, uwagi nr 40–42)
{
  const hm = (e) => s.hoursOf(e).join('–');
  assert.equal(ev(11).ownHours, false);
  await s.saunaAdmin.setHours(day(11), ['12:00', '20:00']);
  assert.equal(hm(ev(11)), '12:00–20:00'); assert.equal(ev(11).ownHours, true); assert.equal(ev(11).status, 'open');
  assert.notEqual(hm(ev(12)), '12:00–20:00'); ok('42 własne godziny tylko w wybrany dzień');
  await s.saunaAdmin.setHours(day(11), ['10:00', '24:00']);
  assert.equal(hm(ev(11)), '10:00–24:00'); assert.equal(s.hoursText(ev(11)), '10:00–24:00'); assert.equal(s.hoursText({ start: null, end: null }), ''); ok('43 czynne do północy');
  await assert.rejects(s.saunaAdmin.setHours(day(11), ['20:00', '12:00']), /Koniec musi być później/);
  assert.equal(s.hoursError(['10:00', '00:00']), null); assert.equal(s.endHM('00:00'), '24:00'); assert.match(s.hoursError(['10:00', '10:00']), /później/);
  ok('44 koniec po początku, „0:00” na końcu = północ');
  const week = { ...s.getSaunaState().sauna.hours };
  await s.saunaAdmin.saveSettings({ hours: Object.fromEntries(Object.keys(week).map((k) => [k, ['16:00', '22:00']])) });
  assert.equal(hm(ev(11)), '10:00–24:00'); assert.equal(ev(4).price, 79); assert.equal(s.getSaunaState().sauna.capacity, 25);
  ok('45 zapis samych godzin tygodnia: dzień z własnymi zostaje, cena i limit bez zmian');
  await s.saunaAdmin.setHours(day(11), null);
  assert.equal(ev(11).ownHours, false); assert.equal(hm(ev(11)), '16:00–22:00'); ok('46 powrót do zwykłych godzin');
  await s.saunaAdmin.setHours(day(10), ['14:00', '19:00']);
  assert.equal(ev(10).status, 'open'); assert.equal(hm(ev(10)), '14:00–19:00');
  await s.saunaAdmin.setHours(day(10), null);
  assert.equal(ev(10).status, 'closed'); ok('47 dzień zamknięty w tygodniu: własne godziny go otwierają, powrót zamyka');
  await s.saunaAdmin.saveSettings({ hours: week });

  // potwierdzony wynajem poza nowymi godzinami dnia: ekran uprzedza właściciela
  const r = (a, b) => ({ start: new Date(a), end: new Date(b) });
  const list = [r('2026-12-28T09:00:00Z', '2026-12-28T12:00:00Z'), r('2026-12-28T15:00:00Z', '2026-12-28T18:00:00Z'), r('2026-12-28T20:00:00Z', '2026-12-28T23:00:00Z')];
  assert.deepEqual(s.rentalsOutside(list, '2026-12-28', ['16:00', '22:00']).map((x) => s.hoursText(x)), ['10:00–13:00', '21:00–24:00']);
  assert.deepEqual(s.rentalsOutside(list, '2026-12-28', ['10:00', '24:00']), []); ok('48 wynajem poza nowymi godzinami dnia');

  // telefon w innej strefie: godziny sauny zawsze w czasie polskim (zapis wraca do bazy)
  const tz = process.env.TZ;
  process.env.TZ = 'Europe/London';
  assert.equal(new Date('2026-12-28T16:00:00Z').getHours(), 16);
  assert.deepEqual(s.hoursOf(r('2026-12-28T16:00:00Z', '2026-12-28T23:00:00Z')), ['17:00', '24:00']);
  assert.deepEqual(s.hoursOf(r('2027-07-10T15:00:00Z', '2027-07-10T21:30:00Z')), ['17:00', '23:30']);
  await s.saunaAdmin.setHours(day(11), ['12:00', '20:00']); assert.equal(hm(ev(11)), '12:00–20:00');
  await s.saunaAdmin.setHours(day(11), null);
  if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz;
  await s.reloadSauna(); ok('49 godziny w czasie polskim także na telefonie w innej strefie');
}

// goście z telefonu
await s.saunaAdmin.addGuest({ sessionId: null, day: day(5), seats: 3, name: ' Jan Telefon ', phone: '600 100 200' });
const g = await s.saunaAdmin.guests(null, day(5));
assert.equal(g.guests[0].name, 'Jan Telefon'); assert.equal(g.guests[0].note, 'tel. 600 100 200'); ok('18 gość z telefonu na liście');
await assert.rejects(s.saunaAdmin.addGuest({ sessionId: null, day: day(5), seats: 1, name: ' ', phone: '' }), /Wpisz imię/); ok('19 gość bez nazwiska odrzucony');
const before = ev(5).taken;
await s.saunaAdmin.cancelGuest(g.guests[0].bookingId);
assert.equal(ev(5).taken, before - 3); ok('20 odwołanie gościa zwalnia miejsca');

// wydarzenia
const st = () => s.getSaunaState();
assert.equal(st().events.length, 3); assert.equal(st().types.length, 3); ok('21 3 wydarzenia i 3 rodzaje');
const [e1, , e3] = st().events;
await s.bookEvent(e1.id, 2);
assert.equal(st().events[0].taken, e1.taken + 2); assert.equal(st().events[0].mine, 2); ok('22 bilety kupione');
assert.equal(e3.status, 'full');
await assert.rejects(s.bookEvent(e3.id, 1), /Brak wolnych miejsc/); ok('23 pełne wydarzenie');
await s.joinWaitlist(e3.id, 1);
assert.equal(st().events[2].meWaiting, true); ok('24 lista oczekujących');
await s.leaveWaitlist(e3.id);
assert.equal(st().events[2].meWaiting, false); ok('25 wypisanie z listy');
const past = new Date(Date.now() - 86_400_000);
await assert.rejects(s.saunaAdmin.saveEvent({ typeId: 'et-war', title: 'X', description: '', start: past, end: new Date(+past + 3_600_000), capacity: 10, price: null }), /w przyszłości/);
ok('26 wydarzenie w przeszłości odrzucone');
const start = new Date(Date.now() + 3 * 86_400_000);
const id = await s.saunaAdmin.saveEvent({ typeId: 'et-war', title: ' Warsztaty ', description: '', start, end: new Date(+start + 7_200_000), capacity: 12, price: 0 });
assert.ok(st().events.some((e) => e.id === id && e.title === 'Warsztaty' && e.price === 0)); ok('27 nowe wydarzenie widoczne dla klientów');
assert.deepEqual(await s.saunaAdmin.removeEvent(id), { deleted: true, cancelledBookings: 0 }); ok('28 wydarzenie bez biletów znika');
const r = await s.saunaAdmin.removeEvent(e1.id);
assert.equal(r.deleted, false); ok('29 wydarzenie z biletami zostaje odwołane');
assert.ok(!st().events.some((e) => e.id === e1.id)); assert.equal(st().ownerEvents.find((e) => e.id === e1.id)?.status, 'cancelled');
ok('30 klient nie widzi odwołanego, właściciel widzi');
assert.equal(s.nextEvent(st().events)?.id, st().events[0].id); ok('31 najbliższe wydarzenie na start');
// 0054: ukryta liczba wolnych miejsc
assert.equal(s.seatsNote({ hideSeats: true, left: 20, capacity: 25 }), 'Są wolne miejsca');
assert.equal(s.seatsNote({ hideSeats: true, left: 5, capacity: 25 }), 'Ostatnie miejsca');
assert.equal(s.seatsNote({ hideSeats: true, left: 2, capacity: 10 }), 'Ostatnie miejsca');
assert.equal(s.seatsNote({ hideSeats: true, left: 3, capacity: 10 }), 'Są wolne miejsca');
assert.equal(s.seatsNote({ hideSeats: false, left: 20, capacity: 25 }), null); ok('32 ukryta liczba: „Są wolne miejsca”, pod koniec „Ostatnie miejsca”');
assert.equal(s.maxTickets({ hideSeats: true, left: 2 }, 20), 20);
assert.equal(s.maxTickets({ hideSeats: false, left: 2 }, 20), 2); ok('33 przy ukrytej liczbie licznik biletów jej nie zdradza');
assert.equal(s.maxTickets({ hideSeats: true, left: 25 }, 4), 4);
assert.equal(s.maxTickets({ hideSeats: false, left: 25 }, 30), 25);
assert.equal(s.maxTickets({ hideSeats: false, left: 0 }, 4), 1); ok('33a licznik kończy się na liczbie z zasad właściciela, a nie na stałych 20');
assert.ok(st().events.every((e) => e.hideSeats === true)); ok('34 wydarzenia przykładowe: liczba ukryta');
// 0056: wydarzenie na wynajętym terminie — decyduje właściciel
const rs = new Date(Date.now() + 40 * 86_400_000), re = new Date(+rs + 3 * 3_600_000);
s.demoRentals.set('r', { start: rs, end: re });
const dr = { typeId: 'et-war', title: 'Na wynajętym', description: '', start: rs, end: re, capacity: 10, price: null };
await assert.rejects(s.saunaAdmin.saveEvent(dr), (e) => s.isRentalConflict(e) && /sauna jest wynajęta/.test(e.message)); ok('35 bez zgody: pytanie zamiast zapisu');
const oid = await s.saunaAdmin.saveEvent(dr, true);
assert.equal(st().ownerEvents.find((e) => e.id === oid)?.withRental, true); assert.equal(st().events.find((e) => e.id === oid)?.status, 'open'); ok('36 ze zgodą: wydarzenie otwarte, z dopiskiem dla właściciela');
await s.saunaAdmin.saveEvent({ ...dr, id: oid, title: 'Nowa nazwa' }); ok('37 zmiana nazwy bez ponownego pytania');
s.demoRentals.clear();
// 0069: minione i odwołane można usunąć z listy właściciela (bilety zostają w bazie)
await assert.rejects(s.hideEvent(e3.id), /Najpierw odwołaj/); ok('38 nadchodzącego nie da się usunąć z listy');
await s.hideEvent(e1.id);
await s.reloadOwnerEvents();
assert.ok(!st().ownerEvents.some((e) => e.id === e1.id) && st().ownerEvents.some((e) => e.id === e3.id)); ok('39 odwołane znika z listy (także po odświeżeniu), nadchodzące zostaje');
const e2 = st().ownerEvents.find((e) => e.id === 'e2'), ago = new Date(Date.now() - 2 * 86_400_000);
await s.saunaAdmin.saveEvent({ id: e2.id, typeId: e2.typeId, title: e2.title, description: e2.description, start: ago, end: new Date(+ago + 3_600_000), capacity: e2.capacity, price: e2.price });
assert.equal(st().ownerEvents.find((e) => e.id === 'e2')?.status, 'past');
assert.equal(await s.hideOldEvents(), 1);
assert.ok(!st().ownerEvents.some((e) => e.id === 'e2') && st().ownerEvents.some((e) => e.id === e3.id)); ok('40 „Usuń wszystkie minione”: liczba i lista');
assert.equal(await s.hideOldEvents(), 0); ok('41 drugi raz nic do usunięcia');
