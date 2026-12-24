// Co klient widzi przed rezerwacją (regulamin, punkty 5, 6, 9 i 13): przycisk z obowiązkiem zapłaty, brak 14 dni, zabiegi z prądem tylko przez telefon, cena do ustalenia.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/booking-terms.test.mjs
import assert from 'node:assert/strict';
import { alerts, all, button, check, close, count, db, done, idle, show, signIn, text } from './screen.mjs';

const { bookLabel, BY_PHONE, BY_PHONE_NO_NUMBER, FIXED_DATE, NO_PRICE_YET, phoneOnly, RULES_LINK, RULES_MISSING, usesDevice } = await import('../src/booking-terms.ts');

// ---------- same teksty ----------
await check('przycisk mówi o obowiązku zapłaty tylko wtedy, gdy klient naprawdę będzie płacił', () => {
  assert.deepEqual([bookLabel({ price: 160 }), bookLabel({}), bookLabel({ price: null }), bookLabel({ price: 0 }), bookLabel({ price: 160, pass: true })],
    ['Rezerwuję z obowiązkiem zapłaty · 160 zł', 'Rezerwuję z obowiązkiem zapłaty', 'Rezerwuję', 'Rezerwuję', 'Rezerwuję · karnet']);
});
await check('zabiegi z prądem, impulsami i ultradźwiękami po nazwie z cennika; zwykły masaż nie', () => {
  const yes = ['BEM całe ciało + REM', 'Kapsuła TIM + kark i barki', 'Pierwszy raz z REM', 'Plecy z nasadką ultradźwiękową', 'Twarz i szyja ultradźwiękami', 'Elektrostymulacja nóg', 'Zabieg impulsowy', 'Elektromasaż', 'Masaż elektryczny', 'Masaż TENS', 'Stymulacja EMS', 'Plecy ultradzwieki', 'Prady na kark', 'Galwanizacja',
    'Elektroterapia', 'Elektrody na kark', 'Elektroakupunktura', 'Elektropuls', 'ELEKTROSTYMULACJA MIĘŚNI', 'elektrostymulacja miesni', 'Elektronika zostaje w szatni, na plecy elektrody',
    'Masaż elektroniczny', 'Elektroniczna stymulacja mięśni', 'Stymulacja elektroniczna', 'Elektroniczny masażer karku', 'elektroniczna akupunktura', 'Masażer elektryczny', 'Zestaw do masażu elektrycznego', 'Mikroprądy na twarz', 'mikroprąd', 'Kąpiel elektrolityczna stóp'];
  const no = ['Klasyczny', 'Sesja w kapsule', 'Masaż premium', 'Remedium na stres', 'Bemowo', 'Masaż gorącymi kamieniami', 'Intymny relaks', 'Pradawny rytuał', 'Stół elektrycznie podnoszony', 'System relaksu', '',
    'Zostaw elektronikę w szatni', 'ELEKTRONIKĘ ZOSTAW W SZATNI', 'Zostaw elektronike w szafce', 'Szafka z elektronicznym zamkiem',
    'elektroniczny bilet', 'elektroniczny zamek w szafce', 'Po masażu elektroniczny zamek otworzysz kartą', 'Kup elektronicznie masaż', 'Masażysta elektronicznie potwierdza termin', 'Stół do masażu elektrycznie podnoszony', 'Woda z elektrolitami po masażu', 'Napój elektrolitowy'];
  assert.deepEqual([yes.filter((n) => !usesDevice(n)), no.filter((n) => usesDevice(n))], [[], []]);
});

await check('prąd dopiero w opisie z cennika albo we własnym opisie masażysty też oznacza umawianie przez telefon', () => {
  const s = (short, description) => ({ id: 's', name: 'Kark i barki', short, description }), ania = (texts) => [{ id: 'ania', texts }];
  assert.deepEqual([
    phoneOnly(s('', 'Masaż delikatnymi impulsami, które prowadzi masażysta.'), []), phoneOnly(s('Z użyciem BEM', ''), []),
    phoneOnly(s('', ''), ania({ s: { short: '', description: 'Pracuję ultradźwiękami.' } })), phoneOnly(s('Ciepły olej', 'Spokojne tempo.'), ania({ inny: { short: 'BEM' } })), phoneOnly(s('', ''), ania(undefined)),
  ], [true, true, true, false, false]);
});

// ---------- prawdziwe ekrany ----------
const tomorrow = (h) => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(h, 0, 0, 0); return d.toISOString(); };
const service = (id, name) => ({ id, categoryId: 'c1', name, short: '', description: '', visible: true, variants: [{ id: `v-${id}`, minutes: 60, price: 150 }] });
const event = (id, price) => ({ id, serviceId: 'noc', typeId: 'noc', type: 'Noc', title: `Wydarzenie ${id}`, description: '', start: tomorrow(18), end: tomorrow(22), capacity: 10, taken: 0, left: 10, price, status: 'open', photos: [], mine: 0 });
Object.assign(db.answers, {
  app_me: { id: 'u1', email: 'u1@example.com', fullName: 'Ala', role: 'client', therapistId: null, methods: ['google'] }, app_my_bookings: [],
  app_catalog: { categories: [{ id: 'c1', name: 'Ciało', sort: 0 }], services: [service('m1', 'Klasyczny'), service('m2', 'Pierwszy raz z REM'), { ...service('m4', 'Kark i barki'), description: 'Masaż delikatnymi impulsami.' }, { ...service('m3', 'Nowość'), variants: [{ id: 'v-m3', minutes: 60, price: null }] }],
    therapists: [{ id: 'ania', name: 'Ania', bio: '', external: false, active: true, allServices: true, serviceIds: [], color: '#111111' }], rooms: [{ id: 'r1', name: 'Gabinet', bufferMin: 0 }] },
  app_availability: { busy: [], shifts: [{ id: 'z1', therapistId: 'ania', start: tomorrow(8), end: tomorrow(20) }] },
  app_events: { types: [{ id: 'noc', name: 'Noc' }], events: [event('platne', 80), event('bezceny', null)] }, book_appointment: 'b1',
  app_config: { bookingForm: { massageHealthOn: false, eventHealthOn: false, questions: [] } },
});
const ses = await import('../src/session.ts');
const { syncConfig } = await import('../src/app-config.ts');
const { default: Masaz } = await import('../app/masaz.tsx');
const { default: Wydarzenia } = await import('../app/(tabs)/wydarzenia.tsx');
signIn('u1'); await ses.bootstrap(); await idle(); await syncConfig();
const has = (s, ...what) => what.map((w) => text(s).includes(w));
const PAY = 'Rezerwuję z obowiązkiem zapłaty · 150 zł';
const checkbox = (s, label) => all(s, 'Pressable').find((p) => p.props.accessibilityRole === 'checkbox' && p.props.accessibilityLabel === label);
const open = async (id) => { globalThis.__PARAMS__ = { s: id }; close(); show(Masaz); await button(show(Masaz), 'Godzina 10:00').props.onPress(); return show(Masaz); };

await check('zwykły masaż: przycisk z obowiązkiem zapłaty i zdanie o 14 dniach, a aplikacja prosi, żeby nie wpisywać nic o zdrowiu', async () => {
  const s = await open('m1');
  assert.deepEqual([!!button(s, PAY), ...has(s, FIXED_DATE, BY_PHONE, 'Nie wpisuj tu informacji o zdrowiu')], [true, true, false, true]);
  const box = all(s, 'TextInput').map((x) => String(x.props.placeholder));
  assert.deepEqual([box.length, box.some((x) => /uraz|ciąż|alergi/i.test(x))], [1, false]);
});
await check('zabieg z prądem: karta z telefonem zamiast godzin, uwag i przycisku, więc w aplikacji nie da się go zarezerwować', async () => {
  globalThis.__PARAMS__ = { s: 'm2' }; close(); show(Masaz); db.calls = [];
  const s = show(Masaz), hour = (v) => all(v, 'Pressable').some((p) => String(p.props.accessibilityLabel).startsWith('Godzina'));
  assert.deepEqual([...has(s, 'Pierwszy raz z REM', BY_PHONE, 'Zadzwoń:', 'Rezerwuję'), hour(s), all(s, 'TextInput').length], [true, true, true, false, false, 0]);
  globalThis.__PARAMS__ = { s: 'm4' }; close(); show(Masaz);
  assert.deepEqual([...has(show(Masaz), 'Kark i barki', BY_PHONE), hour(show(Masaz))], [true, true, false]);
  assert.equal(hour(await open('m1')), true);
});
await check('potwierdzenie zasad: bez zaznaczenia prośba o nie, po zaznaczeniu rezerwacja; masaż i wydarzenie', async () => {
  const saved = db.answers.app_config; db.answers.app_config = { bookingForm: {} }; await syncConfig(); await idle();
  await open('m1'); alerts.length = 0; db.calls = [];
  await button(show(Masaz), PAY).props.onPress(); await idle();
  assert.deepEqual([count('book_appointment'), alerts.map((a) => a.title), !!button(show(Masaz), RULES_LINK)], [0, [RULES_MISSING[0]], true]);
  checkbox(show(Masaz), 'Znam zasady bezpiecznego masażu').props.onPress();
  await button(show(Masaz), PAY).props.onPress(); await idle();
  assert.equal(count('book_appointment'), 1);
  close(); globalThis.__PARAMS__ = {}; alerts.length = 0;
  all(show(Wydarzenia), 'Pressable').find((p) => text(p) === 'Zarezerwuj bilet').props.onPress();
  await button(show(Wydarzenia), 'Rezerwuję z obowiązkiem zapłaty · 80 zł').props.onPress(); await idle();
  assert.deepEqual([alerts.map((a) => a.title), !!button(show(Wydarzenia), RULES_LINK), !!checkbox(show(Wydarzenia), 'Znam zasady bezpiecznego korzystania z sauny')], [[RULES_MISSING[0]], true, true]);
  db.answers.app_config = saved; await syncConfig(); await idle();
});
await check('zabieg z prądem bez numeru telefonu: prośba, żeby zapytać na miejscu; Blog wyłączony: bez linku do zasad', async () => {
  const saved = db.answers.app_config;
  db.answers.app_config = { texts: { 'kontakt.telefon': 'brak' }, features: { blog: false }, bookingForm: {} }; await syncConfig(); await idle();
  globalThis.__PARAMS__ = { s: 'm2' }; close(); show(Masaz);
  assert.deepEqual(has(show(Masaz), BY_PHONE, BY_PHONE_NO_NUMBER, 'Zadzwoń:'), [true, true, false]);
  const s = await open('m1');
  assert.deepEqual([!!checkbox(s, 'Znam zasady bezpiecznego masażu'), !!button(s, RULES_LINK)], [true, false]);
  db.answers.app_config = saved; await syncConfig(); await idle();
});
await check('ekran masażu nie obiecuje listy oczekujących ani telefonu od masażysty', async () => {
  const shifts = db.answers.app_availability.shifts;
  db.answers.app_availability = { busy: [], shifts: [] }; await ses.retry(); await idle(); close();
  const s = show(Masaz);
  assert.deepEqual(has(s, 'zapisz się na listę', 'oddzwoni', 'Wybierz inny dzień'), [false, false, true]);
  db.answers.app_availability = { busy: [], shifts }; await ses.retry(); await idle();
});
await check('wydarzenie bez ceny: „cena do ustalenia”, zwykły przycisk i zdanie, że to jeszcze nie wiąże', async () => {
  close(); globalThis.__PARAMS__ = {};
  const cards = show(Wydarzenia), opens = all(cards, 'Pressable').filter((p) => text(p) === 'Zarezerwuj bilet');
  assert.deepEqual([opens.length, ...has(cards, '80 zł', 'cena do ustalenia')], [2, true, true]);
  opens[0].props.onPress();
  let s = show(Wydarzenia);
  assert.deepEqual([!!button(s, 'Rezerwuję z obowiązkiem zapłaty · 80 zł'), ...has(s, FIXED_DATE, NO_PRICE_YET, 'przepada')], [true, true, false, true]);
  button(s, 'Anuluj').props.onPress();
  all(show(Wydarzenia), 'Pressable').filter((p) => text(p) === 'Zarezerwuj bilet')[1].props.onPress();
  s = show(Wydarzenia);
  assert.deepEqual([!!button(s, 'Rezerwuję'), ...has(s, NO_PRICE_YET, 'przepada')], [true, true, false]);
});
await check('masaż bez ceny: rezerwacja nie wiąże, więc nie ma słów o przepadającej wpłacie', async () => {
  let s = await open('m1');
  assert.deepEqual(has(s, NO_PRICE_YET, 'przepada'), [false, true]);
  s = await open('m3');
  assert.deepEqual([!!button(s, 'Rezerwuję'), ...has(s, NO_PRICE_YET, 'przepada')], [true, true, false]);
});
done();
