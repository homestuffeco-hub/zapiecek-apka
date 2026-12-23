// Historia klienta w Panelu (0088): odwołanie w ostatniej chwili ma swój napis, a na górze jest ich liczba. Samo nie blokuje klienta.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/late-cancel.test.mjs
import assert from 'node:assert/strict';
import { check, db, done, open, signInOwner, text } from './panel.mjs';

const booking = (id, status, x = {}) => ({ id, kind: 'massage', title: `Masaż ${id}`, start: '2026-12-10T10:00:00Z', status, settled: false, price: 200, ...x });
const FLAGS = { clientId: 'c1', note: '', labels: [], blocked: false, noShows: 0, lateCancels: 2, settings: { noShowLimit: 3, blockedMessage: '' }, bookings: [
  booking('A', 'cancelled', { cancelledAt: '2026-12-10T09:00:00Z', lateCancel: true }), booking('B', 'cancelled', { cancelledAt: '2026-12-01T09:00:00Z', lateCancel: false }), booking('C', 'completed')] };
await signInOwner({ admin_client_wallet: { id: 'c1', name: 'Ewa', history: [], therapists: [] } });
const screen = async (flags) => { db.answers.admin_client_flags = flags; return text((await open('admin/klient', { id: 'c1' }))()); };
const times = (seen, part) => seen.split(part).length - 1;

await check('napis przy spóźnionym odwołaniu i liczba na górze, nad historią', async () => {
  const seen = await screen(FLAGS);
  assert.equal(times(seen, 'odwołana w ostatniej chwili'), 1);
  assert.equal(times(seen, 'odwołana'), 2, 'zwykłe odwołanie bez zmian');
  const count = seen.indexOf('2 odwołania w ostatniej chwili');
  assert.ok(count > 0 && count < seen.indexOf('Masaż A'), 'liczba jest wyżej niż historia');
});
await check('stara odpowiedź bazy: bez napisu, bez liczby, bez błędu', async () => {
  const { lateCancels, ...old } = FLAGS;
  const seen = await screen({ ...old, bookings: FLAGS.bookings.map(({ lateCancel, cancelledAt, ...b }) => b) });
  assert.deepEqual([times(seen, 'w ostatniej chwili'), times(seen, 'odwołana')], [0, 2]);
  assert.ok(seen.includes('Masaż C'));
});
await check('odmiana i zero', async () => {
  const { lateCancelLine } = await import('../src/client-flags.ts');
  assert.deepEqual([1, 2, 5, 22].map(lateCancelLine), ['1 odwołanie w ostatniej chwili', '2 odwołania w ostatniej chwili', '5 odwołań w ostatniej chwili', '22 odwołania w ostatniej chwili']);
  assert.equal(times(await screen({ ...FLAGS, lateCancels: 0, bookings: [] }), 'w ostatniej chwili'), 0);
});
await check('liczba spóźnionych odwołań nie blokuje klienta', async () => {
  const { loadClientFlags } = await import('../src/client-flags-api.ts');
  db.answers.admin_client_flags = { ...FLAGS, lateCancels: 9 };
  const f = await loadClientFlags('c1');
  assert.deepEqual([f.lateCancels, f.blocked, f.bookings.map((b) => b.lateCancel)], [9, false, [true, false, false]]);
});
done();
