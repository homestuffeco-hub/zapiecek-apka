// Który bon pasuje do wizyty (to samo sprawdza baza w pay_booking_with_voucher).
import assert from 'node:assert/strict';
globalThis.__ZAPIECEK_MODE__ = 'demo';
const { bestVoucher, voucherFits } = await import('../src/vouchers.ts');

const base = { id: 'x', number: 1001, title: 'Bon', description: null, value: 200, people: 1, code: 'ZAP', validMonths: 6, recipientName: null, fromName: null,
  message: null, payChoice: null, paidWith: null, paidAt: null, createdAt: '', cancelReason: null, source: 'admin', buyerName: null, buyerPhone: null,
  buyerEmail: null, buyerAccount: false, holderName: null, note: null, redemptions: [], mine: 'received', transfer: null };
const amount = { ...base, id: 'a', kind: 'amount', balance: 50, serviceId: null, variantId: null, state: 'active', validUntil: '2027-03-01' };
const svc = { ...base, id: 's', kind: 'service', balance: null, serviceId: 'relaks', variantId: 'v60', people: 1, state: 'active', validUntil: '2027-06-01' };
const need = { serviceId: 'relaks', variantId: 'v60', seats: 1, day: '2027-01-10' };
let n = 0;
const ok = (c, name) => { assert.ok(c, name); n++; };
ok(voucherFits(amount, need), 'bon na kwotę z saldem pasuje do każdej wizyty');
ok(!voucherFits({ ...amount, balance: 0 }, need), 'pusty bon nie pasuje');
ok(!voucherFits({ ...amount, state: 'pending' }, need), 'nieopłacony nie pasuje');
ok(!voucherFits(amount, { ...need, day: '2027-03-02' }), 'wizyta po końcu ważności — nie');
ok(voucherFits(svc, need), 'bon na masaż 60 min pasuje do masażu 60 min');
ok(!voucherFits(svc, { ...need, variantId: 'v90' }), 'bon na 60 min nie pasuje do 90 min');
ok(!voucherFits(svc, { ...need, seats: 2 }), 'bon dla 1 osoby nie pasuje do 2 osób');
ok(!voucherFits({ ...svc, serviceId: null }, need), 'bon na usługę bez wskazanej usługi — tylko w recepcji');
ok(bestVoucher(need, [amount, svc])?.id === 's', 'najpierw bon na usługę');
ok(bestVoucher({ ...need, serviceId: 'sauna' }, [amount, svc])?.id === 'a', 'sauna: bon na kwotę');
const ania = { ...amount, id: 't', therapistId: 't-ania', therapist: 'Ania' };
ok(voucherFits(ania, { ...need, therapistId: 't-ania' }), 'bon u Ani pasuje do wizyty u Ani');
ok(!voucherFits(ania, { ...need, therapistId: 't-darek' }), 'bon u Ani nie pasuje do wizyty u Darka');
ok(!voucherFits(ania, need), 'bon u Ani nie pasuje do sauny ani wydarzenia (brak masażysty)');
ok(voucherFits({ ...amount, therapistId: null }, { ...need, therapistId: 't-darek' }), 'bon Zapiecka pasuje u każdego masażysty');
ok(bestVoucher({ ...need, therapistId: 't-darek' }, [{ ...svc, therapistId: 't-ania' }, amount])?.id === 'a', 'cudzy bon na usługę ustępuje pasującemu bonowi na kwotę');
const pack = { ...svc, id: 'e', therapistId: 't-ania', evening: true, eveningBookingId: null };
ok(voucherFits(pack, { ...need, therapistId: 't-ania' }), 'bon z sauną pasuje do masażu u Ani');
ok(!voucherFits(pack, { ...need, serviceId: 'sauna', variantId: null, therapistId: null }), 'bon z sauną nie płaci za samą saunę');
ok(bestVoucher({ ...need, therapistId: 't-ania' }, [amount, pack])?.id === 'e', 'bon z sauną przed bonem na kwotę');
console.log('OK', n, 'najpierw bon na usługę');
