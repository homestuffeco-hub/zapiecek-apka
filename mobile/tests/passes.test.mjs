// Karnety w trybie przykładowym (bez bazy): sklep, zamówienie, sprzedaż, wejścia, dopasowanie do rezerwacji.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/passes.test.mjs
import assert from 'node:assert/strict';
globalThis.__ZAPIECEK_MODE__ = 'demo';
const { initBackend } = await import('../src/backend.ts');
await initBackend();
const p = await import('../src/passes.ts');
const { isoDate } = await import('../src/slots.ts');
const ok = (n) => console.log('OK', n);
const st = () => p.getPassState();

// zamawianie i konto do przelewów (Panel → Karnety w ofercie)
await p.passAdmin.settings(); await p.loadPassShop();
assert.deepEqual([st().settings.onlineOrders, st().orderable, st().transfer], [true, true, true]);
await assert.rejects(p.passAdmin.saveSettings({ transferAccount: '61 1090' }), /26 cyfr/);
await p.passAdmin.saveSettings({ transferAccount: null });
assert.deepEqual([st().settings.transferAccount, st().settings.transferName, st().transfer, st().orderable], [null, 'Sauna Zapiecek', false, true]);
await p.passAdmin.saveSettings({ onlineOrders: false, transferAccount: '61109010140000071219812874' });
assert.deepEqual([st().settings.transferAccount, st().transfer, st().orderable], ['PL61 1090 1014 0000 0712 1981 2874', true, false]);
await p.passAdmin.saveSettings({ onlineOrders: true }); console.log('OK 0 zamawianie i konto do przelewów: tylko podane pola, sklep widzi zmianę');
const today = isoDate(new Date());

assert.equal(p.entriesText(1), '1 wejście'); assert.equal(p.entriesText(3), '3 wejścia'); assert.equal(p.entriesText(5), '5 wejść');
assert.equal(p.entriesText(12), '12 wejść'); assert.equal(p.entriesText(22), '22 wejścia');
assert.equal(p.leftText(1), 'zostało 1 wejście'); assert.equal(p.leftText(3), 'zostały 3 wejścia'); assert.equal(p.leftText(5), 'zostało 5 wejść');
assert.equal(p.willRemainText(3), 'zostaną 3 wejścia'); ok('1 odmiana „wejście / wejścia / wejść”, „zostało / zostały”');
assert.equal(p.saving({ entries: 5, price: 316, single: 79 }), 79); assert.equal(p.saving({ entries: 5, price: 400, single: 79 }), 0);
assert.equal(p.saving({ entries: 5, price: 300, single: null }), 0); ok('2 oszczędność liczona tylko, gdy karnet jest tańszy');
const parsed = p.parsePass({ id: 'x', number: 501, title: 'K', serviceId: 's', kind: 'sauna', entries: 5, left: '3', price: '316.00', state: 'active',
  validUntil: '2027-03-01', uses: [{ id: 1, entries: 2, at: '2026-12-01T10:00:00Z', undone: false, bookingId: 'b' }] });
assert.deepEqual([parsed.left, parsed.price, parsed.uses[0].bookingId, parsed.transfer, parsed.variantId], [3, 316, 'b', null, null]); ok('3 odczyt karnetu z bazy');

await p.loadPassShop();
assert.equal(st().offers.length, 2); assert.ok(st().orderable && st().transfer); ok('4 sklep: 2 karnety (sauna, masaże)');
await p.loadMyPasses(true);
const mine = st().mine[0];
assert.ok(mine.state === 'active' && mine.left === 3 && mine.entries === 5 && mine.kind === 'sauna'); ok('5 przykładowy karnet: zostały 3 z 5');

// dopasowanie do rezerwacji
const fit = (need) => p.passFits(mine, need);
assert.ok(fit({ serviceId: 'demo-sauna', entries: 2, day: today })); ok('6 pasuje: sauna, 2 osoby, dziś');
assert.ok(!fit({ serviceId: 'demo-sauna', entries: 4, day: today })); ok('7 nie pasuje: 4 osoby, a zostały 3');
assert.ok(!fit({ serviceId: 's-relaks', variantId: 'v-relaks-60', entries: 1, day: today })); ok('8 nie pasuje: inna usługa');
assert.ok(!fit({ serviceId: 'demo-sauna', entries: 1, day: '2099-01-01' })); ok('9 nie pasuje: wizyta po końcu ważności');
const massagePass = { ...mine, serviceId: 's-relaks', variantId: 'v-relaks-60', kind: 'massage' };
assert.ok(p.passFits(massagePass, { serviceId: 's-relaks', variantId: 'v-relaks-60', entries: 1, day: today })
  && !p.passFits(massagePass, { serviceId: 's-relaks', variantId: 'v-relaks-90', entries: 1, day: today })); ok('10 karnet na 60 min nie pokrywa 90 min');
assert.ok(p.passFits({ ...massagePass, variantId: null }, { serviceId: 's-relaks', variantId: 'v-relaks-90', entries: 1, day: today })); ok('11 karnet „każdy czas” pasuje do 90 min');

// rezerwacja zużywa wejścia (tryb przykładowy), zamówienie, anulowanie
p.demoSpendPass(mine.id, 2);
assert.equal(st().mine.find((x) => x.id === mine.id).left, 1); ok('12 rezerwacja dla 2 osób: zostało 1 wejście');
const order = await p.orderPass('po-relaks-5', 'transfer');
assert.ok(order.state === 'pending' && order.transfer?.title === `Karnet nr ${order.number}`); ok('13 zamówienie przelewem: dane do przelewu');
await p.cancelMyPassOrder(order.id);
assert.equal(st().mine.find((x) => x.id === order.id).state, 'cancelled'); ok('14 klient anuluje nieopłacone zamówienie');
await assert.rejects(p.cancelMyPassOrder(order.id), /nie można już anulować/); ok('15 drugi raz nie anulujesz');

// właściciel
await assert.rejects(p.passAdmin.sell({ offerId: 'po-sauna-5', clientId: null, holderName: ' ', holderPhone: '', note: '', paid: true, paidWith: 'cash' }), /imienny/);
ok('16 karnet bez klienta i imienia odrzucony');
const sold = await p.passAdmin.sell({ offerId: 'po-sauna-5', clientId: null, holderName: 'Pan Jan', holderPhone: '601 111 222', note: '', paid: true, paidWith: 'card' });
assert.ok(sold.state === 'active' && sold.left === 5 && sold.validUntil > today); ok('17 sprzedany na imię: aktywny, 5 wejść');
let r = await p.passAdmin.use(sold.id, 2, 'wieczór z żoną');
assert.equal(r.left, 3); ok('18 recepcja: odbite 2 wejścia');
await assert.rejects(p.passAdmin.use(sold.id, 4, ''), /zostały 3 wejścia/); ok('19 więcej niż zostało — odrzucone');
r = await p.passAdmin.undo(r.uses[0].id);
assert.ok(r.left === 5 && r.uses[0].undone); ok('20 cofnięcie pomyłki');
await p.passAdmin.list('active', '111 222');
assert.ok(st().list.some((x) => x.id === sold.id)); ok('21 szukanie po telefonie');
await p.passAdmin.overview();
assert.ok(st().overview.active >= 2 && st().overview.entriesLeft >= 6); ok('22 podsumowanie');
const pend = await p.passAdmin.sell({ offerId: 'po-relaks-5', clientId: 'demo-client', holderName: '', holderPhone: '', note: '', paid: false, paidWith: 'cash' });
assert.equal(pend.state, 'pending');
assert.equal((await p.passAdmin.markPaid(pend.id, 'blik')).state, 'active'); ok('23 opłacenie BLIK-iem');
await p.passAdmin.saveOffer({ title: 'Karnet 10 wieczorów', description: '', serviceId: 'demo-sauna', variantId: null, entries: 10, price: '600', validMonths: 6, visible: true });
assert.ok(st().adminOffers.some((o) => o.title === 'Karnet 10 wieczorów' && o.entries === 10)); ok('24 nowy karnet w ofercie');
await assert.rejects(p.passAdmin.saveOffer({ title: 'X', description: '', serviceId: 'demo-sauna', variantId: null, entries: 1, price: '10', validMonths: 3, visible: true }), /od 2 do 50/);
ok('25 karnet na 1 wejście odrzucony');
assert.deepEqual((await p.passAdmin.findClients('a')).length, 0); ok('26 szukanie klienta od 2 znaków');

// 0027: karnet u masażysty — tylko u tej osoby; masażysta układa swoją ofertę i oznacza płatność
const aniPass = { ...massagePass, therapistId: 't-ania', therapist: 'Ania' };
const need60 = { serviceId: 's-relaks', variantId: 'v-relaks-60', entries: 1, day: today };
assert.ok(p.passFits(aniPass, { ...need60, therapistId: 't-ania' }) && !p.passFits(aniPass, { ...need60, therapistId: 't-darek' })
  && !p.passFits(aniPass, need60) && p.passFits(massagePass, { ...need60, therapistId: 't-darek' })); ok('27 karnet u Ani — tylko u Ani; karnet Zapiecka — u każdego');
await assert.rejects(p.saveTherapistPassOffer({ title: 'Sauna', description: '', serviceId: 'demo-sauna', variantId: null, entries: 5, price: '300', validMonths: 3, visible: true }), /tylko na masaż/);
ok('28 masażysta nie zrobi karnetu na saunę');
const tid = await p.saveTherapistPassOffer({ title: 'Karnet 5 × relaks u Ani', description: '', serviceId: 's-relaks', variantId: null, entries: 5, price: '680', validMonths: 3, visible: true });
let tp = await p.loadTherapistPasses();
assert.ok(tp.offers.some((o) => o.id === tid && o.therapistId === 't-ania')); ok('29 masażysta dodaje swój karnet');
await p.loadPassShop();
assert.ok(st().offers.some((o) => o.id === tid && o.therapist)); ok('30 karnet masażysty w sklepie z dopiskiem „u: …”');
await p.therapistPassOfferAction(tid, 'hide');
await p.loadPassShop();
assert.ok(!st().offers.some((o) => o.id === tid)); ok('31 ukryty karnet znika ze sklepu');
await p.therapistPassOfferAction(tid, 'show');
await p.orderPass(tid, 'onsite');
tp = await p.loadTherapistPasses();
assert.equal(tp.pending.length, 1);
assert.equal((await p.therapistMarkPassPaid(tp.pending[0].id, 'cash')).state, 'active');
tp = await p.loadTherapistPasses();
assert.ok(tp.pending.length === 0 && tp.active.length === 1 && tp.active[0].therapistId === 't-ania'); ok('32 zamówienie u masażysty → opłacone → aktywne');
