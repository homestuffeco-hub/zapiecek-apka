// Anulowanie bonu i karnetu w Panelu (0090): przed dotknięciem widać, ile najwyżej oddać i skąd ta kwota, przyszłe wizyty opłacone bonem
// oraz to, że wpłatę online oddaje się w płatnościach. Cofnięcie realizacji mówi, co zniknie razem z nim. Stara baza nie wywraca ekranu.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/refund-text.test.mjs
import assert from 'node:assert/strict';
import { asked, button, check, count, db, done, open, press, signInOwner, text, yes } from './panel.mjs';

process.env.TZ = 'Europe/Warsaw'; // godziny jak na polskim telefonie; serwer GitHuba liczy w UTC

const RED = { id: 7, amount: 150, note: 'masaż', at: '2026-12-10T10:00:00Z', undone: false, bookingId: 'r1' };
const VOUCHER = { id: 'b1', number: 1001, kind: 'amount', title: 'Bon 500 zł', value: 500, balance: 350, state: 'active', code: 'ZAP-AAAA-BBBB', validUntil: '2099-01-01', paidAt: '2026-12-01T10:00:00Z',
  paidWith: 'cash', createdAt: '2026-12-01T10:00:00Z', source: 'admin', redemptions: [RED], refundAmount: 350, futureVisits: 2, paidOnline: false };
const PASS = { id: 'k1', number: 501, title: 'Karnet 5 wejść', serviceId: 's1', kind: 'sauna', entries: 5, left: 3, price: 316, state: 'active', validUntil: '2099-01-01', paidAt: '2026-12-01T10:00:00Z',
  createdAt: '2026-12-01T10:00:00Z', source: 'admin', holderName: 'Ewa', uses: [], refundAmount: 189.6, futureVisits: 1, paidOnline: true };
const old = ({ refundAmount, futureVisits, paidOnline, ...rest }) => rest; // odpowiedź bazy sprzed 0090
await signInOwner({ admin_payments: { items: [] } });
const voucher = (x) => { db.answers.admin_voucher = x; return open('admin/bon', { id: 'b1' }); };
const pass = (x) => { db.answers.admin_pass = x; return open('admin/karnet', { id: 'k1' }); };
const has = (seen, ...parts) => parts.forEach((x) => assert.ok(seen.includes(x), `brak „${x}”`));

await check('bon: kwota do oddania i przyszłe wizyty widoczne przed dotknięciem i w pytaniu', async () => {
  const view = await voucher(VOUCHER);
  const lines = ['Tym bonem opłacone są 2 przyszłe wizyty. Najpierw odwołaj je w Planie dnia, potem anuluj bon.', 'Do oddania najwyżej 350 zł: na bonie zostało 350 zł.'];
  has(text(view()), ...lines);
  await press(view, 'Anuluj bon (zwrot pieniędzy)');
  has(asked().message, 'Kod przestanie działać.', ...lines);
  assert.equal(count('admin_cancel_voucher'), 0);
});
await check('karnet: kwota liczona z wejść, a przy wpłacie online zwrot robi się w płatnościach', async () => {
  const view = await pass(PASS);
  const lines = ['Tym karnetem opłacona jest 1 przyszła wizyta. Najpierw odwołaj ją w Planie dnia, potem anuluj karnet.',
    'Do oddania najwyżej 189,60 zł: zostały 3 wejścia z 5 (karnet kosztował 316 zł).', 'Klient zapłacił online, więc pieniądze oddasz w Panelu, w „Płatności online”'];
  has(text(view()), ...lines);
  await press(view, 'Anuluj karnet (zwrot pieniędzy)');
  has(asked().message, ...lines);
});
await check('stara odpowiedź bazy: ekrany działają jak dawniej i nie wymyślają kwoty', async () => {
  let view = await voucher(old(VOUCHER));
  assert.ok(!/Do oddania|Zwrot pieniędzy\b(?!\))/.test(text(view()).replace('Anuluj bon (zwrot pieniędzy)', '')));
  await press(view, 'Anuluj bon (zwrot pieniędzy)');
  assert.equal(asked().message, 'Kod przestanie działać. Zrób to tylko, gdy oddajesz pieniądze albo to pomyłka.');
  view = await pass(old(PASS));
  await press(view, 'Anuluj karnet (zwrot pieniędzy)');
  assert.equal(asked().message, 'Karnetem nie da się już płacić. Zrób to tylko przy zwrocie pieniędzy albo pomyłce.');
});
await check('cofnięcie realizacji opłaconej rezerwacji: wizyta zostaje, a rozliczoną trzeba najpierw cofnąć', async () => {
  const view = await voucher(VOUCHER);
  await press(view, 'Cofnij');
  has(asked().message, 'Tym bonem klient zapłacił za rezerwację. 150 zł wróci na bon, a wizyta zostaje: klient zapłaci za nią na miejscu.', 'Jeśli wizyta jest już rozliczona, najpierw cofnij jej rozliczenie.');
  assert.doesNotMatch(asked().message, /saunę/);
});
await check('bon masaż + sauna: pytanie zapowiada odwołanie wejścia, a wynik mówi, co odwołano', async () => {
  const pack = { ...VOUCHER, kind: 'service', title: 'Masaż + sauna', balance: null, evening: true, eveningBookingId: 'w1', redemptions: [{ ...RED, amount: null }], refundAmount: 0, futureVisits: 1, state: 'used' };
  const view = await voucher(pack);
  db.answers.admin_undo_voucher_redemption = { ...pack, state: 'active', redemptions: [{ ...RED, amount: null, undone: true }], cancelledVisit: { id: 'w1', title: 'Wieczór w saunie', start: '2026-12-30T17:00:00+01:00' } };
  await press(view, 'Cofnij');
  has(asked().message, 'Bon znowu będzie aktywny', 'Wejście na saunę z tego bonu też zostanie odwołane, a klient dostanie wiadomość.');
  await yes(view);
  assert.equal(asked().title, 'Cofnięte');
  assert.match(asked().message, /^Odwołane razem z tym: Wieczór w saunie, .*17:00\.$/);
});
await check('klient zrezygnował po terminie: bon i wejście z karnetu da się oddać, a przy aktualnej wizycie wejścia nie cofa się osobno', async () => {
  let view = await voucher({ ...VOUCHER, redemptions: [{ ...RED, bookingCancelled: true }] });
  await press(view, 'Cofnij');
  assert.equal(asked().message, 'Ta wizyta jest odwołana. 150 zł wróci na bon.');
  const use = { id: 11, entries: 1, at: '2026-12-10T10:00:00Z', undone: false, bookingId: 'r1' };
  view = await pass({ ...PASS, uses: [use] });
  assert.ok(!button(view(), 'Cofnij'), 'aktualna wizyta: bez „Cofnij”');
  view = await pass({ ...PASS, uses: [{ ...use, bookingCancelled: true }] });
  has(text(view()), 'odwołana po terminie', 'Gdy klient zrezygnował po terminie, oddasz je przez „Cofnij”.');
  db.answers.admin_undo_pass_use = { ...PASS, left: 4, uses: [{ ...use, undone: true }] };
  await press(view, 'Cofnij');
  assert.deepEqual([asked().title, asked().message], ['Oddać wejście za odwołaną wizytę?', 'Klient zrezygnował po terminie, więc wejście przepadło. Po cofnięciu 1 wejście wróci na karnet.']);
  await yes(view);
  assert.deepEqual([count('admin_undo_pass_use'), asked().title, !!button(view(), 'Cofnij')], [1, 'Oddane', false]);
});
await check('bon wykorzystany w recepcji: krótkie pytanie, bez słowa o wizycie', async () => {
  const view = await voucher({ ...VOUCHER, redemptions: [{ ...RED, bookingId: null }] });
  await press(view, 'Cofnij');
  assert.equal(asked().message, '150 zł wróci na bon.');
});

await check('teksty kwoty: bon na usługę, część wróciła online, nic do oddania, bon bez opłaty', async () => {
  const { voucherRefund, passRefund, futureVisitsText } = await import('../src/refund-text.ts');
  const { parseVoucher } = await import('../src/vouchers.ts');
  const { parsePass } = await import('../src/passes.ts');
  const v = (x) => voucherRefund(parseVoucher({ ...VOUCHER, redemptions: [], ...x })), k = (x) => passRefund(parsePass({ ...PASS, paidOnline: false, ...x }));
  assert.equal(v({ kind: 'service', balance: null, value: 300, refundAmount: 300 }), 'Do oddania najwyżej 300 zł: bon kosztował 300 zł i nie był użyty.');
  assert.equal(v({ balance: 500, refundAmount: 400 }), 'Do oddania najwyżej 400 zł: na bonie zostało 500 zł, z tego 100 zł wróciło już przez płatności online.');
  assert.equal(v({ balance: 500, refundAmount: 0 }), 'Nie ma nic do oddania: pieniądze wróciły już przez płatności online.');
  assert.equal(v({ balance: 0, refundAmount: 0 }), 'Nie ma nic do oddania.');
  assert.equal(v({ source: 'reward', refundAmount: 0 }), 'Nie ma nic do oddania: ten bon wydaliśmy bez opłaty.');
  assert.equal(k({ left: 5, refundAmount: 316 }), 'Do oddania najwyżej 316 zł: zostało 5 wejść z 5 (karnet kosztował 316 zł).');
  assert.deepEqual([v({ refundAmount: undefined }), k({ refundAmount: undefined }), futureVisitsText(undefined, 'bon'), futureVisitsText(0, 'karnet')], [null, null, null, null]);
  assert.match(futureVisitsText(5, 'bon'), /^Tym bonem opłaconych jest 5 przyszłych wizyt\. Najpierw odwołaj je/);
});
done();
