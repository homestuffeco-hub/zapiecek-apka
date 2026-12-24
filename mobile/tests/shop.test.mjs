// Wspólne dla karnetów i płatności (src/shop.ts) oraz teksty o pakiecie masaż + sauna (src/packages.ts).
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/shop.test.mjs
import assert from 'node:assert/strict';
const s = await import('../src/shop.ts');
const p = await import('../src/packages.ts');
let n = 0;
const ok = (name) => { n++; console.log('ok', name); };

assert.deepEqual([s.money(120), s.money(120.5), s.money(null), s.money(undefined), s.money(0)], ['120 zł', '120,50 zł', '', '', '0 zł']); ok('kwoty po polsku');
assert.deepEqual([s.plDate('2027-05-30'), s.plDate(null)], ['30.05.2027', '']); ok('data dd.mm.rrrr');
assert.deepEqual([s.addMonths('2027-01-31', 1), s.addMonths('2026-12-15', 6), s.addMonths('2028-01-31', 1)], ['2027-02-28', '2027-06-15', '2028-02-29']); ok('+ miesiące: koniec miesiąca, przełom roku, rok przestępny');
assert.equal(s.earlyLine({ earlyAt: new Date(2027, 0, 5, 14, 30).toISOString() }), 'Klient potwierdził 05.01.2027, że chce skorzystać przed końcem 14 dni na zwrot.');
assert.deepEqual([s.earlyLine({ earlyAt: null }), s.earlyLine({})], [null, null]); ok('potwierdzenie przed końcem 14 dni: linijka tylko wtedy, gdy klient potwierdził');

const list = ['a', 'b', 'c'].map((id) => ({ id })), ids = (l) => l.map((x) => x.id).join('');
assert.deepEqual([ids(s.movedBy(list, 'b', -1)), ids(s.movedBy(list, 'b', 1)), ids(s.movedBy(list, 'a', -1)), ids(s.movedBy(list, 'c', 1)), ids(s.movedBy(list, 'x', 1)), ids(list)], ['bac', 'acb', 'abc', 'abc', 'abc', 'abc']);
ok('kolejność w ofercie: o jedno miejsce, na brzegu bez zmian, stara lista nietknięta');

const half = { other: 'Wieczór w saunie', start: '2026-12-23T17:00:00' };
assert.match(p.packageCancelText({ ...half, promotion: 'Zima' }, true), /^To część promocji „Zima”\. Druga część: Wieczór w saunie, [^]*My odwołujemy: druga część zostaje[^]*Klient zrezygnował: odwołają się obie części/);
const plain = p.packageCancelText({ ...half, promotion: null }, true), byDesk = p.packageCancelText({ ...half, promotion: null }, false);
assert.ok(plain.startsWith('To pakiet: masaż + wejście na saunę. Druga część: Wieczór w saunie, ') && !plain.includes('null'));
assert.ok(plain.includes('ustal cenę. Zadanie o tym będzie w planie dnia') && byDesk.includes('Właściciel dostanie zadanie') && !/ustal cenę|w planie dnia/.test(byDesk)); // recepcja nie ustala cen i nie widzi zadań (0096)
assert.ok(p.packageDone(false, true).includes('W planie dnia jest zadanie') && p.packageDone(false, false).includes('Właściciel dostał zadanie') && p.packageDone(true, false) === p.packageDone(true, true));
ok('odwołanie części pakietu: co z drugą, osobno dla właściciela i recepcji');
console.log(`${n}/${n} OK`);
