// Odwołanie z Panelu po terminie (0088): „Kto odwołuje?”. Klient zrezygnował = wejście z karnetu przepada i ślad w karcie, my odwołujemy = wszystko wraca.
// Przed terminem i u klienta bez konta zostaje zwykłe pytanie. Termin podaje sama baza (visit_cancel_until), telefon go nie liczy.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/cancel-ask.test.mjs
import assert from 'node:assert/strict';
import { alerts, asked, button, check, count, db, done, idle, open, press, sent, signInOwner, yes } from './panel.mjs';

const inHours = (h) => new Date(Date.now() + h * 3_600_000).toISOString();
const rules = (x = {}) => ({ busy: [], shifts: [], rules: { breakMin: 10, stepMin: 30, leadMin: 120, cancelHours: 3, cancelEnforce: true, ...x } });
const guest = { bookingId: 'g1', name: 'Ewa', seats: 2, source: 'app', phone: '600 100 200', email: null, note: null, price: 100, pass: null, due: 200, settled: false, clientId: 'c1' };
await signInOwner({ app_availability: rules(), booking_package_info: null, therapist_cancel_visit: null, cancel_booking: null, admin_unused_photos: [], admin_event_types: [],
  admin_session_guests: { guests: [guest], waiting: [] }, visit_cancel_until: () => until });
let until = null; // termin z bazy; null = nie ma terminu
const { reloadAvailability } = await import('../src/availability.ts');
const { reloadOwnerEvents } = await import('../src/sauna.ts');
const setRules = async (x) => { db.answers.app_availability = rules(x); await reloadAvailability(); await idle(); };
await setRules({});
const choose = async (view, label) => { asked().buttons.find((b) => b.text === label).onPress?.(); await idle(); view(); };
const massage = (h, x = {}) => ({ bookingId: 'b1', kind: 'massage', what: 'Ewa · Masaż relaksacyjny', start: inHours(h), walkIn: '0', therapistId: 't1', ...x });

for (const [name, title] of [['admin/rezerwacja', 'Zmień rezerwację'], ['wizyta', 'Zmień wizytę']]) {
  const go = (h, x) => { until = inHours(h - 3); return open(name, massage(h, x)); };
  const label = name === 'wizyta' ? 'Odwołaj wizytę' : 'Odwołaj tę wizytę';
  await check(`${title}: 5 h przed zwykłe pytanie, baza nie dostaje „zrezygnował klient”`, async () => {
    const view = await go(5);
    await press(view, label);
    assert.deepEqual([asked().title, asked().buttons.length], ['Odwołać wizytę?', 2]);
    await yes(view);
    assert.equal('p_by_client' in sent('therapist_cancel_visit'), false);
  });
  await check(`${title}: 2 h przed „Kto odwołuje?”, a „Wróć” niczego nie zapisuje`, async () => {
    const view = await go(2);
    await press(view, label);
    assert.deepEqual([asked().title, asked().buttons.map((b) => b.text)], ['Kto odwołuje?', ['Wróć', 'My odwołujemy', 'Klient zrezygnował']]);
    assert.match(asked().message, /Masaż relaksacyjny[^]*Klient zrezygnował: wejście z karnetu przepada[^]*My odwołujemy: wejście wraca/);
    await choose(view, 'Wróć');
    assert.equal(count('therapist_cancel_visit'), 0);
  });
  await check(`${title}: obie odpowiedzi trafiają do bazy`, async () => {
    let view = await go(2);
    await press(view, label); await choose(view, 'Klient zrezygnował');
    assert.deepEqual([sent('therapist_cancel_visit').p_booking, sent('therapist_cancel_visit').p_by_client], ['b1', true]);
    view = await go(2);
    await press(view, label); await choose(view, 'My odwołujemy');
    assert.equal(count('therapist_cancel_visit'), 1);
    assert.equal('p_by_client' in sent('therapist_cancel_visit'), false);
  });
  await check(`${title}: klient bez konta nie ma karnetu ani karty, więc zwykłe pytanie`, async () => {
    const view = await go(2, { walkIn: '1' });
    await press(view, label);
    assert.equal(asked().title, 'Odwołać wizytę?');
    assert.equal(count('visit_cancel_until'), 0);
  });
  await check(`${title}: decyduje termin z bazy, a nie godzina wizyty`, async () => {
    let view = await go(2); until = inHours(2); // wydarzenie przełożone przez nas: po zmianie nikt nie jest spóźniony
    await press(view, label);
    assert.deepEqual([asked().title, sent('visit_cancel_until')], ['Odwołać wizytę?', { p_booking: 'b1' }]);
    view = await go(30); until = inHours(-2); // pakiet: wcześniejsza część już poza terminem
    await press(view, label);
    assert.equal(asked().title, 'Kto odwołuje?');
    view = await go(1); until = null; // zasada wyłączona
    await press(view, label);
    assert.equal(asked().title, 'Odwołać wizytę?');
  });
  await check(`${title}: bez sieci o nic nie pytamy, a stara baza bez tej funkcji zostaje przy zwykłym pytaniu`, async () => {
    const view = await go(2);
    db.fail.add('visit_cancel_until');
    await press(view, label);
    db.fail.clear();
    assert.deepEqual([asked().title, asked().buttons, count('therapist_cancel_visit')], ['Nie udało się', undefined, 0]);
    const rpc = globalThis.__FAKE__.rpc;
    globalThis.__FAKE__.rpc = async (fn, args) => (fn === 'visit_cancel_until' ? { data: null, error: { message: 'Could not find the function', code: 'PGRST202' } } : rpc(fn, args));
    await press(view, label);
    globalThis.__FAKE__.rpc = rpc;
    assert.equal(asked().title, 'Odwołać wizytę?');
  });
}
await check('część pakietu: zawsze pytamy, kto odwołuje; gdy my, druga część zostaje (0095)', async () => {
  db.answers.booking_package_info = { promotion: 'Zima', other: 'Wieczór w saunie', start: inHours(50) };
  db.answers.admin_cancel_package_part = null;
  until = inHours(40);
  let view = await open('admin/rezerwacja', massage(48));
  await press(view, 'Odwołaj tę wizytę');
  assert.equal(asked().title, 'Kto odwołuje?');
  assert.match(asked().message, /część promocji „Zima”[^]*My odwołujemy: druga część zostaje[^]*Klient zrezygnował: odwołają się obie części/);
  assert.doesNotMatch(asked().message, /Termin bezpłatnego odwołania/);
  await choose(view, 'My odwołujemy');
  assert.deepEqual([sent('admin_cancel_package_part'), count('therapist_cancel_visit')], [{ p_booking: 'b1', p_client_note: null, p_notify: true }, 0]);
  view = await open('admin/rezerwacja', massage(48));
  await press(view, 'Odwołaj tę wizytę'); await choose(view, 'Klient zrezygnował');
  assert.deepEqual([sent('therapist_cancel_visit').p_by_client, count('admin_cancel_package_part')], [true, 0]);
  db.answers.booking_package_info = null;
});
await check('bez sieci nie wiadomo, czy to pakiet: mówimy o tym i niczego nie odwołujemy', async () => {
  until = inHours(40);
  const view = await open('admin/rezerwacja', massage(48));
  db.fail.add('booking_package_info');
  await press(view, 'Odwołaj tę wizytę');
  db.fail.clear();
  assert.deepEqual([asked().title, asked().buttons, count('therapist_cancel_visit'), count('admin_cancel_package_part')], ['Nie udało się', undefined, 0, 0]);
});
await check('dwa szybkie dotknięcia „Odwołaj”: jedno pytanie', async () => {
  until = inHours(2);
  const view = await open('wizyta', massage(5)), tap = button(view(), 'Odwołaj wizytę').props.onPress;
  tap(); tap(); await idle();
  assert.equal(alerts.length, 1);
});
await check('bez pilnowania okna wejście z karnetu wraca zawsze i tak mówimy', async () => {
  await setRules({ cancelEnforce: false });
  until = inHours(-2);
  const view = await open('admin/rezerwacja', massage(1));
  await press(view, 'Odwołaj tę wizytę');
  assert.match(asked().message, /Wejście z karnetu wraca w obu przypadkach/);
  await setRules({});
});
await check('gość wydarzenia: 2 h przed pytanie, odpowiedź trafia do bazy', async () => {
  until = inHours(-1);
  db.answers.app_events = { types: [{ id: 't1', name: 'Noc saunowa' }], events: [{ id: 'e1', typeId: 't1', type: 'Noc saunowa', title: 'Noc saunowa', description: '', start: inHours(2), end: inHours(6),
    capacity: 20, taken: 2, left: 18, price: 100, cancelled: false, mine: 0, waiting: 0, meWaiting: false, status: 'open', photos: [] }] };
  await reloadOwnerEvents(); await idle();
  const view = await open('admin/wydarzenie', { id: 'e1' });
  await press(view, 'Odwołaj');
  assert.equal(asked().title, 'Kto odwołuje?');
  await choose(view, 'Klient zrezygnował');
  assert.deepEqual(sent('cancel_booking'), { p_booking: 'g1', p_by_client: true });
  const calls = count('cancel_booking');
  db.fail.add('booking_package_info');
  await press(view, 'Odwołaj');
  db.fail.clear();
  assert.deepEqual([asked().title, asked().buttons, count('cancel_booking')], ['Nie udało się', undefined, calls], 'bez sieci nie wiadomo, czy to pakiet');
});
await check('klient: baza podaje dłuższy termin po przeniesieniu wydarzenia, a bez niego liczymy jak dotąd', async () => {
  const { canCancelNow, cancelUntil } = await import('../src/massage-rules.ts');
  const now = new Date('2026-12-23T12:00:00Z'), r = { cancelEnforce: true, cancelHours: 3 };
  const b = { kind: 'wydarzenie', start: '2026-12-23T14:00:00Z', end: '2026-12-23T18:00:00Z' };
  assert.equal(canCancelNow(b, r, now), false);
  assert.equal(canCancelNow({ ...b, cancelUntil: '2026-12-23T14:00:00Z' }, r, now), true);
  assert.equal(+cancelUntil({ ...b, cancelUntil: '2026-12-25T14:00:00Z' }, r), Date.parse(b.start), 'nigdy po rozpoczęciu');
  assert.equal(+cancelUntil({ ...b, cancelUntil: null }, r), Date.parse(b.start), 'bez terminu: do rozpoczęcia');
  assert.equal(canCancelNow({ ...b, cancelUntil: '2026-12-23T11:00:00Z' }, { ...r, cancelEnforce: false }, now), true, 'właściciel nie pilnuje okna');
});
done();
