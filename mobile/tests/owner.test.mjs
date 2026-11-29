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
