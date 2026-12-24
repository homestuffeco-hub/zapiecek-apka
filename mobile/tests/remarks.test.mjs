// Uwagi klienta osobno od notatek obsługi (0095): podpisy w planie dnia, uwagi do minionych wizyt, tryb przykładowy bez wołania bazy.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/remarks.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
globalThis.__ZAPIECEK_MODE__ = 'demo';
const { initBackend } = await import('../src/backend.ts');
await initBackend();
const { deleteRemarks, loadMyRemarks, loadSplit, pastRemarks, remarkLines } = await import('../src/remarks.ts');

let failed = 0;
const check = async (name, f) => { try { await f(); console.log(`ok   ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.message}`); } };

await check('plan dnia: uwagi klienta i notatka obsługi mają osobne podpisy', () => {
  assert.deepEqual(remarkLines('Uraz barku · Dzwonić po 17', { clientNote: 'Uraz barku', staffNote: 'Dzwonić po 17' }, false),
    [{ label: 'Uwagi klienta', text: 'Uraz barku' }, { label: 'Notatka', text: 'Dzwonić po 17' }]);
  assert.deepEqual(remarkLines('Dzwonić po 17', { clientNote: null, staffNote: 'Dzwonić po 17' }, false), [{ label: 'Notatka', text: 'Dzwonić po 17' }]);
});
await check('bez podziału zostaje jeden tekst i nikt nie jest podpisany jako jedyny autor', () => {
  assert.deepEqual(remarkLines('Uraz barku', null, false), [{ label: 'Uwagi i notatki', text: 'Uraz barku' }]);
  assert.deepEqual(remarkLines('tel. 600', null, true), [{ label: 'Notatka', text: 'tel. 600' }]);
  assert.deepEqual(remarkLines(null, null, false), []);
});
await check('uwagi do minionych wizyt: tylko te, których nie ma na liście wizyt', () => {
  const all = [{ bookingId: 'a', start: null, note: 'x' }, { bookingId: 'b', start: null, note: 'y' }];
  assert.deepEqual(pastRemarks(all, [{ id: 'a' }]).map((r) => r.bookingId), ['b']);
});
await check('tryb przykładowy nie woła bazy', async () => {
  assert.deepEqual(await loadMyRemarks(), []);
  assert.equal((await loadSplit(['demo-0'])).size, 0);
  await deleteRemarks('demo-0');
});
await check('formularze dostają samą notatkę obsługi, a uwagi klienta tylko do czytania', () => {
  const plan = readFileSync(new URL('../app/plan.tsx', import.meta.url), 'utf8');
  assert.equal(plan.split('...noteParams(m)').length - 1, 2);
  for (const f of ['../app/wizyta.tsx', '../app/admin/rezerwacja.tsx']) assert.match(readFileSync(new URL(f, import.meta.url), 'utf8'), /<ClientRemarks bookingId=\{p\.bookingId\}/);
});

if (failed) { console.error(`${failed} FAIL`); process.exit(1); }
