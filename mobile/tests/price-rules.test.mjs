// Price rules (0077): matching, choosing, counting, texts and the demo store.
// Run: node --experimental-strip-types --import ./tests/register.mjs tests/price-rules.test.mjs
globalThis.__ZAPIECEK_MODE__ = 'demo';
import assert from 'node:assert/strict';
import { applyRule, describeRule, isoWeekday, parseRules, pickRule, plZl, priceAt, ruleMatches, ruleProblem, sortRules, warsawDay, warsawHm, WEEKDAYS } from '../src/price-rules.ts';

let n = 0;
const ok = (name) => console.log('OK', ++n, name);
const rule = (o = {}) => ({ id: 'a', providerId: null, serviceId: null, variantId: null, name: 'Reguła', kind: 'amount', value: 20, weekdays: [], startsOn: null, endsOn: null,
  hourFrom: null, hourTo: null, active: true, createdAt: '2026-12-01T10:00:00.000Z', ...o });
const ctx = { providerId: 'ania', serviceId: 'relaks', variantId: 'r60' };
const at = (iso) => new Date(iso);
const SAT = at('2027-01-09T11:00:00Z'); // Saturday 12:00 in Warsaw
const MON = at('2027-01-11T11:00:00Z'); // Monday 12:00

// counting
assert.equal(applyRule(170, rule()), 190); assert.equal(applyRule(170, rule({ value: -20 })), 150); ok('amount: dearer and cheaper');
assert.equal(applyRule(170, rule({ kind: 'percent', value: 10 })), 187); assert.equal(applyRule(155, rule({ kind: 'percent', value: -10 })), 140); ok('percent: 170 +10% = 187, 155 −10% = 139.5 → 140');
assert.equal(applyRule(150, rule({ kind: 'percent', value: 15 })), 173); assert.equal(applyRule(50, rule({ kind: 'percent', value: 1 })), 51); ok('percent: x.5 rounds up like the database, no binary fraction error');
for (let base = 0; base <= 400; base++) for (let p = -99; p <= 100; p++) if (p) {
  const exact = base * (100 + p); // in hundredths, an exact integer
  assert.equal(applyRule(base, { kind: 'percent', value: p }), Math.floor((exact + 50) / 100));
}
ok('percent: every whole price 0–400 zł and −99…100 % equals exact arithmetic');
assert.equal(applyRule(30, rule({ value: -50 })), 0); assert.equal(applyRule(139.99, rule({ value: 0.02 })), 140.01); ok('never below 0; grosze are exact');

// matching
assert.ok(ruleMatches(rule({ weekdays: [6, 7] }), ctx, SAT)); assert.ok(!ruleMatches(rule({ weekdays: [6, 7] }), ctx, MON)); assert.ok(ruleMatches(rule(), ctx, MON)); ok('weekdays; empty = every day');
assert.equal(isoWeekday('2027-01-10'), 7); assert.equal(isoWeekday('2027-01-11'), 1); assert.ok(ruleMatches(rule({ weekdays: [7] }), ctx, at('2027-01-10T11:00:00Z'))); ok('Sunday = 7');
const xmas = rule({ startsOn: '2026-12-24', endsOn: '2026-12-26' });
assert.deepEqual(['2026-12-23', '2026-12-24', '2026-12-26', '2026-12-27'].map((d) => ruleMatches(xmas, ctx, at(`${d}T11:00:00Z`))), [false, true, true, false]); ok('period includes both ends');
const evening = rule({ hourFrom: '18:00', hourTo: '22:00' });
assert.deepEqual(['16:59', '17:00', '20:59', '21:00'].map((h) => ruleMatches(evening, ctx, at(`2027-01-11T${h}:00Z`))), [false, true, true, false]); ok('hours [from, to) in Polish time');
assert.ok(!ruleMatches(rule({ active: false }), ctx, SAT)); assert.equal(priceAt(170, [rule({ active: false })], ctx, SAT), 170); ok('inactive ignored');
assert.ok(!ruleMatches(rule({ serviceId: 'inny' }), ctx, SAT)); assert.ok(!ruleMatches(rule({ serviceId: 'relaks', variantId: 'r90' }), ctx, SAT)); assert.ok(ruleMatches(rule({ serviceId: 'relaks', variantId: 'r60' }), ctx, SAT)); ok('only its massage and length');

// choosing
const zapLength = rule({ id: 'z3', serviceId: 'relaks', variantId: 'r60', value: 50 }), aniaAll = rule({ id: 'a1', providerId: 'ania', value: 5 });
assert.equal(pickRule([zapLength, aniaAll], ctx, SAT).id, 'a1'); assert.equal(pickRule([zapLength, aniaAll], { ...ctx, providerId: 'darek' }, SAT).id, 'z3'); ok('therapist\'s own rule before a more specific one of Zapiecek');
assert.equal(pickRule([zapLength, { ...aniaAll, weekdays: [1] }], ctx, SAT).id, 'z3'); assert.equal(pickRule([aniaAll], { ...ctx, providerId: null }, SAT), null); ok('own rule does not match → Zapiecek\'s; nobody chosen → no therapist\'s rules');
const all = rule({ id: 'z1' }), service = rule({ id: 'z2', serviceId: 'relaks' });
assert.deepEqual(sortRules([all, service, zapLength]).map((r) => r.id), ['z3', 'z2', 'z1']); ok('specificity: length → massage → all');
assert.equal(pickRule([rule({ id: 'open', createdAt: '2026-12-20T10:00:00Z' }), rule({ id: 'dated', endsOn: '2027-12-31' })], ctx, SAT).id, 'dated'); ok('dated before open-ended, even when older');
assert.equal(pickRule([rule({ id: 'old' }), rule({ id: 'new', createdAt: '2026-12-02T10:00:00Z' })], ctx, SAT).id, 'new');
assert.equal(pickRule([rule({ id: 'us1', createdAt: '2026-12-02T10:00:00.123456+00:00' }), rule({ id: 'us2', createdAt: '2026-12-02T10:00:00.123457+00:00' })], ctx, SAT).id, 'us2');
assert.equal(pickRule([rule({ id: 'b' }), rule({ id: 'a' })], ctx, SAT).id, 'a'); ok('tie: newest wins (also by microseconds), then id');
assert.equal(priceAt(170, [all, service], ctx, SAT), 190); assert.equal(priceAt(null, [all], ctx, SAT), null); assert.equal(priceAt(170, [], ctx, SAT), 170); ok('exactly one rule, no stacking; no base price = no price');

// Polish time
assert.equal(warsawDay(at('2027-03-27T22:30:00Z')), '2027-03-27'); assert.equal(warsawHm(at('2027-03-27T22:30:00Z')), '23:30');
assert.equal(warsawHm(at('2027-03-28T00:59:00Z')), '01:59'); assert.equal(warsawHm(at('2027-03-28T01:00:00Z')), '03:00');
assert.equal(warsawDay(at('2027-03-28T21:30:00Z')), '2027-03-28'); assert.equal(warsawHm(at('2027-03-28T21:30:00Z')), '23:30'); assert.equal(warsawDay(at('2027-03-28T22:00:00Z')), '2027-03-29'); ok('28.03.2027: to summer time');
assert.equal(warsawHm(at('2027-10-31T00:59:00Z')), '02:59'); assert.equal(warsawHm(at('2027-10-31T01:00:00Z')), '02:00');
assert.equal(warsawDay(at('2027-10-31T22:30:00Z')), '2027-10-31'); assert.equal(warsawHm(at('2027-10-31T22:30:00Z')), '23:30'); assert.equal(warsawDay(at('2027-10-31T23:00:00Z')), '2027-11-01'); ok('31.10.2027: back to winter time');
const saturday = rule({ weekdays: [6] });
assert.ok(ruleMatches(saturday, ctx, at('2027-01-09T22:30:00Z'))); assert.ok(!ruleMatches(saturday, ctx, at('2027-01-09T23:00:00Z')));
assert.ok(ruleMatches(saturday, ctx, at('2027-07-10T21:30:00Z'))); assert.ok(!ruleMatches(saturday, ctx, at('2027-07-10T22:00:00Z'))); ok('Saturday 23:30 is still Saturday, winter and summer');

// form
const bad = (o) => ruleProblem(rule(o));
assert.equal(bad(), null); assert.equal(bad({ name: '  ' }), 'Podaj nazwę reguły (do 60 znaków).'); assert.equal(bad({ name: 'x'.repeat(61) }), 'Podaj nazwę reguły (do 60 znaków).');
assert.equal(bad({ value: 0 }), 'Podaj kwotę albo procent różny od zera.'); assert.equal(bad({ value: NaN }), 'Podaj kwotę albo procent różny od zera.');
assert.equal(bad({ kind: 'percent', value: -100 }), 'Obniżka nie może być większa niż 100 %.'); assert.equal(bad({ kind: 'percent', value: 1001 }), 'Procent: najwyżej 1000.'); assert.equal(bad({ kind: 'percent', value: 1000 }), null);
assert.equal(bad({ value: -5001 }), 'Kwota: od -5000 do 5000 zł.'); assert.equal(bad({ value: 5000 }), null); ok('problems: name, amount, percent');
// limits after rounding to 2 places, as in price_rule_save
assert.equal(bad({ kind: 'percent', value: -99.995 }), 'Obniżka nie może być większa niż 100 %.'); assert.equal(bad({ kind: 'percent', value: -99.99 }), null);
assert.equal(bad({ kind: 'percent', value: 1000.004 }), null); assert.equal(bad({ value: 5000.004 }), null); assert.equal(bad({ value: -5000.01 }), 'Kwota: od -5000 do 5000 zł.');
assert.equal(bad({ value: 0.004 }), 'Podaj kwotę albo procent różny od zera.'); ok('problems: limits count the rounded value');
assert.equal(bad({ weekdays: [0] }), 'Dni tygodnia: liczby od 1 (poniedziałek) do 7 (niedziela).'); assert.equal(bad({ startsOn: '2026-12-26', endsOn: '2026-12-24' }), 'Data „do” nie może być wcześniejsza niż „od”.');
assert.equal(bad({ startsOn: '2026-12-24', endsOn: '2026-12-24' }), null); assert.equal(bad({ hourFrom: '18:00' }), 'Podaj obie godziny albo żadnej.');
assert.equal(bad({ hourFrom: '18:00', hourTo: '18:00' }), 'Godzina „do” musi być późniejsza niż „od”.'); assert.equal(bad({ hourFrom: '08:00', hourTo: '24:00' }), null);
assert.equal(bad({ hourFrom: '8', hourTo: '25:00' }), 'Godziny wpisz tak: 18:00.'); assert.equal(bad({ startsOn: '2027-02-29' }), 'Sprawdź datę — takiego dnia nie ma w kalendarzu.'); ok('problems: weekdays, dates, hours');

// texts
assert.equal(describeRule(rule({ weekdays: [7, 6] })), 'Weekendy: +20 zł');
assert.equal(describeRule(rule({ weekdays: [1], kind: 'percent', value: -10, serviceId: 'relaks' }), { service: 'Masaż relaksacyjny' }), 'Poniedziałki, tylko Masaż relaksacyjny: −10 %');
assert.equal(describeRule(rule({ startsOn: '2026-12-24', endsOn: '2026-12-26', value: 50 })), '24.12–26.12: +50 zł'); assert.equal(describeRule(rule({ hourFrom: '18:00', hourTo: '22:00', value: 10 })), 'Codziennie 18:00–22:00: +10 zł'); ok('describeRule: examples from the contract');
assert.equal(describeRule(rule({ weekdays: [1, 2, 3, 4] })), 'Pn–Cz: +20 zł'); assert.equal(describeRule(rule({ weekdays: [1, 3] })), 'Pn, Śr: +20 zł'); assert.equal(describeRule(rule({ weekdays: [1, 2, 3, 4, 5] })), 'Dni robocze: +20 zł');
assert.equal(describeRule(rule({ startsOn: '2027-01-02' })), 'Od 02.01.2027: +20 zł'); assert.equal(describeRule(rule({ startsOn: '2026-12-30', endsOn: '2027-01-02' })), '30.12.2026–02.01.2027: +20 zł');
assert.equal(describeRule(rule({ weekdays: [6, 7], endsOn: '2027-02-28' }), { service: 'Masaż', variant: '60 min' }), 'Weekendy, do 28.02.2027, tylko Masaż 60 min: +20 zł'); ok('describeRule: ranges, one-sided period, length');
assert.equal(plZl(190), '190 zł'); assert.equal(plZl(139.5), '139,5 zł'); assert.equal(plZl(12000), '12\u00a0000 zł'); assert.deepEqual(WEEKDAYS.map((d) => d.short), ['Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'So', 'Nd']); ok('plZl and weekday names');
assert.deepEqual(parseRules(undefined), []); assert.deepEqual(parseRules([null, { id: 'x' }, { ...rule(), value: '20.00', hourFrom: '18:00:00', hourTo: '22:00:00' }]), [rule({ hourFrom: '18:00', hourTo: '22:00' })]); ok('reading: old database = [], junk dropped, numbers as text');

// catalog + demo store
const { getCatalog, hasRulesFor, priceFor, priceForAt } = await import('../src/catalog.ts');
const { deletePriceRule, loadPriceRules, names, savePriceRule } = await import('../src/price-rules-api.ts');
const relaks = getCatalog().services.find((s) => s.id === 's-relaks'), v60 = relaks.variants[0], ania = getCatalog().therapists.find((t) => t.id === 't-ania'), darek = getCatalog().therapists.find((t) => t.id === 't-darek');
const input = ({ id, providerId, createdAt, ...r }) => r;
assert.deepEqual(getCatalog().priceRules, []); assert.equal(hasRulesFor(relaks, getCatalog().priceRules, 't-ania'), false);
const zap = (await savePriceRule('zapiecek', { ...input(rule({ name: ' Weekend ', weekdays: [7, 6] })), junk: 1 })).rule;
assert.equal(zap.id, 'r-1'); assert.equal(zap.name, 'Weekend'); assert.deepEqual(zap.weekdays, [6, 7]); assert.ok(!('junk' in zap));
assert.equal(priceForAt(ania, relaks, v60, SAT), 190); assert.equal(priceForAt(ania, relaks, v60, MON), 170); assert.equal(priceForAt(null, relaks, v60, SAT), 190); assert.equal(priceFor(ania, v60), 170); ok('demo: Zapiecek\'s rule reaches the catalog, the base price stays');
const own = (await savePriceRule({ id: 't-ania' }, input(rule({ name: 'Moja', serviceId: 's-relaks', variantId: v60.id, kind: 'percent', value: -10 })))).rule;
assert.equal(priceForAt(ania, relaks, v60, SAT), 153); assert.equal(priceForAt(darek, relaks, v60, SAT), 190);
const kobido = getCatalog().services.find((s) => s.id === 's-kobido');
assert.ok(hasRulesFor(kobido, getCatalog().priceRules, 't-ania')); assert.ok(!hasRulesFor(kobido, [own], 't-ania')); assert.ok(hasRulesFor(relaks, [own], 't-ania')); assert.ok(!hasRulesFor(relaks, [own], 't-darek')); assert.ok(!hasRulesFor(relaks, [own])); ok('therapist\'s rule only for that person; hasRulesFor');
const view = await loadPriceRules({ id: 't-ania' });
assert.equal(view.providerId, 't-ania'); assert.ok(view.canEdit); assert.deepEqual(view.rules.map((r) => r.id), [own.id]); assert.deepEqual(view.zapiecek.map((r) => r.id), [zap.id]);
assert.deepEqual(names(own), { service: 'Masaż relaksacyjny', variant: '60 min' }); assert.deepEqual(names(zap), {}); ok('demo: therapist\'s view with Zapiecek\'s rules; names');
await assert.rejects(savePriceRule({ id: 't-ania' }, { ...zap, value: 1 }), /Nie ma takiej reguły/); await assert.rejects(savePriceRule('zapiecek', input(rule({ value: 0 }))), /różny od zera/);
await assert.rejects(savePriceRule('zapiecek', input(rule({ serviceId: 's-kobido', variantId: v60.id }))), /Ten czas nie pasuje/); await assert.rejects(deletePriceRule('zapiecek', own.id), /Nie ma takiej reguły/); ok('demo: somebody else\'s rule, zero, length of another massage refused');
await savePriceRule({ id: 't-ania' }, { ...own, active: false }); assert.equal(priceForAt(ania, relaks, v60, SAT), 190); assert.equal((await loadPriceRules({ id: 't-ania' })).rules.length, 1);
assert.deepEqual(await deletePriceRule({ id: 't-ania' }, own.id), []); assert.deepEqual(await deletePriceRule('zapiecek', zap.id), []); assert.equal(priceForAt(ania, relaks, v60, SAT), 170); ok('demo: switched off stays on the list, delete brings the base price back');
console.log(`${n} OK`);
