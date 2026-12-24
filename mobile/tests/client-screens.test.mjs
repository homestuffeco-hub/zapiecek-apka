// Ekrany klienta (prawdziwe app/masaz.tsx, profil.tsx i konto.tsx): wczytywanie, wybór z linku, limit uwag, odwołanie i klawiatura.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/client-screens.test.mjs
import assert from 'node:assert/strict';
import { alerts, all, button, check, chosen, close, count, db, done, idle, NO_NETWORK, show, signIn, text } from './screen.mjs';

const H = 3_600_000, iso = (h) => new Date(Date.now() + h * H).toISOString();
const tomorrow = (h) => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(h, 0, 0, 0); return d.toISOString(); };
const service = (id, name) => ({ id, categoryId: 'c1', name, short: '', description: '', visible: true, variants: [{ id: `v-${id}`, minutes: 60, price: 150 }] });
const person = (id, name, serviceIds) => ({ id, name, bio: `Tu ${name}`, external: false, active: true, allServices: false, serviceIds, color: '#111111' });
Object.assign(db.answers, {
  app_me: { id: 'u1', email: 'u1@example.com', fullName: 'Ala', role: 'client', therapistId: 'ania', methods: ['google'] }, app_my_bookings: [], app_my_wallet: {},
  app_catalog: { categories: [{ id: 'c1', name: 'Ciało', sort: 0 }], services: [service('m1', 'Klasyczny'), service('m2', 'Lomi')],
    therapists: [person('darek', 'Darek', ['m1']), person('ania', 'Ania', ['m2'])], rooms: [{ id: 'r1', name: 'Gabinet', bufferMin: 0 }] },
  app_availability: { busy: [], shifts: ['darek', 'ania'].map((id) => ({ id: `z-${id}`, therapistId: id, start: tomorrow(8), end: tomorrow(20) })) },
  app_events: { types: [], events: [] }, book_appointment: 'b1',
  app_config: { bookingForm: { massageHealthOn: false, questions: [{ id: 'q1', label: 'Uraz', kind: 'text', required: false, where: 'masaz' }] } },
});
const ses = await import('../src/session.ts');
const { syncConfig } = await import('../src/app-config.ts');
const { default: Masaz } = await import('../app/masaz.tsx');
const { default: Profil } = await import('../app/profil.tsx');
const { default: Konto } = await import('../app/(tabs)/konto.tsx');
const masaz = () => show(Masaz), has = (s, ...what) => what.map((w) => text(s).includes(w));
const press = async (label, screen = masaz) => { await button(screen(), label).props.onPress(); await idle(); };
const titles = () => alerts.map((a) => a.title);

// ---------- wczytywanie i link ----------
globalThis.__PARAMS__ = { t: 'ania' };
await check('oferta się wczytuje: „Wczytuję…”, a nie „Brak masaży w ofercie” ani „To konto nie jest kontem masażysty”', async () => {
  signIn('u1'); db.offline = true;
  const start = ses.bootstrap(); await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual([...has(masaz(), 'Wczytuję…', 'Brak masaży'), ...has(show(Profil), 'Wczytuję…', 'nie jest kontem')], [true, false, true, false]);
  await start; await idle();
});
await check('bez sieci: komunikat i działające „Spróbuj ponownie” na obu ekranach', async () => {
  for (const [Screen, wrong] of [[Profil, 'nie jest kontem'], [Masaz, 'Brak masaży']]) {
    assert.deepEqual(has(show(Screen), NO_NETWORK, 'Spróbuj ponownie', wrong), [true, true, false]);
    db.calls = []; await press('Spróbuj ponownie', () => show(Screen));
    assert.equal(count('app_catalog'), 1);
  }
});
masaz(); // ekran otwarty, zanim przyszły dane
db.offline = false; await ses.retry(); await idle(); await syncConfig();
await check('po wczytaniu osoba z linku jest wybrana, a z nią masaż, który ona robi', () => {
  const now = chosen(masaz());
  assert.deepEqual([now.some((x) => x.includes('Lomi')), now.includes('Ania'), now.some((x) => x.includes('Klasyczny'))], [true, true, false]);
});
await check('nowy link przy otwartym ekranie wybiera od nowa', () => {
  globalThis.__PARAMS__ = { t: 'darek', s: 'm1' };
  const now = chosen(masaz());
  assert.deepEqual([now.some((x) => x.includes('Klasyczny')), now.includes('Darek'), now.includes('Ania')], [true, true, false]);
});
await check('pusta oferta to nadal „Brak masaży w ofercie”', async () => {
  const full = db.answers.app_catalog; db.answers.app_catalog = { ...full, services: [] };
  await ses.retry(); await idle();
  assert.deepEqual(has(masaz(), 'Brak masaży w ofercie', 'Wczytuję…'), [true, false]);
  db.answers.app_catalog = full; await ses.retry(); await idle();
});
await check('profil: pierwszy obraz ma już dane, a poprawka tekstu zostaje po ponownym wczytaniu', async () => {
  globalThis.__PARAMS__ = {}; close();
  const field = (label) => all(show(Profil), 'TextInput').find((x) => x.props.accessibilityLabel === label).props;
  assert.deepEqual([field('Imię').value, field('Krótko o mnie').value], ['Ania', 'Tu Ania']);
  field('Krótko o mnie').onChangeText('Nowy opis');
  await ses.retry(); await idle();
  assert.equal(field('Krótko o mnie').value, 'Nowy opis');
});

// ---------- uwagi do wizyty ----------
const write = (n, value) => all(masaz(), 'TextInput')[n].props.onChangeText(value);
const book = async (note, answer) => {
  await press('Godzina 10:00'); write(0, note); write(1, answer);
  alerts.length = 0; db.calls = [];
  await press('Rezerwuję z obowiązkiem zapłaty · 150 zł');
};
await check('uwagi razem z odpowiedzią za długie: prośba o skrócenie, bez rezerwacji', async () => {
  globalThis.__PARAMS__ = {}; close();
  await book('a'.repeat(480), 'kolano, dawno temu'); // 480 + 1 + „Uraz: kolano, dawno temu” (24) = 505
  assert.deepEqual([count('book_appointment'), alerts.map((a) => [a.title, a.message])], [0, [['Uwagi są za długie', 'Skróć uwagi albo odpowiedzi o 5 znaków.']]]);
  assert.deepEqual(has(masaz(), '505/500'), [true]);
});
await check('uwagi się nie zapisały: wizyta jest, komunikat to mówi, a jeden przycisk wysyła ten sam tekst jeszcze raz', async () => {
  db.fail = new Set(['set_my_booking_note']);
  await book('Boli mnie kark', 'kolano');
  assert.equal(count('book_appointment'), 1);
  assert.match(titles()[0], /^Zarezerwowano, ale bez uwag$/);
  assert.match(alerts[0].message, /Masażysta nie dostał Twoich uwag\..*zadzwoń/s);
  assert.deepEqual(has(masaz(), 'Masażysta nie dostał Twoich uwag', 'Wizyta jest zarezerwowana'), [true, true]);
  await press('Wyślij uwagi ponownie');
  assert.deepEqual([titles()[1], has(masaz(), 'Wyślij uwagi ponownie')[0]], ['Uwagi nadal nie dotarły', true]);
  db.fail = new Set(); await press('Wyślij uwagi ponownie');
  const notes = db.calls.filter((c) => c.fn === 'set_my_booking_note').map((c) => c.args);
  assert.deepEqual([count('book_appointment'), notes.length, notes[2]], [1, 3, { p_booking: 'b1', p_note: 'Boli mnie kark\nUraz: kolano' }]);
  assert.deepEqual([titles()[2], has(masaz(), 'Masażysta nie dostał')[0]], ['Uwagi wysłane', false]);
});
db.fail = new Set();
await check('uwagi zapisane: zwykłe „Zarezerwowano”', async () => {
  await book('Bez olejku', '');
  assert.deepEqual([titles(), has(masaz(), 'Masażysta nie dostał')[0]], [['Zarezerwowano'], false]);
});

// ---------- odwołanie ----------
const visit = (id, h, more = {}) => ({ id, status: 'confirmed', kind: 'masaz', service: `Wizyta ${id}`, start: iso(h), end: iso(h + 1), price: 150, seats: 1, serviceId: 'm1', ...more });
const konto = async (...bookings) => { db.answers.app_my_bookings = bookings; await ses.refreshBookings(); return show(Konto); };
const LATE = 'Termin bezpłatnego odwołania minął. Zadzwoń do nas.';
const row = (s) => [!!button(s, 'Odwołaj'), text(s).includes(LATE)];
await check('masaż i wydarzenie: „Odwołaj” do 3 godzin przed, potem zdanie z prośbą o telefon', async () => {
  const event = { kind: 'wydarzenie' };
  assert.deepEqual([row(await konto(visit('a', 4))), row(await konto(visit('a', 2))), row(await konto(visit('a', 4, event))), row(await konto(visit('a', 2, event)))],
    [[true, false], [false, true], [true, false], [false, true]]);
  const evening = { kind: 'sauna', start: iso(-1), end: iso(5) };
  assert.deepEqual([row(await konto(visit('a', 0, evening))), row(await konto(visit('a', 0, { ...evening, voucher: { number: 1, kind: 'amount', amount: 50 } })))], [[true, false], [false, true]], 'trwający wieczór: nieopłacony i z bonem');
});
await check('rozliczona wizyta: bez „Odwołaj” i bez zdania o terminie', async () => {
  assert.deepEqual([...row(await konto(visit('a', 24, { settled: true }))), text(show(Konto)).includes('Rozliczona')], [false, false, true]);
});
await check('pakiet z wydarzeniem: przy obu częściach liczy się wcześniejsza', async () => {
  const start = iso(48), s = await konto(visit('m', 0, { start, end: iso(49), package: true, packageMain: true }), visit('w', 2, { kind: 'wydarzenie', package: true, packageMassageStart: start }));
  assert.deepEqual([!!button(s, 'Odwołaj'), text(s).split(LATE).length - 1], [false, 2]);
});
await check('po terminie odwołania można jeszcze zapłacić bonem, ale nie da się go już wycofać', async () => {
  db.answers.app_my_vouchers = [{ id: 'v1', number: 1, title: 'Bon', kind: 'amount', value: 200, balance: 200, state: 'active', validUntil: '2099-01-01' }];
  await ses.retry(); await idle();
  const label = (s, part) => all(s, 'Pressable').some((p) => text(p).includes(part));
  assert.deepEqual([label(await konto(visit('a', 2)), 'Zapłać bonem'), label(await konto(visit('a', 2, { voucher: { number: 1, kind: 'amount', amount: 150 } })), 'Nie płać bonem'),
    label(await konto(visit('a', 4, { voucher: { number: 1, kind: 'amount', amount: 150 } })), 'Nie płać bonem')], [true, false, true]);
});

// ---------- klawiatura ----------
await check('Masaż: pierwsze dotknięcie przycisku działa także przy otwartej klawiaturze', () => {
  close();
  const lists = all(masaz(), 'ScrollView');
  assert.ok(lists.length >= 3);
  assert.deepEqual(lists.filter((x) => x.props.keyboardShouldPersistTaps !== 'handled').length, 0);
});
done();
