// Pamięć logowania na telefonie: po usunięciu konta znika, a „Wróć do poprzedniego konta” nie kręci się w kółko.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/login-memory.test.mjs
import assert from 'node:assert/strict';
import { auth, check, count, db, done, signIn, sleep } from './live-client.mjs';

const backend = await import('../src/backend.ts');
await backend.initBackend();
const lm = await import('../src/login-memory.ts');
{
  const ways = (on) => ['facebook', 'google', 'email', 'phone'].filter((m) => lm.canUse(m, on));
  assert.deepEqual([ways(null), ways({}), ways({ google: true, facebook: false, email: true, phone: false }), ways({ google: true, facebook: true, phone: true })],
    [['facebook', 'google', 'email'], ['facebook', 'google', 'email'], ['google', 'email'], ['facebook', 'google', 'email', 'phone']]);
  console.log('OK 0 numer telefonu przy logowaniu tylko, gdy serwer potwierdzi, że działa');
}
const KEY = 'zapiecek.login.v1', store = globalThis.__STORE__, asks = globalThis.__ASKS__;
const account = (id, methods, minutesAgo = 0) => ({ id, email: `${id}@example.com`, fullName: `Imię ${id}`, role: 'client', therapistId: null, methods, createdAt: new Date(Date.now() - minutesAgo * 60_000).toISOString() });
const old = account('stare', ['google'], 60 * 24 * 90);
const remember = async (me) => { store.clear(); asks.length = 0; await lm.afterLogin(me); };

await check('usunięcie konta kasuje imię, ukryty e-mail i sposób logowania', async () => {
  signIn('stare'); await remember(old);
  assert.match(store.get(KEY), /Imię stare/);
  await backend.deleteMyAccount(lm.forgetLogin);
  assert.deepEqual([count('delete_my_account'), store.has(KEY), await lm.readMemory(), auth.session], [1, false, null, null]);
});
await check('po usunięciu konta nowe logowanie nie pyta o powrót do konta, którego nie ma', async () => {
  asks.length = 0;
  lm.setPendingMethod('email'); await lm.afterLogin(account('nowe', ['email']));
  assert.equal(asks.length, 0);
  assert.equal(await lm.confirmMethod('email'), true);
});
await check('nieudane usunięcie konta niczego nie zapomina', async () => {
  signIn('stare'); await remember(old);
  db.fail = new Set(['delete_my_account']);
  await assert.rejects(backend.deleteMyAccount(lm.forgetLogin)); db.fail = new Set();
  assert.equal((await lm.readMemory()).userId, 'stare');
});
await check('nowe konto inną drogą: jedno pytanie o powrót, a gdy poprzedniego już nie ma, nie ma drugiego', async () => {
  await remember(old); signIn('drugie');
  lm.setPendingMethod('email'); await lm.afterLogin(account('drugie', ['email']));
  assert.equal(asks.length, 1);
  await asks[0].onYes(); await sleep(10); // nowe konto usunięte, telefon prosi o poprzednią drogę (Google)
  // pod Google też nie ma już starego konta (usunięte na innym telefonie), więc powstaje następne
  const third = account('trzecie', ['google']);
  lm.setPendingMethod('google'); await lm.afterLogin(third);
  assert.equal(asks.length, 1, 'pytanie „Wróć do poprzedniego konta” pojawiło się drugi raz');
  const mem = await lm.readMemory();
  assert.deepEqual([mem.userId, mem.name, mem.returned], ['trzecie', 'Imię trzecie', undefined]);
});
await check('powrót do istniejącego konta kończy sprawę i następnym razem ostrzeżenie działa jak dawniej', async () => {
  await remember(old);
  lm.setPendingMethod('email'); await lm.afterLogin(account('drugie', ['email']));
  await asks[0].onYes(); await sleep(10);
  lm.setPendingMethod('google'); await lm.afterLogin(old);
  assert.deepEqual([asks.length, (await lm.readMemory()).userId], [1, 'stare']);
  lm.setPendingMethod('email'); await lm.afterLogin(account('czwarte', ['email']));
  assert.equal(asks.length, 2);
});
done();
