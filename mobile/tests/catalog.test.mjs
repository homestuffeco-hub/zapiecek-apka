// Testy logiki Panelu (katalog) w trybie danych przykładowych.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/catalog.test.mjs
globalThis.__ZAPIECEK_MODE__ = 'demo';
import assert from 'node:assert/strict';
import { catalog, getCatalog, isBookable, offersVariant, priceFor, priceText, setTherapistPrice, therapistDoes, validateService } from '../src/catalog.ts';
const ok = (n) => console.log('OK', n);
const svc = (id) => getCatalog().services.find((s) => s.id === id);
const th = (id) => getCatalog().therapists.find((t) => t.id === id);

assert.equal(getCatalog().services.filter(isBookable).length, 13); ok('1 katalog startowy: 13 masaży w ofercie (+1 ukryty)');
assert.equal(getCatalog().therapists.length, 8); assert.equal(getCatalog().therapists.filter((t) => t.active).length, 3); ok('2 ośmiu masażystów, trzech aktywnych');
assert.deepEqual(validateService({ ...svc('s-relaks'), id: 'x', name: '  ' , variants: [] }), ['Wpisz nazwę masażu.', 'Dodaj przynajmniej jeden czas trwania.']); ok('3 walidacja: pusta nazwa i brak czasu');
assert.ok(validateService({ ...svc('s-relaks'), id: 'x', name: 'masaż RELAKSACYJNY' }).some((e) => e.includes('już istnieje'))); ok('4 walidacja: duplikat nazwy niezależnie od wielkości liter');
await catalog.saveService({ id: 's-nowy', categoryId: 'c-relaks', name: '  Masaż czekoladą ', short: 'Słodko', description: '', variants: [{ id: 'v1', minutes: 90, price: 250 }, { id: 'v2', minutes: 60, price: 180 }] });
assert.equal(svc('s-nowy').name, 'Masaż czekoladą'); assert.deepEqual(svc('s-nowy').variants.map((v) => v.minutes), [60, 90]); ok('5 dodanie: obcięte spacje, warianty posortowane');
assert.ok(therapistDoes(th('t-ania'), 's-nowy')); ok('6 nowy masaż: Ania (wszystkie masaże) robi go automatycznie');
await catalog.setTherapistDoes('t-siergiej', 's-nowy', false);
assert.equal(th('t-siergiej').allServices, false); assert.ok(!therapistDoes(th('t-siergiej'), 's-nowy')); assert.ok(therapistDoes(th('t-siergiej'), 's-relaks')); ok('7 wyłączenie jednego masażu Siergiejowi nie zabiera mu pozostałych');
await catalog.setTherapistDoes('t-siergiej', 's-nowy', true); assert.equal(th('t-siergiej').allServices, true); ok('8 po włączeniu z powrotem: znowu „wszystkie masaże”');
const order = () => getCatalog().services.filter((s) => s.categoryId === 'c-relaks').map((s) => s.id);
const before = order(); await catalog.moveService('s-aroma', -1); assert.equal(order()[0], 's-aroma'); await catalog.moveService('s-aroma', 1); assert.deepEqual(order(), before); ok('9 kolejność: w górę i z powrotem');
await catalog.moveService(before[0], -1); assert.deepEqual(order(), before); ok('10 pierwszy na liście nie ucieka wyżej');
await catalog.archiveService('s-swieca'); assert.ok(!isBookable(svc('s-swieca'))); await catalog.restoreService('s-swieca'); assert.equal(svc('s-swieca').visible, false); ok('11 usuń → archiwum; przywrócony wraca jako ukryty (do sprawdzenia)');
const copy = await catalog.duplicateService('s-relaks'); assert.equal(svc(copy).name, 'Masaż relaksacyjny (kopia)'); assert.notEqual(svc(copy).variants[0].id, svc('s-relaks').variants[0].id); ok('12 duplikat: nowa nazwa, nowe warianty, ukryty');
assert.equal(await catalog.addCategory('relaks'), 'Taka kategoria już jest.'); assert.equal(await catalog.addCategory('Dla par'), null); ok('13 kategorie: bez duplikatów');
await catalog.removeCategory('c-twarz'); assert.equal(svc('s-kobido').categoryId, null); ok('14 usunięcie kategorii nie kasuje masaży');
await catalog.saveTherapist({ ...th('t-nowy-4'), name: 'Kasia', active: true }); assert.equal(getCatalog().therapists.filter((t) => t.active).length, 4); ok('15 nowy masażysta: wpisz imię, włącz — gotowe');
assert.equal(await catalog.linkTherapistAccount('t-darek', ' darek@example.com '), 'linked'); assert.equal(th('t-darek').accountEmail, 'darek@example.com'); ok('16 powiązanie konta masażysty (bez spacji)');
assert.equal(await catalog.linkTherapistAccount('t-darek', ''), 'unlinked'); assert.equal(th('t-darek').accountEmail, null); ok('17 odłączenie konta');
// cennik masażysty (0025)
const v60 = svc('s-relaks').variants[0], v90 = svc('s-relaks').variants[1];
await setTherapistPrice('t-ania', v60.id, true, 150); await setTherapistPrice('t-ania', v90.id, false, null);
assert.equal(priceFor(th('t-ania'), v60), 150); assert.equal(priceFor(th('t-siergiej'), v60), 170); assert.equal(offersVariant(th('t-ania'), v90), false);
ok('18 cennik masażysty: własna cena 60 min, bez 90 min, inni bez zmian');
assert.equal(priceText([th('t-ania'), th('t-siergiej')], v60), '150–170 zł'); assert.equal(priceText([th('t-ania')], v60), '150 zł');
assert.equal(priceText([th('t-ania'), th('t-siergiej')], v90), '240 zł'); ok('19 „Dowolna osoba”: zakres cen; 90 min tylko u tych, którzy robią');
await setTherapistPrice('t-ania', v60.id, true, null); assert.equal(priceFor(th('t-ania'), v60), 170); assert.ok(!th('t-ania').prices[v60.id]);
await assert.rejects(setTherapistPrice('t-ania', v60.id, true, -1), /od 0 do 5000/); ok('20 pusta cena = cena Zapiecka; ujemna odrzucona');
// 0058: własny masaż i własny czas masażysty
{
  const M = await import('../src/catalog.ts');
  const ann = getCatalog().therapists.find((t) => t.id === 't-ania'), ser = getCatalog().therapists.find((t) => t.id === 't-siergiej');
  getCatalog().services.push({ id: 's-own', providerId: 't-ania', categoryId: null, name: 'Masaż miodem', short: 'a', description: 'b', variants: [{ id: 'v-own', minutes: 60, price: 220 }] });
  assert.ok(therapistDoes(ann, 's-own')); assert.ok(!therapistDoes(ser, 's-own')); assert.equal(M.serviceLabel(getCatalog().services.at(-1)), 'Masaż miodem · u: Ania');
  const v = { id: 'v-75', minutes: 75, price: 190, providerId: 't-ania' };
  assert.ok(offersVariant(ann, v)); assert.ok(!offersVariant(ser, v));
  const shared = getCatalog().services.find((s) => s.id === 's-relaks');
  assert.equal(M.serviceText(shared, { ...ann, texts: { 's-relaks': { short: 'Moje', description: '' } } }).short, 'Moje'); assert.equal(M.serviceText(shared, { ...ann, texts: { 's-relaks': { short: 'Moje', description: '' } } }).description, shared.description);
  assert.deepEqual(validateService({ id: 'x', providerId: 't-siergiej', categoryId: null, name: 'Masaż miodem', short: '', description: '', variants: [{ id: 'v', minutes: 60, price: 1 }] }), []);
  ok('20 własny masaż, czas i opis: tylko u autora, ta sama nazwa u kogoś innego dozwolona');
  // saunas (0081)
  assert.deepEqual(getCatalog().saunas.map((s) => s.name), ['Sauna sucha']);
  assert.deepEqual(M.parseSaunas(undefined), []); assert.deepEqual(M.parseSaunas({}), []);
  assert.deepEqual(M.parseSaunas([{ id: 'b', name: 'Mokra', kind: 'sauna', capacity: '6' }, null, { id: 'x', name: 'Gabinet', kind: 'massage_room' }, { id: 'a', name: 'Balia', kind: 'other', capacity: 4 }]),
    [{ id: 'b', name: 'Mokra', kind: 'sauna', capacity: 6 }, { id: 'a', name: 'Balia', kind: 'other', capacity: 4 }]);
  ok('21 sauny w katalogu: kolejność z bazy, starsza baza = pusta lista');
}
