// Odpowiedź bazy, która nigdy nie wraca (prawdziwe supabase-js, sieć milczy): po 30 s zwykły brak sieci, a wysyłanie zdjęcia może trwać dłużej.
// Tak samo logowanie: jedno zapytanie najwyżej 15 s, a odświeżanie wygasłego poniżej minuty. Odpowiedź urwana w połowie: koniec po minucie.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/db-timeout.test.mjs
import assert from 'node:assert/strict';
import { register } from 'node:module';

// telefon z pamięcią na zapisane logowanie
let saved = null;
globalThis.__SAVED__ = { getItem: async (k) => (k.endsWith('-auth-token') ? saved : null), setItem: async () => {}, removeItem: async () => {} };
const STUBS = { 'react-native': 'export const Platform = { OS: "android" }; export default {};', '@react-native-async-storage/async-storage': 'export default globalThis.__SAVED__;' };
register('data:text/javascript,' + encodeURIComponent(`const STUBS = ${JSON.stringify(STUBS)};
export const resolve = (s, c, next) => (s in STUBS ? { url: 'data:text/javascript,' + encodeURIComponent(STUBS[s]), shortCircuit: true } : next(s, c));`));

// zegar przyspieszony 100 razy: 30 s mija w 0,3 s; sieć przyjmuje zapytanie i milczy, dopóki ktoś go nie przerwie
const later = globalThis.setTimeout, now = Date.now, start = now(), sent = [];
Date.now = () => start + (now() - start) * 100;
globalThis.setTimeout = (f, ms = 0, ...rest) => later(f, ms / 100, ...rest);
globalThis.fetch = (url, { signal } = {}) => new Promise((_, no) => {
  sent.push(new URL(url).pathname);
  signal?.addEventListener('abort', () => no(signal.reason ?? new DOMException('This operation was aborted', 'AbortError')));
});
const wait = (seconds) => new Promise((r) => later(() => r('dalej czeka'), seconds * 10));

const { apiError, call, getMode, getSupabase, initBackend, savedUserId, signIn } = await import('../src/backend.ts');
await initBackend();
assert.equal(getMode(), 'live');

const send = call('book_appointment', {}).then(() => 'zapisane', (e) => e);
assert.equal(await Promise.race([send, wait(20)]), 'dalej czeka');
console.log('OK 1 po 20 s aplikacja jeszcze czeka na wolną sieć');
const error = await Promise.race([send, wait(40)]);
assert.deepEqual([error.code, error.message], ['network', 'Brak połączenia z internetem. Spróbuj ponownie.']);
assert.deepEqual(sent, ['/rest/v1/rpc/book_appointment']);
console.log('OK 2 po 30 s koniec czekania: brak połączenia, zapytanie wysłane raz');

const photo = getSupabase().storage.from('media').upload('proba.jpg', new Uint8Array([1])).then(() => 'koniec', () => 'koniec');
assert.equal(await Promise.race([photo, wait(90)]), 'dalej czeka');
assert.match(sent.at(-1), /^\/storage\//);
console.log('OK 3 zdjęcia limit nie dotyczy: po 90 s dalej się wysyła');

// tak przerwane zapytanie opisuje supabase-js w Node i w telefonie (expo/fetch)
for (const text of ['AbortError: This operation was aborted', 'TimeoutError: The operation was aborted due to timeout', 'FetchError: fetch failed: Fetch request has been canceled']) {
  assert.equal(apiError(text, '').code, 'network', text);
}
console.log('OK 4 przerwane zapytanie to brak sieci, a nie nieznany błąd');

const NO_NETWORK = ['network', 'Brak połączenia z internetem. Spróbuj ponownie.'];
const login = await Promise.race([signIn('ala@example.com', 'tajne-haslo').then(() => 'zalogowana', (e) => e), wait(25)]);
assert.deepEqual([login.code, login.message], NO_NETWORK);
console.log('OK 5 logowanie hasłem kończy się po 15 s brakiem połączenia');
sent.length = 0;
saved = JSON.stringify({ access_token: 'a.b.c', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) - 60, user: { id: 'u1' } });
const who = await Promise.race([savedUserId().then(() => 'wczytane', (e) => e), wait(60)]);
assert.deepEqual([who.code, who.message, sent[0]], [...NO_NETWORK, '/auth/v1/token']);
console.log('OK 6 wygasłe zapisane logowanie nie czeka bez końca');
saved = null;
globalThis.fetch = async () => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('{"id":')); } }), { status: 200, headers: { 'content-type': 'application/json' } });
const half = await Promise.race([call('book_appointment', {}).then(() => 'zapisane', (e) => e), wait(90)]);
assert.deepEqual([half.code, half.message], NO_NETWORK);
console.log('OK 7 odpowiedź urwana w połowie: po minucie brak połączenia');
process.exit(0);
