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
