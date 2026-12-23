// Sesja (prawdziwy src/session.ts): błąd sieci to nie wylogowanie, prawdziwe wylogowanie czyści od razu, start wczytuje dane raz.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/session.test.mjs
import assert from 'node:assert/strict';
import { auth, check, count, db, done, hold, idle, NO_NETWORK, signIn, sleep } from './live-client.mjs';

const person = (id, role, fullName) => ({ id, email: `${id}@example.com`, fullName, role, therapistId: null });
const visit = (id) => ({ id, status: 'confirmed', kind: 'masaz', service: 'Masaż', start: new Date(Date.now() + 86_400_000).toISOString(), end: new Date(Date.now() + 90_000_000).toISOString() });
const owner = person('u1', 'admin', 'Właściciel');
Object.assign(db.answers, {
  app_me: owner, app_my_bookings: [visit('b1')], app_my_vouchers: [{ id: 'v1', number: 1, title: 'Bon', value: 100, state: 'active' }], app_my_passes: [{ id: 'k1', number: 1, title: 'Karnet' }],
  app_catalog: { categories: [], services: [], therapists: [], rooms: [] }, app_availability: { busy: [], shifts: [] }, app_events: { types: [], events: [] },
  app_my_wallet: {}, app_my_settings: { consents: { marketing_push: false } }, app_my_inbox: { unread: 3, items: [] },
});
signIn('u1');
const ses = await import('../src/session.ts');
const { getVoucherState } = await import('../src/vouchers.ts');
const { getPassState } = await import('../src/passes.ts');
const { getWallet } = await import('../src/loyalty.ts');
const s = () => ses.getSessionState();

await check('start aplikacji: konto, wizyty i katalog pobrane raz', async () => {
  await ses.bootstrap(); await idle();
  assert.deepEqual([s().ready, s().me?.id, s().isOwner, s().bookings.length, s().error], [true, 'u1', true, 1, null]);
  assert.deepEqual(['app_me', 'app_my_bookings', 'app_catalog', 'app_my_vouchers', 'app_events'].map(count), [1, 1, 1, 1, 1]);
});
await check('brak sieci przy pytaniu o konto: konto, Panel i wizyty zostają, błąd widać mimo udanego katalogu', async () => {
  db.fail = new Set(['app_me']);
  auth.listener('TOKEN_REFRESHED'); await idle();
  assert.deepEqual([s().me?.id, s().isOwner, s().bookings.length, s().signedIn, s().error], ['u1', true, 1, true, NO_NETWORK]);
});
await check('powrót do aplikacji po błędzie wczytuje konto od razu, bez czekania 2 minut', async () => {
  db.fail = new Set(); db.calls = [];
  globalThis.__APPSTATE__('active'); await idle();
  assert.deepEqual([count('app_me'), s().me?.id, s().error], [1, 'u1', null]);
});
await check('wygasłe logowanie, którego bez sieci nie udało się odświeżyć, to nie wylogowanie', async () => {
  auth.session = null; auth.error = Object.assign(new Error('fetch failed'), { name: 'AuthRetryableFetchError' });
  await ses.retry(); await idle();
  const r = [s().me?.id, s().isOwner, s().signedIn, s().error];
  signIn('u1'); await ses.retry(); await idle();
  assert.deepEqual(r, ['u1', true, true, NO_NETWORK]);
  assert.equal(s().error, null);
});
await check('konto wczytane, a wizyty nie: zostaje stara lista i błąd', async () => {
  db.fail = new Set(['app_my_bookings']);
  await ses.retry(); await idle();
  const r = [s().me?.id, s().bookings.map((b) => b.id), s().error];
  db.fail = new Set(); await ses.retry(); await idle();
  assert.deepEqual(r, ['u1', ['b1'], NO_NETWORK]);
});
await check('odświeżenie samych wizyt bez sieci: stara lista z błędem obok', async () => {
  db.fail = new Set(['app_my_bookings']);
  await ses.refreshBookings();
  const r = [s().bookings.length, s().error];
  db.fail = new Set(); await ses.retry(); await idle();
  assert.deepEqual(r, [1, NO_NETWORK]);
});
await check('odwołana wizyta znika razem z drugą częścią pakietu, także bez sieci', async () => {
  const massage = { ...visit('p1'), package: true, packageMain: true }, evening = { ...visit('p2'), kind: 'sauna', package: true, packageMassageStart: massage.start };
  db.answers.app_my_bookings = [visit('b1'), massage, evening];
  await ses.retry(); await idle();
  db.fail = new Set(['app_my_bookings']);
  const b = s().bookings.find((x) => x.id === 'p1');
  await (ses.refreshAfterCancel ?? ses.refreshBookings)(b);
  const r = s().bookings.map((x) => x.id);
  db.fail = new Set(); db.answers.app_my_bookings = [visit('b1')]; await ses.retry(); await idle();
  assert.deepEqual(r, ['b1']);
});
await check('spóźniona odpowiedź starszej próby nie nadpisuje nowszej', async () => {
  db.answers.app_me = { ...owner, fullName: 'Stare imię' };
  const go = hold('app_me');
  const first = ses.retry(); await sleep(20);
  delete db.hold.app_me; db.answers.app_me = { ...owner, fullName: 'Nowe imię' };
  await ses.retry();
  assert.equal(s().me?.fullName, 'Nowe imię');
  go(); await first; await idle();
  assert.equal(s().me?.fullName, 'Nowe imię');
});
await check('wylogowanie czyści konto, Panel, wizyty, bony i karnety, zanim baza cokolwiek odpowie', async () => {
  const go = ['app_catalog', 'app_availability', 'app_events', 'app_my_wallet'].map(hold);
  auth.session = null; auth.listener('SIGNED_OUT'); await sleep(30);
  const r = [[s().me, s().isOwner, s().bookings, s().signedIn, s().error], [getVoucherState().mine, getPassState().mine, getWallet()]];
  go.forEach((f) => f()); await idle();
  assert.deepEqual(r, [[null, false, [], false, null], [[], [], null]]);
});
await check('zmiana osoby: dane poprzedniej znikają, zanim przyjdzie konto nowej', async () => {
  signIn('u1'); db.answers.app_me = owner; auth.listener('SIGNED_IN'); await idle();
  assert.equal(s().isOwner, true);
  const go = hold('app_me');
  signIn('u2'); db.answers.app_me = person('u2', 'client', 'Klientka'); db.answers.app_my_bookings = []; db.answers.app_my_vouchers = [];
  auth.listener('SIGNED_IN'); await sleep(30);
  const r = [[s().me, s().isOwner, s().bookings, s().signedIn], getVoucherState().mine];
  go(); await idle();
  assert.deepEqual(r, [[null, false, [], true], []]);
  assert.deepEqual([s().me?.id, s().isOwner, s().signedIn, s().error], ['u2', false, true, null]);
});
await check('dane osobiste, które dojdą po wylogowaniu, nie wracają na ekran', async () => {
  db.answers.app_my_vouchers = [{ id: 'v2', number: 2, title: 'Bon Klientki', value: 100, state: 'active' }];
  const go = ['app_my_vouchers', 'app_my_passes'].map(hold);
  ses.retry(); await sleep(30);
  auth.session = null; auth.listener('SIGNED_OUT'); await sleep(30);
  go.forEach((f) => f()); await idle();
  assert.deepEqual([s().me, getVoucherState().mine, getPassState().mine], [null, [], []]);
});
await check('uruchomienie bez sieci: logowanie jest zapisane, więc „Brak połączenia”, a nie ekran logowania', async () => {
  signIn('u1'); db.offline = true;
  const fresh = await import('../src/session.ts?bez-sieci');
  await fresh.bootstrap(); await idle();
  const f = fresh.getSessionState();
  db.offline = false; db.answers.app_me = owner;
  await fresh.retry(); await idle();
  assert.deepEqual([f.ready, f.me, f.signedIn, f.isOwner, f.error], [true, null, true, false, NO_NETWORK]);
  assert.deepEqual([fresh.getSessionState().me?.id, fresh.getSessionState().isOwner, fresh.getSessionState().error], ['u1', true, null]);
});
await check('nikt nie jest zalogowany: brak sieci nie udaje zapisanego konta', async () => {
  auth.session = null; db.offline = true;
  const fresh = await import('../src/session.ts?bez-konta');
  await fresh.bootstrap(); await idle();
  assert.deepEqual([fresh.getSessionState().signedIn, fresh.getSessionState().me, fresh.getSessionState().error], [false, null, NO_NETWORK]);
});
done();
