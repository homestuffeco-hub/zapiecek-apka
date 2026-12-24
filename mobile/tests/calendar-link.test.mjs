// „Dodaj do kalendarza”: link do Kalendarza Google, przyciski w Koncie i okienko po rezerwacji (prawdziwe ekrany, sztuczna baza).
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/calendar-link.test.mjs
import assert from 'node:assert/strict';
import { alerts, all, button, check, close, db, done, idle, show, signIn, text } from './screen.mjs';

process.env.TZ = 'Europe/Warsaw'; // telefon w Polsce; inne strefy sprawdza osobny przypadek

const at = (h) => new Date(Date.now() + h * 3_600_000).toISOString();
const visit = (more) => ({ id: 'b1', status: 'confirmed', kind: 'masaz', service: 'Masaż dla kobiet w ciąży', minutes: 60, seats: null, price: 150, therapist: 'Darek', room: 'Gabinet 1',
  start: at(48), end: at(49), ...more });
Object.assign(db.answers, {
  app_me: { id: 'u1', email: 'ala@example.com', phone: '600100200', fullName: 'Alicja Nowak', role: 'client', therapistId: null, methods: ['google'] }, app_my_bookings: [], app_my_wallet: {}, app_my_rentals: [],
  app_catalog: { categories: [], services: [], therapists: [], rooms: [] }, app_availability: { busy: [], shifts: [] }, app_events: { types: [], events: [] },
});
const { Linking } = await import('react-native');
const ses = await import('../src/session.ts');
const { loadMyRentals, getRentalState } = await import('../src/rental.ts');
const { calendarUrl, rentalTerm, visitTerm, notifyBooked } = await import('../src/calendar-link.ts');
const { default: Konto } = await import('../app/(tabs)/konto.tsx');
const routes = globalThis.__ROUTES__;
signIn('u1'); await ses.bootstrap(); await idle();

const LABEL = '📅 Dodaj do kalendarza', NOTE = 'Wpis w Twoim kalendarzu nie zmieni się sam po odwołaniu albo zmianie terminu.';
const dates = (b) => new URL(calendarUrl(visitTerm({ ...visit(), ...b }, new Date('2026-01-01T00:00:00Z')))).searchParams.get('dates');

await check('link: gotowy wpis z nazwą, terminem, adresem i zdaniem o zmianach', async () => {
  const u = new URL(calendarUrl(visitTerm(visit({ start: '2027-01-07T16:00:00+00:00', end: '2027-01-07T17:00:00+00:00' }), new Date('2026-12-24T12:00:00Z'))));
  assert.equal(u.origin + u.pathname, 'https://calendar.google.com/calendar/render');
  assert.deepEqual(Object.fromEntries(u.searchParams), {
    action: 'TEMPLATE', text: 'Masaż · Sauna Zapiecek', dates: '20270107T160000Z/20270107T170000Z',
    location: 'Sauna Zapiecek, ul. Podgórna 11, 16-010 Studzianki', details: 'Zmiany i odwołanie w aplikacji Sauna Zapiecek.',
  });
});
await check('link nie zawiera rodzaju masażu, osób, telefonu, ceny, uwag ani numeru wizyty', async () => {
  const b = visit({ id: 'tajny-numer', voucher: { number: 1003, title: 'Bon', kind: 'amount', amount: 50 }, promotion: 'Promocja dla mam', note: 'boli mnie kręgosłup' });
  const url = decodeURIComponent(calendarUrl(visitTerm(b))).replace(/&dates=[^&]+/, ''); // cyfry godziny mogłyby udawać cenę
  for (const secret of ['ciąży', 'Darek', 'Alicja', 'Nowak', '600100200', 'ala@example.com', '150', '1003', 'Promocja', 'kręgosłup', 'Gabinet', 'tajny-numer']) assert.ok(!url.includes(secret), secret);
});
await check('znaki specjalne w tytule wydarzenia nie psują linku', async () => {
  const u = new URL(calendarUrl(visitTerm(visit({ kind: 'wydarzenie', service: 'Noc & ogień #1 + 100% „żaru”?' }))));
  assert.equal(u.searchParams.get('text'), 'Noc & ogień #1 + 100% „żaru”? · Sauna Zapiecek');
  assert.ok(!calendarUrl(visitTerm(visit())).includes('+'), 'odstęp jako %20, nie plus');
});
await check('zmiana czasu: ta sama godzina w Polsce to inna chwila latem i zimą, a noc zmiany czasu ma prawdziwą długość', async () => {
  // 17:00 w Polsce przed i po zmianie na letni (28.03.2027) i na zimowy (31.10.2027)
  assert.deepEqual([
    dates({ start: '2027-03-27T17:00:00+01:00', end: '2027-03-27T18:00:00+01:00' }), dates({ start: '2027-03-28T17:00:00+02:00', end: '2027-03-28T18:00:00+02:00' }),
    dates({ start: '2027-10-30T17:00:00+02:00', end: '2027-10-30T18:00:00+02:00' }), dates({ start: '2027-10-31T17:00:00+01:00', end: '2027-10-31T18:00:00+01:00' }),
  ], ['20270327T160000Z/20270327T170000Z', '20270328T150000Z/20270328T160000Z', '20271030T150000Z/20271030T160000Z', '20271031T160000Z/20271031T170000Z']);
  // wydarzenie 22:00–02:30 w noc 30/31.10: koniec o 2:30 zdarza się dwa razy, w linku jest ten właściwy
  assert.equal(dates({ kind: 'wydarzenie', start: '2027-10-30T22:00:00+02:00', end: '2027-10-31T02:30:00+01:00' }), '20271030T200000Z/20271031T013000Z');
});
await check('telefon ustawiony na inną strefę: w linku jest ta sama chwila', async () => {
  const seen = [], hours = [];
  for (const tz of ['America/New_York', 'Asia/Tokyo', 'Europe/Warsaw']) {
    process.env.TZ = tz; hours.push(new Date('2027-07-01T15:00:00Z').getHours());
    seen.push(dates({ start: '2027-07-01T15:00:00+00:00', end: '2027-07-01T16:00:00+00:00' }));
  }
  assert.deepEqual([hours, seen], [[11, 0, 17], Array(3).fill('20270701T150000Z/20270701T160000Z')]); // godziny dowodzą, że strefa naprawdę się zmieniła
});
await check('przycisk tylko przy potwierdzonej wizycie przed nami, z początkiem i końcem', async () => {
  const has = (more) => !!visitTerm(visit(more));
  assert.deepEqual([has({}), has({ status: 'pending' }), has({ status: 'cancelled' }), has({ start: at(-2), end: at(-1) }), has({ start: at(-0.5), end: at(0.5) }), has({ start: null }), has({ end: null }), has({ end: at(47) })],
    [true, false, false, false, false, false, false, false]);
});
await check('wynajem: tylko zatwierdzony i przed nami', async () => {
  const r = { id: 'r1', status: 'accepted', items: [{ name: 'Jacuzzi', price: 300, hours: 3 }], quote: 300, price: 300, start: new Date(at(48)), end: new Date(at(51)), people: 5, whisks: null, createdAt: '' };
  assert.equal(new URL(calendarUrl(rentalTerm(r))).searchParams.get('text'), 'Wynajem na wyłączność · Sauna Zapiecek');
  assert.deepEqual(['new', 'offer_sent', 'rejected', 'cancelled'].map((status) => rentalTerm({ ...r, status })), [null, null, null, null]);
  assert.deepEqual([rentalTerm({ ...r, start: new Date(at(-1)) }), rentalTerm({ ...r, start: null }), rentalTerm({ ...r, end: null })], [null, null, null]);
});

// ---------- Konto ----------
const PACK = [visit({ id: 'p1', package: true, packageMain: true, promotion: 'Masaż i wieczór' }), visit({ id: 'p2', kind: 'sauna', service: null, seats: 2, start: at(52), end: at(57), package: true, promotion: 'Masaż i wieczór' })];
const konto = async (bookings, rentals = []) => {
  Object.assign(db.answers, { app_my_bookings: bookings, app_my_rentals: rentals });
  await ses.retry(); await loadMyRentals(true); await idle(); close();
  return show(Konto);
};
const count = (view) => all(view, 'Pressable').filter((p) => text(p) === LABEL).length;
const opened = (view, n) => { routes.length = 0; all(view, 'Pressable').filter((p) => text(p) === LABEL)[n].props.onPress(); return new URL(routes[0]).searchParams; };

await check('Konto: masaż ma przycisk i raz zdanie, że wpis nie zmieni się sam', async () => {
  const view = await konto([visit()]);
  assert.deepEqual([count(view), text(view).split(NOTE).length - 1], [1, 1]);
  assert.equal(opened(view, 0).get('text'), 'Masaż · Sauna Zapiecek');
});
await check('Konto: pakiet ma osobny przycisk przy każdej części, z jej własnymi godzinami', async () => {
  const view = await konto(PACK), stamp = (iso) => iso.replace(/[-:]|\.\d+/g, '');
  assert.deepEqual([count(view), text(view).split(NOTE).length - 1], [2, 1]);
  assert.deepEqual([0, 1].map((n) => [opened(view, n).get('text'), opened(view, n).get('dates')]), [
    ['Masaż · Sauna Zapiecek', `${stamp(PACK[0].start)}/${stamp(PACK[0].end)}`], ['Wieczór w saunie · Sauna Zapiecek', `${stamp(PACK[1].start)}/${stamp(PACK[1].end)}`]]);
});
await check('Konto: miniona i czekająca na potwierdzenie wizyta nie mają przycisku ani zdania', async () => {
  const view = await konto([visit({ start: at(-3), end: at(-2) }), visit({ id: 'b2', status: 'pending' })]);
  assert.deepEqual([count(view), text(view).includes(NOTE)], [0, false]);
});
await check('Konto: wynajem ma przycisk dopiero po zatwierdzeniu', async () => {
  const rental = (id, status) => ({ id, status, packages: [{ key: 'dry', name: 'Duża sauna sucha', price: 240, hours: 3 }], quote: 240, price: 240, start: at(72), end: at(75), people: 4, createdAt: at(-1) });
  const view = await konto([], [rental('r1', 'new'), rental('r2', 'accepted'), rental('r3', 'rejected')]);
  assert.equal(getRentalState().mine.length, 3);
  assert.deepEqual([count(view), text(view).includes(NOTE), opened(view, 0).get('text')], [1, true, 'Wynajem na wyłączność · Sauna Zapiecek']);
});
await check('link się nie otworzył: komunikat mówi, co wpisać ręcznie', async () => {
  const view = await konto([visit({ start: '2027-06-10T15:00:00+00:00', end: '2027-06-10T16:00:00+00:00' })]), open = Linking.openURL;
  Linking.openURL = async () => { throw new Error('No Activity found to handle Intent'); };
  alerts.length = 0; button(view, LABEL).props.onPress(); await idle(); Linking.openURL = open;
  assert.deepEqual(alerts.map((a) => [a.title, a.message]), [['Nie udało się otworzyć Kalendarza Google', 'Wpisz ten termin samodzielnie: Masaż, czw, 10 cze, 17:00–18:00.']]);
});

// ---------- okienko po rezerwacji ----------
const booked = async (bookings, starts) => { await konto(bookings); alerts.length = routes.length = 0; notifyBooked('Zarezerwowano', 'Treść', starts.map((s) => new Date(s))); return alerts[0]; };
const labels = (a) => a.buttons?.map((b) => b.text);
await check('po rezerwacji: okienko ma „Dodaj do kalendarza” i „OK”, a wpis dotyczy tej rezerwacji', async () => {
  const other = visit({ id: 'b0', start: at(24), end: at(25) }), mine = visit();
  const a = await booked([other, mine], [mine.start]);
  assert.deepEqual([a.title, a.message, labels(a)], ['Zarezerwowano', `Treść\n\n${NOTE}`, ['Dodaj do kalendarza', 'OK']]);
  a.buttons[0].onPress();
  assert.equal(new URL(routes[0]).searchParams.get('dates').slice(0, 13), mine.start.replace(/[-:]/g, '').slice(0, 13));
});
await check('po rezerwacji pakietu: okienko prowadzi do Konta, gdzie każda część ma swój przycisk', async () => {
  const a = await booked(PACK, PACK.map((b) => b.start));
  assert.deepEqual([labels(a), a.message], [['Otwórz Konto', 'OK'], 'Treść\n\nOba terminy dodasz do kalendarza w Koncie, w „Moich wizytach”.']);
  a.buttons[0].onPress();
  assert.deepEqual(routes, ['/konto']);
});
await check('po rezerwacji, która czeka na potwierdzenie albo nie doszła do listy: zwykłe okienko', async () => {
  const waiting = visit({ status: 'pending' });
  for (const a of [await booked([waiting], [waiting.start]), await booked([], [at(48)])]) assert.deepEqual([a.title, a.message, a.buttons], ['Zarezerwowano', 'Treść', undefined]);
});
done();
