// Baza zapisała, a odpowiedź zginęła w sieci: prośba o wynajem, zapłata bonem i dukatami, oddanie zapłaty, odwołanie wizyty.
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
const EVENING = { id: 'b2', kind: 'sauna', status: 'confirmed', service: 'Wieczór', seats: 1, price: 0, start: day(2, 17), end: day(2, 22), package: true, packageMassageStart: VISIT.start };
const program = { enabled: true, earnPerZloty: 1, valuePer100: 10, minRedeem: 100, maxRedeemPercent: 50, stampsEnabled: false, stampKinds: [] };
let visits = [], balance = 170, points = 300, rentals = [], who = 'u1';
const patch = (more) => { visits = visits.map((v) => (v.id === 'b1' ? { ...v, ...more } : v)); };
const person = () => ({ id: who, email: `${who}@example.com`, fullName: who === 'u1' ? 'Ala Nowak' : 'Basia Lis', role: 'client', therapistId: null, methods: ['google'] });
await signInOwner({
  app_me: person, app_my_bookings: () => visits,
  app_my_wallet: () => ({ loggedIn: true, balance: 0, value: 0, rules: program, card: { count: 0, size: 8 }, campaigns: [], history: [],
    therapists: [{ id: 'darek', name: 'Darek', balance: points, value: points / 10, rules: program, card: { count: 0, size: 8 } }] }),
  app_my_vouchers: () => [{ id: 'vo1', number: 1003, kind: 'amount', title: 'Bon 170 zł', value: 170, balance, people: 1, state: balance ? 'active' : 'used', validUntil: day(90, 12).slice(0, 10), mine: 'received', redemptions: [] }],
  pay_booking_with_voucher: () => { patch({ voucher: { number: 1003, kind: 'amount', title: 'Bon 170 zł', amount: 120 }, due: 30 }); balance = 50; return { paid: 120, toPay: 30 }; },
  unpay_booking_voucher: () => { patch({ voucher: null, due: 150 }); balance = 170; return null; },
  pay_booking_with_dukaty: () => { patch({ dukaty: { points: 300, value: 30 }, due: 120 }); points = 0; return { points: 300, value: 30, toPay: 120, balance: 0 }; },
  unpay_booking_dukaty: () => { patch({ dukaty: null, due: 150 }); points = 300; return null; },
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

// ---------- zapłata, oddanie zapłaty i odwołanie w Koncie ----------
const PAID_V = { voucher: { number: 1003, kind: 'amount', title: 'Bon 170 zł', amount: 120 }, due: 30 }, PAID_D = { dukaty: { points: 300, value: 30 }, due: 120 };
const FLOWS = [
  { name: 'zapłata bonem', fn: 'pay_booking_with_voucher', button: '🎁 Zapłać bonem (170 zł)', ok: ['Opłacone bonem 🎁', 'Z bonu: 120 zł. Resztę (30 zł) zapłacisz na miejscu.'], fail: 'Nie udało się zapłacić bonem', unsure: 'Nie wiemy, czy bon został użyty. Rezerwacja jest zapisana, a zapłatę sprawdzisz w Koncie.', gone: '🎁 Zapłać bonem (170 zł)' },
  { name: 'zapłata dukatami', fn: 'pay_booking_with_dukaty', button: '💰 Zapłać dukatami (masz 300 dukatów)', ok: ['Opłacone dukatami 💰', '30 zł mniej do zapłaty — na miejscu 120 zł. Zostało Ci 0 dukatów.'], fail: 'Nie udało się zapłacić dukatami', unsure: 'Nie wiemy, czy dukaty zostały użyte. Rezerwacja jest zapisana, a zapłatę sprawdzisz w Koncie.', gone: '💰 Zapłać dukatami (masz 300 dukatów)' },
  { name: 'oddanie bonu', paid: PAID_V, fn: 'unpay_booking_voucher', button: 'Nie płać bonem — bon wraca', ok: ['Bon wrócił na konto', undefined], fail: 'Nie udało się', unsure: 'Nie wiemy, czy bon wrócił. Sprawdź w Koncie, gdy wróci internet.', gone: 'Nie płać bonem — bon wraca' },
  { name: 'oddanie dukatów', paid: PAID_D, fn: 'unpay_booking_dukaty', button: 'Nie płać dukatami — wracają do portfela', ok: ['Dukaty wróciły do portfela', undefined], fail: 'Nie udało się', unsure: 'Nie wiemy, czy dukaty wróciły. Sprawdź w Koncie, gdy wróci internet.', gone: 'Nie płać dukatami — wracają do portfela' },
  { name: 'odwołanie wizyty', fn: 'cancel_booking', button: 'Odwołaj', ok: ['Odwołano', 'Termin jest znowu wolny.'], fail: 'Nie udało się odwołać', unsure: 'Nie wiemy, czy odwołanie się zapisało. Sprawdź w Koncie, gdy wróci internet.', gone: 'Odwołaj' },
];
const { retry } = await import('../src/session.ts');
const labels = (view) => all(view(), 'Pressable').map((p) => p.props.accessibilityLabel ?? text(p));
/** Konto z jedną wizytą; dotyka przycisku i „tak”, a `setup` psuje sieć tuż przed wysłaniem. */
async function run(f, setup) {
  quiet(); visits = [{ ...VISIT, ...f.paid }]; balance = f.paid?.voucher ? 50 : 170; points = f.paid?.dukaty ? 0 : 300;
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
  await check(`${f.name}: nie da się ustalić (także bez sieci od początku): „Nie wiemy”, bez „zapłacisz na miejscu”`, async () => {
    const { got, view } = await run(f, () => { lost.add(f.fn); db.fail = new Set(['app_my_bookings']); });
    assert.deepEqual([got, labels(view).includes('Spróbuj ponownie')], [[['Brak połączenia', f.unsure]], true]); // Konto wie, że lista jest nieaktualna
    assert.deepEqual((await run(f, () => { db.offline = true; })).got, [['Brak połączenia', f.unsure]]);
  });
  await check(`${f.name}: odmowa bazy: jej powód i świeża lista wizyt`, async () => {
    const { got } = await run(f, () => { refuse[f.fn] = 'Tak się nie da.'; });
    assert.deepEqual([got.length, got[0][0], got[0][1].startsWith('Tak się nie da.'), count('app_my_bookings') > 0], [1, f.fail, true, true]);
  });
  await check(`${f.name}: drugie dotknięcie niczego nie wysyła, a „Nie” i koniec zapisu włączają przyciski`, async () => {
    quiet(); visits = [{ ...VISIT, ...f.paid }]; balance = f.paid?.voucher ? 50 : 170; points = f.paid?.dukaty ? 0 : 300;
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
await check('odmowa, bo wizytę opłacił już drugi telefon: ekran mówi, ile zostało, a przycisk znika', async () => {
  const PASS = { pass: { number: 5, title: 'Karnet', entries: 1 }, due: 0 };
  for (const [f, more, left] of [[FLOWS[0], PAID_V, 'Na miejscu zostaje 30 zł.'], [FLOWS[1], PAID_D, 'Na miejscu zostaje 120 zł.'], [FLOWS[0], PASS, 'Na miejscu nic nie płacisz.'], [FLOWS[1], PASS, 'Na miejscu nic nie płacisz.']]) {
    const { got, view } = await run(f, () => { refuse[f.fn] = 'Ta wizyta jest już opłacona.'; patch(more); });
    assert.deepEqual([got, labels(view).includes(f.gone)], [[['Zapłata jest już zapisana', left]], false]);
  }
});
await check('odmowa, a listy nie da się wczytać: sam powód, bez zgadywania o zapłacie', async () => {
  for (const f of FLOWS.slice(0, 2)) {
    assert.deepEqual((await run(f, () => { refuse[f.fn] = 'Tak się nie da.'; db.fail = new Set(['app_my_bookings']); })).got, [[f.fail, 'Tak się nie da.']]);
  }
});
await check('odmowa odwołania, bo rezerwacji już nie ma: „jest już odwołana”', async () => {
  const { got, view } = await run(FLOWS[4], () => { refuse.cancel_booking = 'Nie ma takiej rezerwacji.'; visits = []; });
  assert.deepEqual([got, labels(view).includes('Odwołaj')], [[['Ta rezerwacja jest już odwołana', undefined]], false]);
});
await check('w trakcie odwołania zalogował się ktoś inny: jego pusta lista niczego nie dowodzi', async () => {
  quiet(); visits = [{ ...VISIT }]; await retry(); await idle();
  const view = await open('(tabs)/konto'); await press(view, 'Odwołaj');
  const yes = asked().buttons[1], go = hold('cancel_booking'); alerts.length = 0; lost.add('cancel_booking'); yes.onPress(); await sleep(20);
  who = 'u2'; signIn('u2'); auth.listener('SIGNED_IN'); await sleep(60);
  go(); await idle(); const got = said(); quiet();
  who = 'u1'; signIn('u1'); auth.listener('SIGNED_IN'); await idle();
  assert.deepEqual(got, [['Brak połączenia', FLOWS[4].unsure]]);
});
await check('„zapłacisz na miejscu” zostaje tam, gdzie zapłaty na pewno nie ma', async () => {
  for (const f of FLOWS.slice(0, 2)) {
    assert.match((await run(f, () => { refuse[f.fn] = 'Tak się nie da.'; })).got[0][1], /zapłacisz na miejscu/);
    assert.match((await run(f, () => { db.fail = new Set([f.fn]); })).got[0][1], /zapłacisz na miejscu/);
  }
});
await check('bon na masaż z sauną: po zgubionej odpowiedzi też widać, że wieczór jest zapisany', async () => {
  const pay = db.answers.pay_booking_with_voucher;
  db.answers.pay_booking_with_voucher = () => { visits = [{ ...VISIT, package: true, packageMain: true, packageMassageStart: VISIT.start, voucher: { number: 1003, kind: 'service', title: 'Bon', amount: null }, due: 0 }, EVENING]; return { paid: null, toPay: 0, evening: 'b2' }; };
  try {
    const plain = await run(FLOWS[0], () => {}), again = await run(FLOWS[0], () => lost.add('pay_booking_with_voucher'));
    assert.deepEqual(plain.got, [['Opłacone bonem 🎁', 'Na miejscu nic nie płacisz. Wieczór w saunie tego dnia też jest zapisany.']]);
    assert.deepEqual(again.got, plain.got);
  } finally { db.answers.pay_booking_with_voucher = pay; }
});
await check('zapłata zaraz po rezerwacji (Masaż, Wydarzenia) mówi to samo co w Koncie', async () => {
  const { offerVoucherAfterBooking } = await import('../src/voucher-pay.ts');
  quiet(); visits = [{ ...VISIT }]; balance = 170; alerts.length = 0;
  assert.equal(await offerVoucherAfterBooking('b1', { serviceId: 'm1', variantId: 'v1', seats: 1, day: day(2, 12).slice(0, 10), therapistId: 'darek' }), true);
  const yes = asked().buttons[1]; alerts.length = 0; lost.add('pay_booking_with_voucher');
  yes.onPress(); await idle(); quiet();
  assert.deepEqual(said(), [FLOWS[0].ok]);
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
