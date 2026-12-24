// Rozliczenie wizyty na miejscu, utarg masażysty, kwoty i daty wspólne dla Panelu (src/settlement.ts).
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/settlement.test.mjs
import assert from 'node:assert/strict';
import { check, db, done, NO_NETWORK } from './live-client.mjs';

const S = await import('../src/settlement.ts'), { messageRoute } = await import('../src/push.ts'), { initBackend } = await import('../src/backend.ts');
await initBackend();
const sent = (fn) => db.calls.filter((c) => c.fn === fn).at(-1)?.args;

await check('kwoty: grosze z przecinkiem', () => assert.deepEqual([S.zl(7.35), S.zl(40), S.zl(0)], ['7,35 zł', '40 zł', '0 zł']));
await check('daty: trzy zapisy, nieprawdziwe odrzucone, koniec lutego', () => {
  assert.deepEqual(['12.05.1990', '12-05-1990', '1990-05-12', '31.02.2027', 'jutro'].map(S.parseDate), ['1990-05-12', '1990-05-12', '1990-05-12', null, null]);
  assert.deepEqual([S.addDays('2027-02-27', 2), S.addDays('2027-01-01', -1), S.plDate('2027-02-27'), S.plDate(null)], ['2027-03-01', '2026-12-31', '27.02.2027', '']);
});
const base = { clientId: 'c1', due: 40, voucher: { number: 1003, kind: 'amount', amount: 100 }, settled: null };
await check('jedna linijka w planie dnia: do zapłaty, bon i karnet, cena nieustalona, rozliczona', () => {
  const s = S.parseSettlement(base);
  assert.deepEqual([S.settleSummary(s, false), S.settleSummary(s, true), S.settleSummary(S.parseSettlement({}), false), S.settleSummary({ ...s, settled: { amount: 40, method: 'cash', at: '' } }, false), S.settleSummary({ ...s, settled: { amount: 0, method: null, at: '' } }, false)],
    ['Do zapłaty: 40 zł (bon)', 'Do zapłaty: 40 zł (karnet, bon)', 'Cena nieustalona', '✓ Rozliczona: 40 zł · Gotówka', '✓ Rozliczona: 0 zł']);
});
await check('baza podaje jeszcze rabat z programu, którego aplikacja nie ma: nic się nie psuje i nikt tego nie widzi', () => {
  const s = S.parseSettlement({ ...base, dukaty: { points: 300, value: 30 } });
  assert.deepEqual(s, S.parseSettlement(base));
  assert.equal(S.settleSummary(s, false), 'Do zapłaty: 40 zł (bon)');
});
await check('parametry ekranu „Rozlicz wizytę”', () => {
  const p = (s, more) => S.settleParams({ bookingId: 'b1', name: 'Ala', what: 'Masaż', price: 170, pass: false, s: S.parseSettlement(s), ...more });
  assert.deepEqual(p(base), { b: 'b1', name: 'Ala', what: 'Masaż', price: '170', due: '40', pass: '', voucher: 'Bon nr 1003: −100 zł', sa: '', sm: '' });
  assert.deepEqual(p({ voucher: { number: 7, kind: 'service' }, settled: { amount: 0, method: null } }, { price: null, pass: true }), { b: 'b1', name: 'Ala', what: 'Masaż', price: '', due: '', pass: '1', voucher: 'Bon nr 7 (na usługę)', sa: '0', sm: '' });
});
await check('zapis: zła kwota i brak sposobu płatności nie idą do bazy; 0 zł idzie bez sposobu', async () => {
  db.calls = []; db.answers.admin_settle_booking = { points: 0, balance: 0 };
  await assert.rejects(S.settleBooking('b1', NaN, 'cash'), /Wpisz kwotę/);
  await assert.rejects(S.settleBooking('b1', -1, 'cash'), /Wpisz kwotę/);
  await assert.rejects(S.settleBooking('b1', 50, null), /jak klient zapłacił/);
  assert.equal(db.calls.length, 0);
  assert.equal(await S.settleBooking('b1', 120, 'card'), undefined);
  assert.deepEqual(sent('admin_settle_booking'), { p_booking: 'b1', p_amount: 120, p_method: 'card' });
  db.calls = []; await S.settleBooking('b1', 0, 'cash');
  assert.deepEqual(sent('admin_settle_booking'), { p_booking: 'b1', p_amount: 0, p_method: null });
});
await check('cofnięcie: ostrzeżenie z bazy albo nic, a brak sieci to błąd', async () => {
  db.answers.admin_unsettle_booking = { warning: 'Sprawdź kasę.' };
  assert.equal(await S.unsettleBooking('b1'), 'Sprawdź kasę.');
  db.answers.admin_unsettle_booking = null;
  assert.equal(await S.unsettleBooking('b1'), null);
  db.fail = new Set(['admin_unsettle_booking']);
  await assert.rejects(S.unsettleBooking('b1'), (e) => e.message === NO_NETWORK);
  db.fail = new Set();
});
await check('utarg masażysty: braki w odpowiedzi to zera, nie „NaN”', async () => {
  db.answers.therapist_revenue = { total: '340.50', count: 2, byMethod: { cash: '340.50' }, dukatyRedeemed: 30 };
  const r = await S.loadTherapistRevenue('2026-12-01', '2026-12-09');
  assert.deepEqual([r.total, r.count, r.byMethod, r.unsettled, r.vouchersSold, r.therapists], [340.5, 2, { cash: 340.5, card: 0, blik: 0, transfer: 0, other: 0 }, 0, 0, null]);
  assert.equal('dukatyRedeemed' in r, false);
});
await check('stara wiadomość prowadziła do Portfela, którego już nie ma: otwiera się Konto; inne ekrany bez zmian', () => {
  assert.deepEqual(['/portfel', '/bony', '/', '/wydarzenia'].map(messageRoute), ['/konto', '/bony', '/', '/wydarzenia']);
});
done();
