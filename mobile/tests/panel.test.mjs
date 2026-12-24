// node --experimental-strip-types --import ./tests/register.mjs tests/panel.test.mjs
// Panel właściciela (uwaga Pawła nr 35): grupy, szukanie, zapamiętane zwinięcie.
import assert from 'node:assert/strict';
import { EMPTY_LAYOUT, PANEL_GROUPS, applyLayout, defaultOpen, filterTiles, groupTiles, isDefaultLayout, isOpen, moveTile, norm, ownerTiles, parseLayout, parseSaved, togglePin, waitingLabel } from '../src/panel-layout.ts';

let ok = 0;
const t = (name, fn) => { fn(); ok++; console.log('ok', name); };

const counts = {
  services: 15, therapists: 3, categories: 4, breakMin: 30, newInquiries: 2,
  passes: { pending: 1, active: 4 },
  sauna: { price: null, capacity: 23 }, events: 3, posts: 2, articles: 4, payments: 0,
};
const tiles = ownerTiles(counts);
const groups = groupTiles(tiles);
const where = (label) => groups.find((g) => g.tiles.some((x) => x.label.startsWith(label)))?.id;

t('każdy kafelek w dokładnie jednej grupie', () => {
  const all = groups.flatMap((g) => g.tiles);
  assert.equal(all.length, tiles.length);
  assert.equal(new Set(all).size, tiles.length);
  for (const x of tiles) assert.equal(groups.filter((g) => g.tiles.includes(x)).length, 1, x.label);
});
t('grupy w ustalonej kolejności, żadna pusta („Przypięte” bez przypiętych znika)', () => {
  assert.deepEqual(groups.map((g) => g.title), ['Dziś', 'Oferta i ceny', 'Klienci', 'Treści i wygląd']);
  assert.deepEqual(groups.map((g) => g.id), PANEL_GROUPS.map((g) => g.id).filter((id) => id !== 'moje'));
  assert.equal(PANEL_GROUPS[0].id, 'moje');
});
t('każdy ekran ma jeden kafelek', () => assert.equal(new Set(tiles.map((x) => x.to)).size, tiles.length));
t('kafelki trafiają tam, gdzie ustalono', () => {
  assert.equal(where('Plan dnia'), 'dzis');
  assert.equal(where('Karnety'), 'dzis');
  assert.equal(where('Grafik masażystów'), 'oferta');
  assert.equal(where('Kalendarz Google'), 'oferta');
  assert.equal(where('Promocje'), 'oferta');
  assert.equal(where('Forum'), 'klienci');
  assert.equal(where('Wygląd'), 'tresci');
});
t('liczba czekających w grupie = nowe zapytania + karnety do opłacenia', () => {
  assert.equal(groups.find((g) => g.id === 'dzis').waiting, 3);
  assert.equal(groups.find((g) => g.id === 'oferta').waiting, 0);
});
t('wpłaty online do wyjaśnienia: czerwony kafelek w „Dziś”', () => {
  const tile = (n) => ownerTiles({ ...counts, payments: n }).find((x) => x.to === '/admin/platnosci');
  assert.deepEqual([tile(null).sub, tile(null).alert], ['BLIK, karta, zwroty', 0]);
  assert.deepEqual([tile(1).sub, tile(1).alert], ['1 wpłata do wyjaśnienia', 1]);
  assert.equal(tile(2).sub, '2 wpłaty do wyjaśnienia');
  assert.ok(tile(125).sub.length <= 28);
  assert.equal(groupTiles(ownerTiles({ ...counts, payments: 2 })).find((g) => g.id === 'dzis').waiting, 5);
});
t('etykieta czekających po polsku', () => {
  assert.equal(waitingLabel(0), '');
  assert.equal(waitingLabel(1), '1 nowe');
  assert.equal(waitingLabel(2), '2 nowe');
  assert.equal(waitingLabel(5), '5 nowych');
  assert.equal(waitingLabel(22), '22 nowe');
});
t('podpisy z poprawną odmianą', () => {
  const sub = (label) => tiles.find((x) => x.label.startsWith(label)).sub;
  assert.equal(sub('Kategorie'), '4 grupy');
  assert.equal(sub('Zapytania'), '2 nowe');
  assert.equal(sub('Karnety'), '1 do opłacenia');
  assert.equal(ownerTiles({ ...counts, passes: { pending: 0, active: 4 } }).find((x) => x.to === '/admin/karnety').sub, '4 aktywne · odbij wejście');
  assert.equal(ownerTiles({ ...counts, categories: 1 }).find((x) => x.label === 'Kategorie').sub, '1 grupa');
});
t('podpisy krótkie (2 linie przy dużej czcionce)', () => {
  for (const x of tiles) assert.ok(x.sub.length <= 28, `${x.label}: „${x.sub}”`);
});
t('sauna: kafelek „Godziny pracy sauny”, bez czerwonego ponaglania o cenę (uwaga nr 40)', () => {
  const s = tiles.find((x) => x.to === '/admin/sauna');
  assert.equal(s.label, 'Godziny pracy sauny');
  assert.equal(s.sub, 'dni i godziny · limit 23');
  assert.ok(!s.warn && !s.alert);
});
t('bez danych z bazy kafelki i tak są', () => {
  const empty = ownerTiles({ ...counts, passes: null, sauna: null, newInquiries: 0 });
  assert.equal(empty.length, tiles.length);
  assert.equal(groupTiles(empty).reduce((s, g) => s + g.waiting, 0), 0);
});

t('normalizacja: wielkość liter i polskie znaki', () => {
  assert.equal(norm('  Łąka   Żółć  '), 'laka zolc');
  assert.equal(norm('WYŁĄCZNOŚĆ'), 'wylacznosc');
});
t('szukanie „karnety”, „Kąrnety”, „KARNETY” daje to samo', () => {
  const a = filterTiles(tiles, 'karnety');
  assert.deepEqual(a.map((x) => x.to), ['/admin/karnety']);
  assert.deepEqual(filterTiles(tiles, 'Kąrnety'), a);
  assert.deepEqual(filterTiles(tiles, 'KARNETY'), a);
  assert.deepEqual(filterTiles(tiles, '  karnety '), a);
});
t('szukanie bez polskich znaków i w podpisie', () => {
  assert.deepEqual(filterTiles(tiles, 'wylacznosc').map((x) => x.label), ['Sauna na wyłączność']);
  assert.deepEqual(filterTiles(tiles, 'kalkulator').map((x) => x.label), ['Sauna na wyłączność']);
  assert.deepEqual(filterTiles(tiles, 'lojalnosciowy'), []);
});
t('szukanie kilku słów: każde musi pasować', () => {
  assert.deepEqual(filterTiles(tiles, 'sauna kalk').map((x) => x.label), ['Sauna na wyłączność']);
  assert.equal(filterTiles(tiles, 'sauna').length > 1, true);
});
t('brak wyników i pusty tekst', () => {
  assert.deepEqual(filterTiles(tiles, 'xyz'), []);
  assert.equal(filterTiles(tiles, '   ').length, tiles.length);
});
t('wyniki szukania grupują się bez pustych grup', () => {
  assert.deepEqual(groupTiles(filterTiles(tiles, 'karnety')).map((g) => g.id), ['dzis']);
});

t('domyślnie otwarte tylko „Dziś”', () => {
  assert.equal(defaultOpen('dzis'), true);
  for (const g of ['oferta', 'klienci', 'tresci']) assert.equal(isOpen(g, null, 0, false), false);
  assert.equal(isOpen('dzis', null, 0, false), true);
});
t('zapisany wybór wygrywa z domyślnym', () => {
  assert.equal(isOpen('dzis', { dzis: false }, 0, false), false);
  assert.equal(isOpen('oferta', { oferta: true }, 0, false), true);
});
t('grupa, w której coś czeka, otwiera się sama mimo zapisanego zwinięcia', () => {
  assert.equal(isOpen('dzis', { dzis: false }, 3, false), true);
  assert.equal(isOpen('klienci', { klienci: false }, 1, false), true);
});
t('zwinięta ręcznie w tej wizycie zostaje zwinięta', () => {
  assert.equal(isOpen('dzis', { dzis: false }, 3, true), false);
});
t('zapis odporny na śmieci', () => {
  assert.deepEqual(parseSaved(null), {});
  assert.deepEqual(parseSaved('nie json'), {});
  assert.deepEqual(parseSaved('[1,2]'), {});
  assert.deepEqual(parseSaved('{"dzis":false,"oferta":"tak","inne":true,"klienci":true}'), { dzis: false, klienci: true });
});

// ===== własny układ: przypinanie i kolejność (edycja na maxa, W3a)
const tos = (list, group) => list.filter((x) => x.group === group).map((x) => x.to);
t('bez zapisu układ jest domyślny i nic się nie zmienia', () => {
  assert.equal(isDefaultLayout(EMPTY_LAYOUT), true);
  assert.deepEqual(applyLayout(tiles, EMPTY_LAYOUT), tiles);
  assert.equal(isDefaultLayout(parseLayout(null)), true);
});
t('przypięty kafelek idzie do „Przypięte” i znika ze swojej grupy', () => {
  const l = togglePin(EMPTY_LAYOUT, '/admin/karnety');
  assert.equal(isDefaultLayout(l), false);
  const out = applyLayout(tiles, l);
  assert.deepEqual(tos(out, 'moje'), ['/admin/karnety']);
  assert.ok(!tos(out, 'dzis').includes('/admin/karnety'));
  assert.equal(out.length, tiles.length);
  assert.equal(groupTiles(out)[0].title, 'Przypięte');
  assert.equal(groupTiles(out)[0].waiting, 1, 'czekające karnety liczą się w grupie, w której kafelek jest teraz');
});
t('odpięcie wraca na swoje miejsce w grupie', () => {
  const l = togglePin(togglePin(EMPTY_LAYOUT, '/admin/karnety'), '/admin/karnety');
  assert.deepEqual(applyLayout(tiles, l), tiles);
  assert.equal(isDefaultLayout(l), true);
});
t('kilka przypiętych w kolejności przypinania; strzałki zmieniają kolejność przypiętych', () => {
  let l = togglePin(togglePin(EMPTY_LAYOUT, '/admin/wyglad'), '/plan');
  assert.deepEqual(tos(applyLayout(tiles, l), 'moje'), ['/admin/wyglad', '/plan']);
  l = moveTile(l, applyLayout(tiles, l), '/plan', -1);
  assert.deepEqual(tos(applyLayout(tiles, l), 'moje'), ['/plan', '/admin/wyglad']);
  assert.equal(moveTile(l, applyLayout(tiles, l), '/plan', -1), l, 'na krawędzi nic');
});
t('przesunięcie w zwykłej grupie: dalej i wcześniej, krawędzie bez zmian', () => {
  const before = tos(tiles, 'oferta');
  let l = moveTile(EMPTY_LAYOUT, tiles, before[0], 1);
  assert.deepEqual(tos(applyLayout(tiles, l), 'oferta'), [before[1], before[0], ...before.slice(2)]);
  l = moveTile(l, applyLayout(tiles, l), before[0], -1);
  assert.deepEqual(tos(applyLayout(tiles, l), 'oferta'), before);
  assert.equal(moveTile(EMPTY_LAYOUT, tiles, before[0], -1), EMPTY_LAYOUT);
  assert.equal(moveTile(EMPTY_LAYOUT, tiles, before.at(-1), 1), EMPTY_LAYOUT);
  assert.equal(moveTile(EMPTY_LAYOUT, tiles, '/nie-ma', 1), EMPTY_LAYOUT);
  assert.deepEqual(tos(applyLayout(tiles, l), 'dzis'), tos(tiles, 'dzis'), 'inne grupy nietknięte');
});
t('zapisana kolejność przeżywa nowe i usunięte kafelki', () => {
  const l = { pinned: ['/admin/karnety', '/stary-kafelek'], order: { oferta: ['/admin/promocje', '/stary', '/admin/masaze'] } };
  const out = applyLayout(tiles, l);
  assert.deepEqual(tos(out, 'moje'), ['/admin/karnety']);
  const oferta = tos(out, 'oferta');
  assert.deepEqual(oferta.slice(0, 2), ['/admin/promocje', '/admin/masaze']);
  assert.equal(oferta.length, tos(tiles, 'oferta').length, 'brakujące w zapisie dochodzą na końcu');
  assert.deepEqual(oferta.slice(2), tos(tiles, 'oferta').filter((x) => !['/admin/promocje', '/admin/masaze'].includes(x)));
});
t('zapis układu odporny na śmieci', () => {
  assert.deepEqual(parseLayout(null), EMPTY_LAYOUT);
  assert.deepEqual(parseLayout('nie json'), EMPTY_LAYOUT);
  assert.deepEqual(parseLayout('{"pinned":"x","order":[1]}'), EMPTY_LAYOUT);
  assert.deepEqual(parseLayout('{"pinned":["/plan",3,null],"order":{"oferta":["/admin/masaze",7],"moje":["/x"],"inne":["/y"]}}'),
    { pinned: ['/plan'], order: { oferta: ['/admin/masaze'] } });
  assert.deepEqual(parseLayout(JSON.stringify(togglePin(EMPTY_LAYOUT, '/plan'))), { pinned: ['/plan'], order: {} });
});
t('szukanie działa na kafelkach po nałożeniu układu', () => {
  const out = applyLayout(tiles, togglePin(EMPTY_LAYOUT, '/admin/karnety'));
  assert.deepEqual(groupTiles(filterTiles(out, 'karnety')).map((g) => g.id), ['moje']);
});
t('„Przypięte” domyślnie otwarte', () => {
  assert.equal(defaultOpen('moje'), true);
  assert.equal(isOpen('moje', null, 0, false), true);
});

console.log(`${ok}/${ok} OK`);
