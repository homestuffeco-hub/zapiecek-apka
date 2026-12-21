// Odwołanie wizyty (cancelVisit z src/visits.ts) - to samo woła masażysta (app/wizyta.tsx) i właściciel (app/admin/rezerwacja.tsx, uwaga 32).
// Sprawdza, co idzie do bazy: powód przycięty albo null, przełącznik powiadomienia, komunikat bazy przy odmowie.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/visits.test.mjs
import assert from 'node:assert/strict';
const sent = [];
// atrapa connectora z podglądu: zapisuje zapytania, dla wizyty 'zla' odpowiada błędem bazy
globalThis.claude = { use: async () => ({ callTool: async (_server, _tool, { query }) => {
  sent.push(query);
  if (query.includes("p_booking => 'zla'")) throw new Error('Rozliczonej wizyty nie da się odwołać');
  return [{ r: null }];
} }) };
const { initBackend } = await import('../src/backend.ts');
assert.equal(await initBackend(), 'preview');
const { cancelVisit } = await import('../src/visits.ts');
const ok = (n) => console.log('OK', n);
const last = () => sent.filter((q) => q.includes('therapist_cancel_visit')).at(-1);

await cancelVisit('b1', { clientNote: '  Choroba masażysty  ', notify: true });
assert.equal(last(), "select public.therapist_cancel_visit(p_booking => 'b1', p_client_note => 'Choroba masażysty', p_notify => true) as r");
ok('1 powód przycięty, klient powiadomiony');
await cancelVisit('b2', { clientNote: '   ', notify: false });
assert.match(last(), /p_booking => 'b2', p_client_note => null, p_notify => false\)/); ok('2 pusty powód = null, bez powiadomienia');
await cancelVisit('b3');
assert.match(last(), /p_booking => 'b3', p_client_note => null, p_notify => true\)/); ok('3 bez ustawień klient dostaje wiadomość');
await assert.rejects(cancelVisit('zla', { clientNote: 'x', notify: true }), /Rozliczonej wizyty nie da się odwołać/); ok('4 odmowa bazy wraca z jej komunikatem');
