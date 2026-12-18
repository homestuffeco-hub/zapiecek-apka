// Promocje: daty, zakres wieczorów, odczyt z bazy (0044, 0049); usuwanie wiadomości w trybie przykładowym (0050).
// node --experimental-strip-types --import ./tests/register.mjs tests/promotions.test.mjs
import assert from 'node:assert/strict';

const P = await import('../src/promotions.ts');
const push = await import('../src/push.ts');
let n = 0;
const eq = (a, b, name) => { assert.deepEqual(a, b, name); n += 1; console.log('ok', name); };

eq(P.validDate('2026-12-31'), true, 'zwykła data');
eq(P.validDate('2026-02-31'), false, '31 lutego odrzucony');
eq(P.validDate('2028-02-29'), true, 'rok przestępny');
eq(P.validDate('31.12.2026'), false, 'inny zapis odrzucony');
const need = (eveningMode, eveningDates, validTo, today = '2026-12-17') => P.eveningDaysNeeded({ eveningMode, eveningDates, validTo }, today);
eq(need('none', [], null), 0, 'bez wieczoru nic nie wczytuje');
eq(need('dates', ['2027-01-20', '2026-12-18'], null), 35, 'wybrany wieczór za 34 dni mieści się w zakresie');
eq(need('any', [], '2026-12-17'), 1, 'ostatni dzień promocji');
eq(need('any', [], '2027-12-31'), 62, 'najwyżej 62 dni naraz (limit bazy)');
eq(need('any', [], null), 30, 'bez końca: 30 dni');
eq(need('dates', ['2027-03-30'], null, '2027-03-27'), 4, 'zmiana czasu nie gubi dnia');
const day = (p, iso) => P.massageDayAllowed({ massageDates: [], validFrom: null, validTo: null, ...p }, iso);
eq([day({ massageDates: ['2026-12-20'] }, '2026-12-20'), day({ massageDates: ['2026-12-20'] }, '2026-12-21')], [true, false], 'dni wyznaczone przez właściciela');
eq([day({ validTo: '2026-12-31' }, '2026-12-31'), day({ validTo: '2026-12-31' }, '2027-01-01'), day({}, '2027-01-01')], [true, false, true], 'bez wyznaczonych dni: okres promocji');
const { monthWeeks } = await import('../src/month-grid.ts');
eq([monthWeeks('2026-12')[0], monthWeeks('2026-12').length], [[null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'], 5], 'kalendarz: grudzień 2026 zaczyna się we wtorek');
eq(monthWeeks('2027-02').flat().filter(Boolean).length, 28, 'kalendarz: luty ma 28 dni');
const p = P.parsePromotion({ id: 'x', title: 'T', price: '199.00', photos: null, eveningDates: null, state: 'unavailable' });
eq([p.price, p.photos], [199, []], 'odczyt promocji bez zdjęć');
// 0057: wydarzenia w promocji, pora masażu, kilka cen
eq([p.eventMode, p.massageTiming, p.options], ['none', 'any', []], 'starsza odpowiedź bazy: bez nowych ustawień');
const at = (d, h, m = 0) => new Date(2027, 0, d, h, m);
const ev = (id, typeId, d, left = 10, status = 'open') => ({ id, typeId, start: at(d, 18), end: at(d, 23), left, status });
const evs = [ev('a', 't1', 5), ev('b', 't2', 6), ev('c', 't1', 20, 1), ev('d', 't1', 7, 0, 'full')];
const pick = (x, seats = 1) => P.promoEvents({ eventMode: 'any', eventTypes: [], eventIds: [], validFrom: null, validTo: null, ...x }, evs, seats).map((e) => e.id);
eq([pick({}), pick({}, 2), pick({ validTo: '2027-01-05' }), pick({ eventMode: 'none' })], [['a', 'b', 'c'], ['a', 'b'], ['a'], []], 'wydarzenia: wolne miejsca dla pary i okres promocji');
eq([pick({ eventMode: 'types', eventTypes: ['t1'] }), pick({ eventMode: 'events', eventIds: ['b'], validTo: '2027-01-01' })], [['a', 'c'], ['b']], 'wydarzenia: wybrane rodzaje i wybrane wydarzenia');
const fits = (timing, d, h, m = 0) => P.massageFits(timing, at(d, h, m), 60, at(5, 18));
eq([fits('before', 5, 17), fits('before', 5, 17, 30), fits('same_day', 5, 19), fits('same_day', 6, 10), fits('any', 9, 10)], [true, false, true, false, true], 'pora masażu względem wydarzenia');
for (const s of ['live', 'scheduled', 'expired', 'soldout', 'unavailable', 'hidden']) assert.ok(P.STATE_LABEL[s], s);

await push.reloadInbox(true);
const before = push.getInbox().items.length;
assert.ok(before > 1);
await push.deleteMessage(push.getInbox().items[0].id);
eq(push.getInbox().items.length, before - 1, 'usunięta jedna wiadomość');
await push.deleteMessage();
eq([push.getInbox().items.length, push.getInbox().unread], [0, 0], 'usunięte wszystkie');
await push.pushAdmin.remove();
eq((await push.pushAdmin.campaigns()).filter((c) => c.status !== 'scheduled').length, 0, 'historia właściciela wyczyszczona');
console.log(`${n} OK`);
