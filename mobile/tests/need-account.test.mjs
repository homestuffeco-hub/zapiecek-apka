// Klient zalogowany, ale konto się nie wczytało (brak sieci): zakup, rezerwacja, forum i ekrany masażysty mówią „Brak połączenia”,
// a nie „Zaloguj się”. Niezalogowany nadal trafia do Konta.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/need-account.test.mjs
import assert from 'node:assert/strict';
import { alerts, button, check, close, count, db, done, idle, show, signIn, text } from './screen.mjs';

const ses = await import('../src/session.ts');
const { needAccount } = await import('../src/need-account.ts');
const load = async (names) => Object.fromEntries(await Promise.all(names.map(async (n) => [n, (await import(`../app/${n}.tsx`)).default])));
const SCREENS = await load(['powiadomienia', 'wiadomosci', 'ceny-dni', 'moi-klienci', 'moje-bony', 'moje-wiadomosci', 'wolne', 'przerwy', 'bony', 'lawka']);

const me = { id: 'u1', email: 'u1@example.com', fullName: 'Ala', role: 'client', therapistId: null, methods: ['google'] };
Object.assign(db.answers, { app_me: me, app_my_bookings: [], app_my_wallet: {}, app_catalog: { categories: [], services: [], therapists: [], rooms: [] },
  app_events: { types: [], events: [] }, app_availability: { busy: [], shifts: [], rules: { breakMin: 10, stepMin: 30, leadMin: 120, cancelHours: 3 } },
  app_voucher_shop: { offers: [], settings: {} }, app_my_vouchers: [], app_forum: { sections: [{ key: 'inne', name: 'Inne', topics: 0 }], me: {}, rules: '' }, app_forum_topics: [] });
const goes = () => globalThis.__ROUTES__.map((r) => JSON.stringify(r)).join();
const reset = () => { close(); alerts.length = 0; globalThis.__ROUTES__.length = 0; db.calls = []; };
const says = (name, ...what) => { const t = text(show(SCREENS[name])); return what.map((w) => t.includes(w)); };

await ses.bootstrap(); await idle();
await check('niezalogowany: „Zaloguj się” z powodem i przejście do Konta', () => {
  reset();
  assert.equal(needAccount('Bon zamówisz po zalogowaniu.'), true);
  assert.deepEqual(alerts.map((a) => [a.title, a.message]), [['Zaloguj się', 'Bon zamówisz po zalogowaniu.']]);
  assert.match(goes(), /konto/);
});
await check('niezalogowany: karty powiadomień i wiadomości bez zmian', () => {
  reset(); assert.deepEqual(says('powiadomienia', 'Zaloguj się', 'Brak połączenia'), [true, false]);
  close(); assert.deepEqual(says('wiadomosci', 'Zaloguj się', 'Brak połączenia'), [true, false]);
});

signIn('u1'); db.offline = true; await ses.retry(); await idle();
await check('stan wyjściowy: logowanie jest, konta nie ma', () => assert.deepEqual([ses.getSessionState().signedIn, ses.getSessionState().me], [true, null]));
await check('konto się nie wczytało: „Brak połączenia”, bez wyrzucania do logowania, i ponowna próba', async () => {
  reset();
  assert.equal(needAccount('Bon zamówisz po zalogowaniu.'), true);
  assert.deepEqual([alerts.map((a) => a.title), goes()], [['Brak połączenia'], '']);
  await idle();
  assert.equal(count('app_me'), 1, 'konto pytane jeszcze raz');
});
for (const name of ['powiadomienia', 'wiadomosci', 'ceny-dni', 'moi-klienci', 'moje-bony', 'moje-wiadomosci', 'wolne']) {
  await check(`${name}: „Brak połączenia”, a nie „Zaloguj się”`, () => { reset(); assert.deepEqual(says(name, 'Brak połączenia', 'Zaloguj się'), [true, false]); });
}
await check('przerwy: bez sieci nie ma „Zaloguj się” i jest „Spróbuj ponownie”', () => { reset(); assert.deepEqual(says('przerwy', 'Zaloguj się', 'Spróbuj ponownie'), [false, true]); });
await check('forum: „napisz” bez wczytanego konta nie wysyła do logowania', () => {
  reset();
  button(show(SCREENS.lawka), '+ Nowy temat').props.onPress();
  assert.deepEqual([alerts.map((a) => a.title), goes()], [['Brak połączenia'], '']);
});

db.offline = false; await ses.retry(); await idle();
await check('konto wczytane: nic nie zatrzymuje', () => { reset(); assert.deepEqual([needAccount('x'), alerts.length, goes()], [false, 0, '']); });
done();
