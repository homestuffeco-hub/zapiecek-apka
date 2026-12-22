// node --experimental-strip-types --import ./tests/register.mjs tests/closures.test.mjs
// Zamknięcia i święta (0073): dni w czasie polskim, dopasowanie dnia i rodzaju, najbliższe zamknięcie, opisy; tryb przykładowy jak baza.
import assert from 'node:assert/strict';
globalThis.__ZAPIECEK_MODE__ = 'demo';
const { ApiError, initBackend } = await import('../src/backend.ts');
await initBackend();
const cl = await import('../src/closures.ts');
const { CLOSURE_SCOPES, closureBannerTitle, closureDays, closureOn, closureProblem, closureRange, closureText, deleteClosure, demoClosures, describeClosure,
  getClosures, isClosureConflict, loadClosuresAdmin, nearestClosure, saveClosure, scopeLabel, syncClosures, warsawDay, warsawOffsetMin } = cl;

let ok = 0;
const t = (name, fn) => { fn(); ok++; console.log('ok', name); };
const ta = async (name, fn) => { await fn(); ok++; console.log('ok', name); };
const DAY = 86_400_000;
const mk = (scope, first, last, extra = {}) => ({ id: `${scope}-${first}`, scope, ...closureRange(first, last), message: '', ...extra });

t('zakres dnia = północ czasu polskiego: zima UTC+1, lato UTC+2', () => {
  assert.deepEqual(closureRange('2026-12-24', '2026-12-24'), { start: '2026-12-23T23:00:00.000Z', end: '2026-12-24T23:00:00.000Z' });
  assert.equal(closureRange('2026-12-24', '2026-12-26').end, '2026-12-26T23:00:00.000Z', 'koniec = północ po ostatnim dniu');
  assert.deepEqual(closureRange('2026-07-10', '2026-07-10'), { start: '2026-07-09T22:00:00.000Z', end: '2026-07-10T22:00:00.000Z' });
  assert.equal(closureRange('2026-12-31', '2027-01-01').end, '2027-01-01T23:00:00.000Z', 'przez Nowy Rok');
});
t('zmiana czasu: dzień marcowy ma 23 h, październikowy 25 h', () => {
  assert.deepEqual(closureRange('2026-03-29', '2026-03-29'), { start: '2026-03-28T23:00:00.000Z', end: '2026-03-29T22:00:00.000Z' });
  assert.deepEqual(closureRange('2026-10-25', '2026-10-25'), { start: '2026-10-24T22:00:00.000Z', end: '2026-10-25T23:00:00.000Z' });
  assert.equal(warsawOffsetMin(Date.UTC(2026, 2, 29, 0, 59)), 60);
  assert.equal(warsawOffsetMin(Date.UTC(2026, 2, 29, 1, 0)), 120);
  assert.equal(warsawOffsetMin(Date.UTC(2026, 9, 25, 0, 59)), 120);
  assert.equal(warsawOffsetMin(Date.UTC(2026, 9, 25, 1, 0)), 60);
  assert.equal(warsawDay(new Date('2026-12-31T23:30:00Z')), '2027-01-01', 'po 23:00 UTC w Polsce jest już następny dzień');
});
t('closureDays odwraca closureRange (także przez zmianę czasu i Nowy Rok)', () => {
  for (const [first, last] of [['2026-12-24', '2026-12-26'], ['2026-07-10', '2026-07-10'], ['2026-03-28', '2026-03-30'], ['2026-10-24', '2026-10-26'], ['2026-12-30', '2027-01-02']]) {
    assert.deepEqual(closureDays(mk('all', first, last)), { first, last }, `${first}–${last}`);
  }
  // koniec z bazy w innym zapisie (strefa +00:00) też się czyta
  assert.deepEqual(closureDays({ id: 'x', scope: 'all', start: '2026-12-23T23:00:00+00:00', end: '2026-12-26T23:00:00+00:00', message: '' }), { first: '2026-12-24', last: '2026-12-26' });
});

const xmas = mk('all', '2026-12-24', '2026-12-26');
t('closureOn: dzień przed, pierwszy, ostatni, dzień wyłącznego końca', () => {
  assert.equal(closureOn([xmas], '2026-12-23', 'massage'), null);
  assert.equal(closureOn([xmas], '2026-12-24', 'massage'), xmas);
  assert.equal(closureOn([xmas], '2026-12-26', 'sauna'), xmas);
  assert.equal(closureOn([xmas], '2026-12-27', 'sauna'), null);
  assert.equal(closureOn([], '2026-12-24', 'sauna'), null);
});
t('closureOn: rodzaj — masaże nie zamykają sauny i odwrotnie, cały obiekt zamyka oba', () => {
  const m = mk('massage', '2027-01-05', '2027-01-05'), s = mk('sauna', '2027-01-05', '2027-01-06');
  assert.equal(closureOn([m, s], '2027-01-05', 'massage'), m);
  assert.equal(closureOn([m, s], '2027-01-05', 'sauna'), s);
  assert.equal(closureOn([m], '2027-01-05', 'sauna'), null);
  assert.equal(closureOn([s], '2027-01-05', 'massage'), null);
  assert.equal(closureOn([s], '2027-01-06', 'sauna'), s);
  assert.equal(closureOn([xmas], '2026-12-25', 'massage'), xmas);
  assert.equal(closureOn([xmas], '2026-12-25', 'sauna'), xmas);
});

t('nearestClosure: najwcześniejsze po początku, trwające liczy się, minione nie', () => {
  const now = new Date('2026-12-22T10:00:00Z');
  const past = mk('all', '2026-12-10', '2026-12-12'), ongoing = mk('sauna', '2026-12-21', '2026-12-23'), later = mk('massage', '2026-12-28', '2026-12-28');
  assert.equal(nearestClosure([later, xmas, past, ongoing], 'any', now), ongoing, 'lista w dowolnej kolejności');
  assert.equal(nearestClosure([later, xmas, past], 'any', now), xmas);
  assert.equal(nearestClosure([past], 'any', now), null);
  assert.equal(nearestClosure([later, ongoing], 'massage', now), later, 'sauna nie dotyczy masaży');
  assert.equal(nearestClosure([later, ongoing], 'sauna', now), ongoing);
  assert.equal(nearestClosure([later, xmas], 'sauna', now), xmas, 'cały obiekt dotyczy sauny');
  assert.equal(nearestClosure([ongoing], 'any', new Date('2026-12-23T23:00:00Z')), null, 'o północy po ostatnim dniu już nie');
});
t('nearestClosure: okno dni (domyślnie 14)', () => {
  const now = new Date('2026-12-22T10:00:00Z');
  const in13 = mk('all', '2027-01-04', '2027-01-04'), in15 = mk('all', '2027-01-06', '2027-01-06');
  assert.equal(nearestClosure([in15, in13], 'any', now), in13);
  assert.equal(nearestClosure([in15], 'any', now), null);
  assert.equal(nearestClosure([in15], 'any', now, 30), in15);
  assert.equal(nearestClosure([in13], 'any', now, 3), null);
});

t('describeClosure: ten sam miesiąc, inny miesiąc, przez Nowy Rok, jeden dzień', () => {
  assert.equal(describeClosure(xmas), '24.12–26.12.2026');
  assert.equal(describeClosure(mk('all', '2026-11-30', '2026-12-02')), '30.11–02.12.2026');
  assert.equal(describeClosure(mk('all', '2026-12-30', '2027-01-02')), '30.12.2026–02.01.2027');
  assert.equal(describeClosure(mk('all', '2026-12-24', '2026-12-24')), '24.12.2026');
});
t('tytuł banera wg rodzaju, tekst = komunikat albo zwykła informacja', () => {
  assert.equal(closureBannerTitle(xmas), 'Nieczynne 24.12–26.12.2026');
  assert.equal(closureBannerTitle(mk('massage', '2026-12-24', '2026-12-26')), 'Gabinety masażu nieczynne 24.12–26.12.2026');
  assert.equal(closureBannerTitle(mk('sauna', '2026-12-24', '2026-12-26')), 'Sauna nieczynna 24.12–26.12.2026');
  assert.equal(closureText(mk('all', '2026-12-24', '2026-12-26', { message: '  Wesołych Świąt!  ' })), 'Wesołych Świąt!');
  assert.equal(closureText(xmas), 'W tym czasie nie przyjmujemy rezerwacji.');
  assert.equal(closureText(mk('sauna', '2026-12-24', '2026-12-26')), 'W tym czasie nie przyjmujemy rezerwacji.');
  assert.equal(closureText(mk('massage', '2026-12-24', '2026-12-26', { message: '   ' })), 'W tym czasie nie ma wizyt u masażystów.');
});
t('rodzaje zamknięć z nazwą i podpowiedzią', () => {
  assert.deepEqual(CLOSURE_SCOPES.map((s) => s.id), ['all', 'massage', 'sauna']);
  for (const s of CLOSURE_SCOPES) assert.ok(s.label && s.hint, s.id);
  assert.equal(scopeLabel('sauna'), 'Sauna i wydarzenia');
  assert.equal(scopeLabel('massage'), 'Gabinety masażu');
  assert.equal(scopeLabel('all'), 'Cały obiekt');
});

t('sprawdzenie formularza: komunikaty po polsku', () => {
  const now = new Date('2026-12-22T10:00:00Z');
  const base = { scope: 'all', firstDay: '2026-12-24', lastDay: '2026-12-26', message: '', note: '' };
  assert.equal(closureProblem(base, now), null);
  assert.match(closureProblem({ ...base, scope: 'pool' }, now), /czego dotyczy/);
  assert.match(closureProblem({ ...base, firstDay: '24.12.2026' }, now), /dzień początku/);
  assert.match(closureProblem({ ...base, lastDay: '2026-02-30' }, now), /dzień końca/);
  assert.match(closureProblem({ ...base, firstDay: '2026-12-27' }, now), /po początku/);
  assert.match(closureProblem({ ...base, lastDay: '2028-01-01' }, now), /najwyżej 92 dni/);
  assert.equal(closureProblem({ ...base, firstDay: '2027-01-01', lastDay: '2027-04-02' }, now), null, '92 dni (ze zmianą czasu w marcu) jeszcze wolno');
  assert.match(closureProblem({ ...base, firstDay: '2027-01-01', lastDay: '2027-04-03' }, now), /najwyżej 92 dni/);
  assert.match(closureProblem({ ...base, firstDay: '2026-12-01', lastDay: '2026-12-21' }, now), /już minęło/);
  assert.equal(closureProblem({ ...base, firstDay: '2026-12-20', lastDay: '2026-12-22' }, now), null, 'trwające wolno zapisać');
  assert.match(closureProblem({ ...base, message: 'x'.repeat(201) }, now), /najwyżej 200/);
  assert.match(closureProblem({ ...base, note: 'x'.repeat(201) }, now), /Notatka/);
});

t('isClosureConflict: kod ZC001 albo sam komunikat (podgląd przez connector gubi kod SQLSTATE)', () => {
  assert.equal(isClosureConflict(new ApiError('cokolwiek', 'ZC001')), true);
  assert.equal(isClosureConflict(new ApiError('W tym terminie są już rezerwacje: 2 masaże, 1 bilet. Zapisz mimo to, jeśli sam je przeniesiesz albo odwołasz.')), true);
  assert.equal(isClosureConflict(new ApiError('Koniec zamknięcia musi być po początku.')), false);
  assert.equal(isClosureConflict(new ApiError('Brak połączenia z bazą', 'demo')), false);
  assert.equal(isClosureConflict(new Error('W tym terminie są już rezerwacje: 1 masaż.')), false, 'tylko błąd z bazy (ApiError)');
  assert.equal(isClosureConflict(null), false);
});

// ===== tryb przykładowy: te same zasady co baza
const today = warsawDay(new Date());
const plusDays = (n) => warsawDay(new Date(Date.now() + n * DAY));
t('dane przykładowe: święta 24–26.12 jeszcze przed nami i jednodniowe szkolenie za ok. 10 dni', () => {
  const list = demoClosures(new Date());
  const x = list.find((c) => c.scope === 'all'), m = list.find((c) => c.scope === 'massage');
  assert.ok(Date.parse(x.end) > Date.now());
  assert.ok(closureDays(x).first.endsWith('-12-24') && closureDays(x).last.endsWith('-12-26'));
  assert.equal(x.message, 'Wesołych Świąt! Wracamy 27 grudnia.');
  assert.deepEqual(closureDays(m), { first: plusDays(10), last: plusDays(10) });
  assert.equal(m.message, 'Szkolenie masażystów.');
  assert.deepEqual(list.map((c) => c.id), [...list].sort((a, b) => Date.parse(a.start) - Date.parse(b.start)).map((c) => c.id), 'posortowane po początku');
  // za rok o tej porze święta też są „przed nami”
  assert.ok(Date.parse(demoClosures(new Date('2027-12-28T12:00:00Z')).find((c) => c.scope === 'all').start) > Date.parse('2028-12-01T00:00:00Z'));
});
await ta('syncClosures i loadClosuresAdmin w trybie przykładowym', async () => {
  await syncClosures();
  assert.equal(getClosures().length, 2);
  const admin = await loadClosuresAdmin();
  assert.equal(admin.length, 2);
  assert.equal(admin.find((c) => c.scope === 'all').note, 'Boże Narodzenie');
});
await ta('zapis odrzuca złe dane tym samym komunikatem co baza', async () => {
  await assert.rejects(saveClosure({ scope: 'all', firstDay: '', lastDay: '', message: '', note: '' }), /dzień początku/);
  await assert.rejects(saveClosure({ scope: 'all', firstDay: plusDays(5), lastDay: plusDays(3), message: '', note: '' }), /po początku/);
  await assert.rejects(saveClosure({ scope: 'all', firstDay: plusDays(-10), lastDay: plusDays(-8), message: '', note: '' }), /już minęło/);
  await assert.rejects(saveClosure({ id: 'nie-ma', scope: 'all', firstDay: plusDays(20), lastDay: plusDays(20), message: '', note: '' }), /Nie ma takiego/);
  assert.equal(getClosures().length, 2, 'nic się nie zapisało');
});
await ta('rezerwacje w terminie: kod ZC001, po potwierdzeniu (force) zapis przechodzi', async () => {
  // przykładowe masaże są jutro i pojutrze; zamknięcie gabinetów na te dni wymaga potwierdzenia
  const input = { scope: 'massage', firstDay: plusDays(1), lastDay: plusDays(2), message: 'Szkolenie', note: 'u producenta olejków' };
  let err = null;
  try { await saveClosure(input); } catch (e) { err = e; }
  assert.ok(isClosureConflict(err), 'odmowa z kodem ZC001');
  assert.match(err.message, /^W tym terminie są już rezerwacje: \d+ masaż/);
  assert.match(err.message, /Zapisz mimo to/);
  assert.equal(isClosureConflict(new Error('x')), false);
  assert.equal(getClosures().length, 2);
  const saved = await saveClosure({ ...input, force: true });
  assert.deepEqual(closureDays(saved), { first: plusDays(1), last: plusDays(2) });
  assert.equal(saved.note, 'u producenta olejków');
  assert.equal(getClosures().length, 3, 'stan publiczny odświeżony po zapisie');
  // bez danych przykładowych: 23–25.12 „jutro” wypada w świętach, a zamknięcie „cały obiekt” jest wtedy pierwsze na liście i zasłoniłoby zapisane
  const own = () => getClosures().filter((c) => !c.id.startsWith('demo-'));
  assert.equal(closureOn(own(), plusDays(1), 'massage')?.id, saved.id);
  assert.equal(closureOn(own(), plusDays(1), 'sauna'), null);
  // sauna w te same dni: masaże nie przeszkadzają
  const s = await saveClosure({ scope: 'sauna', firstDay: plusDays(1), lastDay: plusDays(1), message: '', note: '' });
  assert.equal(s.scope, 'sauna');
  assert.equal(getClosures().length, 4);
  // edycja: ten sam id, nowe dni i komunikat
  const edited = await saveClosure({ id: saved.id, scope: 'massage', firstDay: plusDays(30), lastDay: plusDays(31), message: '  Przerwa  ', note: '' });
  assert.equal(edited.id, saved.id);
  assert.equal(edited.message, 'Przerwa');
  assert.equal(getClosures().filter((c) => c.id === saved.id).length, 1);
  assert.deepEqual(closureDays(getClosures().find((c) => c.id === saved.id)), { first: plusDays(30), last: plusDays(31) });
  // po przesunięciu na +30 dni najbliższe dla masaży w 14 dniach to najwcześniejsze z danych przykładowych (święta albo szkolenie +10),
  // a dla wszystkich — najwcześniejszy początek z całej listy (zwykle sauna jutro)
  const soon = (list) => list.filter((c) => Date.parse(c.end) > Date.now() && Date.parse(c.start) < Date.now() + 14 * DAY).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  assert.equal(nearestClosure(getClosures(), 'massage', new Date(), 14).id, soon(getClosures().filter((c) => c.id.startsWith('demo-')))[0].id);
  assert.equal(nearestClosure(getClosures(), 'any', new Date(), 14).start, soon(getClosures())[0].start);
  await deleteClosure(saved.id);
  await deleteClosure(s.id);
  assert.equal(getClosures().length, 2);
  await assert.rejects(deleteClosure(saved.id), /Nie ma takiego/);
  assert.ok(today < plusDays(1));
});

console.log(`${ok}/${ok} OK`);
