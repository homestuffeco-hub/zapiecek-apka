// Zmiana terminu i odwołanie wydarzenia z gośćmi (0088): najpierw pytanie, potem zapis; po zapisie prawdziwa liczba wiadomości
// i lista osób do obdzwonienia, która zostaje na ekranie. Stara baza bez tych danych niczego nie wywraca i niczego nie obiecuje.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/event-people.test.mjs
import assert from 'node:assert/strict';
import { alerts, all, asked, button, check, count, db, done, idle, open, press, routes, sent, signInOwner, text, type, valueOf, yes } from './panel.mjs';

const at = (days, h) => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, h); };
const row = (x = {}) => ({ id: 'e1', typeId: 't1', type: 'Noc saunowa', title: 'Noc saunowa', description: '', start: at(5, 18).toISOString(), end: at(5, 22).toISOString(),
  capacity: 20, taken: 5, left: 15, price: 100, cancelled: false, mine: 0, waiting: 0, meWaiting: false, status: 'open', photos: [], ...x });
const PEOPLE = { guests: 5, notified: 3, toCall: [{ name: 'Jan Kowalski', phone: '600 100 200', seats: 2 }, { name: '', phone: null, seats: 1 }], inPackage: 1 };
const events = (...rows) => ({ types: [{ id: 't1', name: 'Noc saunowa' }], events: rows });
await signInOwner({ app_events: events(row()), admin_session_guests: { guests: [], waiting: [] }, admin_event_contacts: PEOPLE, admin_save_event: 'e1', admin_unused_photos: [], admin_event_types: [] });
const { reloadOwnerEvents } = await import('../src/sauna.ts');
const start = async (over = {}, contacts = PEOPLE) => {
  db.answers.app_events = events(row(over)); db.answers.admin_event_contacts = contacts;
  await reloadOwnerEvents(); await idle();
  return open('admin/wydarzenie', { id: 'e1' });
};
const { dayLabel, dayOf, isoDate } = await import('../src/slots.ts');
const dayButton = (n) => dayLabel(dayOf(isoDate(at(n, 12))));

await check('nowy dzień: przed zapisem pytanie z liczbą gości, wiadomością i masażem w starym dniu', async () => {
  const view = await start();
  await press(view, dayButton(7));
  await press(view, 'Zapisz');
  assert.equal(count('admin_save_event'), 0, 'bez zgody nic nie idzie do bazy');
  assert.equal(asked()?.title, 'Zmienić termin?');
  assert.match(asked().message, /^Są zapisani goście \(5\)\. Wyślemy im wiadomość o nowym terminie\./);
  assert.match(asked().message, /Do obdzwonienia: 2 rezerwacje, bo powiadomienie tam nie dotrze\./);
  assert.match(asked().message, /1 osoba ma w pakiecie także masaż\. Masaż zostaje w starym dniu/);
  asked().buttons[0].onPress?.(); await idle();
  assert.equal(count('admin_save_event'), 0, '„Nie” nic nie zapisuje');
});
await check('po zgodzie: zapis, prawdziwa liczba wiadomości i lista telefonów, która zostaje', async () => {
  const { Linking } = await import('react-native'), called = [];
  Linking.openURL = (url) => { called.push(url); };
  const view = await start();
  await press(view, dayButton(7));
  await press(view, 'Zapisz');
  await yes(view);
  assert.equal(sent('admin_save_event').p.start, at(7, 18).toISOString());
  const seen = text(view());
  for (const part of ['Termin zmieniony', 'Powiadomienie w telefonie dostaną 3 osoby.', 'Do obdzwonienia', 'Jan Kowalski · 2 osoby', 'Gość bez imienia · 1 osoba', 'Bez numeru telefonu', 'Masaż z pakietu został w starym dniu']) assert.ok(seen.includes(part), part);
  assert.deepEqual(routes, [], 'ekran nie zamyka się sam');
  await press(view, 'Zadzwoń: 600 100 200');
  assert.deepEqual(called, ['tel:600100200']);
  await press(view, 'Gotowe');
  assert.deepEqual(routes, ['wstecz']);
});
await check('kontakty czytane przed zapisem (po zapisie gość mógłby już zniknąć z listy)', async () => {
  const view = await start();
  await press(view, 'Początek: więcej');
  await press(view, 'Zapisz'); await yes(view);
  const order = db.calls.map((c) => c.fn).filter((f) => f === 'admin_event_contacts' || f === 'admin_save_event');
  assert.deepEqual(order, ['admin_event_contacts', 'admin_save_event']);
});
await check('ta sama data, inna godzina: masaż zostaje „o starej godzinie”', async () => {
  const view = await start();
  await press(view, 'Początek: więcej');
  await press(view, 'Zapisz');
  assert.match(asked().message, /Masaż zostaje o starej godzinie/);
});
await check('zmiana bez ruszania terminu i wydarzenie bez gości: bez pytania', async () => {
  let view = await start();
  await press(view, '30 miejsc');
  await press(view, 'Zapisz');
  assert.deepEqual([alerts.length, count('admin_event_contacts'), count('admin_save_event'), routes], [0, 0, 1, ['wstecz']]);
  view = await start({ taken: 0, left: 20 }, { guests: 0, notified: 0, toCall: [], inPackage: 0 });
  await press(view, dayButton(7));
  await press(view, 'Zapisz');
  assert.deepEqual([alerts.length, count('admin_save_event')], [0, 1]);
});
await check('brak sieci przy pytaniu o gości: nic się nie zapisuje', async () => {
  const view = await start();
  db.fail.add('admin_event_contacts');
  await press(view, dayButton(7)); await press(view, 'Zapisz');
  db.fail.clear();
  assert.deepEqual([asked()?.title, count('admin_save_event')], ['Nie udało się zapisać', 0]);
});
await check('odwołanie: pytanie mówi o wiadomości i masażu, a po nim lista do obdzwonienia', async () => {
  const view = await start();
  db.answers.admin_remove_event = { deleted: false, cancelledBookings: 4, notified: 3, toCall: PEOPLE.toCall };
  await press(view, 'Odwołaj');
  assert.match(asked().message, /są już zapisani goście \(5\)\. Ich rezerwacje zostaną anulowane\. Wyślemy im wiadomość\./);
  assert.match(asked().message, /Masaż z pakietu zostaje \(1 osoba\)\. Klient zdecyduje/);
  await yes(view);
  const seen = text(view());
  for (const part of ['Wydarzenie odwołane', 'Anulowano 4 rezerwacje.', 'Powiadomienie w telefonie dostaną 3 osoby.', 'Do obdzwonienia', 'Zadzwoń: 600 100 200']) assert.ok(seen.includes(part), part);
  assert.equal(alerts.some((a) => /Klienci widzą, że wydarzenie zostało odwołane/.test(`${a.title} ${a.message}`)), false, 'stary tekst zniknął');
});
await check('stara odpowiedź bazy (sama liczba rezerwacji): ekran działa i niczego nie obiecuje', async () => {
  const view = await start({}, {});
  db.answers.admin_remove_event = { deleted: false, cancelledBookings: 4 };
  await press(view, 'Odwołaj');
  assert.doesNotMatch(asked().message, /Wyślemy/);
  await yes(view);
  const seen = text(view());
  assert.ok(seen.includes('Daj gościom znać, że wydarzenie się nie odbędzie.'), seen.slice(0, 300));
  assert.ok(!seen.includes('Do obdzwonienia') && !seen.includes('dostał'));
});

const LIST = { deleted: false, cancelledBookings: 4, notified: 3, toCall: PEOPLE.toCall };
await check('sieć padła przy odwołaniu: ekran tego nie ukrywa, a drugie dotknięcie bez pytania oddaje listę do obdzwonienia', async () => {
  const view = await start();
  db.fail.add('admin_remove_event');
  await press(view, 'Odwołaj'); await yes(view);
  assert.deepEqual([asked().title, asked().message], ['Brak połączenia', 'Nie wiemy, czy wydarzenie zostało odwołane. Dotknij „Odwołaj” jeszcze raz, zobaczysz też, do kogo zadzwonić.']);
  db.fail.clear();
  db.answers.app_events = events(row({ cancelled: true, status: 'cancelled', taken: 0 })); // baza jednak zapisała
  await reloadOwnerEvents(); await idle();
  db.answers.admin_remove_event = LIST;
  const questions = alerts.length;
  await press(view, 'Odwołaj');
  assert.equal(alerts.length, questions, 'zgoda już była');
  for (const part of ['Wydarzenie odwołane', 'Anulowano 4 rezerwacje.', 'Zadzwoń: 600 100 200']) assert.ok(text(view()).includes(part), part);
});
await check('sieć padła przy usuwaniu wydarzenia bez gości: po ponowieniu „Usunięto”, a nie „Nie ma takiego wydarzenia”', async () => {
  const none = { guests: 0, notified: 0, toCall: [], inPackage: 0 };
  const view = await start({ taken: 0, left: 20 }, none);
  db.fail.add('admin_remove_event');
  await press(view, 'Usuń'); await yes(view);
  assert.equal(asked().message, 'Nie wiemy, czy wydarzenie zostało usunięte. Dotknij „Usuń” jeszcze raz.');
  db.fail.clear();
  const rpc = globalThis.__FAKE__.rpc;
  globalThis.__FAKE__.rpc = async (fn, args) => (fn === 'admin_remove_event' ? { data: null, error: { message: 'Nie ma takiego wydarzenia.', code: 'P0001' } } : rpc(fn, args));
  db.answers.app_events = events();
  await press(view, 'Usuń');
  globalThis.__FAKE__.rpc = rpc;
  assert.deepEqual([asked().title, routes], ['Usunięto', ['wstecz']]);
});
await check('„Usuń” po zerwanej sieci: gdy w tym czasie ktoś kupił bilet, pytamy od nowa, już o odwołanie', async () => {
  const none = { guests: 0, notified: 0, toCall: [], inPackage: 0 };
  let view = await start({ taken: 0, left: 20 }, none);
  db.fail.add('admin_remove_event');
  await press(view, 'Usuń'); await yes(view);
  db.fail.clear(); db.calls = [];
  db.answers.app_events = events(row({ taken: 2, left: 18 })); db.answers.admin_event_contacts = PEOPLE;
  await reloadOwnerEvents(); await idle();
  await press(view, 'Odwołaj');
  assert.deepEqual([asked().title, count('admin_remove_event')], ['Odwołać wydarzenie?', 0]);
  view = await start({ taken: 0, left: 20 }, none); // nadal nikogo nie ma: druga zgoda niepotrzebna
  db.fail.add('admin_remove_event');
  await press(view, 'Usuń'); await yes(view);
  db.fail.clear(); db.answers.admin_remove_event = { deleted: true, cancelledBookings: 0 };
  const questions = alerts.length;
  await press(view, 'Usuń');
  assert.deepEqual([alerts.length, asked().title, routes], [questions + 1, 'Usunięto', ['wstecz']]);
});
await check('odwołane wydarzenie otwarte od nowa: lista do obdzwonienia jest na ekranie, po terminie już nie', async () => {
  const cancelled = { cancelled: true, status: 'cancelled', taken: 0 };
  let view = await start(cancelled);
  let seen = text(view());
  for (const part of ['Do obdzwonienia', 'Jan Kowalski · 2 osoby', 'Zadzwoń: 600 100 200', 'Lista jest pusta.']) assert.ok(seen.includes(part), part);
  assert.ok(!button(view(), 'Odwołaj') && !button(view(), 'Usuń'));
  view = await start({ ...cancelled, start: at(-1, 18).toISOString(), end: at(-1, 22).toISOString() });
  assert.ok(!text(view()).includes('Do obdzwonienia'));
  db.answers.app_events = events(row(cancelled)); await reloadOwnerEvents();
  db.fail.add('admin_event_contacts');
  view = await open('admin/wydarzenie', { id: 'e1' });
  assert.ok(text(view()).includes('Nie udało się wczytać, do kogo zadzwonić.'));
  db.fail.clear();
  await press(view, 'Spróbuj ponownie'); await idle();
  assert.ok(text(view()).includes('Zadzwoń: 600 100 200'));
});
const LOST = 'Nie wiemy, czy wydarzenie się zapisało. Dotknij „Zapisz” jeszcze raz. Sprawdzimy to i nic nie zapisze się podwójnie.';
await check('nowy termin, na który nie doszła odpowiedź: ponowienie nie pyta drugi raz i oddaje listę do obdzwonienia', async () => {
  const view = await start();
  db.fail.add('admin_save_event');
  await press(view, dayButton(7)); await press(view, 'Zapisz'); await yes(view);
  assert.deepEqual([asked().title, asked().message], ['Brak połączenia', LOST]);
  db.fail.clear();
  db.answers.app_events = events(row({ start: at(7, 18).toISOString(), end: at(7, 22).toISOString() })); // baza jednak zapisała
  const questions = alerts.length;
  await press(view, 'Zapisz');
  assert.equal(alerts.length, questions);
  for (const part of ['Termin zmieniony', 'Zadzwoń: 600 100 200']) assert.ok(text(view()).includes(part), part);
});
await check('nowy termin nie doszedł do bazy: pytanie jest jeszcze raz, a zapis idzie z nowym terminem', async () => {
  const view = await start();
  db.fail.add('admin_save_event');
  await press(view, dayButton(7)); await press(view, 'Zapisz'); await yes(view);
  db.fail.clear();
  await press(view, 'Zapisz');
  assert.equal(asked().title, 'Zmienić termin?');
  await yes(view);
  assert.deepEqual([sent('admin_save_event').p.start, text(view()).includes('Termin zmieniony')], [at(7, 18).toISOString(), true]);
});
await check('nowe wydarzenie, na które nie doszła odpowiedź: ponowienie poprawia tamto, a nie dodaje drugiego', async () => {
  db.answers.app_events = events(); await reloadOwnerEvents(); await idle();
  const fresh = async () => { const view = await open('admin/wydarzenie', { id: 'new' }); type(view, 'Nazwa', 'Noc zapachów'); return view; };
  let view = await fresh();
  db.fail.add('admin_save_event');
  await press(view, 'Zapisz');
  assert.deepEqual([asked().title, asked().message], ['Brak połączenia', LOST]);
  const first = sent('admin_save_event').p;
  db.fail.clear();
  db.answers.app_events = events(row({ id: 'e9', title: first.title, start: first.start, end: first.end, taken: 0 }));
  db.answers.admin_save_event = 'e9';
  await press(view, 'Zapisz');
  assert.deepEqual([first.id, sent('admin_save_event').p.id, asked().title], [null, 'e9', 'Powiadomić klientów?']);
  db.answers.app_events = events(); await reloadOwnerEvents();
  view = await fresh(); // tym razem zapis naprawdę nie doszedł
  db.fail.add('admin_save_event'); await press(view, 'Zapisz'); db.fail.clear();
  await press(view, 'Zapisz');
  assert.equal(sent('admin_save_event').p.id, null);
  db.answers.admin_save_event = 'e1';
});
await check('gość z telefonu, na którego nie doszła odpowiedź: nie dopisujemy go drugi raz', async () => {
  const g = (id, x = {}) => ({ bookingId: id, name: 'Jan Nowak', bookedBy: null, email: null, phone: null, note: null, seats: 2, source: 'admin', createdAt: '2026-12-20T10:00:00Z', ...x });
  const add = async (after) => {
    db.answers.admin_session_guests = { guests: [g('stary')], waiting: [] };
    const view = await start();
    type(view, 'Imię i nazwisko', ' Jan Nowak ');
    db.fail.add('admin_add_guest'); after();
    await press(view, 'Dopisz gościa');
    db.fail.clear();
    return [asked()?.title, valueOf(view, 'Imię i nazwisko')];
  };
  assert.deepEqual(await add(() => { db.answers.admin_session_guests = { guests: [g('stary'), g('nowy')], waiting: [] }; }), [undefined, ''], 'zapis doszedł: zwykły sukces');
  assert.deepEqual(await add(() => {}), ['Nie udało się dopisać', ' Jan Nowak '], 'zapisu nie ma: ten sam gość sprzed chwili to nie dowód');
  assert.deepEqual(await add(() => { db.fail.add('admin_session_guests'); }), ['Brak połączenia', ' Jan Nowak ']);
  db.answers.admin_session_guests = { guests: [], waiting: [] };
});
await check('dwa szybkie dotknięcia „Odwołaj”: jedno pytanie, a po „Nie” przycisk znowu działa', async () => {
  const view = await start();
  db.answers.admin_remove_event = LIST;
  const tap = button(view(), 'Odwołaj').props.onPress;
  tap(); tap(); await idle();
  assert.equal(alerts.length, 1);
  assert.equal(button(view(), 'Odwołaj').props.disabled, true);
  asked().buttons[0].onPress(); await idle();
  assert.equal(count('admin_remove_event'), 0);
  await press(view, 'Odwołaj'); await yes(view);
  assert.equal(count('admin_remove_event'), 1);
});
await check('teksty pytania: trwające wydarzenie, sami goście bez konta, stara baza', async () => {
  const { moveQuestion, movedOutcome, parseEventPeople } = await import('../src/event-people.ts');
  const now = at(5, 18), p = parseEventPeople(PEOPLE), later = { taken: 5, start: at(7, 18), sameDay: false, now };
  assert.match(moveQuestion(p, { ...later, start: at(5, 17), sameDay: true }), /Wydarzenie już trwa, więc nie wyślemy im wiadomości/);
  assert.equal(movedOutcome(p, { ...later, start: at(5, 17), sameDay: true }).lines[0], 'Wydarzenie już trwa, więc nikt nie dostał wiadomości.');
  assert.equal(moveQuestion({ ...p, notified: 0, inPackage: 0 }, later), 'Są zapisani goście (5). Do obdzwonienia: 2 rezerwacje, bo powiadomienie tam nie dotrze. Telefony pokażemy zaraz potem.');
  assert.equal(moveQuestion(null, later), 'Są zapisani goście (5). Daj im znać o nowym terminie, aplikacja im tego nie wyśle.');
  assert.equal(moveQuestion(null, { ...later, taken: 0 }), null);
  assert.deepEqual([parseEventPeople(null), parseEventPeople({}), parseEventPeople({ notified: 0 })], [null, null, { guests: 0, notified: 0, toCall: [], inPackage: 0 }]);
});
await check('odwołanie jednego gościa: konto dostanie wiadomość, bez konta trzeba zadzwonić', async () => {
  const { guestCancelNote } = await import('../src/event-people.ts');
  assert.equal(guestCancelNote({ client: 'c1', phone: null }, false), 'Klient dostanie wiadomość w aplikacji.');
  assert.equal(guestCancelNote({ client: 'c1', phone: null }, true), 'Ten termin już minął, więc klient nie dostanie wiadomości.');
  assert.equal(guestCancelNote({ client: null, phone: '600 100 200' }, false), 'Ta osoba nie ma konta w aplikacji i nie dostanie wiadomości. Zadzwoń do niej: 600 100 200.');
  assert.equal(guestCancelNote({ client: null, phone: null }, false), 'Ta osoba nie ma konta w aplikacji i nie dostanie wiadomości. Zadzwoń do niej.');
  assert.equal(guestCancelNote({ client: undefined, phone: null }, false), '', 'stara baza bez konta gościa: nic nie twierdzimy');
});
await check('lista gości: „Odwołaj” przy gościu mówi, czy dostanie wiadomość', async () => {
  const guest = (id, clientId) => ({ bookingId: id, name: `Gość ${id}`, bookedBy: null, email: null, phone: '600 100 200', note: null, seats: 1, source: 'app', createdAt: '2026-12-20T10:00:00Z',
    due: 100, settled: false, clientId });
  db.answers.admin_session_guests = { guests: [guest('a', 'c1'), guest('b', null)], waiting: [] };
  db.answers.booking_package_info = null;
  const view = await start();
  const cancels = () => all(view(), 'Pressable').filter((p) => text(p) === 'Odwołaj');
  cancels()[0].props.onPress(); await idle();
  assert.match(asked().message, /Klient dostanie wiadomość w aplikacji\./);
  cancels()[1].props.onPress(); await idle();
  assert.match(asked().message, /nie dostanie wiadomości\. Zadzwoń do niej: 600 100 200\./);
  assert.equal(count('cancel_booking'), 0);
});
await check('baza bez admin_event_contacts: null zamiast błędu, każdy inny błąd idzie dalej', async () => {
  const { saunaAdmin } = await import('../src/sauna.ts');
  const rpc = globalThis.__FAKE__.rpc;
  globalThis.__FAKE__.rpc = async (fn, args) => (fn === 'admin_event_contacts' ? { data: null, error: { message: 'Could not find the function', code: 'PGRST202' } } : rpc(fn, args));
  try { assert.equal(await saunaAdmin.eventContacts('e1'), null); } finally { globalThis.__FAKE__.rpc = rpc; }
  db.fail.add('admin_event_contacts');
  try { await assert.rejects(saunaAdmin.eventContacts('e1'), (e) => e.code === 'network'); } finally { db.fail.clear(); }
});
done();
