// Anulowanie karnetu w Panelu (0090): przed dotknięciem widać, ile najwyżej oddać i skąd ta kwota, przyszłe wizyty opłacone karnetem
// oraz to, że wpłatę online oddaje się w płatnościach. Stara baza nie wywraca ekranu.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/refund-text.test.mjs
import assert from 'node:assert/strict';
import { asked, button, check, count, db, done, open, press, signInOwner, text, yes } from './panel.mjs';

process.env.TZ = 'Europe/Warsaw'; // godziny jak na polskim telefonie; serwer GitHuba liczy w UTC

const PASS = { id: 'k1', number: 501, title: 'Karnet 5 wejść', serviceId: 's1', kind: 'sauna', entries: 5, left: 3, price: 316, state: 'active', validUntil: '2099-01-01', paidAt: '2026-12-01T10:00:00Z',
  createdAt: '2026-12-01T10:00:00Z', source: 'admin', holderName: 'Ewa', uses: [], refundAmount: 189.6, futureVisits: 1, paidOnline: true };
const old = ({ refundAmount, futureVisits, paidOnline, ...rest }) => rest; // odpowiedź bazy sprzed 0090
await signInOwner({ admin_payments: { items: [] } });
const pass = (x) => { db.answers.admin_pass = x; return open('admin/karnet', { id: 'k1' }); };
const has = (seen, ...parts) => parts.forEach((x) => assert.ok(seen.includes(x), `brak „${x}”`));

await check('karnet: kwota liczona z wejść, a przy wpłacie online zwrot robi się w płatnościach', async () => {
  const view = await pass(PASS);
  const lines = ['Tym karnetem opłacona jest 1 przyszła wizyta. Najpierw odwołaj ją w Planie dnia, potem anuluj karnet.',
    'Do oddania najwyżej 189,60 zł: zostały 3 wejścia z 5 (karnet kosztował 316 zł).', 'Klient zapłacił online, więc pieniądze oddasz w Panelu, w „Płatności online”'];
  has(text(view()), ...lines);
  await press(view, 'Anuluj karnet (zwrot pieniędzy)');
  has(asked().message, ...lines);
});
await check('stara odpowiedź bazy: ekrany działają jak dawniej i nie wymyślają kwoty', async () => {
  const view = await pass(old(PASS));
  assert.ok(!/Do oddania|Zwrot pieniędzy\b(?!\))/.test(text(view()).replace('Anuluj karnet (zwrot pieniędzy)', '')));
  await press(view, 'Anuluj karnet (zwrot pieniędzy)');
  assert.equal(asked().message, 'Karnetem nie da się już płacić. Zrób to tylko przy zwrocie pieniędzy albo pomyłce.');
});
await check('klient zrezygnował po terminie: wejście z karnetu da się oddać, a przy aktualnej wizycie nie cofa się go osobno', async () => {
  const use = { id: 11, entries: 1, at: '2026-12-10T10:00:00Z', undone: false, bookingId: 'r1' };
  let view = await pass({ ...PASS, uses: [use] });
  assert.ok(!button(view(), 'Cofnij'), 'aktualna wizyta: bez „Cofnij”');
  view = await pass({ ...PASS, uses: [{ ...use, bookingCancelled: true }] });
  has(text(view()), 'odwołana po terminie', 'Gdy klient zrezygnował po terminie, oddasz je przez „Cofnij”.');
  db.answers.admin_undo_pass_use = { ...PASS, left: 4, uses: [{ ...use, undone: true }] };
  await press(view, 'Cofnij');
  assert.deepEqual([asked().title, asked().message], ['Oddać wejście za odwołaną wizytę?', 'Klient zrezygnował po terminie, więc wejście przepadło. Po cofnięciu 1 wejście wróci na karnet.']);
  await yes(view);
  assert.deepEqual([count('admin_undo_pass_use'), asked().title, !!button(view(), 'Cofnij')], [1, 'Oddane', false]);
});
await check('teksty kwoty: nic nie użyte, część wróciła online, nic do oddania', async () => {
  const { passRefund, futureVisitsText } = await import('../src/refund-text.ts');
  const { parsePass } = await import('../src/passes.ts');
  const k = (x) => passRefund(parsePass({ ...PASS, paidOnline: false, ...x }));
  assert.equal(k({ left: 5, refundAmount: 216 }), 'Do oddania najwyżej 216 zł: zostało 5 wejść z 5 (karnet kosztował 316 zł), z tego 100 zł wróciło już przez płatności online.');
  assert.equal(k({ left: 5, refundAmount: 0 }), 'Nie ma nic do oddania: pieniądze wróciły już przez płatności online.');
  assert.equal(k({ left: 0, refundAmount: 0 }), 'Nie ma nic do oddania.');
  assert.equal(k({ left: 5, refundAmount: 316 }), 'Do oddania najwyżej 316 zł: zostało 5 wejść z 5 (karnet kosztował 316 zł).');
  assert.deepEqual([k({ refundAmount: undefined }), futureVisitsText(undefined), futureVisitsText(0)], [null, null, null]);
  assert.match(futureVisitsText(5), /^Tym karnetem opłaconych jest 5 przyszłych wizyt\. Najpierw odwołaj je/);
});
done();
