// Testy warstwy połączenia (podgląd przez connector): zapis literałów SQL, odczyt wyników, komunikaty błędów.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/backend.test.mjs
import assert from 'node:assert/strict';
import { authReturnMessage, authReturnUrl, cleanMessage, oncePerCode, parseSqlRows, readAuthReturn, sqlLiteral } from '../src/backend.ts';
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
