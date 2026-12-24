// Baza zapisała, a odpowiedź zginęła w sieci: prośba o wynajem, odwołanie wizyty.
// Prawdziwe ekrany Wynajem, Zapytanie i Konto. Nowe rezerwacje sprawdza tests/unsure-booking.test.mjs.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/lost-reply.test.mjs
import assert from 'node:assert/strict';
import { alerts, all, asked, auth, button, check, count, db, done, hold, idle, NO_NETWORK, open, press, sent, signIn, signInOwner, sleep, text, type, valueOf } from './panel.mjs';

const day = (days, h) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(h, 0, 0, 0); return d.toISOString(); };
// lost: baza wykonuje zapis, a telefon dostaje błąd sieci; refuse: baza odmawia i mówi dlaczego
const lost = new Set(), refuse = {}, real = globalThis.__FAKE__.rpc;
globalThis.__FAKE__.rpc = async (fn, args) => {
  if (refuse[fn]) { db.calls.push({ fn, args }); return { data: null, error: { message: refuse[fn], code: 'P0001' } }; }
  const r = await real(fn, args);
  return lost.has(fn) && !r.error ? { data: null, error: { message: 'TypeError: fetch failed: java.net.SocketTimeoutException', code: '' } } : r;
};
const quiet = () => { lost.clear(); db.fail = new Set(); db.offline = false; for (const k of Object.keys(refuse)) delete refuse[k]; };

const { DEFAULT_RENTAL, startOf } = await import('../src/rental.ts');
const VISIT = { id: 'b1', kind: 'masaz', status: 'confirmed', service: 'Klasyczny', minutes: 60, serviceId: 'm1', variantId: 'v1', therapist: 'Darek', therapistId: 'darek', seats: 1, price: 150, due: 150, start: day(2, 12), end: day(2, 13) };
let visits = [], rentals = [], who = 'u1';
const person = () => ({ id: who, email: `${who}@example.com`, fullName: who === 'u1' ? 'Ala Nowak' : 'Basia Lis', role: 'client', therapistId: null, methods: ['google'] });
await signInOwner({
  app_me: person, app_my_bookings: () => visits,
  cancel_booking: () => { visits = []; return null; },
  app_rental: { ...DEFAULT_RENTAL, busy: [] }, app_my_rentals: () => rentals.filter((r) => r.who === who),
  submit_private_sauna: ({ p }) => {
    const start = startOf(p.date, p.time);
    rentals.push({ id: `w${rentals.length + 1}`, who, status: 'new', packages: [{ key: 'dry', name: 'Duża sauna sucha', price: 240, hours: 3 }], quote: 240, price: null, start: start.toISOString(), end: new Date(+start + 3 * 3_600_000).toISOString(), people: p.people, createdAt: day(0, 8) });
    return { id: `w${rentals.length}`, total: 240 };
  },
  cancel_my_rental_request: ({ p_id }) => { rentals = rentals.map((r) => (r.id === p_id ? { ...r, status: 'cancelled' } : r)); return null; },
  submit_venue_inquiry: 'q1',
});
const said = () => alerts.map((a) => [a.title, a.message]);

// ---------- wynajem, zanim lista próśb choć raz się wczytała ----------
const isTime = (p) => /^\d\d:\d\d$/.test(text(p));
const send = (view) => all(view(), 'Pressable').find((p) => text(p).startsWith('Wyślij prośbę'));
async function rent(setup, opening) {
  quiet(); rentals = []; opening?.();
  const view = await open('(tabs)/wynajem');
  await press(view, 'Duża sauna sucha');
  all(view(), 'Pressable').find(isTime).props.onPress(); await idle();
  type(view, 'Telefon', '600100200'); type(view, 'Wiadomość (opcjonalnie)', 'Urodziny');
  alerts.length = 0; db.calls = []; setup?.();
  await send(view).props.onPress(); await idle();
  const got = said(); quiet();
  assert.equal(count('submit_private_sauna'), 1);
  return { got, view, cards: text(view()).split('Czeka na potwierdzenie').length - 1 };
}
const UNSURE_RENT = 'Nie wiemy, czy prośba do nas dotarła. Zanim wyślesz drugi raz, sprawdź w Koncie albo zadzwoń.';
await check('wynajem: listy próśb nie było przed wysłaniem, więc taka sama prośba może być wcześniejsza: „Nie wiemy”', async () => {
  const r = await rent(() => { quiet(); lost.add('submit_private_sauna'); }, () => { db.fail = new Set(['app_my_rentals']); });
  assert.deepEqual([r.got, valueOf(r.view, 'Telefon')], [[['Brak połączenia', UNSURE_RENT]], '600100200']);
});

// ---------- odwołanie w Koncie ----------
const FLOWS = [
  { name: 'odwołanie wizyty', fn: 'cancel_booking', button: 'Odwołaj', ok: ['Odwołano', 'Termin jest znowu wolny.'], fail: 'Nie udało się odwołać', unsure: 'Nie wiemy, czy odwołanie się zapisało. Sprawdź w Koncie, gdy wróci internet.', gone: 'Odwołaj' },
];
const CANCEL = FLOWS[0];
const { retry } = await import('../src/session.ts');
const labels = (view) => all(view(), 'Pressable').map((p) => p.props.accessibilityLabel ?? text(p));
/** Konto z jedną wizytą; dotyka przycisku i „tak”, a `setup` psuje sieć tuż przed wysłaniem. */
async function run(f, setup) {
  quiet(); visits = [{ ...VISIT }];
  await retry(); await idle();
  const view = await open('(tabs)/konto');
  await press(view, f.button);
  const yes = asked().buttons[1];
  alerts.length = 0; db.calls = []; setup();
  yes.onPress(); await idle();
  assert.equal(count(f.fn), 1, 'wysłane raz');
  const got = said(); quiet();
  return { got, view };
}
for (const f of FLOWS) {
  await check(`${f.name}: zapisane, odpowiedź zginęła: zwykły sukces, a przycisk znika`, async () => {
    const { got, view } = await run(f, () => lost.add(f.fn));
    assert.deepEqual(got, [f.ok]);
    assert.equal(labels(view).includes(f.gone), false);
  });
  await check(`${f.name}: sieć padła przed zapisem, lista z bazy to potwierdza: „${f.fail}”`, async () => {
    const { got, view } = await run(f, () => { db.fail = new Set([f.fn]); });
    assert.deepEqual([got.length, got[0][0], got[0][1].startsWith(NO_NETWORK), labels(view).includes(f.gone)], [1, f.fail, true, true]);
  });
  await check(`${f.name}: nie da się ustalić (także bez sieci od początku): „Nie wiemy”`, async () => {
    const { got, view } = await run(f, () => { lost.add(f.fn); db.fail = new Set(['app_my_bookings']); });
    assert.deepEqual([got, labels(view).includes('Spróbuj ponownie')], [[['Brak połączenia', f.unsure]], true]); // Konto wie, że lista jest nieaktualna
    assert.deepEqual((await run(f, () => { db.offline = true; })).got, [['Brak połączenia', f.unsure]]);
  });
  await check(`${f.name}: odmowa bazy: jej powód i świeża lista wizyt`, async () => {
    const { got } = await run(f, () => { refuse[f.fn] = 'Tak się nie da.'; });
    assert.deepEqual([got.length, got[0][0], got[0][1].startsWith('Tak się nie da.'), count('app_my_bookings') > 0], [1, f.fail, true, true]);
  });
  await check(`${f.name}: drugie dotknięcie niczego nie wysyła, a „Nie” i koniec zapisu włączają przyciski`, async () => {
    quiet(); visits = [{ ...VISIT }];
    await retry(); await idle();
    const view = await open('(tabs)/konto'), mine = () => all(view(), 'Pressable').filter((p) => FLOWS.some((x) => x.button === text(p)));
    const tap = button(view(), f.button).props.onPress; tap(); tap(); // oba, zanim ekran zdążył się narysować
    assert.deepEqual([alerts.length, mine().every((p) => p.props.disabled)], [1, true]);
    asked().buttons[0].onPress();
    assert.equal(mine().some((p) => p.props.disabled), false);
    await press(view, f.button); const yes = asked().buttons[1], go = hold(f.fn); yes.onPress(); await sleep(20);
    assert.deepEqual([mine().length > 0, mine().every((p) => p.props.disabled), text(view()).includes('Chwileczkę…')], [true, true, true]);
    go(); await idle();
    assert.deepEqual([count(f.fn), mine().some((p) => p.props.disabled), text(view()).includes('Chwileczkę…')], [1, false, false]);
  });
}
await check('odmowa odwołania, bo rezerwacji już nie ma: „jest już odwołana”', async () => {
  const { got, view } = await run(CANCEL, () => { refuse.cancel_booking = 'Nie ma takiej rezerwacji.'; visits = []; });
  assert.deepEqual([got, labels(view).includes('Odwołaj')], [[['Ta rezerwacja jest już odwołana', undefined]], false]);
});
await check('w trakcie odwołania zalogował się ktoś inny: jego pusta lista niczego nie dowodzi', async () => {
  quiet(); visits = [{ ...VISIT }]; await retry(); await idle();
  const view = await open('(tabs)/konto'); await press(view, 'Odwołaj');
  const yes = asked().buttons[1], go = hold('cancel_booking'); alerts.length = 0; lost.add('cancel_booking'); yes.onPress(); await sleep(20);
  who = 'u2'; signIn('u2'); auth.listener('SIGNED_IN'); await sleep(60);
  go(); await idle(); const got = said(); quiet();
  who = 'u1'; signIn('u1'); auth.listener('SIGNED_IN'); await idle();
  assert.deepEqual(got, [['Brak połączenia', CANCEL.unsure]]);
});

// ---------- sauna na wyłączność ----------
visits = []; await retry(); await idle();
await check('wynajem: prośba zapisana, odpowiedź zginęła: „Prośba wysłana”, karta na liście i pusty formularz', async () => {
  const plain = await rent(), again = await rent(() => lost.add('submit_private_sauna'));
  assert.equal(plain.got[0][0], 'Prośba wysłana 🔥');
  assert.deepEqual([again.got, again.cards, valueOf(again.view, 'Wiadomość (opcjonalnie)'), rentals.length], [plain.got, 1, '', 1]);
});
await check('wynajem: sieć padła przed zapisem: „Nie udało się wysłać”, formularz zostaje', async () => {
  const r = await rent(() => { db.fail = new Set(['submit_private_sauna']); });
  assert.deepEqual([r.got, r.cards, valueOf(r.view, 'Wiadomość (opcjonalnie)')], [[['Nie udało się wysłać', NO_NETWORK]], 0, 'Urodziny']);
});
await check('wynajem: lista próśb nie wczytana: „Nie wiemy”, formularz zostaje', async () => {
  const r = await rent(() => { lost.add('submit_private_sauna'); db.fail = new Set(['app_my_rentals']); });
  assert.deepEqual([r.got, valueOf(r.view, 'Telefon')], [[['Brak połączenia', UNSURE_RENT]], '600100200']);
});
await check('wynajem: wcześniejsza prośba na ten sam termin nie udaje nowej', async () => {
  await rent();
  const first = [...rentals], view = await open('(tabs)/wynajem');
  await press(view, 'Duża sauna sucha');
  all(view(), 'Pressable').find(isTime).props.onPress(); await idle();
  type(view, 'Telefon', '600100200'); alerts.length = 0; db.fail = new Set(['submit_private_sauna']);
  await send(view).props.onPress(); await idle(); quiet();
  assert.deepEqual([said(), rentals], [[['Nie udało się wysłać', NO_NETWORK]], first]);
});
await check('wynajem: prośba z drugiego telefonu na ten sam termin, ale o co innego, nie udaje tej', async () => {
  const real = db.answers.submit_private_sauna;
  for (const other of [{ packages: [{ key: 'jacuzzi', name: 'Jacuzzi', price: 200, hours: 3 }] }, { whisks: 4 }, { people: 9 }]) {
    db.answers.submit_private_sauna = (a) => { real(a); Object.assign(rentals.at(-1), other); };
    try { assert.deepEqual((await rent(() => lost.add('submit_private_sauna'))).got, [['Nie udało się wysłać', NO_NETWORK]]); } finally { db.answers.submit_private_sauna = real; }
  }
});
await check('wynajem: odmowa bazy bez zmian', async () => {
  assert.deepEqual((await rent(() => { refuse.submit_private_sauna = 'Ten termin jest już zajęty.'; })).got, [['Nie udało się wysłać', 'Ten termin jest już zajęty.']]);
});
await check('wycofanie prośby w Koncie i w Wynajmie: sukces po zgubionej odpowiedzi, „Nie wiemy” bez listy', async () => {
  const withdraw = async (screen, setup) => {
    await rent(); const view = await open(screen); await press(view, 'Wycofaj prośbę');
    const yes = asked().buttons[1]; alerts.length = 0; setup(); yes.onPress(); await idle(); const got = said(); quiet();
    return [got, labels(view).includes('Wycofaj prośbę')];
  };
  const lose = () => lost.add('cancel_my_rental_request'), blind = () => { lose(); db.fail = new Set(['app_my_rentals']); };
  const unsure = ['Brak połączenia', 'Nie wiemy, czy prośba jest wycofana. Sprawdź w Koncie, gdy wróci internet.'];
  assert.deepEqual(await withdraw('(tabs)/konto', lose), [[['Prośba wycofana', undefined]], false]);
  assert.deepEqual(await withdraw('(tabs)/konto', blind), [[unsure], true]);
  assert.deepEqual((await withdraw('(tabs)/konto', () => { lose(); rentals = []; }))[0], [unsure]); // wycofana zostaje na liście, więc pusta lista to nie dowód
  assert.deepEqual(await withdraw('(tabs)/wynajem', lose), [[], false]);
  assert.deepEqual(await withdraw('(tabs)/wynajem', blind), [[unsure], true]);
});

// ---------- zapytanie o cały obiekt: klient nie ma listy, więc po zerwanej sieci nie da się sprawdzić ----------
await check('zapytanie o cały obiekt: „Nie wiemy” i wypełniony formularz; odmowa i sukces bez zmian', async () => {
  const ask = async (setup) => {
    quiet(); const view = await open('zapytanie');
    type(view, 'Telefon', '600100200'); alerts.length = 0; globalThis.__ROUTES__.length = 0; setup();
    await press(view, 'Wyślij zapytanie'); const got = said(); quiet();
    return [got.map((x) => x[0]), got[0][1], valueOf(view, 'Telefon'), [...globalThis.__ROUTES__]];
  };
  const unsure = 'Nie wiemy, czy zapytanie do nas dotarło. Zadzwoń albo wyślij je jeszcze raz, gdy wróci internet.';
  assert.deepEqual(await ask(() => lost.add('submit_venue_inquiry')), [['Brak połączenia'], unsure, '600100200', []]);
  assert.deepEqual(await ask(() => { refuse.submit_venue_inquiry = 'Podaj telefon albo e-mail.'; }), [['Nie udało się wysłać'], 'Podaj telefon albo e-mail.', '600100200', []]);
  assert.deepEqual((await ask(() => {}))[0], ['Dziękujemy!']);
});

// ---------- inna osoba na tym samym telefonie ----------
await check('wynajem: po zmianie konta formularz jest pusty, a prośba idzie z danymi nowej osoby', async () => {
  quiet(); rentals = [];
  const view = await open('(tabs)/wynajem');
  await press(view, 'Duża sauna sucha');
  type(view, 'Imię i nazwisko', 'Ala Nowak-Kos'); type(view, 'Telefon', '600100200'); type(view, 'Wiadomość (opcjonalnie)', 'Urodziny Ali');
  auth.session = null; auth.listener('SIGNED_OUT'); await idle(); view();
  assert.deepEqual(['Imię i nazwisko', 'Telefon', 'Wiadomość (opcjonalnie)'].map((l) => valueOf(view, l)), ['', '', '']);
  who = 'u2'; signIn('u2'); auth.listener('SIGNED_IN'); await idle(); view();
  assert.deepEqual(['Imię i nazwisko', 'Telefon', 'Wiadomość (opcjonalnie)'].map((l) => valueOf(view, l)), ['Basia Lis', '', '']);
  await press(view, 'Duża sauna sucha');
  all(view(), 'Pressable').find(isTime).props.onPress(); await idle();
  type(view, 'Telefon', '700200300'); db.calls = [];
  await send(view).props.onPress(); await idle();
  const { name, phone, email } = sent('submit_private_sauna').p;
  assert.deepEqual([name, phone, email], ['Basia Lis', '700200300', 'u2@example.com']);
});
await check('wynajem: gość wypełnia formularz, loguje się i nic nie znika', async () => {
  auth.session = null; auth.listener('SIGNED_OUT'); await idle();
  const view = await open('(tabs)/wynajem');
  await press(view, 'Duża sauna sucha'); all(view(), 'Pressable').find(isTime).props.onPress(); await idle();
  type(view, 'Telefon', '600700800'); type(view, 'Wiadomość (opcjonalnie)', 'Wieczór panieński');
  signIn('u2'); auth.listener('SIGNED_IN'); await idle(); view(); await idle();
  assert.deepEqual(['Imię i nazwisko', 'Telefon', 'Wiadomość (opcjonalnie)'].map((l) => valueOf(view, l)), ['Basia Lis', '600700800', 'Wieczór panieński']);
  assert.equal(text(send(view)), 'Wyślij prośbę o termin · 240 zł');
});
await check('wynajem bez konta: prośba idzie, a aplikacja nie pyta o listę, której gość nie ma', async () => {
  const { getSessionState } = await import('../src/session.ts');
  auth.session = null; auth.listener('SIGNED_OUT'); await idle();
  const ask = async (setup) => {
    quiet(); rentals = [];
    const view = await open('(tabs)/wynajem');
    await press(view, 'Duża sauna sucha'); all(view(), 'Pressable').find(isTime).props.onPress(); await idle();
    type(view, 'Imię i nazwisko', 'Jan Gość'); type(view, 'Telefon', '600700800');
    alerts.length = 0; db.calls = []; setup?.();
    await send(view).props.onPress(); await idle(); const got = said(); quiet();
    return [got[0][0], got[0][1], count('app_my_rentals'), getSessionState().error];
  };
  const plain = await ask();
  assert.deepEqual([plain[0], plain[2], plain[3]], ['Prośba wysłana 🔥', 0, null]);
  assert.deepEqual(await ask(() => lost.add('submit_private_sauna')), ['Brak połączenia', UNSURE_RENT, 0, null]);
});
done();
