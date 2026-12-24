// Ekrany, które pokazywały nie swoje dane: forum po zmianie konta, wolne i limity innej osoby, miejsca wybrane przy innym wydarzeniu,
// ostatnia sztuka promocji w trakcie zapisu. Do tego zdanie o dukatach zgodne z regulaminem.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/client-state.test.mjs
import assert from 'node:assert/strict';
import React from 'react';
import { alerts, all, asked, auth, button, check, chosen, close, count, db, done, hold, idle, open, press, sent, show, signIn, signInOwner, sleep, text, type, valueOf } from './panel.mjs';

const day = (days, h) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(h, 0, 0, 0); return d.toISOString(); };
const user = (id, fullName, role = 'client') => ({ id, email: `${id}@example.com`, fullName, role, therapistId: null, methods: ['google'] });
const therapist = (id, name) => ({ id, name, bio: '', external: false, active: true, allServices: true, serviceIds: [], color: '#111111', selfManage: true });
const night = (id, more) => ({ id, typeId: 't1', type: 'Noc saunowa', title: `Noc ${id}`, description: '', start: day(3, 18), end: day(3, 23), capacity: 20, price: 80, taken: 0, left: 20, mine: 0, waiting: 0, status: 'open', photos: [], meWaiting: false, ...more });
const FULL = { taken: 20, left: 0, status: 'full' };
const rules = { breakMin: 0, stepMin: 30, leadMin: 120, cancelHours: 3, cancelEnforce: true, eventMaxSeats: 4 };
const forum = (owner, nick) => ({ enabled: true, rules: 'Zasady', owner, reports: 2, sections: [{ key: 'sauna', name: 'Sauna', topics: 1 }], me: { loggedIn: !!nick, nick, banned: false, muted: [], acceptedRules: true } });
const program = { enabled: true, earnPerZloty: 1, valuePer100: 10, minRedeem: 100, maxRedeemPercent: 50, stampsEnabled: false, stampKinds: [] };
let me = user('u1', 'Ala Nowak'), events = [night('e0'), night('e1', FULL), night('e2', FULL)], promos = [];
const FORUM = { u1: forum(true, 'Ala N.'), u2: forum(false, 'Basia L.') };
await signInOwner({
  app_me: () => me, app_my_rentals: [], app_events: () => ({ types: [{ id: 't1', name: 'Noc saunowa' }], events }), join_waitlist: null, book_session: 'b9',
  app_catalog: { categories: [], services: [], rooms: [], therapists: [therapist('darek', 'Darek'), therapist('ania', 'Ania')] },
  app_availability: { busy: [], shifts: [], rules },
  app_my_wallet: { loggedIn: true, balance: 300, value: 30, rules: program, card: { count: 0, size: 8 }, campaigns: [], history: [], therapists: [] },
  app_config: { bookingForm: { massageHealthOn: false, eventHealthOn: false, questions: [] } }, app_promotions: () => promos,
  app_forum: () => FORUM[auth.session?.user.id] ?? forum(false, null), app_forum_topics: [],
  app_forum_topic: () => ({ id: 'q1', title: 'Pierwszy raz', body: 'Jak długo?', author: 'Jan', authorId: 'j1', badge: null, mine: auth.session?.user.id === 'u1', section: 'sauna', createdAt: day(-1, 10), hidden: false, canReply: true, posts: [] }),
});
const { syncConfig } = await import('../src/app-config.ts'); await syncConfig();
const { retry } = await import('../src/session.ts');
const signOut = async () => { auth.session = null; auth.listener('SIGNED_OUT'); await idle(); };
const signAs = async (who) => { me = who; signIn(who.id); auth.listener('SIGNED_IN'); await idle(); };
const has = (view, ...what) => { const t = text(view()); return what.map((w) => t.includes(w)); };

// ---------- forum ----------
const OWNER_TOOLS = ['Ukryj', 'Przypnij', 'Zablokuj autora (7 dni)', 'Pisz jako „Sauna Zapiecek”'];
await check('forum: wpisu usuniętego przez autora nie da się przywrócić, ukryty przez Zapiecek tak (0095)', async () => {
  const usual = db.answers.app_forum_topic;
  const shown = async (hiddenReason) => { db.answers.app_forum_topic = () => ({ ...usual(), hidden: true, hiddenReason }); return has(await open('lawka-temat', { id: 'q1' }), 'Przywróć', 'Przypnij'); };
  try { assert.deepEqual([await shown('Usunięte przez autora'), await shown('Obraża kogoś')], [[false, true], [true, true]]); } finally { db.answers.app_forum_topic = usual; }
});
await check('forum: wpis Zapiecka właściciel ukrywa od razu, bez powodu i bez „Zablokuj autora” (sam jest autorem)', async () => {
  const usual = db.answers.app_forum_topic, decision = () => globalThis.__ROUTES__.at(-1)?.pathname;
  const report = (id, author) => ({ kind: 'topic', id, topicId: id, text: id, author, hidden: false, count: 1, reasons: ['Inne'], lastAt: day(0, 8) });
  Object.assign(db.answers, { admin_forum_moderate: null, admin_forum_bans: [], admin_forum_settings: { enabled: true, rules: '', sections: [], bannedWords: [] },
    app_forum_topic: () => ({ ...usual(), author: 'Sauna Zapiecek', authorId: null, badge: 'zapiecek', mine: false }) });
  const HIDE = { p_kind: 'topic', p_id: 'q1', p_action: 'hide' };
  await signAs(user('u1', 'Paweł', 'admin'));
  try {
    const topic = await open('lawka-temat', { id: 'q1' });
    assert.deepEqual(has(topic, 'Zgłoś'), [false], 'właściciel nie zgłasza sam siebie');
    await press(topic, 'Ukryj');
    assert.deepEqual([sent('admin_forum_moderate'), decision()], [HIDE, undefined], 'temat');
    db.answers.admin_forum_reports = [report('q1', 'Sauna Zapiecek')];
    const own = await open('admin/lawka');
    assert.equal(!!button(own(), 'Zablokuj autora'), false);
    await press(own, 'Ukryj');
    assert.deepEqual([sent('admin_forum_moderate'), decision()], [HIDE, undefined], 'Panel');
    db.answers.admin_forum_reports = [report('q2', 'Jan K.')];
    const guest = await open('admin/lawka');
    assert.equal(!!button(guest(), 'Zablokuj autora'), true);
    await press(guest, 'Ukryj');
    assert.deepEqual([sent('admin_forum_moderate'), decision()], [undefined, '/admin/lawka-decyzja'], 'wpis gościa: najpierw powód');
  } finally { db.answers.app_forum_topic = usual; close(); await signAs(user('u1', 'Ala Nowak')); }
});
await check('forum: temat po zmianie konta nie pokazuje przycisków, podpisu ani szkicu poprzedniej osoby', async () => {
  const view = await open('lawka-temat', { id: 'q1' });
  assert.deepEqual([...has(view, 'Ukryj', 'Przypnij', 'Usuń mój wpis', 'Podpis: Sauna Zapiecek')], [true, true, true, true]);
  type(view, 'Twoja odpowiedź', 'szkic Ali');
  await signOut(); view(); await idle();
  assert.deepEqual([...has(view, ...OWNER_TOOLS, 'Usuń mój wpis'), valueOf(view, 'Twoja odpowiedź')], [false, false, false, false, false, '']);
  await signAs(user('u2', 'Basia Lis')); view(); await idle();
  assert.deepEqual([...has(view, ...OWNER_TOOLS, 'Zgłoś', 'Podpis: Basia L.')], [false, false, false, false, true, true]);
});
await check('forum: gość pisze odpowiedź, loguje się i szkic zostaje, już z jego podpisem', async () => {
  close(); await signOut();
  const view = await open('lawka-temat', { id: 'q1' });
  type(view, 'Twoja odpowiedź', 'szkic gościa');
  await signAs(user('u2', 'Basia Lis')); view(); await idle();
  assert.deepEqual([valueOf(view, 'Twoja odpowiedź'), ...has(view, 'Podpis: Basia L.')], ['szkic gościa', true]);
});
await check('forum: gdy konta nie da się wczytać, otwarte forum wczytuje się i nie znika przy ponownej próbie', async () => {
  close(); await signOut();
  const view = await open('lawka');
  signIn('u2'); db.fail = new Set(['app_me']); auth.listener('SIGNED_IN'); await idle(); view(); await idle();
  const first = has(view, 'Wczytuję…', 'Sauna · 1');
  await retry(); await idle(); view(); await idle();
  const again = has(view, 'Wczytuję…', 'Sauna · 1');
  db.fail = new Set(); await retry(); await idle();
  assert.deepEqual([first, again], [[false, true], [false, true]]);
});
await check('forum: temat z powiadomienia, otwarty już przez drugą osobę, też jest bez cudzych uprawnień', async () => {
  close(); await signAs(user('u1', 'Ala Nowak'));
  assert.deepEqual(has(await open('lawka'), 'Moderacja forum'), [true]);
  close(); await signOut(); await signAs(user('u2', 'Basia Lis'));
  assert.deepEqual(has(await open('lawka-temat', { id: 'q1' }), ...OWNER_TOOLS, 'Podpis: Basia L.'), [false, false, false, false, true]);
});
await check('forum: „Zgłoś” jest też pod tematem i odpowiedzią Zapiecka, blokady osoby tam nie ma (Google Play)', async () => {
  const usual = db.answers.app_forum_topic;
  const staff = { author: 'Sauna Zapiecek', authorId: null, badge: 'zapiecek', mine: false, createdAt: day(-1, 10), hidden: false };
  Object.assign(db.answers, { forum_report: 'reported', app_forum_topic: () => ({ ...usual(), ...staff, body: 'Witamy', posts: [{ ...staff, id: 'p1', body: 'Zapraszamy' }] }) });
  try {
    const view = await open('lawka-temat', { id: 'q1' });
    const reports = all(view(), 'Pressable').filter((p) => p.props.accessibilityLabel === 'Zgłoś wpis: Sauna Zapiecek');
    assert.deepEqual([reports.length, ...has(view, 'Zablokuj u mnie tę osobę', 'Usuń mój wpis')], [2, false, false]);
    reports[1].props.onPress(); await idle(); view();
    await press(view, 'Inne');
    assert.deepEqual([sent('forum_report'), alerts.at(-1).message], [{ p_kind: 'post', p_id: 'p1', p_reason: 'Inne' }, 'Zapiecek sprawdzi ten wpis.']);
  } finally { db.answers.app_forum_topic = usual; }
});
await check('forum: przy kratce „Znam i akceptuję” i pod „Zasady forum” jest link do pełnych zasad na stronie', async () => {
  const { loadForum } = await import('../src/forum.ts'), RULES = 'https://sauna-zapiecek.expo.app/zasady-forum/';
  const opened = async (view) => { await press(view, 'Pełne zasady forum'); return globalThis.__ROUTES__.at(-1); };
  FORUM.u2 = { ...forum(false, 'Basia L.'), me: { ...forum(false, 'Basia L.').me, acceptedRules: false } }; await loadForum();
  try {
    const gate = await open('lawka-temat', { id: 'q1' });
    assert.deepEqual([...has(gate, 'Znam i akceptuję zasady forum'), await opened(gate)], [true, RULES]);
    const list = await open('lawka'); await press(list, 'Zasady forum ▾');
    assert.equal(await opened(list), RULES);
  } finally { FORUM.u2 = forum(false, 'Basia L.'); await loadForum(); }
});
await check('forum: spóźniona odpowiedź dla poprzedniej osoby nie przywraca jej uprawnień', async () => {
  close(); await signAs(user('u1', 'Ala Nowak'));
  const { getForumState, loadForum } = await import('../src/forum.ts');
  const go = hold('app_forum'), late = loadForum(); await sleep(10);
  auth.session = null; auth.listener('SIGNED_OUT'); await sleep(40);
  go(); await late; await idle();
  const left = getForumState().home;
  await signAs(user('u1', 'Ala Nowak'));
  assert.equal(left, null);
});

// ---------- lista oczekujących ----------
const plus = (view, n) => all(view(), 'Pressable').filter((p) => text(p) === '+')[n];
const waitFor = async (view, n) => { all(view(), 'Pressable').filter((p) => text(p) === 'Lista oczekujących')[n].props.onPress(); await idle(); view(); };
const seen = (view) => all(view(), 'Text').map((t) => t.props.accessibilityLabel).filter((l) => /^Na ile miejsc|^Liczba biletów/.test(l ?? ''));
await check('lista oczekujących: bilety wybrane przy innym wydarzeniu i „Anuluj” nie zmieniają zapisu na 1 miejsce', async () => {
  const view = await open('(tabs)/wydarzenia');
  await press(view, 'Zarezerwuj bilet');
  for (let k = 0; k < 2; k += 1) { plus(view, 0).props.onPress(); await idle(); }
  assert.equal(seen(view)[0], 'Liczba biletów: 3');
  await waitFor(view, 0); // jeszcze przed „Anuluj”
  assert.deepEqual(sent('join_waitlist'), { p_session: 'e1', p_seats: 1 });
  await press(view, 'Anuluj'); await waitFor(view, 1);
  assert.deepEqual(sent('join_waitlist'), { p_session: 'e2', p_seats: 1 });
  assert.equal(alerts.at(-1).message, 'Gdy zwolni się miejsce, damy znać.');
  await press(view, 'Zarezerwuj bilet');
  assert.equal(seen(view)[0], 'Liczba biletów: 1');
});
await check('lista oczekujących: klient widzi i wybiera liczbę miejsc, osobno przy każdym wydarzeniu, najwyżej tyle, ile w jednej rezerwacji', async () => {
  const view = await open('(tabs)/wydarzenia');
  assert.deepEqual(seen(view), ['Na ile miejsc czekasz: 1', 'Na ile miejsc czekasz: 1']);
  for (let k = 0; k < 6; k += 1) { plus(view, 0).props.onPress(); await idle(); }
  assert.deepEqual(seen(view), ['Na ile miejsc czekasz: 4', 'Na ile miejsc czekasz: 1']);
  await waitFor(view, 0);
  assert.deepEqual([sent('join_waitlist'), alerts.at(-1).message], [{ p_session: 'e1', p_seats: 4 }, 'Damy znać, gdy zwolni się tyle miejsc naraz: 4.']);
  events = events.map((e) => (e.id === 'e1' ? { ...e, meWaiting: true } : e)); await retry(); await idle();
  assert.deepEqual([seen(view), !!button(view(), 'Wypisz mnie z listy oczekujących')], [['Na ile miejsc czekasz: 1'], true]);
});
await check('lista oczekujących: nie więcej miejsc, niż wydarzenie w ogóle ma', async () => {
  const before = events; events = [night('mały', { ...FULL, capacity: 2, taken: 2 })]; await retry(); await idle();
  const view = await open('(tabs)/wydarzenia');
  for (let k = 0; k < 5; k += 1) { plus(view, 0).props.onPress(); await idle(); }
  const got = seen(view); events = before; await retry(); await idle();
  assert.deepEqual(got, ['Na ile miejsc czekasz: 2']);
});
await check('po rezerwacji licznik biletów wraca do 1', async () => {
  const view = await open('(tabs)/wydarzenia');
  await press(view, 'Zarezerwuj bilet'); plus(view, 0).props.onPress(); await idle();
  await press(view, 'Rezerwuję z obowiązkiem zapłaty · 160 zł');
  assert.equal(sent('book_session').p_seats, 2);
  await press(view, 'Zarezerwuj bilet');
  assert.equal(seen(view)[0], 'Liczba biletów: 1');
});

// ---------- ostatnia sztuka promocji ----------
const LAST = { id: 'noc', title: 'Ostatnia sztuka', body: '', photos: [], price: 199, used: 4, left: 1, visible: true, state: 'live', eveningMode: 'none', eveningSeats: 1, eventMode: 'any' };
async function promo() {
  promos = [LAST]; await retry(); await idle();
  const view = await open('promocja', { id: 'noc' });
  const start = (label) => all(view(), 'Pressable').find((p) => text(p).startsWith(label) || p.props.accessibilityLabel?.startsWith(label));
  start('Noc e0').props.onPress(); await idle();
  return { view, book: () => start('Rezerwuję').props.onPress() };
}
await check('ostatnia sztuka promocji: w trakcie zapisu ekran pokazuje dalej tę promocję, potem „Zarezerwowano”', async () => {
  const { view, book } = await promo();
  db.answers.book_promotion = () => { promos = []; return { bookingId: 'b1', eveningBookingId: null, price: 199 }; };
  const go = hold('app_promotions'); book(); await sleep(60);
  const during = [...has(view, 'nie jest już dostępna', 'Ostatnia sztuka'), alerts.length];
  go(); await idle();
  assert.deepEqual(during, [false, true, 0]);
  assert.deepEqual([has(view, 'nie jest już dostępna'), alerts.map((a) => a.title), globalThis.__ROUTES__], [[false], ['Zarezerwowano'], [{ replace: '/' }]]);
});
await check('ktoś był szybszy: po odmowie bazy ekran mówi, że promocji już nie ma', async () => {
  const { view, book } = await promo();
  const real = globalThis.__FAKE__.rpc;
  globalThis.__FAKE__.rpc = async (fn, args) => { if (fn !== 'book_promotion') return real(fn, args); promos = []; return { data: null, error: { message: 'Ta promocja jest już wyprzedana.', code: 'P0001' } }; };
  try { book(); await idle(); } finally { globalThis.__FAKE__.rpc = real; }
  assert.deepEqual([alerts.map((a) => [a.title, a.message]), has(view, 'nie jest już dostępna')], [[['Nie udało się zarezerwować', 'Ta promocja jest już wyprzedana.']], [true]]);
});

// ---------- dukaty: 0088 i regulamin oddają je także po późnym odwołaniu; przepadają przy nieobecności ----------
const LATE = 'Odwołasz wizytę najpóźniej 3 godziny przed: dukaty wrócą. Później zadzwoń, dukaty też wrócą. Przepadają, gdy nie przyjdziesz i nie odwołasz wizyty.';
await check('dukaty: pytanie przed zapłatą i Portfel mówią to, co regulamin', async () => {
  const visit = { id: 'b1', kind: 'sauna', status: 'confirmed', service: 'Wieczór', seats: 1, price: 150, due: 150, start: day(2, 17), end: day(2, 22) };
  db.answers.app_my_bookings = [visit]; await retry(); await idle();
  const view = await open('(tabs)/konto'); await press(view, '💰 Zapłać dukatami (masz 300 dukatów)');
  assert.ok(asked().message.endsWith(LATE), asked().message);
  assert.ok(text((await open('portfel'))()).includes(`${LATE} Dukatów nie wymieniamy na gotówkę.`));
  db.answers.app_availability = { busy: [], shifts: [], rules: { ...rules, cancelEnforce: false } }; await retry(); await idle();
  assert.ok(text((await open('portfel'))()).includes('Odwołasz wizytę przed jej rozpoczęciem: dukaty wrócą. Przepadają, gdy nie przyjdziesz i nie odwołasz wizyty.'));
  Object.assign(db.answers, { app_my_bookings: [], app_availability: { busy: [], shifts: [], rules } });
});

// ---------- wolne i limity ----------
await check('wolne i limity: spóźniona odpowiedź o Darku nie wpisuje jego urlopu i limitów Ani', async () => {
  close(); await signAs(user('u1', 'Paweł', 'admin'));
  const OFF = { ania: { rules: { leadMin: null, maxPerDay: null }, timeOffs: [] }, darek: { rules: { leadMin: 1440, maxPerDay: 2 }, timeOffs: [{ id: 'o1', start: day(5, 0), end: day(6, 0), reason: 'urlop Darka', source: 'own' }] } };
  Object.assign(db.answers, { therapist_time_offs: ({ p }) => OFF[p.id], therapist_save_rules: null });
  const once = globalThis.__FOCUS__; let who = 'darek';
  globalThis.__FOCUS__ = (f) => React.useEffect(f, [who]); // jak w telefonie: zmiana osoby ponawia odczyt
  globalThis.__PARAMS__ = {}; close();
  const Wolne = (await import('../app/wolne.tsx')).default, view = () => { show(Wolne); return show(Wolne); };
  try {
    const late = hold('therapist_time_offs'); view(); await sleep(30); delete db.hold.therapist_time_offs;
    button(view(), 'Ania').props.onPress(); who = 'ania'; view(); await sleep(60);
    late(); await idle();
    assert.deepEqual([chosen(view()), ...has(view, 'Ania: wolne', 'urlop Darka')], [['Ania'], true, false]);
    type(view, 'Najwyżej wizyt dziennie', '4'); db.calls = [];
    await press(view, 'Zapisz zasady');
    assert.deepEqual(sent('therapist_save_rules').p, { id: 'ania', leadMin: null, maxPerDay: 4 });
    // niezapisany limit i daty wolnego nie przechodzą na następną osobę
    type(view, 'Najwyżej wizyt dziennie', '7');
    const dates = ['Od (dzień)', 'Do (dzień)', 'Powód (opcjonalnie)'];
    dates.forEach((label) => type(view, label, '1'));
    button(view(), 'Darek').props.onPress(); who = 'darek'; view(); await idle();
    assert.deepEqual([valueOf(view, 'Najwyżej wizyt dziennie'), ...dates.map((label) => valueOf(view, label))], ['2', '', '', '']);
  } finally { globalThis.__FOCUS__ = once; }
  assert.equal(count('therapist_time_offs') > 0, true);
});
for (const [name, fn, file, who] of [['mój utarg', 'therapist_revenue', '../app/utarg.tsx', { ...user('t1', 'Darek', 'therapist'), therapistId: 'darek' }],
  ['utarg właściciela', 'admin_revenue', '../app/admin/lojalnosc.tsx', user('u1', 'Paweł', 'admin')]]) await check(`${name}: kwota za dziś, która przyszła za późno, nie staje pod „Ten miesiąc”`, async () => {
  close(); await signAs(who);
  let slow = true;
  db.answers[fn] = () => ({ total: slow ? 170 : 4200, count: slow ? 1 : 25, byMethod: {} });
  const Utarg = (await import(file)).default, view = () => { show(Utarg); return show(Utarg); };
  const late = hold(fn); view(); await sleep(30); delete db.hold[fn]; slow = false;
  button(view(), 'Ten miesiąc').props.onPress(); view(); await sleep(60);
  late(); await idle();
  assert.deepEqual([chosen(view())[0], ...has(view, '4200 zł', '170 zł')], ['Ten miesiąc', true, false]);
  // zmiana okresu bez sieci: błąd, a nie kwota za poprzedni okres pod nowym napisem
  db.fail = new Set([fn]);
  button(view(), '7 dni').props.onPress(); view(); await idle(); db.fail = new Set();
  assert.deepEqual([chosen(view())[0], ...has(view, 'Brak połączenia', '4200 zł')], ['7 dni', true, false]);
});
done();
