// Resources (0081): validation with the same messages as the database, demo mode, parsing.
// Run: node --experimental-strip-types --import ./tests/register.mjs tests/resources.test.mjs
import assert from 'node:assert/strict';
globalThis.__ZAPIECEK_MODE__ = 'demo';
const { initBackend } = await import('../src/backend.ts');
await initBackend();
const R = await import('../src/resources.ts');
const { getCatalog } = await import('../src/catalog.ts');
const ok = (n) => console.log('OK', n);
const fails = (p, message) => assert.rejects(p, (e) => { assert.equal(e.message, message); return true; });
const names = (d, kind) => d.items.filter((x) => x.kind === kind).map((x) => x.name);
const byName = (d, name) => d.items.find((x) => x.name === name);

assert.deepEqual(R.KINDS, ['massage_room', 'sauna', 'other']);
assert.deepEqual(R.KIND_LABEL, { massage_room: 'Gabinet masażu', sauna: 'Sauna', other: 'Inne (jacuzzi, balia…)' }); ok('1 rodzaje i etykiety');

const NAME = 'Nazwa: od 2 do 40 znaków.', CAP = 'Pojemność: wpisz liczbę od 1 do 200.', BUF = 'Czas sprzątania: od 0 do 600 minut.';
for (const name of ['', ' a ', 'x'.repeat(41)]) assert.equal(R.resourceProblem({ name }), NAME);
assert.equal(R.resourceProblem({ name: ' ab ' }), null); assert.equal(R.resourceProblem({ name: 'x'.repeat(40) }), null); ok('2 nazwa: 2–40 znaków po obcięciu spacji');
for (const capacity of [0, 201, 1.5, NaN, null]) assert.equal(R.resourceProblem({ name: 'Balia', capacity }), CAP);
for (const capacity of [1, 200, undefined]) assert.equal(R.resourceProblem({ name: 'Balia', capacity }), null); ok('3 pojemność: 1–200, liczba całkowita');
for (const bufferMin of [-1, 601, 2.5, NaN, null]) assert.equal(R.resourceProblem({ name: 'Balia', bufferMin }), BUF);
for (const bufferMin of [0, 600, undefined]) assert.equal(R.resourceProblem({ name: 'Balia', bufferMin }), null); ok('4 sprzątanie: 0–600 minut');

for (const [t, v] of [['', null], ['  ', null], ['15', 15], [' 0 ', 0]]) assert.equal(R.numberFromText(t), v);
for (const t of ['', '1,5', '1.5', 'x', '-3']) assert.equal(R.resourceProblem({ name: 'Balia', capacity: R.numberFromText(t) }), CAP); ok('4a pole liczbowe: puste i ułamek to błąd, nie poprzednia liczba');

let d = await R.loadResources();
assert.deepEqual(d.items.map((x) => [x.id, x.kind, x.name, x.futureVisits]), [['g1', 'massage_room', 'Gabinet 1', 1], ['g2', 'massage_room', 'Gabinet 2', 0], ['sauna-sucha', 'sauna', 'Sauna sucha', 0]]);
assert.equal(byName(d, 'Sauna sucha').capacity, 15); assert.deepEqual(byName(d, 'Sauna sucha').packages, ['dry']); ok('5 dane przykładowe: dwa gabinety i sauna z cennika');

d = await R.saveResource({ kind: 'massage_room', name: '  Gabinet 3 ', bufferMin: 20 });
const g3 = byName(d, 'Gabinet 3');
assert.deepEqual([g3.capacity, g3.bufferMin, g3.sort, g3.parentId, g3.active], [1, 20, 3, d.venue.id, true]);
assert.deepEqual(getCatalog().rooms.at(-1), { id: g3.id, name: 'Gabinet 3', bufferMin: 20 }); ok('6 nowy gabinet: na końcu, od razu w katalogu');
d = await R.saveResource({ kind: 'other', name: 'Jacuzzi', capacity: 6 });
assert.equal(byName(d, 'Jacuzzi').parentId, d.zone.id);
assert.deepEqual(getCatalog().saunas.map((s) => [s.name, s.kind, s.capacity]).sort(), [['Jacuzzi', 'other', 6], ['Sauna sucha', 'sauna', 15]]); ok('7 jacuzzi: w strefie saun i na liście saun w katalogu');

await fails(R.saveResource({ kind: 'sauna', name: 'GABINET 1' }), 'Taki zasób już jest.');
await fails(R.saveResource({ id: 'g2', name: 'gabinet 1' }), 'Taki zasób już jest.');
await fails(R.saveResource({ kind: 'zone', name: 'Strefa' }), 'Nieznany rodzaj zasobu.');
await fails(R.saveResource({ name: 'Bez rodzaju' }), 'Nieznany rodzaj zasobu.');
await fails(R.saveResource({ id: 'g2', kind: 'sauna', name: 'Gabinet 2' }), 'Rodzaju zasobu nie da się zmienić.');
await fails(R.saveResource({ id: 'brak', name: 'Gabinet 9' }), 'Nie ma takiego zasobu.');
await fails(R.saveResource({ id: 'g2', name: 'Gabinet 2', capacity: 0 }), CAP); ok('8 zapis odrzucony tymi samymi słowami co w bazie');
d = await R.saveResource({ id: 'g2', name: 'Gabinet zielony' });
assert.deepEqual([byName(d, 'Gabinet zielony').id, byName(d, 'Gabinet zielony').bufferMin], ['g2', 15]);
d = await R.saveResource({ id: 'g2', name: 'GABINET ZIELONY' }); assert.ok(byName(d, 'GABINET ZIELONY')); ok('9 zmiana nazwy: reszta bez zmian, własna nazwa to nie duplikat');

d = await R.moveResource('g2', -1); assert.deepEqual(names(d, 'massage_room'), ['GABINET ZIELONY', 'Gabinet 1', 'Gabinet 3']);
assert.deepEqual(getCatalog().rooms.map((r) => r.id), ['g2', 'g1', g3.id]);
d = await R.moveResource('g2', -1); assert.deepEqual(names(d, 'massage_room'), ['GABINET ZIELONY', 'Gabinet 1', 'Gabinet 3']);
d = await R.moveResource(g3.id, 1); assert.equal(names(d, 'massage_room').at(-1), 'Gabinet 3'); ok('10 kolejność: zamiana z sąsiadem, na brzegu nic, katalog tak samo');

await fails(R.archiveResource('g1', false), 'Na ten gabinet są jeszcze 1 wizyt. Przenieś je albo odwołaj.');
await fails(R.archiveResource(d.venue.id, false), 'Tego zasobu nie da się ukryć.'); await fails(R.archiveResource(d.zone.id, false), 'Tego zasobu nie da się ukryć.');
await fails(R.archiveResource('brak', false), 'Nie ma takiego zasobu.'); ok('11 ukrycie odrzucone: przyszłe wizyty, cały obiekt, strefa');

let a = await R.archiveResource('sauna-sucha', false);
assert.deepEqual(a.unlinkedPackages, ['dry']); assert.equal(byName(a.data, 'Sauna sucha').active, false); assert.deepEqual(byName(a.data, 'Sauna sucha').packages, []);
assert.ok(!getCatalog().saunas.some((s) => s.id === 'sauna-sucha')); ok('12 ukrycie sauny odpina pozycję cennika');
a = await R.archiveResource('sauna-sucha', true);
assert.deepEqual(a.unlinkedPackages, []); assert.equal(byName(a.data, 'Sauna sucha').active, true); ok('13 przywrócenie; powiązanie nie wraca samo');
{
  const { loadRentalAdmin, saveRentalAdmin } = await import('../src/rental.ts');
  const linkOf = (s) => s.packages.find((x) => x.key === 'jacuzzi').resourceId;
  const s = await loadRentalAdmin(), jacuzzi = byName(await R.loadResources(), 'Jacuzzi').id;
  assert.equal(s.packages.find((x) => x.key === 'dry').resourceId, null); // cleared by hiding the sauna
  await saveRentalAdmin({ ...s, packages: s.packages.map((x) => (x.key === 'jacuzzi' ? { ...x, resourceId: jacuzzi } : x)) });
  assert.deepEqual(byName(await R.loadResources(), 'Jacuzzi').packages, ['jacuzzi']);
  assert.deepEqual((await R.archiveResource(jacuzzi, false)).unlinkedPackages, ['jacuzzi']); assert.equal(linkOf(await loadRentalAdmin()), null);
  ok('13a przykład: Zasoby i cennik wynajmu pokazują to samo powiązanie');
}

await R.archiveResource(g3.id, false);
await R.saveResource({ kind: 'massage_room', name: 'gabinet 3' });
await fails(R.archiveResource(g3.id, true), 'Taki zasób już jest.');
d = await R.saveResource({ id: g3.id, name: 'Gabinet 4', active: true });
assert.equal(byName(d, 'Gabinet 4').active, true); ok('14 przywrócenie sprawdza nazwę; z nową nazwą przechodzi');

// The last room: the first demo room always has a visit, so this rule needs a second copy of the module that starts with no rooms.
{
  const { setDemoResources } = await import('../src/catalog.ts');
  setDemoResources([], []);
  const F = await import('../src/resources.ts?fresh');
  const one = byName(await F.saveResource({ kind: 'massage_room', name: 'Pierwszy' }), 'Pierwszy');
  await fails(F.archiveResource(one.id, false), 'Musi zostać przynajmniej jeden gabinet.');
  await F.saveResource({ kind: 'massage_room', name: 'Drugi' });
  assert.equal(byName((await F.archiveResource(one.id, false)).data, 'Pierwszy').active, false);
  await fails(F.archiveResource(byName(await F.loadResources(), 'Drugi').id, false), 'Musi zostać przynajmniej jeden gabinet.');
  ok('15 ostatni widoczny gabinet zostaje; ukryte się nie liczą');
}

const p = R.parseResources({ venue: { id: 'v', name: 'Cały obiekt' }, zone: { id: 'z', name: 'Strefa saun', capacity: 23 },
  items: [{ id: 'r', kind: 'other', name: 'Balia', capacity: 4, bufferMin: 0, active: false, sort: 2, parentId: 'z', futureVisits: 0, packages: ['jacuzzi'] }] });
assert.deepEqual(p.items[0], { id: 'r', kind: 'other', name: 'Balia', capacity: 4, bufferMin: 0, active: false, sort: 2, parentId: 'z', futureVisits: 0, packages: ['jacuzzi'] });
assert.equal(p.zone.capacity, 23); assert.deepEqual(R.parseResources(null).items, []); ok('16 odczyt z bazy');
