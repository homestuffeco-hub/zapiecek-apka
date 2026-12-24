// Zalogowany, ale konto się nie wczytało (brak sieci): Panel, Plan dnia, Mój grafik i Rozlicz wizytę mówią „Brak połączenia”
// z „Spróbuj ponownie”, a nie „Zaloguj się”. Do tego zapis przerw, gdy po nim padnie sieć.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/no-connection.test.mjs
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { alerts, all, button, check, close, count, db, done, hold, idle, NO_NETWORK, show, signIn, text } from './screen.mjs';

// panel.tsx bierze z telefonu także LayoutAnimation, której wspólna atrapa nie ma
register('data:text/javascript,' + encodeURIComponent(`export async function resolve(name, context, next) {
  const r = await next(name, context);
  return name === 'react-native' && r.url.startsWith('data:') ? { ...r, url: r.url + encodeURIComponent(' export const LayoutAnimation = null;') } : r;
}`));
const { createElement } = await import('react');
const ses = await import('../src/session.ts');
const { OwnerGate } = await import('../src/admin-ui.tsx');
const { default: Panel } = await import('../app/(tabs)/panel.tsx');
const { default: Plan } = await import('../app/plan.tsx');
const { default: Grafik } = await import('../app/grafik.tsx');
const { default: Rozlicz } = await import('../app/admin/rozlicz.tsx');
const { default: Przerwy } = await import('../app/przerwy.tsx');
const Brama = () => createElement(OwnerGate, { title: 'Masaże' }, 'TREŚĆ WŁAŚCICIELA');

const person = { id: 'ania', name: 'Ania', bio: '', external: false, active: true, allServices: true, serviceIds: [], color: '#111111' };
const catalog = { categories: [], services: [], therapists: [person], rooms: [{ id: 'r1', name: 'Gabinet', bufferMin: 0 }] };
const me = (role, therapistId = null) => ({ id: 'u1', email: 'u1@example.com', fullName: 'Ania', role, therapistId, methods: ['google'] });
Object.assign(db.answers, { app_me: me('admin'), app_my_bookings: [], app_my_wallet: {}, app_catalog: catalog, app_events: { types: [], events: [] },
  app_availability: { busy: [], shifts: [], rules: { breakMin: 10, stepMin: 30, leadMin: 120, cancelHours: 3 } } });
// ekran → zdanie dla kogoś naprawdę niezalogowanego
const SCREENS = [['bramka właściciela', Brama, 'Zaloguj się kontem właściciela'], ['Panel', Panel, 'logują się w zakładce Konto'], ['Plan dnia', Plan, 'Zaloguj się swoim kontem'],
  ['Mój grafik', Grafik, 'Zaloguj się kontem masażysty'], ['Rozlicz wizytę', Rozlicz, 'Rozliczać wizyty mogą właściciel, recepcja i masażyści']];
const says = (Screen, ...what) => { const t = text(show(Screen)); return what.map((w) => t.includes(w)); };
const reload = async () => { await ses.retry(); await idle(); close(); };

// ---------- niezalogowany ----------
await ses.bootstrap(); await idle();
for (const [name, Screen, login] of SCREENS) {
  await check(`${name}: niezalogowany nadal widzi prośbę o zalogowanie`, () => { close(); assert.deepEqual(says(Screen, login, 'Brak połączenia', 'Spróbuj ponownie'), [true, false, false]); });
}

// ---------- zalogowany, konto się nie wczytało ----------
signIn('u1'); db.offline = true; await reload();
await check('stan wyjściowy: logowanie jest, konta nie ma', () => assert.deepEqual([ses.getSessionState().signedIn, ses.getSessionState().me], [true, null]));
for (const [name, Screen, login] of SCREENS) {
  await check(`${name}: bez sieci „Brak połączenia” i przycisk, który wczytuje od nowa`, async () => {
    close();
    assert.deepEqual(says(Screen, 'Brak połączenia', NO_NETWORK, 'Spróbuj ponownie', login, 'Przejdź do konta'), [true, true, true, false, false]);
    db.calls = []; const go = hold('app_me');
    button(show(Screen), 'Spróbuj ponownie').props.onPress();
    assert.deepEqual(says(Screen, 'Wczytuję…', 'Spróbuj ponownie'), [true, false], 'w trakcie');
    go(); await idle();
    assert.equal(count('app_me'), 1);
    assert.deepEqual(says(Screen, 'Brak połączenia', 'Spróbuj ponownie'), [true, true], 'po drugiej nieudanej próbie');
  });
}
await check('gdy konto wczyta się ponownie, bramka wpuszcza właściciela', async () => {
  db.offline = false; close();
  button(show(Brama), 'Spróbuj ponownie').props.onPress(); await idle();
  assert.deepEqual(says(Brama, 'TREŚĆ WŁAŚCICIELA', 'Brak połączenia'), [true, false]);
});
db.offline = false;

// ---------- konto wczytane ----------
await check('konto klienta: nadal brak uprawnień, bez „Brak połączenia”', async () => {
  db.answers.app_me = me('client'); await reload();
  for (const [Screen, what] of [[Brama, 'To konto nie ma uprawnień właściciela'], [Panel, 'To konto nie ma dostępu do panelu'], [Plan, 'Plan dnia widzą właściciel, recepcja i masażyści'],
    [Grafik, 'To konto nie jest jeszcze powiązane z masażystą'], [Rozlicz, 'Rozliczać wizyty mogą']]) {
    close(); assert.deepEqual(says(Screen, what, 'Brak połączenia'), [true, false]);
  }
});
await check('Mój grafik: konto masażysty jest, a lista masażystów się nie wczytała', async () => {
  db.answers.app_me = me('client', 'ania'); db.fail = new Set(['app_catalog']);
  const { clearCatalog } = await import('../src/catalog.ts'); clearCatalog(); await reload();
  assert.deepEqual(says(Grafik, 'Brak połączenia', 'Spróbuj ponownie', 'nie jest jeszcze powiązane'), [true, true, false]);
  db.fail = new Set(); await reload();
  assert.deepEqual(says(Grafik, 'Brak połączenia', 'Grafik dla masażystów'), [false, false]);
});

// ---------- zapis przerw ----------
await check('sprzątanie gabinetu zapisane, świeży katalog nie przyszedł: „Zapisano”, a sesja wie, że dane są stare', async () => {
  db.fail = new Set(); db.answers.app_me = me('admin'); globalThis.__PARAMS__ = {}; await reload();
  assert.equal(ses.getSessionState().error, null);
  all(show(Przerwy), 'TextInput').find((x) => x.props.accessibilityLabel === 'Sprzątanie: Gabinet, minuty').props.onChangeText('15');
  db.calls = []; alerts.length = 0; db.fail = new Set(['app_catalog']);
  button(show(Przerwy), 'Zapisz (1)').props.onPress(); await idle(); db.fail = new Set();
  assert.deepEqual([count('app_catalog'), alerts.map((a) => a.title), ses.getSessionState().error], [1, ['Zapisano'], NO_NETWORK]);
});
done();
