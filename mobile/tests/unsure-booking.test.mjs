// Rezerwacja wysłana, a odpowiedź nie wróciła (brak sieci): baza mogła ją przyjąć. Prawdziwe ekrany Masaż, Wydarzenia i Promocja.
// Do tego: zasada odwołania widoczna przed zapisem na wydarzenie.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/unsure-booking.test.mjs
import assert from 'node:assert/strict';
import { alerts, all, button, check, close, count, db, done, idle, NO_NETWORK, show, signIn, text } from './screen.mjs';

const UNSURE = 'Nie wiemy, czy rezerwacja się zapisała. Sprawdź w Koncie, zanim zarezerwujesz drugi raz.';
const day = (days, h) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(h, 0, 0, 0); return d.toISOString(); };
const isoDay = (days) => { const d = new Date(day(days, 12)); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-'); };
const TEN = day(1, 10), NIGHT = day(3, 18);
const rules = { breakMin: 0, stepMin: 30, leadMin: 120, cancelHours: 24, cancelEnforce: true };
const event = { id: 'e1', typeId: 't1', type: 'Noc saunowa', title: 'Noc z ogniem', description: '', start: NIGHT, end: day(3, 23), capacity: 20, price: 80, taken: 0, left: 20, mine: 0, waiting: 0, status: 'open', photos: [], hideSeats: true };
const promo = (id, more) => ({ id, title: `Promocja ${id}`, body: '', photos: [], price: 199, used: 0, left: null, visible: true, state: 'live', eveningMode: 'none', eveningSeats: 1, eventMode: 'none', ...more });
Object.assign(db.answers, {
  app_me: { id: 'u1', email: 'u1@example.com', fullName: 'Ala', role: 'client', therapistId: null, methods: ['google'] }, app_my_bookings: [], app_my_wallet: {},
  app_catalog: { categories: [{ id: 'c1', name: 'Ciało', sort: 0 }], services: [{ id: 'm1', categoryId: 'c1', name: 'Klasyczny', short: '', description: '', visible: true, variants: [{ id: 'v1', minutes: 60, price: 150 }] }],
    therapists: [{ id: 'darek', name: 'Darek', bio: '', external: false, active: true, allServices: true, serviceIds: [], color: '#111111' }], rooms: [{ id: 'r1', name: 'Gabinet', bufferMin: 0 }] },
  app_availability: { busy: [], shifts: [{ id: 'z1', therapistId: 'darek', start: day(1, 8), end: day(1, 20) }], rules },
  app_events: { types: [{ id: 't1', name: 'Noc saunowa' }], events: [event] }, book_appointment: 'b1', book_session: 'b1', book_promotion: { bookingId: 'b1', eveningBookingId: null, price: 199 },
  app_promotions: [promo('masaz', { serviceId: 'm1', variantId: 'v1', serviceName: 'Klasyczny', minutes: 60 }), promo('noc', { eventMode: 'any' }), promo('wieczor', { eveningMode: 'any' })],
  app_sauna_evenings: { serviceId: 's1', evenings: [{ date: isoDay(2), start: day(2, 17), end: day(2, 23), capacity: 20, taken: 0, left: 20, status: 'open' }] },
  app_config: { bookingForm: { massageHealthOn: false, eventHealthOn: false, questions: [] } },
});
(await import('expo-router')).router.replace = (to) => { globalThis.__ROUTES__.push(to); };
const ses = await import('../src/session.ts');
const { syncConfig } = await import('../src/app-config.ts');
const { reloadAvailability } = await import('../src/availability.ts');
const { default: Masaz } = await import('../app/masaz.tsx');
const { default: Wydarzenia } = await import('../app/(tabs)/wydarzenia.tsx');
const { default: Promocja } = await import('../app/promocja.tsx');
signIn('u1'); await ses.bootstrap(); await idle(); await syncConfig();

const find = (Screen, label) => all(show(Screen), 'Pressable').find((p) => text(p).startsWith(label) || p.props.accessibilityLabel?.startsWith(label));
const press = async (Screen, ...labels) => {
  for (const label of labels) {
    const b = find(Screen, label);
    assert.ok(b, `nie ma przycisku „${label}”`);
    b.props.onPress(); await idle();
  }
};
const visit = (more) => ({ id: 'b1', status: 'confirmed', seats: 1, price: 150, ...more });
const FLOWS = [
  { name: 'Masaż', Screen: Masaz, fn: 'book_appointment', open: ['Godzina 10:00'], send: 'Rezerwuję', ok: 'Zarezerwowano',
    mine: visit({ kind: 'masaz', serviceId: 'm1', therapistId: 'darek', start: TEN, end: day(1, 11) }), other: { start: day(1, 12) } },
  { name: 'Wydarzenie', Screen: Wydarzenia, fn: 'book_session', open: ['Zarezerwuj bilet'], send: 'Rezerwuję', ok: 'Masz bilet',
    mine: visit({ kind: 'wydarzenie', serviceId: 't1', start: NIGHT, end: event.end }), other: { seats: 2 } },
  { name: 'Promocja z masażem', Screen: Promocja, id: 'masaz', fn: 'book_promotion', open: ['DZIEŃ', '10:00'], send: 'Rezerwuję', ok: 'Zarezerwowano', price: '199',
    mine: visit({ kind: 'masaz', promotion: 'Promocja masaz', therapistId: 'darek', start: TEN, end: day(1, 11) }), other: { promotion: null } },
  { name: 'Promocja z wydarzeniem', Screen: Promocja, id: 'noc', fn: 'book_promotion', open: ['Noc z ogniem'], send: 'Rezerwuję', ok: 'Zarezerwowano', price: '199',
    mine: visit({ kind: 'wydarzenie', promotion: 'Promocja noc', serviceId: 't1', start: NIGHT, end: event.end }), other: { start: day(4, 18) } },
  { name: 'Promocja z wieczorem', Screen: Promocja, id: 'wieczor', fn: 'book_promotion', open: ['DZIEŃ'], send: 'Rezerwuję', ok: 'Zarezerwowano', price: '199',
    mine: visit({ kind: 'sauna', promotion: 'Promocja wieczor', start: day(2, 17), end: day(2, 23) }), other: { start: day(5, 17) } },
];
/** Otwiera ekran od zera, wybiera termin, wysyła; `after` = lista wizyt w bazie po wysłaniu, `fail` = funkcje bez sieci. */
async function run(f, { before = [], after = before, fail = [f.fn] } = {}) {
  db.fail = new Set(); db.answers.app_my_bookings = before; globalThis.__PARAMS__ = f.id ? { id: f.id } : {};
  await ses.retry(); await idle(); close(); show(f.Screen); await idle();
  for (const label of f.open) {
    if (label !== 'DZIEŃ') { await press(f.Screen, label); continue; }
    // kalendarz promocji: jest dokładnie jeden wolny dzień, na przełomie miesiąca dopiero w następnym
    const free = () => all(show(f.Screen), 'Pressable').filter((p) => /^\d{1,2}$/.test(text(p).trim()) && !p.props.disabled);
    if (!free().length) await press(f.Screen, 'Następny miesiąc');
    assert.equal(free().length, 1, 'kalendarz: jeden wolny dzień');
    free()[0].props.onPress(); await idle();
  }
  alerts.length = 0; db.calls = []; db.answers.app_my_bookings = after; db.fail = new Set(fail);
  await press(f.Screen, f.send);
  db.fail = new Set();
  assert.equal(count(f.fn), 1, 'rezerwacja wysłana raz');
  return alerts.map((a) => [a.title, a.message]);
}

for (const f of FLOWS) {
  await check(`${f.name}: odpowiedź nie wróciła, a wizyta jest na świeżej liście: zwykły sukces`, async () => {
    const got = await run(f, { after: [f.mine] });
    assert.equal(got[0]?.[0], f.ok);
    if (f.price) assert.match(got[0][1], new RegExp(`Cena: ${f.price}`));
    assert.ok(!got.some((a) => a[1] === UNSURE || a[1] === NO_NETWORK));
    assert.deepEqual(ses.getSessionState().bookings.map((b) => b.id), ['b1']);
  });
  await check(`${f.name}: na świeżej liście jej nie ma: „Nie wiemy…”, bez sukcesu`, async () => {
    assert.deepEqual(await run(f), [['Brak połączenia', UNSURE]]);
    assert.equal(count('app_my_bookings') >= 1, true, 'wizyty odświeżone');
  });
  await check(`${f.name}: listy też nie da się wczytać: „Nie wiemy…”`, async () => {
    assert.deepEqual(await run(f, { after: [f.mine], fail: [f.fn, 'app_my_bookings'] }), [['Brak połączenia', UNSURE]]);
  });
  await check(`${f.name}: taka sama wizyta była już przed wysłaniem albo nowa jest inna: to nie jest dowód`, async () => {
    assert.deepEqual(await run(f, { before: [f.mine] }), [['Brak połączenia', UNSURE]]);
    assert.deepEqual(await run(f, { after: [{ ...f.mine, ...f.other }] }), [['Brak połączenia', UNSURE]]);
  });
  await check(`${f.name}: gdy sieć działa, zwykły sukces bez sprawdzania`, async () => {
    const got = await run(f, { after: [f.mine], fail: [] });
    assert.equal(got[0]?.[0], f.ok);
    assert.equal(alerts[0].buttons?.[0].text, 'Dodaj do kalendarza', 'okienko ma przycisk kalendarza');
  });
  await check(`${f.name}: stara wizyta o tej samej porze: przycisk kalendarza dotyczy tylko nowej`, async () => {
    const old = { ...f.mine, id: 'stara', promotion: null, end: new Date(Date.parse(f.mine.end) + 1_800_000).toISOString() };
    const buttons = async (after, fail = []) => { const got = await run(f, { before: [old], after, fail }); assert.equal(got[0]?.[0], f.ok); return alerts[0].buttons; };
    assert.equal(await buttons([old, { ...f.mine, status: 'pending' }]), undefined, 'nowa czeka na potwierdzenie');
    assert.equal(await buttons([old]), undefined, 'nowej nie ma jeszcze na liście');
    assert.equal(await buttons([old, f.mine], ['app_my_bookings']), undefined, 'lista się nie odświeżyła');
    for (const fail of [[], [f.fn]]) { // numer z odpowiedzi bazy, a po zerwanej sieci z listy wizyt
      const b = await buttons([old, f.mine], fail);
      assert.equal(b?.[0].text, 'Dodaj do kalendarza');
      globalThis.__ROUTES__.length = 0; b[0].onPress();
      assert.equal(new URL(globalThis.__ROUTES__[0]).searchParams.get('dates').split('/')[1], f.mine.end.replace(/[-:]|\.\d+/g, ''), 'wpis ma koniec nowej wizyty');
    }
  });
}
await check('pakiet z dwóch części: okienko prowadzi do Konta, także po zerwanej sieci', async () => {
  const before = [db.answers.app_promotions, db.answers.book_promotion];
  db.answers.app_promotions = [promo('oba', { serviceId: 'm1', variantId: 'v1', serviceName: 'Klasyczny', minutes: 60, eventMode: 'any' })];
  db.answers.book_promotion = { bookingId: 'b1', eveningBookingId: 'b2', price: 199 };
  const part = { promotion: 'Promocja oba', package: true, packageMassageStart: TEN };
  const parts = [visit({ ...part, kind: 'masaz', packageMain: true, start: TEN, end: day(1, 11) }), visit({ ...part, id: 'b2', kind: 'wydarzenie', price: 0, start: NIGHT, end: event.end })];
  const f = { Screen: Promocja, id: 'oba', fn: 'book_promotion', open: ['Noc z ogniem', 'DZIEŃ', '10:00'], send: 'Rezerwuję' };
  try {
    for (const fail of [[], [f.fn]]) {
      const got = await run(f, { after: parts, fail });
      assert.match(got[0][1], /Cena: 199[^]*Oba terminy dodasz do kalendarza w Koncie/);
      assert.equal(alerts[0].buttons[0].text, 'Otwórz Konto');
    }
  } finally { [db.answers.app_promotions, db.answers.book_promotion] = before; }
});
await check('odmowa bazy (termin zajęty) przechodzi bez zmian', async () => {
  const { sureBooking, failTitle } = await import('../src/sure-booking.ts');
  const { ApiError } = await import('../src/backend.ts');
  db.calls = [];
  const taken = new ApiError('Ten termin jest już zajęty.', 'P0001');
  await assert.rejects(sureBooking(async () => { throw taken; }, () => true, () => 'x'), (e) => e === taken);
  assert.deepEqual([failTitle(taken), db.calls.length], ['Nie udało się zarezerwować', 0]);
});

// ---------- zasada odwołania przy wydarzeniu ----------
const LOST = 'Później wpłata, bon lub wejście z karnetu przepada.';
const opened = async (patch) => {
  db.answers.app_availability.rules = { ...rules, ...patch }; await reloadAvailability();
  close(); globalThis.__PARAMS__ = {}; await press(Wydarzenia, 'Zarezerwuj bilet');
  return text(show(Wydarzenia));
};
await check('wydarzenie: przed zapisem widać liczbę godzin od właściciela i co przepada', async () => {
  const t = await opened({});
  assert.ok(t.includes(`Bezpłatnie odwołasz do 24 godzin przed. ${LOST}`), t);
  assert.ok((await opened({ cancelHours: 5 })).includes('do 5 godzin przed.'));
});
await check('wydarzenie: pilnowanie wyłączone, więc nic nie straszy przepadkiem', async () => {
  const t = await opened({ cancelEnforce: false });
  assert.deepEqual([t.includes('Bezpłatnie odwołasz do 24 godzin przed.'), t.includes('przepada')], [true, false]);
});
await check('wydarzenie: właściciel nie ustawił okna, więc nie ma zdania', async () => assert.ok(!(await opened({ cancelHours: null })).includes('odwołasz')));
await check('wydarzenie: zasady się nie wczytały, więc nie pokazujemy domyślnych', async () => {
  const { clearAvailability } = await import('../src/availability.ts'); clearAvailability(); close();
  await press(Wydarzenia, 'Zarezerwuj bilet');
  assert.ok(!text(show(Wydarzenia)).includes('odwołasz'));
});

// ---------- zasada odwołania przed zapisem na promocję ----------
const RULE = 'Bezpłatnie odwołasz do 24 godzin przed. Później wpłata, bon lub wejście z karnetu przepada.', FIRST = 'Liczy się wcześniejsza część pakietu.';
const promoSays = async (id) => {
  db.answers.app_availability.rules = rules; db.fail = new Set(); globalThis.__PARAMS__ = { id }; await ses.retry(); await idle(); close(); show(Promocja); await idle();
  const seen = text(show(Promocja)); return [seen.includes(RULE), seen.includes(FIRST)];
};
await check('promocja z masażem i z wydarzeniem pokazuje termin odwołania, sam wieczór nie', async () => {
  assert.deepEqual([await promoSays('masaz'), await promoSays('noc'), await promoSays('wieczor')], [[true, false], [true, false], [false, false]]);
});
await check('pakiet masaż + wydarzenie: liczy się wcześniejsza część', async () => {
  const before = db.answers.app_promotions;
  db.answers.app_promotions = [promo('oba', { serviceId: 'm1', variantId: 'v1', serviceName: 'Klasyczny', minutes: 60, eventMode: 'any' })];
  const seen = await promoSays('oba'); db.answers.app_promotions = before;
  assert.deepEqual(seen, [true, true]);
});
done();
