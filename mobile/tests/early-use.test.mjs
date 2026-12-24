// Wizyta przed końcem 14 dni od zakupu bonu albo karnetu w aplikacji (0092): pytanie, zapis potwierdzenia i dopiero potem rezerwacja lub zapłata.
// Prawdziwe ekrany Masaż, Wydarzenia, Konto oraz bon i karnet w Panelu.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/early-use.test.mjs
import assert from 'node:assert/strict';
import { alerts, all, asked, button, check, count, db, done, idle, NO_NETWORK, open, press, sent, signInOwner, text } from './panel.mjs';

const day = (days, h) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(h, 0, 0, 0); return d.toISOString(); };
const isoDay = (days) => { const d = new Date(day(days, 12)); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-'); };
const TEN = day(1, 10), NIGHT = day(3, 18), SAID = /chcę skorzystać przed końcem tych 14 dni i wiem, że po pełnym wykonaniu usługi nie można już odstąpić od umowy/;
const { needsEarly } = await import('../src/early-use.ts');
const { parsePass } = await import('../src/passes.ts');
const { parseVoucher } = await import('../src/vouchers.ts');

await check('pytamy tylko o wizytę do ostatniego dnia włącznie; bez daty od bazy (starsza baza, sprzedaż na miejscu, już potwierdzone) wcale', async () => {
  const p = { earlyUntil: '2027-01-07' };
  assert.deepEqual(['2027-01-01', '2027-01-07', '2027-01-08'].map((d) => needsEarly(p, d)), [true, true, false]);
  assert.equal(needsEarly(p, null), true, 'nie znamy dnia wizyty: lepiej zapytać');
  assert.deepEqual([needsEarly({}, '2027-01-01'), needsEarly({ earlyUntil: null }, '2027-01-01')], [false, false]);
  for (const parse of [parsePass, parseVoucher]) {
    assert.deepEqual([parse({ id: 'x' }).earlyUntil, parse({ id: 'x' }).earlyAt], [null, null]);
    assert.deepEqual([parse({ id: 'x', earlyUntil: '2027-01-07' }).earlyUntil, parse({ id: 'x', earlyAt: TEN }).earlyAt], ['2027-01-07', TEN]);
  }
});

const event = { id: 'e1', typeId: 't1', type: 'Noc saunowa', title: 'Noc z ogniem', description: '', start: NIGHT, end: day(3, 23), capacity: 20, price: 80, taken: 0, left: 20, mine: 0, waiting: 0, status: 'open', photos: [] };
const PASS = { number: 7, title: 'Karnet Ali', entries: 5, left: 3, state: 'active', source: 'app', validUntil: isoDay(90), uses: [] };
const VISIT = { id: 'b1', kind: 'masaz', status: 'confirmed', service: 'Klasyczny', minutes: 60, serviceId: 'm1', variantId: 'v1', therapist: 'Darek', therapistId: 'darek', seats: 1, price: 150, due: 150, start: day(2, 12), end: day(2, 13) };
let until = null, visits = [], paid = false; // until = ostatni dzień z bazy; null = nie ma o co pytać
const early = () => (until ? { earlyUntil: until } : {});
await signInOwner({
  app_me: { id: 'u1', email: 'u1@example.com', fullName: 'Ala', role: 'client', therapistId: null, methods: ['google'] },
  app_catalog: { categories: [{ id: 'c1', name: 'Ciało', sort: 0 }], services: [{ id: 'm1', categoryId: 'c1', name: 'Klasyczny', short: '', description: '', visible: true, variants: [{ id: 'v1', minutes: 60, price: 150 }] }],
    therapists: [{ id: 'darek', name: 'Darek', bio: '', external: false, active: true, allServices: true, serviceIds: [], color: '#111111' }], rooms: [{ id: 'r1', name: 'Gabinet', bufferMin: 0 }] },
  app_availability: { busy: [], shifts: [{ id: 'z1', therapistId: 'darek', start: day(1, 8), end: day(1, 20) }], rules: { breakMin: 0, stepMin: 30, leadMin: 120, cancelHours: 3, cancelEnforce: true } },
  app_events: { types: [{ id: 't1', name: 'Noc saunowa' }], events: [event] }, app_config: { bookingForm: { massageHealthOn: false, eventHealthOn: false, questions: [] } },
  app_my_bookings: () => visits, book_appointment: 'b9', book_session: 'b9',
  app_my_passes: () => [{ ...PASS, id: 'pm', serviceId: 'm1', kind: 'massage', ...early() }, { ...PASS, id: 'pe', serviceId: 't1', kind: 'event', ...early() }],
  app_my_vouchers: () => [{ id: 'vo1', number: 1003, kind: 'amount', title: 'Bon 170 zł', value: 170, balance: 170, people: 1, state: 'active', source: 'app', validUntil: isoDay(90), mine: 'received', redemptions: [], ...early() }],
  confirm_early_use: () => { until = null; return null; },
  pay_booking_with_voucher: () => { paid = true; visits = [{ ...VISIT, voucher: { number: 1003, kind: 'amount', title: 'Bon 170 zł', amount: 150 }, due: 0 }]; return { paid: 150, toPay: 0 }; },
});
const { syncConfig } = await import('../src/app-config.ts');
const { retry } = await import('../src/session.ts');
const { loadMyPasses } = await import('../src/passes.ts');
const { loadMyVouchers } = await import('../src/vouchers.ts');
await syncConfig();
const calls = (...fns) => db.calls.map((c) => c.fn).filter((f) => fns.includes(f));
async function fresh(last, bookings = []) {
  db.fail = new Set(); until = last; visits = bookings; paid = false;
  await retry(); await idle(); await loadMyPasses(true); await loadMyVouchers(true);
}

// ---------- karnet: pytanie przed rezerwacją ----------
const SCREENS = [
  { name: 'Masaż', route: 'masaz', fn: 'book_appointment', pass: 'pm', arg: 'p_pass', open: 'Godzina 10:00', send: 'Rezerwuję', ok: 'Zarezerwowano', on: 1 },
  { name: 'Wydarzenie', route: '(tabs)/wydarzenia', fn: 'book_session', pass: 'pe', arg: 'p_pass', open: 'Zarezerwuj bilet', send: 'Rezerwuję', ok: 'Masz bilet', on: 3 },
];
const find = (view, label) => all(view(), 'Pressable').find((p) => text(p).startsWith(label) || p.props.accessibilityLabel?.startsWith(label));
async function tapSend(s, last) {
  await fresh(last);
  const view = await open(s.route);
  find(view, s.open).props.onPress(); await idle(); view();
  alerts.length = 0; db.calls = [];
  find(view, s.send).props.onPress(); await idle();
  return view;
}
for (const s of SCREENS) {
  await check(`${s.name}: karnet w ciągu 14 dni: pytanie, potem zapis potwierdzenia, na końcu rezerwacja`, async () => {
    await tapSend(s, isoDay(s.on));
    assert.equal(count(s.fn), 0, 'przed odpowiedzią nic nie rezerwujemy');
    assert.equal(asked().title, 'Wizyta przed końcem 14 dni');
    assert.match(asked().message, SAID);
    assert.equal(asked().buttons[1].text, 'Potwierdzam i rezerwuję');
    asked().buttons[1].onPress(); await idle();
    assert.deepEqual(calls('confirm_early_use', s.fn), ['confirm_early_use', s.fn]);
    assert.deepEqual([sent('confirm_early_use'), sent(s.fn)[s.arg]], [{ p_item: s.pass }, s.pass]);
    assert.equal(asked().title, s.ok);
  });
  await check(`${s.name}: „Nie”: nic nie wysłane, a przycisk znowu działa`, async () => {
    const view = await tapSend(s, isoDay(20));
    asked().buttons[0].onPress(); await idle();
    assert.deepEqual([calls('confirm_early_use', s.fn), alerts.length, !!find(view, s.send).props.disabled], [[], 1, false]);
    find(view, s.send).props.onPress(); await idle();
    assert.equal(alerts.length, 2, 'można spróbować jeszcze raz');
    asked().buttons[0].onPress(); await idle();
  });
  await check(`${s.name}: Android zamknął pytanie, bo pokazał inne okienko: nic nie wysłane, a przycisk znowu działa`, async () => {
    const view = await tapSend(s, isoDay(20));
    asked().options?.onDismiss?.(); await idle();
    assert.deepEqual([calls('confirm_early_use', s.fn), !!find(view, s.send)?.props.disabled, typeof find(view, s.send)?.props.onPress], [[], false, 'function']);
  });
  await check(`${s.name}: potwierdzenie się nie zapisało (brak sieci): bez rezerwacji, z powodem`, async () => {
    await tapSend(s, isoDay(20));
    db.fail = new Set(['confirm_early_use']);
    asked().buttons[1].onPress(); await idle();
    assert.deepEqual([count(s.fn), asked().title, asked().message], [0, 'Nie udało się zarezerwować', NO_NETWORK]);
  });
  await check(`${s.name}: potwierdzone, a termin zajęty: przy drugiej próbie już nie pytamy`, async () => {
    const view = await tapSend(s, isoDay(20)), real = db.answers[s.fn];
    db.answers.app_my_passes = ((was) => () => was().map((p) => ({ ...p, earlyUntil: isoDay(20) })))(db.answers.app_my_passes); // lista w telefonie jeszcze o tym nie wie
    db.fail = new Set([s.fn]);
    asked().buttons[1].onPress(); await idle();
    db.fail = new Set(); db.answers[s.fn] = real; db.calls = []; alerts.length = 0;
    if (!find(view, s.send)) { find(view, s.open).props.onPress(); await idle(); }
    find(view, s.send).props.onPress(); await idle();
    assert.deepEqual([calls('confirm_early_use', s.fn), alerts[0].title], [[s.fn], s.ok]);
    db.answers.app_my_passes = () => [{ ...PASS, id: 'pm', serviceId: 'm1', kind: 'massage', ...early() }, { ...PASS, id: 'pe', serviceId: 't1', kind: 'event', ...early() }];
  });
  await check(`${s.name}: wizyta po tych 14 dniach, potwierdzony karnet albo starsza baza: bez pytania, jak dotąd`, async () => {
    for (const last of [isoDay(s.on - 1), null]) {
      await tapSend(s, last);
      assert.deepEqual([calls('confirm_early_use', s.fn), alerts.map((a) => a.title)], [[s.fn], [s.ok]]);
    }
  });
}

// ---------- bon: to samo okienko „Zapłacić bonem?” ----------
async function askVoucher(last) {
  await fresh(last, [VISIT]);
  const view = await open('(tabs)/konto');
  await press(view, '🎁 Zapłać bonem (170 zł)');
  db.calls = [];
  return view;
}
await check('bon w ciągu 14 dni: jedno okienko z potwierdzeniem, potem zapis i zapłata', async () => {
  await askVoucher(isoDay(2));
  assert.equal(asked().title, 'Zapłacić bonem?');
  assert.match(asked().message, SAID);
  assert.equal(asked().buttons[1].text, 'Potwierdzam i płacę bonem');
  asked().buttons[1].onPress(); await idle();
  assert.deepEqual([calls('confirm_early_use', 'pay_booking_with_voucher'), sent('confirm_early_use')], [['confirm_early_use', 'pay_booking_with_voucher'], { p_item: 'vo1' }]);
  assert.equal(asked().title, 'Opłacone bonem 🎁');
});
await check('bon: „Nie” niczego nie wysyła i oddaje przycisk', async () => {
  const view = await askVoucher(isoDay(20));
  asked().buttons[0].onPress(); await idle();
  assert.deepEqual([calls('confirm_early_use', 'pay_booking_with_voucher'), !!button(view(), '🎁 Zapłać bonem (170 zł)').props.disabled], [[], false]);
});
await check('bon: potwierdzenie się nie zapisało: bez zapłaty, a wizyta zostaje do zapłaty na miejscu', async () => {
  await askVoucher(isoDay(20));
  db.fail = new Set(['confirm_early_use']);
  asked().buttons[1].onPress(); await idle();
  assert.deepEqual([paid, count('pay_booking_with_voucher'), asked().title], [false, 0, 'Nie udało się zapłacić bonem']);
  assert.match(asked().message, /Rezerwacja jest zapisana — zapłacisz na miejscu\./);
});
await check('bon na wizytę po tych 14 dniach albo bez daty: okienko jak dotąd', async () => {
  for (const last of [isoDay(1), null]) {
    await askVoucher(last);
    assert.equal(SAID.test(asked().message), false);
    assert.equal(asked().buttons[1].text, 'Zapłać bonem');
    asked().buttons[1].onPress(); await idle();
    assert.deepEqual(calls('confirm_early_use', 'pay_booking_with_voucher'), ['pay_booking_with_voucher']);
  }
});

await check('bon za pakiet z promocji: liczy się wcześniejsza część, także gdy masaż jest już po tych 14 dniach', async () => {
  const MASSAGE = { ...VISIT, start: day(25, 12), end: day(25, 13), promotion: 'Masaż i sauna', package: true, packageMain: true };
  const EVENING = { ...VISIT, id: 'b2', kind: 'sauna', service: 'Wieczór w saunie', start: day(5, 18), end: day(5, 23), price: 0, due: 0, promotion: 'Masaż i sauna', package: true, packageMain: false, packageMassageStart: MASSAGE.start };
  for (const [last, question] of [[isoDay(14), true], [isoDay(4), false]]) {
    await fresh(last, [MASSAGE, EVENING]);
    await press(await open('(tabs)/konto'), '🎁 Zapłać bonem (170 zł)');
    db.calls = [];
    assert.equal(SAID.test(asked().message), question, `ostatni dzień ${last}`);
    asked().buttons[1].onPress(); await idle();
    assert.deepEqual(calls('confirm_early_use', 'pay_booking_with_voucher'), question ? ['confirm_early_use', 'pay_booking_with_voucher'] : ['pay_booking_with_voucher']);
  }
});

// ---------- Panel: właściciel widzi datę ----------
await check('Panel: data potwierdzenia przy bonie i karnecie; bez potwierdzenia nie ma tej linijki', async () => {
  const at = new Date(2027, 0, 5, 14, 30).toISOString(), LINE = 'Klient potwierdził 05.01.2027, że chce skorzystać przed końcem 14 dni na zwrot.';
  db.answers.app_me = { id: 'u1', email: 'u1@example.com', fullName: 'Szef', role: 'admin', therapistId: null, methods: ['google'] };
  await retry(); await idle();
  for (const [route, fn, row] of [['admin/karnet', 'admin_pass', { ...PASS, id: 'x' }], ['admin/bon', 'admin_voucher', { id: 'x', number: 1, kind: 'amount', title: 'Bon', value: 100, balance: 100, state: 'active', source: 'app', createdAt: TEN, redemptions: [] }]]) {
    for (const [more, shown] of [[{ earlyAt: at }, true], [{}, false]]) {
      db.answers[fn] = { ...row, ...more };
      const view = await open(route, { id: 'x' });
      assert.equal(text(view()).includes(LINE), shown, `${route} ${shown}`);
    }
  }
});
done();
