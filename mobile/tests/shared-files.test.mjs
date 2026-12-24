// Pliki do wysłania (lista klientów, a ze starszych wersji także PDF) nie zostają w telefonie: znikają chwilę po wysłaniu, a resztki przy starcie aplikacji.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/shared-files.test.mjs
import assert from 'node:assert/strict';
import { forgetFile, isSharedCsv, sweepShared } from '../src/shared-files.ts';

let failed = 0;
const check = async (name, f) => { try { await f(); console.log(`ok   ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.message}`); } };
const file = (name, gone, broken = false) => ({ name, exists: true, delete() { if (broken) throw new Error('zajęty'); gone.push(name); } });

await check('tylko nasza lista klientów, nie inne pliki z pamięci podręcznej', () => {
  assert.deepEqual(['klienci-zapiecek-2026-12-22.csv', 'klienci-zapiecek-2026-12-22.csv.bak', 'zdjecie.jpg', 'raport.csv'].map(isSharedCsv), [true, false, false, false]);
});
await check('przy starcie: znikają PDF-y z folderu Print i listy klientów, reszta zostaje', () => {
  const gone = [];
  sweepShared({ print: { exists: true, delete() { gone.push('Print'); } }, cache: { exists: true, list: () => [file('klienci-zapiecek-2026-12-22.csv', gone), file('zdjecie.jpg', gone), { name: 'ImageManipulator', list() {} }] } });
  assert.deepEqual(gone, ['Print', 'klienci-zapiecek-2026-12-22.csv']);
});
await check('zajęty albo nieistniejący plik nie wywraca aplikacji ani nie zatrzymuje reszty', () => {
  const gone = [];
  sweepShared({ print: { exists: true, delete() { throw new Error('zajęty'); } }, cache: { exists: true, list: () => [file('klienci-zapiecek-2026-12-21.csv', gone, true), file('klienci-zapiecek-2026-12-22.csv', gone)] } });
  sweepShared({ print: { exists: false, delete() { gone.push('Print'); } }, cache: { exists: false, list() { throw new Error('brak folderu'); } } });
  assert.deepEqual(gone, ['klienci-zapiecek-2026-12-22.csv']);
});
await check('po wysłaniu plik znika dopiero po chwili, bo druga aplikacja może go jeszcze czytać', async () => {
  const gone = [];
  forgetFile(file('stary.pdf', gone), 30);
  assert.deepEqual(gone, []);
  await new Promise((r) => setTimeout(r, 60));
  assert.deepEqual(gone, ['stary.pdf']);
  forgetFile(file('zajety.pdf', gone, true), 1); await new Promise((r) => setTimeout(r, 20)); // bez wyjątku
});
console.log(failed ? `${failed} FAIL` : 'WSZYSTKO OK');
process.exit(failed ? 1 : 0);
