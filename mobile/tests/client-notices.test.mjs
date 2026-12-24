// Ostrzeżenie i blokada klienta z powodem (0095): ekran karty klienta na sztucznej bazie.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/client-notices.test.mjs
import assert from 'node:assert/strict';
import { alerts, asked, check, count, db, done, open, press, sent, signInOwner, text, type, yes } from './panel.mjs';

const FLAGS = { clientId: 'c1', note: '', labels: [], blocked: false, blockReason: 'Prywatna uwaga', noShows: 1, lateCancels: 2, settings: { noShowLimit: 3, blockedMessage: '' }, bookings: [] };
const WALLET = { id: 'c1', name: 'Ewa Lis', email: null, phone: null, birthDate: null, balance: 0, value: 0, visits: 1, spent: 0, referredBy: null, friends: 0, therapists: [], card: { count: 0, size: 10 }, history: [] };
await signInOwner({ admin_client_wallet: WALLET, admin_client_flags: FLAGS, admin_client_notice: { warnedAt: null, reason: '' }, admin_warn_client: { warnedAt: '2026-12-20T10:00:00Z', reason: 'Dwa odwołania' }, admin_block_client: FLAGS });
const screen = () => open('admin/klient', { id: 'c1' });
const REASON = 'Powód dla klienta';

await check('bez powodu ani ostrzeżenie, ani blokada nie idą do bazy', async () => {
  const view = await screen();
  await press(view, 'Wyślij ostrzeżenie');
  assert.match(alerts.at(-1).message, /od 3 do 200 znaków/);
  await press(view, 'Zablokuj rezerwacje online');
  assert.match(alerts.at(-1).message, /od 3 do 200 znaków/);
  assert.deepEqual([count('admin_warn_client'), count('admin_block_client'), count('admin_save_client_flags')], [0, 0, 0]);
});
await check('po blokadzie karta od razu pokazuje powód, który dostał klient', async () => {
  const view = await screen();
  type(view, REASON, 'Dwie nieobecności ');
  db.answers.admin_client_flags = { ...FLAGS, blocked: true, blockedAt: '2026-12-24T10:00:00Z' };
  await press(view, 'Zablokuj rezerwacje online'); await yes(view);
  db.answers.admin_client_flags = FLAGS;
  assert.match(text(view()), /Powód wysłany klientowi: Dwie nieobecności/);
});
await check('ostrzeżenie: pytanie z treścią, potem baza i data na karcie', async () => {
  const view = await screen();
  type(view, REASON, ' Dwa odwołania ');
  await press(view, 'Wyślij ostrzeżenie');
  assert.match(asked().message, /Dwa odwołania/);
  await yes(view);
  assert.deepEqual(sent('admin_warn_client'), { p_client: 'c1', p_reason: 'Dwa odwołania' });
  assert.match(text(view()), /Ostrzeżenie wysłane 20\.12\.2026/);
});
await check('blokada bez wcześniejszego ostrzeżenia: pytanie o tym przypomina, a powód idzie osobno od prywatnego', async () => {
  const view = await screen();
  type(view, REASON, 'Trzy nieobecności');
  await press(view, 'Zablokuj rezerwacje online');
  assert.match(asked().message, /nie dostał jeszcze ostrzeżenia/);
  await yes(view);
  assert.deepEqual([sent('admin_block_client'), count('admin_save_client_flags')], [{ p_client: 'c1', p_reason: 'Trzy nieobecności' }, 0]);
});
await check('po ostrzeżeniu pytanie już o nim nie przypomina', async () => {
  db.answers.admin_client_notice = { warnedAt: '2026-12-20T10:00:00Z', reason: 'Dwa odwołania' };
  const view = await screen();
  type(view, REASON, 'Trzy nieobecności');
  await press(view, 'Zablokuj rezerwacje online');
  assert.doesNotMatch(asked().message, /nie dostał jeszcze ostrzeżenia/);
});
await check('gdy nie da się wczytać ostrzeżeń, karta dalej działa', async () => {
  db.fail.add('admin_client_notice');
  const seen = text((await screen())());
  db.fail.clear();
  assert.match(seen, /Zablokuj rezerwacje online/);
});
done();
