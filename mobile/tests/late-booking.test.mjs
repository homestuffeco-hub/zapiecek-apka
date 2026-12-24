// Rezerwacja na dziś, gdy termin bezpłatnego odwołania już minął (próba z 23.12.2026): ekran mówi to przed zapłatą, a nie „odwołasz najpóźniej 3 godziny przed”.
// Do tego telefon do Zapiecka jednym dotknięciem.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/late-booking.test.mjs
import assert from 'node:assert/strict';
import { alerts, asked, button, check, db, done, idle, open, press, signInOwner, text } from './panel.mjs';
import * as mr from '../src/massage-rules.ts';

const inHours = (h) => new Date(Date.now() + h * 3_600_000);
const R = { cancelHours: 3, cancelEnforce: true }, USUAL = 'Bezpłatnie odwołasz do 3 godzin przed. Później wpłata, bon lub wejście z karnetu przepada.';
const LATE = 'Do wizyty zostało mniej niż 3 godziny, więc nie odwołasz jej już bezpłatnie. Gdy zrezygnujesz, wpłata, bon lub wejście z karnetu przepada.';
await check('zdanie o odwołaniu: przed terminem zwykłe, po terminie wprost, dokładnie 3 godziny przed to już po terminie', () => {
  const now = new Date(), at = (min) => new Date(+now + min * 60_000);
  assert.deepEqual([mr.cancelText(R), mr.cancelText(R, null), mr.cancelText(R, inHours(4)), mr.cancelText(R, inHours(2))], [USUAL, USUAL, USUAL, LATE]);
  assert.deepEqual([181, 180, 179, 1].map((m) => mr.tooLate(R, at(m), now)), [false, true, true, true]);
  assert.ok(mr.cancelText({ ...R, cancelHours: 1 }, inHours(0.5)).startsWith('Do wizyty zostało mniej niż godzina, więc'));
  assert.ok(mr.cancelText({ ...R, cancelHours: 24 }, inHours(5)).startsWith('Do wizyty zostało mniej niż 24 godziny, więc'));
  assert.ok(mr.cancelText({ ...R, cancelHours: 12 }, inHours(5)).startsWith('Do wizyty zostało mniej niż 12 godzin, więc'));
});
await check('właściciel nie pilnuje terminu albo go nie ma: nikt nie straszy, że bon przepada', () => {
  for (const r of [{ cancelHours: 3, cancelEnforce: false }, { cancelHours: null, cancelEnforce: true }, { cancelHours: 0, cancelEnforce: true }]) {
    assert.equal(mr.tooLate(r, inHours(0.5)), false); assert.equal(mr.cancelText(r, inHours(0.5)), mr.cancelText(r));
  }
});

// ---------- ekrany ----------
const night = (id, h, more) => ({ id, typeId: 't1', type: 'Noc saunowa', title: `Noc ${id}`, description: '', start: inHours(h).toISOString(), end: inHours(h + 5).toISOString(), capacity: 20, price: 80, taken: 0, left: 20, mine: 0, waiting: 0, status: 'open', photos: [], meWaiting: false, ...more });
const visit = (h, more) => ({ id: 'b1', kind: 'wydarzenie', status: 'confirmed', service: 'Noc saunowa', serviceId: 't1', seats: 1, price: 80, due: 80, start: inHours(h).toISOString(), end: inHours(h + 5).toISOString(), ...more });
await signInOwner({
  app_events: { types: [{ id: 't1', name: 'Noc saunowa' }], events: [night('dziś', 2), night('później', 30)] }, app_my_rentals: [],
  app_availability: { busy: [], shifts: [], rules: { breakMin: 0, stepMin: 30, leadMin: 120, eventMaxSeats: 4, ...R } },
  app_my_passes: [{ id: 'm1', number: 7, title: 'Karnet Ali', serviceId: 't1', kind: 'event', entries: 5, left: 3, state: 'active', validUntil: '2099-01-01', uses: [] }],
  app_my_vouchers: [{ id: 'v1', number: 1001, kind: 'amount', title: 'Bon od Basi', value: 100, balance: 100, state: 'active', validUntil: '2099-01-01', redemptions: [], code: 'ZAP-1111-2222' }],
  app_config: { bookingForm: { massageHealthOn: false, eventHealthOn: false, questions: [] } },
});
const { retry } = await import('../src/session.ts'), { syncConfig } = await import('../src/app-config.ts');
const has = (view, ...what) => { const t = text(view()); return what.map((w) => t.includes(w)); };
const bookings = async (...list) => { db.answers.app_my_bookings = list; await retry(); await idle(); };

await check('wydarzenie za 2 godziny: ekran i karnet mówią, że termin minął; wydarzenie za 30 godzin po staremu', async () => {
  await syncConfig();
  const view = await open('(tabs)/wydarzenia'), PASS = 'Zejdzie 1 wejście. Do wizyty zostało mniej niż 3 godziny. Gdy zrezygnujesz, wejście przepada.';
  await press(view, 'Zarezerwuj bilet');
  assert.deepEqual(has(view, LATE, USUAL, PASS), [true, false, true]);
  await press(view, 'Anuluj'); const { all } = await import('./panel.mjs');
  all(view(), 'Pressable').filter((p) => text(p) === 'Zarezerwuj bilet')[1].props.onPress(); view();
  assert.deepEqual(has(view, LATE, USUAL, 'Odwołasz wizytę najpóźniej 3 godziny przed: wejścia wrócą. Później przepadają.'), [false, true, true]);
});
await check('pytanie przed zapłatą bonem: po terminie wprost, przed terminem po staremu', async () => {
  const say = async (h) => {
    await bookings(visit(h)); await press(await open('(tabs)/konto'), '🎁 Zapłać bonem (100 zł)');
    return asked().message;
  };
  const bon = await say(2), bon2 = await say(30);
  assert.ok(bon.endsWith('Do wizyty zostało mniej niż 3 godziny. Gdy zrezygnujesz, bon przepada.'), bon);
  assert.ok(bon2.endsWith('Odwołasz wizytę najpóźniej 3 godziny przed: bon wróci. Później przepada.'), bon2);
});

// ---------- telefon ----------
await check('Konto po terminie: „Zadzwoń” dzwoni do Zapiecka, a numer zmienia właściciel w Panelu', async () => {
  await bookings(visit(2)); let view = await open('(tabs)/konto');
  assert.deepEqual(has(view, 'Termin bezpłatnego odwołania minął. Zadzwoń do nas.'), [true]);
  await press(view, 'Zadzwoń: 793 463 105');
  assert.deepEqual(globalThis.__ROUTES__, ['tel:+48793463105']);
  db.answers.app_config = { ...db.answers.app_config, texts: { 'kontakt.telefon': '+48 85 111 22 33' } }; await syncConfig();
  view = await open('(tabs)/konto'); await press(view, 'Zadzwoń: +48 85 111 22 33');
  assert.deepEqual([globalThis.__ROUTES__, !!button(view(), 'Zadzwoń do nas: +48 85 111 22 33')], [['tel:+48851112233'], true]);
});
await check('numer wyłączony słowem „brak”: zdania zostają, a pustego przycisku nie ma', async () => {
  db.answers.app_config = { ...db.answers.app_config, texts: { 'kontakt.telefon': 'brak' } }; await syncConfig();
  db.answers.app_my_rentals = [{ id: 'r1', status: 'accepted', start: inHours(50).toISOString(), end: inHours(53).toISOString(), people: 4, price: 240, quote: 240, items: [{ key: 'dry', name: 'Duża sauna sucha' }] }];
  const view = await open('(tabs)/konto'), off = has(view, 'Zadzwoń do nas.', 'brak', 'Odwołanie: zadzwoń');
  db.answers.app_config = { ...db.answers.app_config, texts: {} }; await syncConfig();
  assert.deepEqual([off, !!button(view(), 'Odwołanie: zadzwoń 793 463 105')], [[true, false, true], true]);
});
await check('telefon nie umie zadzwonić (tablet): okienko z numerem zamiast ciszy', async () => {
  const { Linking } = await import('react-native'), real = Linking.openURL;
  Linking.openURL = async () => { throw new Error('No Activity found'); };
  try { await press(await open('(tabs)/konto'), 'Zadzwoń do nas: 793 463 105'); } finally { Linking.openURL = real; }
  assert.deepEqual(alerts.map((a) => [a.title, a.message]), [['Nie udało się zadzwonić', 'Nasz numer: 793 463 105']]);
});

done();
