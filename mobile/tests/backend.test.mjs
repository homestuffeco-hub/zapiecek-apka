// Testy warstwy połączenia (podgląd przez connector): zapis literałów SQL, odczyt wyników, komunikaty błędów.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/backend.test.mjs
import assert from 'node:assert/strict';
import * as backend from '../src/backend.ts';
const { authReturnMessage, authReturnUrl, cleanMessage, oncePerCode, parseSqlRows, readAuthReturn, sqlLiteral } = backend;
const ok = (n) => console.log('OK', n);

assert.equal(sqlLiteral(null), 'null'); assert.equal(sqlLiteral(undefined), 'null'); ok('1 null');
assert.equal(sqlLiteral(true), 'true'); assert.equal(sqlLiteral(-1), '-1'); assert.equal(sqlLiteral(12.5), '12.5'); ok('2 liczby i logiczne');
assert.throws(() => sqlLiteral(NaN)); assert.throws(() => sqlLiteral(Infinity)); ok('3 NaN i nieskończoność odrzucone');
assert.equal(sqlLiteral("O'Reilly"), "'O''Reilly'"); ok('4 apostrof podwojony');
assert.equal(sqlLiteral("x'); drop table services; --"), "'x''); drop table services; --'"); ok('5 próba wstrzyknięcia SQL zostaje zwykłym tekstem');
assert.equal(sqlLiteral('a\u0000b'), "'ab'"); ok('6 znak NUL usunięty');
assert.equal(sqlLiteral({ name: "Masaż 'X'", n: [1, 2] }), `'{"name":"Masaż ''X''","n":[1,2]}'::jsonb`); ok('7 obiekt jako jsonb z apostrofami');
assert.equal(sqlLiteral(new Date('2026-12-01T12:00:00Z')), "'2026-12-01T12:00:00.000Z'::timestamptz"); ok('8 data jako timestamptz');

const wrapped = { result: 'Below is the result of the SQL query.\n\n<untrusted-data-abc>\n[{"r":{"a":1}}]\n</untrusted-data-abc>\n\nUse this data…' };
assert.deepEqual(parseSqlRows({ payload: wrapped }), [{ r: { a: 1 } }]); ok('9 wynik connectora (payload z polem result)');
assert.deepEqual(parseSqlRows({ content: [{ type: 'text', text: JSON.stringify(wrapped) }] }), []); ok('10 nieznany kształt nie wywraca aplikacji');
assert.deepEqual(parseSqlRows({ payload: wrapped.result }), [{ r: { a: 1 } }]); ok('11 wynik jako sam tekst');
assert.deepEqual(parseSqlRows({ payload: [{ r: 2 }] }), [{ r: 2 }]); ok('12 wynik jako gotowa tablica');
assert.deepEqual(parseSqlRows({ payload: { result: '<untrusted-data-x>\n[]\n</untrusted-data-x>' } }), []); ok('13 pusty wynik');

const raw = 'Failed to run sql query: ERROR:  P0001: Wpisz nazwę kategorii.\nCONTEXT:  PL/pgSQL function admin_save_category(jsonb) line 7 at RAISE\n';
assert.equal(cleanMessage(raw), 'Wpisz nazwę kategorii.'); ok('14 komunikat z bazy bez kodów');
assert.equal(cleanMessage(JSON.stringify({ error: { name: 'HttpException', message: raw } })), 'Wpisz nazwę kategorii.'); ok('15 komunikat zapisany w JSON');
assert.equal(cleanMessage('ERROR:  42501: Tylko właściciel może to zmienić'), 'Tylko właściciel może to zmienić'); ok('16 konkretny komunikat o uprawnieniach zostaje');
assert.equal(cleanMessage('permission denied for function admin_save_service'), 'Brak uprawnień do tej operacji.'); ok('17 permission denied po ludzku');
assert.equal(cleanMessage('TypeError: Failed to fetch'), 'Brak połączenia z internetem. Spróbuj ponownie.'); ok('18 brak internetu po ludzku');
assert.equal(cleanMessage('Masaż „X” już istnieje.'), 'Masaż „X” już istnieje.'); ok('19 zwykły komunikat bez zmian');

const back = 'saunazapiecek://auth-callback';
assert.deepEqual(readAuthReturn(`${back}?code=abc-123`), { code: 'abc-123', error: null }); ok('20 powrót z logowania: kod PKCE');
assert.deepEqual(readAuthReturn(`${back}#access_token=OBCY&refresh_token=OBCY`), { code: null, error: null });
assert.deepEqual(readAuthReturn(`${back}?access_token=OBCY&refresh_token=OBCY`), { code: null, error: null }); ok('21 link z gotowymi tokenami nie loguje na cudze konto');
assert.equal(readAuthReturn(`${back}?error=access_denied&error_description=User+denied`).error, 'User denied'); ok('22 błąd z adresu powrotu');

// Po powrocie z Google/Facebooka logowanie kończą naraz okno logowania i ekran auth-callback, a kod działa tylko raz.
let runs = 0;
const exchange = () => new Promise((r) => setTimeout(() => { runs += 1; r(true); }, 5));
assert.deepEqual(await Promise.all([oncePerCode('kod-1', exchange), oncePerCode('kod-1', exchange)]), [true, true]);
assert.equal(await oncePerCode('kod-1', exchange), true);
assert.equal(runs, 1); ok('23 ten sam kod logowania wymieniany raz, oba miejsca dostają sukces');
await assert.rejects(oncePerCode('kod-2', async () => { throw new Error('sieć'); }), /sieć/);
assert.equal(await oncePerCode('kod-2', exchange), true); ok('24 po błędzie sieci można spróbować ponownie');
assert.equal(authReturnMessage('OAuth state has expired'), 'Logowanie trwało za długo. Spróbuj jeszcze raz.');
assert.equal(authReturnMessage('User denied'), 'Logowanie przerwane.'); ok('25 błędy powrotu po polsku');
const stale = `${back}?error=invalid_request&error_description=OAuth+state+has+expired`;
assert.deepEqual(readAuthReturn(authReturnUrl({ code: 'nowy' }, stale)), { code: 'nowy', error: null });
assert.equal(authReturnUrl({}, stale), stale); assert.equal(authReturnUrl({}, null), null); ok('26 nowy kod wygrywa ze starym linkiem, od którego ruszyła aplikacja');

// ---------- komunikaty błędów na telefonie klienta ----------
const NO_NETWORK = 'Brak połączenia z internetem. Spróbuj ponownie.', NEUTRAL = 'Coś poszło nie tak. Spróbuj ponownie.';
const said = (msg, code) => { const e = backend.apiError(msg, code); assert.ok(e instanceof backend.ApiError); return [e.message, e.code]; };
for (const m of ['TypeError: fetch failed: java.net.UnknownHostException: Unable to resolve host "x.supabase.co": No address associated with hostname', 'fetch failed', 'TypeError: Network request failed', 'Load failed',
  'java.io.IOException: unexpected end of stream', 'javax.net.ssl.SSLHandshakeException: connection closed', 'java.net.SocketTimeoutException: timeout', 'The request timed out.', 'AbortError: signal is aborted', 'NetworkError when attempting to fetch resource.', 'AuthRetryableFetchError: Network request failed']) {
  assert.deepEqual(said(m, ''), [NO_NETWORK, 'network'], m);
}
ok('27 każdy rodzaj braku sieci: jeden polski komunikat i kod „network”');
for (const m of ['JWT expired', 'invalid JWT: unable to parse or verify signature, token is expired']) assert.deepEqual(said(m, 'PGRST303'), [NO_NETWORK, 'network'], m);
ok('28 wygasłe logowanie, którego telefon nie zdążył odświeżyć');
for (const [m, c] of [['Ten termin jest już zajęty. Wybierz inny.', 'P0001'], ['To nie jest Twoja wizyta.', '42501'], ['Tylko właściciel może to zmienić', '42501'], ['W tym czasie sauna jest wynajęta.', 'ZR001'], ['Bez polskich liter', 'P0001'], ['Network request failed', 'P0001']]) {
  assert.deepEqual(said(m, c), [m, c], m);
}
ok('29 komunikaty z naszej bazy przechodzą bez zmian, razem z kodem');
assert.deepEqual(said('permission denied for table bookings', '42501'), ['Brak uprawnień do tej operacji.', '42501']);
assert.deepEqual(said('new row violates row-level security policy for table "objects"', '42501'), ['Brak uprawnień do tej operacji.', '42501']); ok('30 techniczna odmowa dostępu po polsku');
for (const [m, c] of [['duplicate key value violates unique constraint "bookings_pkey"', '23505'], ['canceling statement due to statement timeout', '57014'], ['Could not find the function public.app_x in the schema cache', 'PGRST202'],
  ['<html><head><title>502 Bad Gateway</title></head></html>', ''], ['invalid input syntax for type uuid: "zażółć"', '22P02'], ['', ''], ['unexpected_failure', undefined]]) {
  assert.deepEqual(said(m, c), [NEUTRAL, c], m);
}
ok('31 nieznany błąd techniczny nie trafia na ekran, kod zostaje');
assert.deepEqual(said('Failed to run sql query: ERROR:  ZR001: W tym czasie sauna jest wynajęta.\nCONTEXT:  PL/pgSQL', 'execute_failed'), ['W tym czasie sauna jest wynajęta.', 'ZR001']);
assert.equal(cleanMessage('Za dużo kodów na ten numer. Spróbuj za godzinę.'), 'Za dużo kodów na ten numer. Spróbuj za godzinę.'); ok('32 podgląd oddaje kod z bazy; polskie zdanie z wysyłki SMS-a zostaje');

// ---------- link powrotu z logowania: może go otworzyć każda strona ----------
const FAILED = 'Nie udało się zalogować. Spróbuj ponownie.';
for (const m of ['Twoje konto zablokowano. Zadzwoń: 700 000 000', 'Your+account+is+locked,+call+700', '<b>Wejdź na zla-strona.example</b>', 'ERROR:  P0001: Wyślij przelew na konto', 'server_error', '']) {
  assert.equal(authReturnMessage(m), FAILED, m);
}
const evil = readAuthReturn(`${back}?error=x&error_description=${encodeURIComponent('Konto zablokowane, zadzwoń 700 000 000')}`).error;
assert.equal(authReturnMessage(evil), FAILED); ok('33 tekst z linku logowania nigdy nie trafia na ekran');
assert.equal(authReturnMessage('Error+getting+user+email+from+external+provider'), 'Twoje konto na Facebooku nie ma adresu e-mail. Zaloguj się przez Google albo e-mailem.'); ok('34 znany błąd Facebooka ma swój polski opis');
