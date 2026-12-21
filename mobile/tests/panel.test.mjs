// node --experimental-strip-types --import ./tests/register.mjs tests/panel.test.mjs
// Panel właściciela (uwaga Pawła nr 35): grupy, szukanie, zapamiętane zwinięcie.
import assert from 'node:assert/strict';
import { PANEL_GROUPS, defaultOpen, filterTiles, groupTiles, isOpen, norm, ownerTiles, parseSaved, waitingLabel } from '../src/panel-layout.ts';

let ok = 0;
const t = (name, fn) => { fn(); ok++; console.log('ok', name); };

const counts = {
  services: 15, therapists: 3, categories: 4, breakMin: 30, newInquiries: 2,
  vouchers: { pending: 1, active: 12 }, passes: { pending: 0, active: 4 },
  sauna: { price: null, capacity: 23 }, events: 3, posts: 2, articles: 4,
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
t('grupy w ustalonej kolejności, żadna pusta', () => {
  assert.deepEqual(groups.map((g) => g.title), ['Dziś', 'Oferta i ceny', 'Klienci', 'Treści i wygląd']);
  assert.deepEqual(groups.map((g) => g.id), PANEL_GROUPS.map((g) => g.id));
});
t('każdy ekran ma jeden kafelek', () => assert.equal(new Set(tiles.map((x) => x.to)).size, tiles.length));
t('kafelki trafiają tam, gdzie ustalono', () => {
  assert.equal(where('Plan dnia'), 'dzis');
  assert.equal(where('Bony'), 'dzis');
  assert.equal(where('Karnety'), 'dzis');
  assert.equal(where('Grafik masażystów'), 'oferta');
  assert.equal(where('Kalendarz Google'), 'oferta');
  assert.equal(where('Promocje'), 'oferta');
  assert.equal(where('Forum'), 'klienci');
  assert.equal(where('Wygląd'), 'tresci');
});
t('liczba czekających w grupie = nowe zapytania + bony i karnety do opłacenia', () => {
  assert.equal(groups.find((g) => g.id === 'dzis').waiting, 3);
  assert.equal(groups.find((g) => g.id === 'oferta').waiting, 0);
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
  assert.equal(sub('Bony'), '1 do opłacenia');
  assert.equal(sub('Karnety'), '4 aktywne · odbij wejście');
  assert.equal(ownerTiles({ ...counts, categories: 1 }).find((x) => x.label === 'Kategorie').sub, '1 grupa');
});
t('podpisy krótkie (2 linie przy dużej czcionce)', () => {
  for (const x of tiles) assert.ok(x.sub.length <= 28, `${x.label}: „${x.sub}”`);
});
t('sauna bez ceny: czerwony podpis, ale grupa się sama nie otwiera', () => {
  const s = tiles.find((x) => x.label === 'Sauna');
  assert.equal(s.warn, true);
  assert.ok(!s.alert);
});
t('bez danych z bazy kafelki i tak są', () => {
  const empty = ownerTiles({ ...counts, vouchers: null, passes: null, sauna: null, newInquiries: 0 });
  assert.equal(empty.length, tiles.length);
  assert.equal(groupTiles(empty).reduce((s, g) => s + g.waiting, 0), 0);
});

t('normalizacja: wielkość liter i polskie znaki', () => {
  assert.equal(norm('  Łąka   Żółć  '), 'laka zolc');
  assert.equal(norm('WYŁĄCZNOŚĆ'), 'wylacznosc');
});
t('szukanie „bony”, „Bóny”, „BONY” daje to samo', () => {
  const a = filterTiles(tiles, 'bony');
  assert.deepEqual(a.map((x) => x.to), ['/admin/bony']);
  assert.deepEqual(filterTiles(tiles, 'Bóny'), a);
  assert.deepEqual(filterTiles(tiles, 'BONY'), a);
  assert.deepEqual(filterTiles(tiles, '  bony '), a);
});
t('szukanie bez polskich znaków i w podpisie', () => {
  assert.deepEqual(filterTiles(tiles, 'wylacznosc').map((x) => x.label), ['Sauna na wyłączność']);
  assert.deepEqual(filterTiles(tiles, 'kalkulator').map((x) => x.label), ['Sauna na wyłączność']);
  assert.deepEqual(filterTiles(tiles, 'lojalnosciowy').map((x) => x.label), ['Program lojalnościowy']);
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
  assert.deepEqual(groupTiles(filterTiles(tiles, 'bony')).map((g) => g.id), ['dzis']);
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

console.log(`${ok}/${ok} OK`);
