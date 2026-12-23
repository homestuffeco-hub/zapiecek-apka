// Wysyłka zdjęcia: każdy błąd po polsku (telefon, moduły Expo i Storage piszą po angielsku), brak sieci osobno.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/media.test.mjs
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { check, done, NETWORK, NO_NETWORK } from './live-client.mjs';

// galeria, zmniejszanie i odczyt pliku z telefonu: każdy krok da się zepsuć osobno (step.<krok> = treść błędu)
const step = globalThis.__STEP__ = {};
const stub = (code) => 'data:text/javascript,' + encodeURIComponent(code);
const STUBS = {
  'expo-image-picker': stub(`export const launchImageLibraryAsync = async () => { if (__STEP__.pick) throw new Error(__STEP__.pick); return __STEP__.cancel ? { canceled: true } : { canceled: false, assets: [{ uri: 'file:///a.jpg', width: 3000 }] }; };`),
  'expo-image-manipulator': stub(`export const SaveFormat = { JPEG: 'jpeg' }; export const ImageManipulator = { manipulate: () => ({ resize() {},
    async renderAsync() { if (__STEP__.resize) throw new Error(__STEP__.resize); return { saveAsync: async () => ({ uri: 'file:///b.jpg' }) }; } }) };`),
};
register('data:text/javascript,' + encodeURIComponent(`const S = ${JSON.stringify(STUBS)}; export const resolve = (name, context, next) => (S[name] ? { url: S[name], shortCircuit: true } : next(name, context));`));
globalThis.fetch = async () => { if (step.read) throw new TypeError(step.read); return { arrayBuffer: async () => new ArrayBuffer(8) }; };
const sent = [];
globalThis.__FAKE__.storage = { from: () => ({ async upload(path) {
  sent.push(path);
  if (step.crash) throw new Error(step.crash);
  return { error: step.upload ? { message: step.upload } : null };
} }) };

const { initBackend } = await import('../src/backend.ts');
await initBackend();
const media = await import('../src/media.ts');
const FAILED = 'Nie udało się wysłać zdjęcia. Spróbuj jeszcze raz.';
/** Wysyłka z jednym zepsutym krokiem → komunikat, który zobaczy człowiek. */
const message = async (broken) => {
  for (const k of Object.keys(step)) delete step[k];
  Object.assign(step, broken);
  try { return await media.pickAndUploadSiteImage('wydarzenia'); } catch (e) { return [e.message, e.code]; }
};

await check('zdjęcie wysłane: ścieżka pliku; rezygnacja: null', async () => {
  assert.match(await message({}), /^site\/wydarzenia\/cover-\d+\.jpg$/);
  sent.length = 0;
  assert.deepEqual([await message({ cancel: true }), sent.length], [null, 0]);
});
await check('brak sieci przy wysyłce: zwykły komunikat o połączeniu', async () => {
  assert.deepEqual(await message({ upload: NETWORK }), [NO_NETWORK, 'network']);
  assert.deepEqual(await message({ upload: 'Network request failed' }), [NO_NETWORK, 'network']);
  assert.deepEqual(await message({ crash: 'Network request failed' }), [NO_NETWORK, 'network']);
});
await check('odmowa Storage: po polsku', async () => {
  for (const text of ['The object exceeded the maximum allowed size', 'new row violates row-level security policy', 'mime type image/heic is not supported']) {
    assert.deepEqual(await message({ upload: text }), [FAILED, 'storage'], text);
  }
});
await check('błąd galerii, zmniejszania i odczytu pliku: po polsku', async () => {
  assert.deepEqual(await message({ pick: "Call to function 'ExponentImagePicker.launchImageLibraryAsync' has been rejected." }), [FAILED, 'storage']);
  assert.deepEqual(await message({ resize: 'Could not decode image' }), [FAILED, 'storage']);
  assert.deepEqual(await message({ read: "Cannot read property 'uri' of undefined" }), [FAILED, 'storage']);
});
done();
