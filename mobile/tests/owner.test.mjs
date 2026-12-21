// Narzędzia właściciela w trybie przykładowym (bez bazy): lista zadań, zapytania o wynajem, plan dnia.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/owner.test.mjs
import assert from 'node:assert/strict';
globalThis.__ZAPIECEK_MODE__ = 'demo';
const { initBackend } = await import('../src/backend.ts');
await initBackend();
const o = await import('../src/owner.ts');
const { isoDate } = await import('../src/slots.ts');
const ok = (n) => console.log('OK', n);
const today = isoDate(new Date());
const st = () => o.getOwnerState();

await o.reloadTasks();
assert.equal(st().tasks.length, 3); assert.equal(st().tasks[0].dueDate, today); ok('1 przykładowe zadania, pierwsze na dziś');
await assert.rejects(o.saveTask({ title: '   ', dueDate: null, important: false }), /Wpisz/); ok('2 puste zadanie odrzucone');
await o.saveTask({ title: ' Zamówić ręczniki ', dueDate: null, important: true });
assert.ok(st().tasks.some((t) => t.title === 'Zamówić ręczniki' && t.important)); ok('3 nowe zadanie (spacje obcięte, ważne)');
const t = st().tasks.find((x) => x.title === 'Zamówić ręczniki');
await o.setTaskDone(t.id, true);
assert.equal(st().tasks[st().tasks.length - 1].id, t.id); assert.ok(st().tasks.find((x) => x.id === t.id).done); ok('4 zrobione idzie na koniec');
await o.deleteTask(t.id);
assert.ok(!st().tasks.some((x) => x.id === t.id)); ok('5 usunięte znika');

await o.reloadInquiries();
assert.equal(st().inquiries.length, 1); ok('6 przykładowe zapytanie');
await assert.rejects(o.submitInquiry({ name: 'Jan', company: '', phone: '', email: '', people: '', when: '', message: '' }), /telefon albo e-mail/);
ok('7 bez kontaktu odrzucone');
await o.submitInquiry({ name: 'Jan Kowalski', company: '', phone: '600 100 200', email: '', people: '12', when: 'piątek', message: 'Urodziny' });
await o.reloadInquiries();
assert.equal(st().inquiries[0].name, 'Jan Kowalski'); assert.equal(st().inquiries[0].people, 12); ok('8 nowe zapytanie na górze listy');
const q = st().inquiries[0];
await o.updateInquiry(q.id, { status: 'offer_sent', ownerNote: 'Oferta mailem', price: '1500' });
assert.deepEqual([st().inquiries[0].status, st().inquiries[0].ownerNote, st().inquiries[0].price], ['offer_sent', 'Oferta mailem', 1500]); ok('9 status, notatka, cena');
const start = new Date(); start.setDate(start.getDate() + 3); start.setHours(18, 0, 0, 0);
await assert.rejects(o.acceptInquiry(q.id, start, start, null), /później niż początek/); ok('10 zły czas wynajmu odrzucony');
await o.acceptInquiry(q.id, start, new Date(+start + 5 * 3_600_000), null);
assert.equal(st().inquiries[0].status, 'accepted'); ok('11 przyjęte');
await assert.rejects(o.updateInquiry(q.id, { status: 'rejected' }), /najpierw odwołaj/); ok('12 przyjętego nie zmienisz bez odwołania');
const plan = await o.loadAgenda(isoDate(start));
assert.equal(plan.rentals[0].name, 'Jan Kowalski'); ok('13 wynajem w planie dnia');
await o.cancelRental(q.id);
assert.equal(st().inquiries[0].status, 'cancelled'); ok('14 wynajem odwołany');

const agenda = await o.loadAgenda(today);
assert.equal(agenda.owner, true); assert.ok(agenda.tasks.length >= 1); ok('15 plan dnia: zadania na dziś');
const tomorrow = isoDate(new Date(Date.now() + 86_400_000));
const a2 = await o.loadAgenda(tomorrow);
assert.ok(a2.massages.length >= 1 && a2.massages[0].client === 'Przykładowy klient'); ok('16 plan dnia: przykładowe masaże jutro');

// 0068: usuwanie starych zapytań (uwaga Pawła nr 33) — zamknięte i minione znikają z listy, aktywne zostają
await o.reloadInquiries();
const anna = st().inquiries.find((x) => x.status === 'new');
assert.equal(o.canHideInquiry(anna), false); assert.equal(o.canHideInquiry(st().inquiries.find((x) => x.id === q.id)), true);
ok('17 usunąć można odwołane, nowego nie');
await assert.rejects(o.hideInquiry(anna.id), /Najpierw odrzuć albo odwołaj/); ok('18 aktywnego nie usuniesz');
await o.hideInquiry(q.id);
assert.ok(!st().inquiries.some((x) => x.id === q.id) && st().inquiries.some((x) => x.id === anna.id)); ok('19 usunięte znika z listy, reszta zostaje');
for (const name of ['Odrzucony Klient', 'Miniony Wynajem', 'Nowy Klient']) {
  await o.submitInquiry({ name, company: '', phone: '600 100 200', email: '', people: '', when: '', message: '' });
}
await o.reloadInquiries();
const byName = (n) => st().inquiries.find((x) => x.name === n);
await o.updateInquiry(byName('Odrzucony Klient').id, { status: 'rejected' });
const past = new Date(Date.now() - 2 * 86_400_000);
await o.acceptInquiry(byName('Miniony Wynajem').id, past, new Date(+past + 3 * 3_600_000), null);
assert.equal(o.canHideInquiry(byName('Miniony Wynajem')), true); assert.equal(o.canHideInquiry(byName('Nowy Klient')), false);
ok('20 przyjęty wynajem z minionym terminem można usunąć');
assert.equal(await o.hideClosedInquiries(), 2);
assert.deepEqual(st().inquiries.map((x) => x.name).sort(), ['Anna Nowak', 'Nowy Klient']); ok('21 „Usuń wszystkie zamknięte”: liczba i lista');
assert.equal(await o.hideClosedInquiries(), 0); ok('22 drugi raz nic do usunięcia');

// 0070 (uwaga Pawła nr 37): klient zadzwonił — właściciel wpisuje wynajem, termin od razu zablokowany
{
  const r = await import('../src/rental.ts');
  const from = new Date(); from.setDate(from.getDate() + 4); from.setHours(16, 0, 0, 0);
  const to = new Date(+from + 3 * 3_600_000);
  const calc = r.quote(r.DEFAULT_RENTAL, ['wet'], 4, 3);
  const base = { start: from.toISOString(), end: to.toISOString(), name: 'Ola Telefon', phone: '600 700 800', people: 4, packages: ['wet'], whisks: 3, note: ' Zaliczka ' };
  await assert.rejects(o.addRental({ ...base, phone: ' ' }, calc), /telefon klienta/);
  await assert.rejects(o.addRental({ ...base, phone: 'wieczorem' }, calc), /Sprawdź numer/);
  await assert.rejects(o.addRental({ ...base, end: base.start }, calc), /później niż początek/);
  await assert.rejects(o.addRental({ ...base, start: new Date(Date.now() - 86_400_000).toISOString(), end: new Date(Date.now() - 80_000_000).toISOString() }, calc), /w przyszłości/);
  ok('23 wpis z telefonu: brak lub zły telefon, zły i miniony termin odrzucone');
  const id = await o.addRental(base, calc);
  const w = st().inquiries.find((x) => x.id === id);
  assert.deepEqual([w.status, w.kind, w.byOwner, w.hasAccount, w.price, w.quote, w.whisks, w.ownerNote, w.packages[0].name],
    ['accepted', 'sauna', true, false, 310, 310, 3, 'Zaliczka', 'Mała sauna mokra']);
  assert.equal(o.canHideInquiry(w), false); ok('24 wpis z telefonu: przyjęty, bez konta, cena z cennika 310 zł, na liście aktywnych');
  assert.ok((await o.loadAgenda(isoDate(from))).rentals.some((x) => x.name === 'Ola Telefon')); ok('25 wpis z telefonu w planie dnia');
  await assert.rejects(o.addRental({ ...base, start: new Date(+from + 3_600_000).toISOString(), end: new Date(+to + 3_600_000).toISOString() }, calc), /już wynajęta/);
  ok('26 drugi wynajem na zajęty termin odrzucony');
  const later = new Date(+from + 86_400_000);
  const id2 = await o.addRental({ ...base, start: later.toISOString(), end: new Date(+later + 3 * 3_600_000).toISOString(), price: '450,5' }, calc);
  assert.equal(st().inquiries.find((x) => x.id === id2).price, 450.5); ok('27 własna cena zamiast cennika');
}
