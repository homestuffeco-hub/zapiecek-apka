// Bony podarunkowe w trybie przykładowym (bez bazy) i pomocnicze funkcje: kwoty, daty, tekst do wysłania, odczyt z bazy.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/vouchers.test.mjs
import assert from 'node:assert/strict';
globalThis.__ZAPIECEK_MODE__ = 'demo';
const { initBackend } = await import('../src/backend.ts');
await initBackend();
const v = await import('../src/vouchers.ts');
const { isoDate } = await import('../src/slots.ts');
const ok = (n) => console.log('OK', n);
const st = () => v.getVoucherState();

// pomocnicze
assert.equal(v.money(120), '120 zł'); assert.equal(v.money(120.5), '120,50 zł'); assert.equal(v.money(null), ''); ok('1 kwoty po polsku');
assert.equal(v.plDate('2027-05-30'), '30.05.2027'); ok('2 data dd.mm.rrrr');
assert.equal(v.addMonths('2027-01-31', 1), '2027-02-28'); assert.equal(v.addMonths('2026-12-15', 6), '2027-06-15'); ok('3 + miesiące (koniec miesiąca, przełom roku)');
const parsed = v.parseVoucher({ id: 'x', number: 1001, kind: 'amount', title: 'Bon 200 zł', value: '200.00', balance: '80.00', state: 'active', code: 'ZAP-AB23-CD45',
  validUntil: '2027-05-30', recipientName: 'Kasia', fromName: 'Tomek', redemptions: [{ id: 5, amount: '120.00', at: '2026-12-01T10:00:00Z', undone: false }] });
assert.deepEqual([parsed.value, parsed.balance, parsed.redemptions[0].amount, parsed.message, parsed.transfer], [200, 80, 120, null, null]); ok('4 odczyt bonu z bazy (liczby, brakujące pola)');
const txt = v.shareText(parsed);
assert.ok(txt.includes('Kod: ZAP-AB23-CD45') && txt.includes('Ważny do: 30.05.2027') && txt.includes('Dla: Kasia') && txt.includes('zostało 80 zł')); ok('5 tekst do wysłania: kod, ważność, imiona, ile zostało');
assert.equal(v.voucherWorth(parsed), 'zostało 80 zł'); ok('6 skrót „zostało”');

// sklep
await v.loadShop();
assert.equal(st().offers.length, 5); assert.ok(st().shop.customAmount && st().shop.transfer); ok('7 sklep: 5 bonów startowych, dowolna kwota, przelew');
await v.loadMyVouchers(true);
const mine0 = st().mine.length;
assert.ok(st().mine.some((x) => x.state === 'pending' && x.code === null)); ok('8 nieopłacony bon klienta bez kodu');

// zamówienie
await assert.rejects(v.orderVoucher({ offerId: null, amount: '30', recipientName: '', fromName: '', message: '', payChoice: 'onsite' }), /od 50 do 2000/); ok('9 za mała kwota odrzucona');
await assert.rejects(v.orderVoucher({ offerId: null, amount: '150,5', recipientName: '', fromName: '', message: '', payChoice: 'onsite' }), /pełnych złotych/); ok('10 grosze odrzucone');
await assert.rejects(v.orderVoucher({ offerId: null, amount: '100', recipientName: '', fromName: '', message: 'x'.repeat(201), payChoice: 'onsite' }), /najwyżej 200/); ok('11 za długie życzenia');
const o1 = await v.orderVoucher({ offerId: 'vo-relaks', amount: '', recipientName: ' Mama ', fromName: 'Ala', message: 'Dla najlepszej mamy', payChoice: 'transfer' });
assert.ok(o1.state === 'pending' && o1.code === null && o1.recipientName === 'Mama' && o1.transfer?.title === `Bon nr ${o1.number}` && o1.transfer.amount === 170);
ok('12 zamówienie: czeka na płatność, dane do przelewu, bez kodu');
assert.equal(st().mine.length, mine0 + 1); ok('13 trafia do „Moich bonów”');

// właściciel: płatność, kod, realizacja, cofnięcie
const paid = await v.voucherAdmin.markPaid(o1.id, 'transfer');
assert.ok(paid.state === 'active' && /^ZAP-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/.test(paid.code) && paid.validUntil === v.addMonths(isoDate(new Date()), 6));
ok('14 opłacony: aktywny, kod, ważny 6 miesięcy od dziś');
await assert.rejects(v.voucherAdmin.markPaid(o1.id, 'cash'), /nie czeka na płatność/); ok('15 drugi raz nie opłacisz');
await assert.rejects(v.voucherAdmin.redeem(o1.id, 50, ''), /w całości/); ok('16 bon na usługę — bez kwoty');
const sold = await v.voucherAdmin.sell({ offerId: null, kind: 'amount', title: '', value: '200', recipientName: 'Kasia', fromName: '', message: '', buyerName: '', buyerPhone: '',
  note: '', paid: true, paidWith: 'card', validMonths: null });
assert.ok(sold.title === 'Bon 200 zł' && sold.balance === 200 && sold.state === 'active'); ok('17 sprzedaż w recepcji: bon na dowolną kwotę');
let r = await v.voucherAdmin.redeem(sold.id, 120, 'masaż');
assert.ok(r.balance === 80 && r.state === 'active'); ok('18 wykorzystano 120 zł — zostało 80 zł');
await assert.rejects(v.voucherAdmin.redeem(sold.id, 100, ''), /zostało tylko 80 zł/); ok('19 więcej niż zostało — odrzucone');
r = await v.voucherAdmin.redeem(sold.id, null, '');
assert.ok(r.balance === 0 && r.state === 'used'); ok('20 reszta wykorzystana: bon zużyty');
r = await v.voucherAdmin.undo(r.redemptions[1].id);
assert.ok(r.balance === 80 && r.state === 'active' && r.redemptions[1].undone); ok('21 pomyłka cofnięta');
await assert.rejects(v.voucherAdmin.undo(r.redemptions[1].id), /Nie ma czego cofać/); ok('22 cofnięcia nie powtórzysz');

// dodanie bonu kodem
await assert.rejects(v.claimVoucher('ZAP-2222-3333'), /Nie znaleźliśmy/); ok('23 zły kod');
const claimed = await v.claimVoucher(sold.code.toLowerCase().replace(/-/g, ' '));
assert.ok(claimed.id === sold.id && claimed.mine === 'received' && st().mine.some((x) => x.id === sold.id)); ok('24 kod małymi literami ze spacjami — bon dodany do konta');
const pend = await v.voucherAdmin.sell({ offerId: 'vo-100', kind: 'amount', title: '', value: '', recipientName: '', fromName: '', message: '', buyerName: '', buyerPhone: '',
  note: '', paid: false, paidWith: 'cash', validMonths: 3 });
assert.ok(pend.state === 'pending' && pend.code && pend.validMonths === 3); ok('25 właściciel widzi kod nieopłaconego bonu (tylko w panelu)');
await assert.rejects(v.claimVoucher(pend.code), /Nie znaleźliśmy/); ok('26 nieopłaconego bonu klient nie doda');

// lista i podsumowanie
await v.voucherAdmin.list('pending', '');
assert.ok(st().list.every((x) => x.state === 'pending') && st().list.some((x) => x.id === pend.id)); ok('27 filtr „do opłacenia”');
await v.voucherAdmin.list('all', sold.code.slice(4, 8));
assert.ok(st().list.some((x) => x.id === sold.id)); ok('28 szukanie po fragmencie kodu');
await v.voucherAdmin.overview();
assert.ok(st().overview.pending >= 2 && st().overview.activeValue > 0 && st().overview.redeemedMonthValue >= 120); ok('29 podsumowanie');

// ważność, anulowanie, oferta, ustawienia
const ext = await v.voucherAdmin.extend(sold.id, v.addMonths(sold.validUntil, 3));
assert.equal(ext.validUntil, v.addMonths(sold.validUntil, 3)); ok('30 przedłużenie ważności');
await assert.rejects(v.voucherAdmin.extend(sold.id, '2020-01-01'), /minęła/); ok('31 data z przeszłości odrzucona');
const can = await v.voucherAdmin.cancel(pend.id, 'Brak wpłaty');
assert.ok(can.state === 'cancelled' && can.cancelReason === 'Brak wpłaty'); ok('32 anulowanie z powodem');
await assert.rejects(v.voucherAdmin.redeem(pend.id, 10, ''), /anulowany/); ok('33 anulowanego nie użyjesz');
await v.voucherAdmin.offers();
const newId = await v.voucherAdmin.saveOffer({ kind: 'service', title: 'Wieczór w saunie dla dwojga', description: '', price: '150', serviceId: 's-sauna', variantId: null,
  people: 2, validMonths: 3, visible: true });
assert.ok(st().adminOffers.some((x) => x.id === newId && x.people === 2 && x.validMonths === 3) && st().offers.some((x) => x.id === newId)); ok('34 nowy bon w ofercie i w sklepie');
await v.voucherAdmin.setOfferVisible(newId, false);
assert.ok(!st().offers.some((x) => x.id === newId)); ok('35 ukryty znika ze sklepu');
await assert.rejects(v.voucherAdmin.saveOffer({ kind: 'amount', title: '', description: '', price: '100', serviceId: null, variantId: null, people: 1, validMonths: null, visible: true }), /Wpisz nazwę/);
ok('36 bez nazwy odrzucony');
await v.voucherAdmin.saveSettings({ transferAccount: '61109010140000071219812874', transferName: 'Zapiecek' });
assert.equal(st().settings.transferAccount, 'PL61 1090 1014 0000 0712 1981 2874'); ok('37 numer konta sformatowany');
await assert.rejects(v.voucherAdmin.saveSettings({ minAmount: 500, maxAmount: 100 }), /Kwoty/); ok('38 zły zakres kwot odrzucony');
await v.voucherAdmin.saveSettings({ transferAccount: '' });
await v.loadShop();
assert.ok(!st().shop.transfer); ok('39 bez numeru konta — tylko płatność na miejscu');
await assert.rejects(v.orderVoucher({ offerId: 'vo-100', amount: '', recipientName: '', fromName: '', message: '', payChoice: 'transfer' }), /przelewem jest chwilowo niedostępna/);
ok('40 przelew niedostępny bez konta');

// bony masażysty (0082)
const tv = v.therapistVouchers;
const offer = (x) => ({ kind: 'amount', title: 'Bon u Ani', description: '', price: '120', serviceId: null, variantId: null, people: 1, validMonths: null, visible: true, ...x });
const sale = (x) => ({ offerId: null, kind: 'amount', title: '', value: '90', recipientName: '', fromName: '', message: '', buyerName: 'Ola', buyerPhone: '', note: '',
  paid: true, paidWith: 'cash', validMonths: null, ...x });
const p1 = v.parseVoucher({ id: 'a', therapistId: 't1', therapist: 'Ania', source: 'reward' });
assert.deepEqual([p1.therapistId, p1.therapist, p1.source, v.voucherAt(p1)], ['t1', 'Ania', 'reward', 'u: Ania']);
assert.deepEqual([parsed.therapistId, parsed.therapist, parsed.source, v.voucherAt(parsed)], [null, null, 'admin', null]);
assert.ok(v.shareText(p1).includes('u: Ania') && !v.shareText(parsed).includes('u:')); ok('41 odczyt masażysty i bonu bez opłaty, dopisek „u: Ania”');
const o0 = await tv.offers();
assert.ok(o0.offers.length === 2 && o0.offers.every((x) => x.therapistId === 't-ania') && o0.settings.minAmount === 50);
assert.equal((await tv.offers('t-darek')).offers.length, 0); ok('42 oferta masażysty: tylko jego bony');
await assert.rejects(tv.saveOffer(undefined, offer({ kind: 'service', serviceId: 'nie-ma' })), /nie robi tego masażu/);
await assert.rejects(tv.saveOffer(undefined, offer({ id: 'vo-100' })), /w Twojej ofercie/);
await assert.rejects(tv.offerAction('t-darek', 'vo-ania-150', 'hide'), /w Twojej ofercie/); ok('43 obcy masaż i cudza oferta odrzucone');
const mineId = await tv.saveOffer(undefined, offer({ kind: 'service', serviceId: 's-relaks', variantId: 'v-relaks-60' }));
assert.equal(st().offers.find((x) => x.id === mineId)?.therapist, 'Ania');
assert.equal(await tv.offerAction(undefined, mineId, 'hide'), 'hidden'); assert.ok(!st().offers.some((x) => x.id === mineId));
assert.equal(await tv.offerAction(undefined, mineId, 'show'), 'shown'); assert.ok(st().offers.some((x) => x.id === mineId)); ok('44 bon Ani w sklepie, ukrycie i pokazanie');
const stored = () => st().adminOffers.find((x) => x.id === mineId);
await v.voucherAdmin.saveOffer(offer({ id: mineId, price: '130' })); assert.equal(stored().therapistId, 't-ania');
await v.voucherAdmin.saveOffer(offer({ id: mineId, providerId: null })); assert.equal(stored().therapistId, null);
await v.voucherAdmin.saveOffer(offer({ id: mineId, providerId: 't-ania' })); assert.equal(stored().therapistId, 't-ania');
ok('45 właściciel: bez providerId masażysta zostaje, null = Zapiecek');
const order = (payChoice) => v.orderVoucher({ offerId: mineId, amount: '', recipientName: '', fromName: '', message: '', payChoice });
await assert.rejects(order('transfer'), /opłacisz na miejscu/);
const ord = await order('onsite');
assert.ok(ord.therapistId === 't-ania' && (await tv.list()).pending.some((x) => x.id === ord.id)); ok('46 zamówienie tylko z płatnością na miejscu, trafia do Ani');
await assert.rejects(tv.markPaid('t-darek', ord.id, 'cash'), /u Ciebie/);
assert.equal((await tv.markPaid(undefined, ord.id, 'cash')).state, 'active');
await assert.rejects(tv.cancel(undefined, ord.id, ''), /tylko nieopłacone/); ok('47 opłaca Ania, nie Darek; opłaconego nie anuluje');
assert.equal(await tv.offerAction(undefined, mineId, 'delete'), 'archived'); assert.equal((await tv.offers()).offers.length, 2); ok('48 sprzedana oferta idzie do archiwum');
const s1 = await tv.sell(undefined, sale());
assert.ok(s1.therapistId === 't-ania' && s1.balance === 90 && (await tv.list()).active.some((x) => x.id === s1.id));
await assert.rejects(tv.sell(undefined, sale({ offerId: 'vo-100' })), /w Twojej ofercie/);
await assert.rejects(tv.sell(undefined, sale({ kind: 'service', title: 'Masaż' })), /Wybierz masaż/);
const s2 = await tv.sell(undefined, sale({ kind: 'service', title: 'Masaż', serviceId: 's-relaks', variantId: 'v-relaks-60', paid: false }));
assert.ok(s2.state === 'pending' && s2.serviceId === 's-relaks');
assert.equal((await tv.cancel(undefined, s2.id, 'Rezygnacja')).state, 'cancelled'); ok('49 sprzedaż „inny bon” i anulowanie nieopłaconego');
assert.equal((await tv.find(undefined, s1.code)).id, s1.id);
await assert.rejects(tv.find('t-darek', s1.code), /u Ciebie/); await assert.rejects(tv.find(undefined, sold.code), /u Ciebie/); ok('50 kod: tylko własne bony');
await assert.rejects(tv.redeem('t-darek', s1.id, 10), /u: Ania/); await assert.rejects(tv.redeem(undefined, sold.id, 10), /w recepcji/);
const red = await tv.redeem(undefined, s1.id, 40);
assert.equal(red.balance, 50);
await assert.rejects(tv.undo('t-darek', red.redemptions[0].id), /u: Ania/);
assert.equal((await tv.undo(undefined, red.redemptions[0].id)).balance, 90); ok('51 realizacja i cofnięcie tylko u siebie');
const lists = await tv.list();
assert.ok(lists.rewards.length === 1 && lists.rewards[0].source === 'reward' && !lists.active.some((x) => x.source === 'reward'));
assert.equal((await tv.redeem(undefined, lists.rewards[0].id)).state, 'used');
assert.ok((await tv.list()).used.some((x) => x.id === lists.rewards[0].id)); ok('52 bony bez opłaty osobno, do wykorzystania u Ani');
// therapist_find_voucher: {ok, voucher} | {ok: false, error}
assert.equal(v.parseFound({ ok: true, voucher: { id: 'a', therapistId: 't1', therapist: 'Ania' } }).therapist, 'Ania');
assert.throws(() => v.parseFound({ ok: false, error: 'Za dużo prób. Spróbuj za godzinę.' }), /Za dużo prób/);
assert.throws(() => v.parseFound(null), /u Ciebie/); ok('53 odpowiedź bazy na kod: bon albo powód');
assert.deepEqual([v.voucherAtLine({ title: 'Masaż bez opłaty u: Ania', therapist: 'Ania' }), v.voucherAtLine({ title: 'Bon 150 zł', therapist: 'Ania' }), v.voucherAtLine({ title: 'Bon', therapist: null })],
  [null, 'u: Ania', null]); ok('54 „u: Ania” tylko raz');
const { getCatalog, therapistDoes } = await import('../src/catalog.ts');
assert.deepEqual(v.massageParams({ therapistId: 't-ania', serviceId: 's-relaks' }), { t: 't-ania', s: 's-relaks' });
const any = v.massageParams({ therapistId: 't-ania', serviceId: null });
assert.ok(any.t === 't-ania' && any.s && therapistDoes(getCatalog().therapists.find((x) => x.id === 't-ania'), any.s));
assert.deepEqual(v.massageParams({ therapistId: 'nie-ma', serviceId: null }), { t: 'nie-ma' }); ok('55 „Wykorzystaj” otwiera masaż z bonu albo taki, który ta osoba robi');
const old = await tv.sell(undefined, sale());
await v.voucherAdmin.extend(old.id, isoDate(new Date()));
const realDate = globalThis.Date;
globalThis.Date = class extends realDate { constructor(...a) { if (a.length) super(...a); else super(realDate.now() + 3 * 864e5); } };
try {
  await assert.rejects(tv.redeem(undefined, old.id, 10), /może przedłużyć właściciel/);
  await assert.rejects(tv.redeem('t-ania', old.id, 10), /najpierw przedłuż ważność/);
} finally { globalThis.Date = realDate; }
ok('56 wygasły bon: masażysta i właściciel dostają właściwą wskazówkę');
// massage + sauna voucher (0084)
assert.deepEqual(v.packageSplitDefault(230, 60, 1), { massage: 170, sauna: 60 });
assert.deepEqual(v.packageSplitDefault(300, 60, 2), { massage: 180, sauna: 120 });
assert.deepEqual(v.packageSplitDefault(100, 60, 2), { massage: 0, sauna: 100 });
assert.deepEqual(v.packageSplitDefault(200, null, 1), { massage: 200, sauna: 0 });
assert.deepEqual(v.packageSplitDefault(200.5, 33.35, 3), { massage: 100.45, sauna: 100.05 }); ok('57 domyślny podział: wejście × osoby, najwyżej cena bonu, grosze');
const SUM = 'Za masaż i za saunę muszą razem dać cenę bonu.';
assert.deepEqual([v.packageSplitProblem(230, 170, 60), v.packageSplitProblem(0.3, 0.1, 0.2), v.packageSplitProblem(230, 170, 50), v.packageSplitProblem(230, 240, -10), v.packageSplitProblem(230, NaN, 60)],
  [null, null, SUM, SUM, SUM]); ok('58 suma podziału musi dać cenę');
const pe = v.parseVoucher({ id: 'e', evening: true, eveningBookingId: 'b1', people: 1, massagePart: '170.00', saunaPart: '60.00' });
assert.deepEqual([pe.evening, pe.eveningBookingId, pe.massagePart, pe.saunaPart, v.packageLine(pe)], [true, 'b1', 170, 60, 'masaż + wejście na saunę tego samego dnia (dla 1 osoby)']);
assert.deepEqual([parsed.evening, parsed.eveningBookingId, parsed.massagePart, v.packageLine(parsed)], [false, null, null, null]);
assert.ok(v.shareText(pe).includes('W cenie: masaż + wejście na saunę tego samego dnia (dla 1 osoby)') && !v.shareText(parsed).includes('W cenie'));
assert.ok(v.deskEveningHint(pe, true).endsWith('nie zapisze się sam: dopisz klienta do listy gości.') && v.deskEveningHint(pe, false).includes('poproś właściciela'));
assert.equal(v.deskEveningHint(parsed, true), null);
const half = { other: 'Wieczór w saunie', start: '2026-12-23T17:00:00' };
assert.match(v.packageCancelText({ ...half, promotion: 'Zima' }, true), /^To część promocji „Zima”\. Druga część: Wieczór w saunie, [^]*My odwołujemy: druga część zostaje[^]*Klient zrezygnował: odwołają się obie części/);
const byVoucher = v.packageCancelText({ ...half, promotion: null }, true), byDesk = v.packageCancelText({ ...half, promotion: null }, false);
assert.ok(byVoucher.includes('ustal cenę. Zadanie o tym będzie w planie dnia') && byDesk.includes('Właściciel dostanie zadanie') && !/ustal cenę|w planie dnia/.test(byDesk)); // recepcja nie ustala cen i nie widzi zadań (0096)
assert.ok(v.packageDone(false, true).includes('W planie dnia jest zadanie') && v.packageDone(false, false).includes('Właściciel dostał zadanie') && v.packageDone(true, false) === v.packageDone(true, true));
assert.ok(byVoucher.startsWith('To pakiet z bonu: masaż + wejście na saunę. Druga część: Wieczór w saunie, ') && !byVoucher.includes('null'));
const oe = v.parseOffer({ id: 'o', evening: true, massagePart: '170', saunaPart: '60', people: 2 });
assert.deepEqual([oe.evening, oe.massagePart, oe.saunaPart, v.packageLine(oe), v.parseOffer({ id: 'o' }).evening], [true, 170, 60, 'masaż + wejście na saunę tego samego dnia (dla 2 osób)', false]);
ok('59 odczyt bonu z sauną; stara baza = bez sauny');
const pack = (x) => offer({ kind: 'service', title: 'Masaż i sauna', price: '230', serviceId: 's-relaks', variantId: 'v-relaks-60', providerId: 't-ania', evening: true, massagePart: 170, saunaPart: 60, ...x });
await assert.rejects(v.voucherAdmin.saveOffer(pack({ saunaPart: 50 })), /muszą razem dać cenę bonu/);
await assert.rejects(v.voucherAdmin.saveOffer(pack({ saunaPart: null })), /muszą razem dać cenę bonu/);
await assert.rejects(v.voucherAdmin.saveOffer(pack({ kind: 'amount' })), /musi być bonem na masaż/); ok('60 zła suma i bon na kwotę z sauną odrzucone');
const packId = await v.voucherAdmin.saveOffer(pack());
const packed = () => st().adminOffers.find((x) => x.id === packId);
assert.deepEqual([packed().evening, packed().massagePart, packed().saunaPart], [true, 170, 60]);
const inShop = st().offers.find((x) => x.id === packId);
assert.deepEqual([inShop.evening, inShop.massagePart, inShop.saunaPart], [true, null, null]); ok('61 właściciel zapisuje bon z sauną, sklep nie pokazuje podziału');
await assert.rejects(tv.saveOffer(undefined, pack({ id: packId, price: '250' })), /Cenę bonu z sauną ustala właściciel/);
await assert.rejects(tv.saveOffer(undefined, pack({ id: packId, people: 2 })), /Podział kwoty na masaż i saunę ustala właściciel/);
await tv.saveOffer(undefined, pack({ id: packId, title: 'Masaż i sauna u Ani', evening: false, massagePart: 1, saunaPart: 2 })); await v.voucherAdmin.offers();
assert.deepEqual([packed().title, packed().evening, packed().massagePart, packed().saunaPart], ['Masaż i sauna u Ani', true, 170, 60]);
const plain = await tv.saveOffer(undefined, pack()); await v.voucherAdmin.offers();
assert.equal(st().adminOffers.find((x) => x.id === plain).evening, false); ok('62 masażysta zmienia nazwę, ale nie cenę, podział ani saunę');
const packOrder = await v.orderVoucher({ offerId: packId, amount: '', recipientName: '', fromName: '', message: '', payChoice: 'onsite' });
assert.deepEqual([packOrder.evening, packOrder.massagePart], [true, null]);
const packPaid = await tv.markPaid(undefined, packOrder.id, 'cash');
assert.deepEqual([packPaid.evening, packPaid.massagePart, packPaid.saunaPart, packPaid.eveningBookingId], [true, 170, 60, null]); ok('63 kupiony bon pamięta podział z chwili zakupu');
await v.voucherAdmin.saveOffer(pack({ id: packId, massagePart: undefined, saunaPart: undefined }));
assert.deepEqual([packed().massagePart, packed().saunaPart], [170, 60]); // missing keys keep the split
await v.voucherAdmin.saveOffer(pack({ id: packId, massagePart: null, saunaPart: null }));
assert.deepEqual([packed().massagePart, packed().saunaPart], [230, 0]); // null = the default split (no sauna price in the example)
await v.voucherAdmin.saveOffer(pack({ id: packId, evening: false, massagePart: null, saunaPart: null }));
assert.deepEqual([packed().evening, packed().massagePart], [false, null]);
await v.voucherAdmin.deleteOffer(packId); await v.voucherAdmin.deleteOffer(plain);
assert.equal(st().offers.length, 5); ok('64 wyłączenie sauny czyści podział; sklep znowu ma 5 bonów');
