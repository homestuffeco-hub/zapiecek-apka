// Zakładka Konto (prawdziwy app/(tabs)/konto.tsx): brak sieci to nie ekran logowania, a udane odwołanie i usunięcie konta nie udają błędu.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/konto.test.mjs
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { auth, check, count, db, done, idle, NO_NETWORK, signIn } from './live-client.mjs';

globalThis.__DEV__ = false; // czyta ją src/app-updates.ts (numer wersji na dole ekranu)
const buttons = globalThis.__BUTTONS__ = new Map(), asks = globalThis.__ASKS__, alerts = globalThis.__ALERTS__;
const visit = (id) => ({ id, status: 'confirmed', kind: 'masaz', service: `Masaż ${id}`, start: new Date(Date.now() + 86_400_000).toISOString(), end: new Date(Date.now() + 90_000_000).toISOString() });
Object.assign(db.answers, {
  app_me: { id: 'u1', email: 'u1@example.com', fullName: 'Ala', role: 'admin', therapistId: null, methods: ['google'] }, app_my_bookings: [visit('b1'), visit('b2')],
  app_catalog: { categories: [], services: [], therapists: [], rooms: [] }, app_availability: { busy: [], shifts: [] }, app_events: { types: [], events: [] },
});
const ses = await import('../src/session.ts');
const { loadMyRentals } = await import('../src/rental.ts');
const { loadMyPasses } = await import('../src/passes.ts');
const { default: Konto } = await import('../app/(tabs)/konto.tsx');
const screen = () => { buttons.clear(); return renderToStaticMarkup(createElement(Konto)); };
const has = (html, ...texts) => texts.map((t) => html.includes(t));

await check('uruchomienie bez sieci z zapisanym logowaniem: „Brak połączenia” i „Spróbuj ponownie”, bez ekranu logowania', async () => {
  signIn('u1'); db.offline = true;
  await ses.bootstrap(); await idle();
  const html = screen();
  assert.deepEqual(has(html, 'Brak połączenia', NO_NETWORK, '[Spróbuj ponownie]', 'EKRAN LOGOWANIA', 'Właściciel i masażyści logują się'), [true, true, true, false, false]);
});
await check('„Spróbuj ponownie” wczytuje konto, gdy sieć wróci', async () => {
  db.offline = false; screen();
  await buttons.get('Spróbuj ponownie')(); await idle();
  assert.deepEqual(has(screen(), 'Brak połączenia', 'Ala', 'Panel właściciela', 'Masaż b1'), [false, true, true, true]);
});
await check('chwilowy brak sieci: konto, Panel i wizyty zostają, a nad nimi widać błąd', async () => {
  db.fail = new Set(['app_me']);
  await ses.retry(); await idle(); db.fail = new Set();
  assert.deepEqual(has(screen(), 'Brak połączenia', '[Spróbuj ponownie]', 'Panel właściciela', 'Masaż b1', 'EKRAN LOGOWANIA'), [true, true, true, true, false]);
  await ses.retry(); await idle();
});
await check('odwołanie wizyty udane, świeże dane nie: „Odwołano”, a wizyta znika z listy', async () => {
  screen(); asks.length = alerts.length = 0;
  buttons.get('Odwołaj')(); // ostatni przycisk na liście = b2
  db.fail = new Set(['app_availability', 'app_my_bookings', 'app_events', 'app_sauna_evenings']);
  await asks[0].onYes(); await idle(); db.fail = new Set();
  assert.deepEqual([count('cancel_booking'), alerts.map((a) => a.title)], [1, ['Odwołano']]);
  assert.deepEqual(has(screen(), 'Masaż b1', 'Masaż b2', 'Brak połączenia'), [true, false, true]);
});
await check('nieznany stan wizyt nie wygląda jak „Nie masz zaplanowanych wizyt”', async () => {
  signIn('u2'); db.answers.app_me = { ...db.answers.app_me, id: 'u2', role: 'client' }; db.fail = new Set(['app_my_bookings']);
  auth.listener('SIGNED_IN'); await idle(); db.fail = new Set();
  assert.deepEqual(has(screen(), 'Brak połączenia', 'Nie masz zaplanowanych wizyt'), [true, false]);
  db.answers.app_my_bookings = []; await ses.retry(); await idle();
  assert.deepEqual(has(screen(), 'Brak połączenia', 'Nie masz zaplanowanych wizyt'), [false, true]);
});
await check('pytanie przed „Usuń konto” uprzedza, że wejście z karnetu nie wróci, tylko gdy naprawdę nie wróci', async () => {
  const PLAIN = 'Usuniemy Twoje konto i dane. Zaplanowane wizyty zostaną odwołane. Tej operacji nie da się cofnąć.';
  const LOST = PLAIN.replace('odwołane. ', 'odwołane. Wejście z karnetu za wizytę, której termin odwołania już minął, nie wróci. ');
  const at = (h) => new Date(Date.now() + h * 3_600_000).toISOString();
  const pass = { number: 7, title: 'Karnet', entries: 1 };
  const ask = async (more, rules = { cancelHours: 3, cancelEnforce: true }) => {
    db.answers.app_my_bookings = [more].flat().map((x, i) => ({ ...visit(`d${i}`), start: at(1), end: at(2), ...x }));
    db.answers.app_availability = { busy: [], shifts: [], rules };
    await ses.retry(); await idle(); screen(); asks.length = 0;
    buttons.get('Usuń konto')();
    return asks[0].message;
  };
  // wynajmy jeszcze się wczytują: okno mówi, że nie sprawdziło, zamiast milczeć
  assert.match(await ask([]), /Nie udało się teraz sprawdzić/);
  await loadMyRentals(true);
  assert.deepEqual([await ask({ pass }), await ask([{ start: at(50), end: at(51) }, { pass }])], [LOST, LOST]);
  // bez wizyt; bez takiej zapłaty; przed terminem; dłuższy termin z bazy; rozliczona; już się zaczęła; właściciel nie pilnuje terminu
  assert.deepEqual([await ask([]), await ask({}), await ask({ pass, start: at(5), end: at(6) }), await ask({ pass, cancelUntil: at(0.5) }),
    await ask({ pass, settled: true }), await ask({ pass, start: at(-1), end: at(1) }), await ask({ pass }, { cancelHours: 3, cancelEnforce: false })], Array(7).fill(PLAIN));
  // ostatnie wejście wydane na wizytę, którą usunięcie konta odwoła przed terminem, wróci: klient ma zapisać numer; po terminie nie wróci
  db.answers.app_my_passes = [{ id: 'k1', number: 7, state: 'used', title: 'Karnet', serviceId: 's1', entries: 5, left: 0 }];
  await loadMyPasses(true);
  assert.deepEqual([(await ask({ pass, start: at(50), end: at(51) })).includes('Karnet nr 7 (zostało 1 wejście)'), (await ask({ pass })).includes('Karnet nr 7')], [true, false]);
  delete db.answers.app_my_passes; db.answers.app_my_bookings = []; await ses.retry(); await idle();
});
await check('„Usuń konto”: telefon zapomina logowanie i pokazuje ekran logowania', async () => {
  assert.match(globalThis.__STORE__.get('zapiecek.login.v1'), /Ala/);
  screen(); asks.length = alerts.length = 0;
  buttons.get('Usuń konto')(); await asks[0].onYes(); await idle();
  assert.deepEqual([alerts.map((a) => a.title), globalThis.__STORE__.has('zapiecek.login.v1')], [['Konto usunięte'], false]);
  assert.deepEqual(has(screen(), 'EKRAN LOGOWANIA', 'Brak połączenia', 'Ala'), [true, false, false]);
});
await check('po zalogowaniu gościa pusta lista karnetów nie udaje sprawdzonej, gdy karnety się nie wczytały', async () => {
  await loadMyRentals(false); signIn('u3'); db.answers.app_me = { ...db.answers.app_me, id: 'u3' }; db.fail = new Set(['app_my_passes']);
  auth.listener('SIGNED_IN'); await idle(); db.fail = new Set(); await loadMyRentals(true);
  const ask = () => { screen(); asks.length = 0; buttons.get('Usuń konto')(); return asks[0].message; };
  assert.match(ask(), /Nie udało się teraz sprawdzić/);
  await ses.retry(); await idle();
  assert.doesNotMatch(ask(), /Nie udało się teraz sprawdzić/);
});
done();
