// node --experimental-strip-types --import ./tests/register.mjs tests/therapist-extras.test.mjs
// Profil masażysty: języki, certyfikaty, specjalizacje, galeria (migracja 0074, edycja na maxa, M5).
import assert from 'node:assert/strict';
import {
  LANGUAGES, MAX_CERTIFICATES, MAX_GALLERY, MAX_SPECIALTIES, addSpecialty, certificateLine, certificateProblem, cleanCertificates, cleanStrings,
  extrasProblem, languageName, languagesOf, speaks, speaksLine, specialtyProblem,
} from '../src/therapist-extras.ts';

let ok = 0;
const t = (name, fn) => { fn(); ok++; console.log('ok', name); };

t('lista języków: 11 kodów, każdy z nazwą i formą „po …”', () => {
  assert.deepEqual(LANGUAGES.map((l) => l.code), ['pl', 'en', 'de', 'uk', 'ru', 'be', 'lt', 'fr', 'es', 'it', 'cs']);
  assert.ok(LANGUAGES.every((l) => l.name && l.speaks.startsWith('po ')));
  assert.equal(languageName('en'), 'angielski');
  assert.equal(languageName('xx'), 'xx', 'nieznany kod pokazany jak jest');
});
t('zdanie „Mówi po…”: jeden, dwa, trzy języki; puste i nieznane kody', () => {
  assert.equal(speaksLine([]), '');
  assert.equal(speaksLine(undefined), '');
  assert.equal(speaksLine(['pl']), 'Mówi po polsku');
  assert.equal(speaksLine(['pl', 'en']), 'Mówi po polsku i angielsku');
  assert.equal(speaksLine(['pl', 'en', 'de']), 'Mówi po polsku, angielsku i niemiecku');
  assert.equal(speaksLine(['xx', 'pl', 'pl']), 'Mówi po polsku', 'nieznane pominięte, powtórka liczona raz');
  assert.equal(speaksLine(['en', 'pl']), 'Mówi po polsku i angielsku', 'kolejność jak na liście języków, polski pierwszy');
});
t('języki obsady: każdy raz, w kolejności listy, bez śmieci', () => {
  assert.deepEqual(languagesOf([{ languages: ['en', 'pl'] }, { languages: ['de', 'en'] }, {}, { languages: null }, { languages: ['xx'] }]), ['pl', 'en', 'de']);
  assert.deepEqual(languagesOf([]), []);
});
t('speaks: brak wyboru = każdy pasuje, inaczej tylko kto ma kod', () => {
  const ania = { languages: ['pl', 'en'] };
  assert.equal(speaks(ania, null), true);
  assert.equal(speaks(ania, undefined), true);
  assert.equal(speaks(ania, 'en'), true);
  assert.equal(speaks(ania, 'de'), false);
  assert.equal(speaks({}, 'pl'), false, 'bez listy języków nie pasuje do wybranego');
  assert.equal(speaks({}, null), true);
});
t('certyfikat: nazwa 1–80, rok 1950..przyszły rok albo pusty', () => {
  assert.equal(certificateProblem({ name: 'Kurs', year: 2021, photo: null }, 2026), null);
  assert.equal(certificateProblem({ name: 'Kurs', year: null, photo: null }, 2026), null);
  assert.equal(certificateProblem({ name: 'Kurs', year: 2027, photo: null }, 2026), null, 'przyszły rok dozwolony (kurs w toku)');
  assert.match(certificateProblem({ name: '  ', year: null, photo: null }, 2026), /nazwę/);
  assert.match(certificateProblem({ name: 'x'.repeat(81), year: null, photo: null }, 2026), /80/);
  assert.equal(certificateProblem({ name: 'x'.repeat(80), year: null, photo: null }, 2026), null);
  assert.match(certificateProblem({ name: 'Kurs', year: 1949, photo: null }, 2026), /1950 do 2027/);
  assert.match(certificateProblem({ name: 'Kurs', year: 2028, photo: null }, 2026), /1950 do 2027/);
  assert.match(certificateProblem({ name: 'Kurs', year: 2020.5, photo: null }, 2026), /Rok/);
});
t('wiersz certyfikatu: „Nazwa · rok” albo sama nazwa', () => {
  assert.equal(certificateLine({ name: 'Kurs', year: 2021, photo: null }), 'Kurs · 2021');
  assert.equal(certificateLine({ name: 'Kurs', year: null, photo: 'providers/x/document-1.jpg' }), 'Kurs');
});
t('specjalizacja: 2–40 znaków po obcięciu spacji', () => {
  assert.equal(specialtyProblem(' masaż sportowy '), null);
  assert.match(specialtyProblem(''), /Wpisz/);
  assert.match(specialtyProblem(' a '), /krótka/);
  assert.match(specialtyProblem('x'.repeat(41)), /40/);
  assert.equal(specialtyProblem('x'.repeat(40)), null);
});
t('dodanie specjalizacji: obcina spacje, bez powtórek (wielkość liter), najwyżej 15', () => {
  const a = addSpecialty([], '  masaż   sportowy ');
  assert.deepEqual(a, { list: ['masaż sportowy'], problem: null });
  const dup = addSpecialty(a.list, 'MASAŻ Sportowy');
  assert.deepEqual(dup.list, ['masaż sportowy']); assert.match(dup.problem, /już jest/);
  const bad = addSpecialty(a.list, 'x');
  assert.deepEqual(bad.list, ['masaż sportowy']); assert.match(bad.problem, /krótka/);
  const full = Array.from({ length: MAX_SPECIALTIES }, (_, i) => `spec ${i}`);
  const over = addSpecialty(full, 'jeszcze jedna');
  assert.equal(over.list.length, MAX_SPECIALTIES); assert.match(over.problem, /15/);
  assert.equal(addSpecialty(full.slice(1), 'jeszcze jedna').problem, null, 'czternaście + jedna = komplet');
});
t('cały profil przed zapisem: limity 30 / 20 / 15, każdy wpis sprawdzony, języki tylko z listy', () => {
  const fine = { gallery: ['providers/x/gallery-1.jpg'], certificates: [{ name: 'Kurs', year: null, photo: null }], specialties: ['masaż sportowy'], languages: ['pl', 'en'] };
  assert.equal(extrasProblem(fine, 2026), null);
  assert.equal(extrasProblem({ gallery: [], certificates: [], specialties: [], languages: [] }, 2026), null, 'puste listy w porządku');
  assert.match(extrasProblem({ ...fine, gallery: Array.from({ length: MAX_GALLERY + 1 }, (_, i) => `${i}.jpg`) }, 2026), /30/);
  assert.equal(extrasProblem({ ...fine, gallery: Array.from({ length: MAX_GALLERY }, (_, i) => `${i}.jpg`) }, 2026), null);
  assert.match(extrasProblem({ ...fine, certificates: Array.from({ length: MAX_CERTIFICATES + 1 }, () => ({ name: 'K', year: null, photo: null })) }, 2026), /20/);
  assert.match(extrasProblem({ ...fine, certificates: [{ name: '', year: null, photo: null }] }, 2026), /nazwę/);
  assert.match(extrasProblem({ ...fine, certificates: [{ name: 'K', year: 1900, photo: null }] }, 2026), /Rok/);
  assert.match(extrasProblem({ ...fine, specialties: Array.from({ length: MAX_SPECIALTIES + 1 }, (_, i) => `spec ${i}`) }, 2026), /15/);
  assert.match(extrasProblem({ ...fine, specialties: ['a'] }, 2026), /krótka/);
  assert.match(extrasProblem({ ...fine, languages: ['pl', 'xx'] }, 2026), /języki/i);
});
t('dane z bazy albo starej pamięci: brak pól = [], śmieci odrzucone', () => {
  assert.deepEqual(cleanStrings(undefined), []);
  assert.deepEqual(cleanStrings('pl'), []);
  assert.deepEqual(cleanStrings(['pl', 3, '', '  ', null, 'en']), ['pl', 'en']);
  assert.deepEqual(cleanCertificates(null), []);
  assert.deepEqual(cleanCertificates({ name: 'Kurs' }), []);
  assert.deepEqual(
    cleanCertificates([{ name: ' Kurs ', year: 2021, photo: 'providers/x/document-1.jpg' }, { name: 'Dyplom', year: '2019' }, { name: 'Bez roku', year: 'kiedyś', photo: '' }, { year: 2020 }, 'x', null, { name: '' }]),
    [{ name: 'Kurs', year: 2021, photo: 'providers/x/document-1.jpg' }, { name: 'Dyplom', year: 2019, photo: null }, { name: 'Bez roku', year: null, photo: null }]);
});

console.log(`${ok}/${ok} OK`);
