// Ekrany klienta bez internetu (próba z 23.12.2026): start bez zasięgu nie może mówić „Nie ma takiego bonu” ani „Wkrótce nowe wydarzenia”.
// „Nie ma” wolno napisać dopiero po odpowiedzi bazy, a przy braku sieci ma być powód i działający przycisk „Spróbuj ponownie”.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/offline-screens.test.mjs
import assert from 'node:assert/strict';
import { button, check, close, count, db, done, hold, idle, NO_NETWORK, open, press, signIn, sleep, text } from './panel.mjs';

const day = (days, h) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(h, 0, 0, 0); return d.toISOString(); };
const has = (view, ...what) => { const t = text(view()); return what.map((w) => t.includes(w)); };
const FAILED = 'Nie udało się wczytać', AGAIN = 'Spróbuj ponownie';
const program = { enabled: true, earnPerZloty: 1, valuePer100: 10, minRedeem: 100, maxRedeemPercent: 50, stampsEnabled: true, cardSize: 7, stampKinds: ['masaz'], rewardTitle: 'Wizyta gratis', rewardValue: 100 };
const DATA = {
  app_me: { id: 'u1', email: 'u1@example.com', fullName: 'Ala Nowak', role: 'client', therapistId: null, methods: ['google'] }, app_my_bookings: [], app_my_rentals: [],
  app_catalog: { categories: [], services: [], rooms: [], therapists: [{ id: 'ania', name: 'Ania', bio: 'Masuje od lat', external: false, active: true, allServices: true, serviceIds: [], color: '#111111', selfManage: true }] },
  app_availability: { busy: [], shifts: [], rules: { breakMin: 0, stepMin: 30, leadMin: 120, cancelHours: 3, cancelEnforce: true, eventMaxSeats: 4 } },
  app_events: { types: [{ id: 't1', name: 'Noc saunowa' }], events: [{ id: 'e1', typeId: 't1', type: 'Noc saunowa', title: 'Noc Kupały', description: '', start: day(3, 18), end: day(3, 23), capacity: 20, price: 80, taken: 0, left: 20, mine: 0, waiting: 0, status: 'open', photos: [], meWaiting: false }] },
  app_promotions: [{ id: 'p1', title: 'Zimowy pakiet', description: 'Masaż taniej', price: 199, active: true, status: 'active', left: 5, withMassage: false, withEvening: false, photos: [] }],
  app_posts: [{ id: 'w1', kind: 'news', title: 'Nowy cennik', body: 'Od jutra', state: 'live' }], app_articles: [{ id: 'a1', title: 'Jak saunować', topic: 'Sauna', body: 'Powoli.', published: true }],
  app_voucher_shop: { offers: [{ id: 'o1', title: 'Bon 100 zł', kind: 'amount', price: 100, value: 100, validMonths: 6, visible: true }], settings: { customAmount: true, minAmount: 50, maxAmount: 2000, validMonths: 6 } },
  app_my_vouchers: [{ id: 'v1', number: 1001, kind: 'amount', title: 'Bon od Basi', value: 100, balance: 100, state: 'active', validUntil: '2099-01-01', redemptions: [], code: 'ZAP-1111-2222' }],
  app_pass_shop: { offers: [{ id: 'k1', title: 'Karnet na 5 nocy', serviceId: 't1', kind: 'event', entries: 5, price: 350, validMonths: 3, visible: true }], settings: {} },
  app_my_passes: [{ id: 'm1', number: 7, title: 'Karnet Ali', serviceId: 't1', kind: 'event', entries: 5, left: 3, state: 'active', validUntil: '2099-01-01', uses: [] }],
  app_my_wallet: { loggedIn: true, balance: 300, value: 30, rules: program, card: { count: 2, size: 7 }, campaigns: [], history: [], therapists: [] },
  app_my_inbox: { unread: 1, items: [{ id: 5, title: 'Do zobaczenia jutro', body: 'Noc Kupały o 18:00', route: '/', routeId: null, kind: 'info', createdAt: day(0, 1), read: false }] },
  app_forum: { enabled: true, rules: 'Zasady', owner: false, reports: null, sections: [{ key: 'sauna', name: 'Sauna', topics: 1 }, { key: 'inne', name: 'Inne sprawy', topics: 0 }], me: { loggedIn: true, nick: 'Ala N.', banned: false, muted: [], acceptedRules: true } },
  app_forum_topics: ({ p_section }) => (p_section === 'inne' ? [] : [{ id: 'q1', section: 'sauna', title: 'Pierwszy raz', excerpt: '', author: 'Jan', posts: 0, lastAt: day(-1, 10), createdAt: day(-1, 10) }]),
  app_forum_topic: { id: 'q1', title: 'Pierwszy raz', body: 'Jak długo?', author: 'Jan', authorId: 'j1', section: 'sauna', createdAt: day(-1, 10), canReply: true, posts: [] },
};
// ekran, parametry, co widać po wczytaniu, zdania nieprawdziwe bez odpowiedzi bazy
const SCREENS = [
  ['(tabs)/wydarzenia', {}, 'Noc Kupały', 'Wkrótce nowe wydarzenia'],
  ['(tabs)/wiedza', {}, 'Jak saunować', 'Wkrótce pierwsze artykuły'],
  ['promocja', { id: 'p1' }, 'Zimowy pakiet', 'nie jest już dostępna'],
  ['aktualnosc', { id: 'w1' }, 'Nowy cennik', 'już nie ma'],
  ['artykul', { id: 'a1' }, 'Powoli.', 'już nie ma'],
  ['masazysta', { id: 'ania' }, 'Masuje od lat', 'nie przyjmuje'],
  ['bony', {}, 'Bon od Basi', 'Bony pojawią się'],
  ['karnety', {}, 'Karnet Ali', 'Karnety pojawią się'],
  ['bon', { id: 'v1' }, 'ZAP-1111-2222', 'Nie ma takiego'],
  ['karnet', { id: 'm1' }, 'Karnet Ali', 'Nie ma takiego'],
  ['bon-zamow', { offer: 'o1' }, 'Bon 100 zł', 'nie ma już w ofercie'],
  ['bon-zamow', { offer: 'kwota' }, 'Bon na wybraną kwotę', 'Kwota od'],
  ['portfel', {}, 'Karta wizyt', 'Karta wizyt'],
  ['lawka', {}, 'Pierwszy raz', 'Jeszcze nic tu nie ma'],
  ['lawka-temat', { id: 'q1' }, 'Jak długo?', 'już nie ma'],
];

// ---------- start aplikacji bez zasięgu ----------
Object.assign(db.answers, DATA); signIn('u1'); db.offline = true;
const { bootstrap, retry } = await import('../src/session.ts'); await bootstrap(); await idle();
for (const [name, params, , lie] of SCREENS) await check(`start bez zasięgu, ${name} ${Object.values(params)}: powód i „Spróbuj ponownie”, bez zdania „${lie}”`, async () => {
  const view = await open(name, params);
  assert.deepEqual([has(view, FAILED, NO_NETWORK, lie, 'Wczytuję…'), !!button(view(), AGAIN)], [[true, true, false, false], true]);
});
for (const [name, lie] of [['wiadomosci', 'Na razie pusto'], ['powiadomienia', 'Wiadomości od Zapiecka']]) await check(`start bez zasięgu, ${name}: „Spróbuj ponownie” na miejscu, bez odsyłania do Konta`, async () => {
  const view = await open(name);
  assert.deepEqual([has(view, FAILED, NO_NETWORK, lie, 'Przejdź do konta'), !!button(view(), AGAIN)], [[true, true, false, false], true]);
});
await check('po powrocie zasięgu „Spróbuj ponownie” na jednym ekranie wczytuje dane na wszystkich', async () => {
  const view = await open('bon', { id: 'v1' });
  db.offline = false; await press(view, AGAIN);
  assert.deepEqual(has(view, 'ZAP-1111-2222', FAILED), [true, false]);
  const seen = [];
  for (const [name, params, good] of SCREENS) seen.push([name, ...has(await open(name, params), good, FAILED)]);
  assert.deepEqual(seen, SCREENS.map(([name]) => [name, true, false]));
});

// ---------- konto jest, a jednej odpowiedzi brakuje: session.ts jej nie zgłasza, więc ekran musi sam ----------
const { clearMyVouchers } = await import('../src/vouchers.ts'), { clearMyPasses } = await import('../src/passes.ts');
const { clearWallet } = await import('../src/loyalty.ts'), { clearForum } = await import('../src/forum.ts');
const { clearSauna } = await import('../src/sauna.ts'), { clearContent } = await import('../src/content.ts'), { clearCatalog } = await import('../src/catalog.ts');
for (const [name, params, good, lie, fn, clear] of [
  ['bon', { id: 'v1' }, 'ZAP-1111-2222', 'Nie ma takiego', 'app_my_vouchers', clearMyVouchers],
  ['bony', {}, 'Bon od Basi', 'Bony pojawią się', 'app_my_vouchers', clearMyVouchers],
  ['karnet', { id: 'm1' }, 'Karnet Ali', 'Nie ma takiego', 'app_my_passes', clearMyPasses],
  ['karnety', {}, 'Karnet Ali', 'Karnety pojawią się', 'app_my_passes', clearMyPasses],
  ['portfel', {}, 'Karta wizyt', 'Karta wizyt', 'app_my_wallet', clearWallet],
  ['lawka', {}, 'Pierwszy raz', 'Jeszcze nic tu nie ma', 'app_forum_topics', clearForum],
  ['lawka-temat', { id: 'q1' }, 'Jak długo?', 'już nie ma', 'app_forum_topic', () => {}],
  ['(tabs)/wydarzenia', {}, 'Noc Kupały', 'Wkrótce nowe', 'app_events', clearSauna],
  ['masazysta', { id: 'ania' }, 'Masuje od lat', 'nie przyjmuje', 'app_catalog', clearCatalog],
  ['artykul', { id: 'a1' }, 'Powoli.', 'już nie ma', 'app_articles', clearContent],
]) await check(`${name}: brakuje tylko ${fn}, a po „Spróbuj ponownie” dane są`, async () => {
  clear(); db.fail = new Set([fn]);
  const view = await open(name, params), before = has(view, FAILED, lie);
  db.fail = new Set(); await press(view, AGAIN);
  assert.deepEqual([before, has(view, good, FAILED)], [[true, false], [true, false]]);
});
await check('skrzynka: bez odpowiedzi bazy nie mówi „Na razie pusto”, a pusta naprawdę mówi', async () => {
  db.fail = new Set(['app_my_inbox']);
  const { reloadInbox } = await import('../src/push.ts'); await reloadInbox(false); // jak po zmianie konta: lista wyczyszczona
  const view = await open('wiadomosci'), before = has(view, FAILED, 'Na razie pusto');
  db.fail = new Set(); await press(view, AGAIN);
  const after = has(view, 'Do zobaczenia jutro', FAILED);
  db.answers.app_my_inbox = { unread: 0, items: [] };
  assert.deepEqual([before, after, has(await open('wiadomosci'), 'Na razie pusto', FAILED)], [[true, false], [true, false], [true, false]]);
});
await check('druga nieudana próba dalej pokazuje powód i przycisk, a w trakcie przycisk czeka', async () => {
  clearWallet(); db.fail = new Set(['app_my_wallet']);
  const view = await open('portfel'), go = hold('app_my_wallet');
  button(view(), AGAIN).props.onPress(); await sleep(30);
  const during = button(view(), 'Wczytuję…')?.props.disabled;
  go(); await idle(); view();
  assert.deepEqual([during, has(view, FAILED), !!button(view(), AGAIN), count('app_my_wallet')], [true, [true], true, 1]);
  db.fail = new Set();
});

// ---------- prawda, gdy baza odpowiedziała ----------
await check('baza odpowiedziała, a rzeczy nie ma: ekran mówi to wprost, bez „Spróbuj ponownie”', async () => {
  await retry(); await idle();
  const said = [];
  for (const [name, params, truth] of [['bon', { id: 'x' }, 'Nie ma takiego bonu.'], ['karnet', { id: 'x' }, 'Nie ma takiego karnetu.'], ['promocja', { id: 'x' }, 'Ta promocja nie jest już dostępna.'],
    ['aktualnosc', { id: 'x' }, 'Tego wpisu już nie ma.'], ['artykul', { id: 'x' }, 'Tego artykułu już nie ma.'], ['masazysta', { id: 'x' }, 'Ten masażysta teraz nie przyjmuje.'],
    ['bon-zamow', { offer: 'x' }, 'Tego bonu nie ma już w ofercie.']]) said.push([name, ...has(await open(name, params), truth, FAILED)]);
  assert.deepEqual(said, said.map(([name]) => [name, true, false]));
});
await check('puste listy: wydarzenia, artykuły, bony i karnety mówią „wkrótce”', async () => {
  Object.assign(db.answers, { app_events: { types: [], events: [] }, app_articles: [], app_voucher_shop: { offers: [], settings: { customAmount: false } }, app_pass_shop: { offers: [], settings: {} } });
  await retry(); await idle();
  assert.deepEqual([has(await open('(tabs)/wydarzenia'), 'Wkrótce nowe wydarzenia.'), has(await open('(tabs)/wiedza'), 'Wkrótce pierwsze artykuły.'), has(await open('bony'), 'Bony pojawią się tu wkrótce.'), has(await open('karnety'), 'Karnety pojawią się tu wkrótce.')], [[true], [true], [true], [true]]);
  Object.assign(db.answers, DATA); await retry(); await idle();
});
await check('nowy artykuł z powiadomienia: listy w telefonie jeszcze go nie mają, a ekran go wczytuje', async () => {
  db.answers.app_articles = [...DATA.app_articles, { id: 'a2', title: 'Zimowe sauny', topic: 'Sauna', body: 'Świeży tekst.', published: true }];
  assert.deepEqual(has(await open('artykul', { id: 'a2' }), 'Świeży tekst.', 'już nie ma'), [true, false]);
});
await check('forum: skasowany temat to odpowiedź bazy, a nie brak sieci', async () => {
  close(); const real = globalThis.__FAKE__.rpc;
  globalThis.__FAKE__.rpc = async (fn, args) => (fn === 'app_forum_topic' ? { data: null, error: { message: 'Tego tematu już nie ma.', code: 'P0001' } } : real(fn, args));
  try { assert.deepEqual(has(await open('lawka-temat', { id: 'q1' }), 'Tego tematu już nie ma.', FAILED, AGAIN), [true, false, false]); } finally { globalThis.__FAKE__.rpc = real; }
});
await check('forum: chwilowy błąd serwera to nie „nie ma”, więc jest „Spróbuj ponownie”', async () => {
  close(); const real = globalThis.__FAKE__.rpc; let view;
  globalThis.__FAKE__.rpc = async (fn, args) => (fn === 'app_forum_topic' ? { data: null, error: { message: 'canceling statement due to statement timeout', code: '57014' } } : real(fn, args));
  try { view = await open('lawka-temat', { id: 'q1' }); assert.deepEqual(has(view, FAILED, AGAIN), [true, true]); } finally { globalThis.__FAKE__.rpc = real; }
  await press(view, AGAIN); assert.deepEqual(has(view, 'Jak długo?', FAILED), [true, false]);
});
await check('forum: zmiana działu bez sieci nie zostawia tematów poprzedniego działu pod nową nazwą', async () => {
  const view = await open('lawka');
  db.fail = new Set(['app_forum_topics']); await press(view, 'Sauna · 1');
  const offline = has(view, 'Pierwszy raz', 'Jeszcze nic tu nie ma', FAILED);
  db.fail = new Set(); await press(view, AGAIN);
  const back = has(view, 'Pierwszy raz', FAILED);
  await press(view, 'Inne sprawy');
  assert.deepEqual([offline, back, has(view, 'Pierwszy raz', 'Jeszcze nic tu nie ma')], [[false, false, true], [true, false], [false, true]]);
});
done();
