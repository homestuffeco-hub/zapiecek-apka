// node --experimental-strip-types --import ./tests/register.mjs tests/clients.test.mjs
// Klienci masażysty (0074, edycja na maxa M6): stały klient, linia wizyt, szukanie, podgląd notatki, ustawienia;
// tryb przykładowy zachowuje się jak baza (notatki, udostępnianie właścicielowi, próg stałego klienta).
import assert from 'node:assert/strict';
globalThis.__ZAPIECEK_MODE__ = 'demo';
const { initBackend } = await import('../src/backend.ts');
await initBackend();
const { NOTE_MAX, REGULAR_MAX, REGULAR_MIN, filterClients, isRegular, loadTherapistClients, notePreview, plDate, prefsProblem, saveClientNote, saveClientPrefs, visitsLine } = await import('../src/clients.ts');

let ok = 0;
const t = (name, fn) => { fn(); ok++; console.log('ok', name); };
const ta = async (name, fn) => { await fn(); ok++; console.log('ok', name); };

t('stałe: notatka do 2000 znaków, próg stałego klienta 1–100', () => {
  assert.equal(NOTE_MAX, 2000);
  assert.equal(REGULAR_MIN, 1);
  assert.equal(REGULAR_MAX, 100);
});
t('stały klient: od progu w górę; próg poniżej 1 albo nieczytelny liczy się jak 1', () => {
  assert.equal(isRegular(6, 5), true);
  assert.equal(isRegular(5, 5), true);
  assert.equal(isRegular(4, 5), false);
  assert.equal(isRegular(1, 0), true);
  assert.equal(isRegular(0, 1), false);
  assert.equal(isRegular(3, NaN), true);
});
t('daty po polsku: sam dzień, znacznik czasu, śmieci', () => {
  assert.equal(plDate('2026-12-10'), '10.12.2026');
  assert.equal(plDate('2026-12-31T12:00:00.000Z'), '31.12.2026');
  assert.equal(plDate(null), null);
  assert.equal(plDate(''), null);
  assert.equal(plDate('wczoraj'), null);
});
t('linia wizyt: odmiana, obie daty, brakujące części pomijane', () => {
  assert.equal(visitsLine({ visits: 6, lastVisit: '2026-12-10T11:00:00.000Z', nextVisit: '2026-12-31T12:00:00.000Z' }), '6 wizyt · ostatnia 10.12.2026 · następna 31.12.2026');
  assert.equal(visitsLine({ visits: 1, lastVisit: '2026-12-10', nextVisit: null }), '1 wizyta · ostatnia 10.12.2026');
  assert.equal(visitsLine({ visits: 2, lastVisit: null, nextVisit: '2027-01-05' }), '2 wizyty · następna 05.01.2027');
  assert.equal(visitsLine({ visits: 22, lastVisit: null, nextVisit: null }), '22 wizyty');
  assert.equal(visitsLine({ visits: 0, lastVisit: 'zły zapis', nextVisit: null }), '0 wizyt');
});

const list = [
  { clientId: 'a', name: 'Ala Kowalska', phone: '+48 600 100 200', regular: true },
  { clientId: 'b', name: 'Ola Nowak', phone: '600300400', regular: false },
  { clientId: 'c', name: 'Jan Wiśniewski', phone: null, regular: false },
];
const ids = (xs) => xs.map((x) => x.clientId);
t('szukanie: imię bez polskich znaków i wielkości liter, telefon ze spacjami, puste = wszyscy', () => {
  assert.deepEqual(ids(filterClients(list, '')), ['a', 'b', 'c']);
  assert.deepEqual(ids(filterClients(list, '  ')), ['a', 'b', 'c']);
  assert.deepEqual(ids(filterClients(list, 'ALA')), ['a']);
  assert.deepEqual(ids(filterClients(list, 'wisniew')), ['c'], 'bez polskich znaków');
  assert.deepEqual(ids(filterClients(list, 'ala kow')), ['a'], 'imię i nazwisko razem');
  assert.deepEqual(ids(filterClients(list, '600 100')), ['a'], 'telefon ze spacjami');
  assert.deepEqual(ids(filterClients(list, '300400')), ['b']);
  assert.deepEqual(ids(filterClients(list, '600')), ['a', 'b'], 'wspólny początek numeru');
  assert.deepEqual(ids(filterClients(list, 'nikt')), []);
});
t('filtr „tylko stali” także razem z szukaniem', () => {
  assert.deepEqual(ids(filterClients(list, '', 'regular')), ['a']);
  assert.deepEqual(ids(filterClients(list, '600', 'regular')), ['a']);
  assert.deepEqual(ids(filterClients(list, 'ola', 'regular')), []);
  assert.deepEqual(ids(filterClients(list, '', 'all')), ['a', 'b', 'c']);
});
t('podgląd notatki: jedna linia, najwyżej 90 znaków, cięcie na słowie z wielokropkiem', () => {
  assert.equal(notePreview('Woli mocniejszy masaż pleców.'), 'Woli mocniejszy masaż pleców.');
  assert.equal(notePreview('  Pierwsza linia\n\nDruga   linia  '), 'Pierwsza linia Druga linia');
  const long = 'Bardzo długa notatka o kliencie, '.repeat(6);
  const p = notePreview(long);
  assert.ok(p.length <= 90, `długość ${p.length}`);
  assert.ok(p.endsWith('…'));
  assert.ok(!p.endsWith(' …'), 'bez spacji przed wielokropkiem');
  assert.ok(long.replace(/\s+/g, ' ').startsWith(p.slice(0, -1)), 'początek bez zmian');
  assert.equal(notePreview('abcdefghij', 5), 'abcd…', 'bez spacji: twarde cięcie');
  assert.equal(notePreview('abc def ghij', 8), 'abc def…', 'cięcie na granicy słowa');
});
t('ustawienia: próg to cała liczba 1–100, brak progu = bez uwag', () => {
  assert.equal(prefsProblem({ regularFrom: 1 }), null);
  assert.equal(prefsProblem({ regularFrom: 100 }), null);
  assert.equal(prefsProblem({}), null);
  assert.equal(prefsProblem({ regularFrom: null }), null);
  for (const bad of [0, 101, 2.5, NaN, -3]) assert.match(prefsProblem({ regularFrom: bad }) ?? '', /od 1 do 100/, String(bad));
});

// ===== tryb przykładowy: ten sam zestaw zasad co baza
await ta('tryb przykładowy: masażysta widzi 3 klientów, Alę jako stałą z notatką', async () => {
  const page = await loadTherapistClients();
  assert.equal(page.clients.length, 3);
  assert.equal(page.total, 3);
  assert.equal(page.canSeeNotes, true);
  assert.equal(page.canEditShare, true);
  assert.deepEqual(page.settings, { regularFrom: 5, shareNotes: true });
  const ala = page.clients.find((c) => c.name === 'Ala Kowalska');
  assert.equal(ala.visits, 6);
  assert.equal(ala.regular, true);
  assert.equal(ala.note, 'Woli mocniejszy masaż pleców.');
  assert.ok(ala.lastVisit && ala.nextVisit && ala.noteUpdatedAt);
  assert.match(visitsLine(ala), /^6 wizyt · ostatnia \d\d\.\d\d\.\d{4} · następna \d\d\.\d\d\.\d{4}$/);
  const ola = page.clients.find((c) => c.name === 'Ola Nowak');
  assert.equal(ola.visits, 2);
  assert.equal(ola.regular, false);
  assert.equal(ola.note, null);
  const jan = page.clients.find((c) => c.name === 'Jan Wiśniewski');
  assert.equal(jan.visits, 1);
  assert.equal(jan.phone, null);
  assert.equal(jan.nextVisit, null);
});
await ta('tryb przykładowy: szukanie i „tylko stali” w zapytaniu', async () => {
  assert.deepEqual((await loadTherapistClients({ only: 'regular' })).clients.map((c) => c.name), ['Ala Kowalska']);
  assert.deepEqual((await loadTherapistClients({ q: 'ola' })).clients.map((c) => c.name), ['Ola Nowak']);
  assert.equal((await loadTherapistClients({ q: 'ola' })).total, 3, 'total = wszyscy klienci, nie wynik szukania');
});
await ta('notatka: zapis, podmiana, usunięcie pustą', async () => {
  const r = await saveClientNote({ clientId: 'c-ola', note: '  Lubi ciepły olejek.  ' });
  assert.equal(r.clientId, 'c-ola');
  assert.equal(r.note, 'Lubi ciepły olejek.', 'bez spacji na końcach');
  assert.ok(typeof r.updatedAt === 'string');
  let ola = (await loadTherapistClients()).clients.find((c) => c.clientId === 'c-ola');
  assert.equal(ola.note, 'Lubi ciepły olejek.');
  assert.equal(ola.noteUpdatedAt, r.updatedAt);
  const r2 = await saveClientNote({ clientId: 'c-ola', note: 'Woli masaż stóp.' });
  assert.equal(r2.note, 'Woli masaż stóp.');
  const r3 = await saveClientNote({ clientId: 'c-ola', note: '   ' });
  assert.deepEqual(r3, { clientId: 'c-ola', note: null, updatedAt: null });
  ola = (await loadTherapistClients()).clients.find((c) => c.clientId === 'c-ola');
  assert.equal(ola.note, null);
  assert.equal(ola.noteUpdatedAt, null);
});
await ta('notatka: błędy po polsku jak w bazie', async () => {
  await assert.rejects(saveClientNote({ clientId: 'c-ola', note: 'x'.repeat(2001) }), /najwyżej 2000 znaków/);
  await assert.rejects(saveClientNote({ clientId: 'c-nikt', note: 'x' }), /nie miała wizyty/);
  assert.equal((await loadTherapistClients()).clients.find((c) => c.clientId === 'c-ola').note, null, 'nieudany zapis nic nie zmienia');
});
await ta('ustawienia: próg stałego klienta zmienia znaczki, złe liczby odrzucone', async () => {
  assert.deepEqual(await saveClientPrefs({ regularFrom: 2 }), { regularFrom: 2, shareNotes: true });
  const page = await loadTherapistClients();
  assert.equal(page.settings.regularFrom, 2);
  assert.deepEqual(page.clients.filter((c) => c.regular).map((c) => c.name), ['Ala Kowalska', 'Ola Nowak']);
  await assert.rejects(saveClientPrefs({ regularFrom: 0 }), /od 1 do 100/);
  await assert.rejects(saveClientPrefs({ regularFrom: 101 }), /od 1 do 100/);
  await assert.rejects(saveClientPrefs({ regularFrom: 2.5 }), /od 1 do 100/);
  assert.equal((await loadTherapistClients()).settings.regularFrom, 2, 'odrzucony zapis nic nie zmienia');
});
await ta('właściciel: notatki tylko, gdy masażysta udostępnia; o udostępnieniu decyduje masażysta', async () => {
  let owner = await loadTherapistClients({ id: 't1' });
  assert.equal(owner.canSeeNotes, true, 'udostępnione: właściciel widzi notatki');
  assert.equal(owner.canEditShare, false);
  assert.equal(owner.clients.find((c) => c.clientId === 'c-ala').note, 'Woli mocniejszy masaż pleców.');
  assert.deepEqual(await saveClientPrefs({ shareNotes: false }), { regularFrom: 2, shareNotes: false });
  owner = await loadTherapistClients({ id: 't1' });
  assert.equal(owner.canSeeNotes, false);
  assert.ok(owner.clients.every((c) => c.note === null && c.noteUpdatedAt === null), 'notatki schowane przed właścicielem');
  assert.equal(owner.clients.length, 3, 'lista klientów dalej widoczna');
  await assert.rejects(saveClientNote({ id: 't1', clientId: 'c-ala', note: 'podgląd' }), /nie udostępnia notatek/);
  await assert.rejects(saveClientPrefs({ id: 't1', shareNotes: true }), /Tylko masażysta decyduje/);
  assert.deepEqual(await saveClientPrefs({ id: 't1', regularFrom: 3 }), { regularFrom: 3, shareNotes: false }, 'próg właściciel może zmienić');
  const mine = await loadTherapistClients();
  assert.equal(mine.canSeeNotes, true, 'masażysta zawsze widzi swoje notatki');
  assert.equal(mine.clients.find((c) => c.clientId === 'c-ala').note, 'Woli mocniejszy masaż pleców.');
  assert.deepEqual(mine.clients.filter((c) => c.regular).map((c) => c.name), ['Ala Kowalska'], 'próg 3: Ola z 2 wizytami już nie jest stała');
  await saveClientPrefs({ shareNotes: true });
  owner = await loadTherapistClients({ id: 't1' });
  assert.equal(owner.canSeeNotes, true);
  const r = await saveClientNote({ id: 't1', clientId: 'c-jan', note: 'Pierwsza wizyta, pyta o karnet.' });
  assert.equal(r.note, 'Pierwsza wizyta, pyta o karnet.', 'przy udostępnieniu właściciel też pisze notatki');
});

console.log(`${ok}/${ok} OK`);
