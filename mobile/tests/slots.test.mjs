// Testy liczenia wolnych godzin masażu. Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/slots.test.mjs
import { freeSlots } from '../src/slots.ts';
import assert from 'node:assert/strict';

process.env.TZ = 'Europe/Warsaw'; // stałe godziny masażysty są w czasie polskim, a serwer GitHuba liczy w UTC

const day = new Date(2026, 11, 5); // sobota 5 gru
const now = new Date(2026, 11, 1, 9, 0);
const t = (h, m = 0) => new Date(2026, 11, 5, h, m);
const rooms = [{ id: 'g1', name: 'G1', bufferMin: 15 }, { id: 'g2', name: 'G2', bufferMin: 15 }];
const staly = { id: 'st', name: 'Stały', external: false, hours: { 6: ['10:00', '14:00'] } };
const gosc = { id: 'go', name: 'Gość', external: true };
const run = ({ th = [staly], shifts = [], busy = [], dur = 60, n = now } = {}) =>
  freeSlots({ day, serviceId: 'x', durationMin: dur, rooms, therapists: th, shifts, busy, now: n });
const times = (s) => s.map((x) => x.time).join(' ');
const ok = (name) => console.log('OK', name);

assert.equal(times(run()), '10:00 10:30 11:00 11:30 12:00 12:30 13:00'); ok('1 stały, pusty dzień');
assert.equal(times(run({ busy: [{ roomId: 'g1', therapistId: 'st', start: t(11), end: t(12) }] })), '10:00 12:00 12:30 13:00'); ok('2 jeden masażysta = jeden masaż naraz');
assert.equal(run({ busy: [{ roomId: 'g1', therapistId: 'st', start: t(11), end: t(12) }] })[1].roomId, 'g2'); ok('3 masaż za masażem idzie do drugiego gabinetu, gdy pierwszy sprzątany');
assert.equal(run({ th: [gosc] }).length, 0); ok('4 dochodzący bez dyżuru = brak terminów');
const shift = [{ id: 's', therapistId: 'go', start: t(12), end: t(16) }];
assert.equal(times(run({ th: [gosc], shifts: shift })), '12:00 12:30 13:00 13:30 14:00 14:30 15:00'); ok('5 dochodzący z dyżurem 12–16');
const busyStaly = [{ roomId: 'g1', therapistId: 'st', start: t(12), end: t(13) }];
assert.equal(run({ th: [staly, gosc], shifts: shift, busy: busyStaly }).find((s) => s.time === '12:00').therapistId, 'go'); ok('6 „dowolna osoba”: gdy stały zajęty, termin u dochodzącego');
const bothBusy = [...busyStaly, { roomId: 'g2', therapistId: 'go', start: t(12), end: t(13) }];
assert.ok(!times(run({ th: [staly, gosc], shifts: shift, busy: bothBusy })).includes('12:00')); ok('7 obaj zajęci = brak terminu');
const roomsFull = [{ roomId: 'g1', therapistId: 'xx', start: t(12), end: t(13) }, { roomId: 'g2', therapistId: 'yy', start: t(12), end: t(13) }];
assert.ok(!times(run({ th: [staly, gosc], shifts: shift, busy: roomsFull })).includes('12:00')); ok('8 wolni masażyści, ale oba gabinety zajęte = brak terminu');
assert.equal(times(run({ dur: 90 })).split(' ').pop(), '12:30'); ok('9 masaż 90 min mieści się przed końcem pracy');
assert.equal(run({ n: t(10, 20) })[0].time, '12:30'); ok('10 min. 2 h wyprzedzenia');
assert.equal(freeSlots({ day: new Date(2026, 11, 6), serviceId: 'x', durationMin: 60, rooms, therapists: [staly], shifts: [], busy: [], now }).length, 0); ok('11 niedziela: stały nie pracuje');
// --- 01.12.2026: okna pracy stykające się / nachodzące liczą się jak jedno (tak samo baza: provider_works, 0018)
const rano = { id: 'r', therapistId: 'go', start: t(10), end: t(14) };
const popo = { id: 'p', therapistId: 'go', start: t(14), end: t(18) };
assert.ok(times(run({ th: [gosc], shifts: [rano, popo] })).includes('13:30')); ok('12 dwa dyżury jeden po drugim: wizyta 13:30–14:30 na styku jest wolna');
assert.ok(!times(run({ th: [gosc], shifts: [rano, { ...popo, start: t(15) }] })).includes('13:30')); ok('13 przerwa między dyżurami: 13:30 dalej niedostępne');
assert.ok(times(run({ th: [{ ...staly, id: 'go' }], shifts: [{ id: 'x', therapistId: 'go', start: t(14), end: t(16) }] })).includes('13:30')); ok('14 stałe godziny 10–14 + dyżur 14–16: 13:30 wolne');
assert.equal(times(run({ th: [gosc], shifts: [{ id: 'n', therapistId: 'go', start: t(20), end: new Date(2026, 11, 6, 0, 0) }] })).split(' ').pop(), '23:00'); ok('15 dyżur do północy: ostatni masaż 60 min o 23:00');

// --- 19.12.2026: przerwa między masażami (0065), przykłady Pawła
import { breakFor, cancelText, missingBreak, nextAfter, OLD_RULES, readRules } from '../src/massage-rules.ts';
import { parseHM, typedHM, weeklyText, worksOn } from '../src/slots.ts';
const all = { id: 'st', name: 'Stały', external: false, hours: { 6: ['10:00', '20:00'] }, breakMin: 30 };
const visit = (from, to, breakMin = 30, id = 'st') => ({ roomId: 'g1', therapistId: id, start: from, end: to, breakMin });
const after = (list, from) => times(list).split(' ').filter((x) => x >= from)[0];
assert.equal(after(run({ th: [all], busy: [visit(t(12), t(13, 30))] }), '12:00'), '14:00'); ok('16 masaż 90 min o 12:00 → następny o 14:00');
assert.equal(after(run({ th: [all], busy: [visit(t(12), t(13))] }), '12:00'), '13:30'); ok('17 masaż 60 min o 12:00 → następny o 13:30');
assert.ok(!times(run({ th: [all], busy: [visit(t(12), t(13))] })).includes('11:00')); assert.ok(times(run({ th: [all], busy: [visit(t(12), t(13))] })).includes('10:30')); ok('18 przerwa także przed już umówioną wizytą');
const reiki = { ...all, id: 'ts', hours: { 6: ['10:00', '22:00'] }, breakMin: 60 };
assert.equal(after(run({ th: [{ ...reiki, breakMin: 30 }], busy: [visit(t(12), t(15), 60, 'ts')] }), '12:00'), '16:00'); ok('19 reiki 3 h i godzina przerwy u innej osoby → następny o 16:00');
assert.equal(times(run({ th: [reiki], dur: 180, busy: [visit(t(16), t(17), 30, 'ts')] })).split(' ').filter((x) => x < '16:00').pop(), '12:00'); ok('20 reiki przed umówioną wizytą zostawia własną godzinę przerwy');
assert.ok(times(run({ th: [all], busy: [{ roomId: null, therapistId: 'st', start: t(12), end: t(13) }] })).includes('13:00')); ok('21 urlop i zajęty kalendarz: bez dodatkowej przerwy');
assert.ok(times(run({ th: [{ ...all, breakMin: 0 }], busy: [visit(t(12), t(13), 0)] })).includes('13:00')); ok('22 przerwa 0 = jeden po drugim (drugi gabinet)');
assert.equal(times(freeSlots({ day, serviceId: 'x', durationMin: 60, rooms, therapists: [staly], shifts: [], busy: [], now, stepMin: 45 })), '10:00 10:45 11:30 12:15 13:00'); ok('23 własny krok godzin');
const rules = readRules({ breakMin: 30, stepMin: 30, leadMin: 120, cancelHours: 24, breaks: [{ therapistId: 'a', variantId: null, minutes: 45 }, { therapistId: 'a', variantId: 'v', minutes: 0 }] });
assert.deepEqual([breakFor(rules, 'a', 'v'), breakFor(rules, 'a', 'x'), breakFor(rules, 'b', 'v')], [0, 45, 30]); ok('24 zabieg → osoba → ogólna; zero też jest ustawieniem');
assert.deepEqual(readRules(undefined), OLD_RULES); assert.equal(readRules({ stepMin: 0 }).stepMin, 30); ok('25 stara baza: dotychczasowe zachowanie; krok 0 nie zawiesi listy');
assert.equal(cancelText(rules), 'Bezpłatnie odwołasz do 24 godzin przed. Później wpłata, bon lub wejście z karnetu przepada.'); assert.equal(cancelText({ ...rules, cancelHours: null }), ''); ok('26 odwołanie: liczba właściciela albo nic');
assert.equal(nextAfter('12:00', 90, 30), '14:00'); ok('27 przykład przy ustawieniach');
const dayBusy = [visit(t(12), t(13))];
assert.deepEqual([missingBreak(dayBusy, 'st', t(13), t(14), 30), missingBreak(dayBusy, 'st', t(11), t(12), 30), missingBreak(dayBusy, 'st', t(13, 30), t(14, 30), 30), missingBreak(dayBusy, 'st', t(12), t(13), 30, t(12)), missingBreak(dayBusy, 'go', t(13), t(14), 30)],
  ['before', 'after', null, null, null]); ok('28 wpis ręczny: kiedy zapytać o brak przerwy');
assert.deepEqual(['9:15', '9.15', '915', '9', '24:00', '24:30', '12:60', 'abc', '14:3'].map(parseHM), ['09:15', '09:15', '09:15', '09:00', '24:00', null, null, null, null]); ok('29 godzina wpisana ręcznie');
// pole z zaznaczoną godziną: nowy tekst zastępuje starą („9” to 9:00), a kasowanie po znaku jeszcze niczego nie zmienia
assert.deepEqual([['17:00', '9'], ['17:00', '1'], ['1', '12'], ['17:00', '22'], ['10:0', '10'], ['10', '1'], ['17:00', '25:00'], ['17:00', '10:3'], ['17:00', '']].map(([a, b]) => typedHM(a, b)),
  ['09:00', null, '12:00', '22:00', null, null, null, null, null]); ok('30 godzina wpisana jedną cyfrą w miejsce starej');

// --- 24.12.2026: stałe godziny są w czasie polskim, także gdy telefon jest w innej strefie (te same chwile, pokazane zegarem telefonu)
{
  const tz = process.env.TZ, ZONES = ['Europe/London', 'Asia/Kolkata', 'America/New_York', 'Asia/Manila', 'America/Los_Angeles', 'Asia/Tokyo', 'Pacific/Auckland'];
  // wszystkie starty z kilku kolejnych dni telefonu; `hours` w sobotę
  const starts = (zone, y, mo, d, hours) => {
    process.env.TZ = zone;
    const from = new Date(Date.UTC(y, mo, d - 6));
    return [0, 1, 2].flatMap((k) => freeSlots({ day: new Date(y, mo, d - 1 + k), serviceId: 'x', durationMin: 60, rooms, therapists: [{ ...staly, hours }], shifts: [], busy: [], now: from }));
  };
  const iso = (s) => s.map((x) => x.start.toISOString()).join(' ');
  try {
    for (const [name, y, mo, d] of [['zima', 2026, 11, 5], ['lato', 2027, 6, 10], ['Ameryka ma już czas letni, Polska jeszcze nie', 2027, 2, 20]]) {
      const pl = starts('Europe/Warsaw', y, mo, d, { 6: ['10:00', '18:00'] });
      assert.deepEqual([pl.length, pl[0].time, pl.at(-1).time], [15, '10:00', '17:00'], name);
      for (const zone of ZONES) {
        const there = starts(zone, y, mo, d, { 6: ['10:00', '18:00'] });
        assert.equal(iso(there), iso(pl), `${zone}, ${name}`);
        assert.ok(there.every((s) => s.time === `${String(s.start.getHours()).padStart(2, '0')}:${String(s.start.getMinutes()).padStart(2, '0')}`), `${zone}: godzina na przycisku = godzina wizyty w Koncie`);
      }
    }
    ok('31 telefon w innej strefie: te same wizyty co w Polsce');
    process.env.TZ = 'Europe/Warsaw';
    const sunday = (y, mo, d) => times(freeSlots({ day: new Date(y, mo, d), serviceId: 'x', durationMin: 60, rooms, therapists: [{ ...staly, hours: { 0: ['10:00', '12:00'] } }], shifts: [], busy: [], now: new Date(y, mo, d - 3) }));
    assert.deepEqual([sunday(2027, 2, 28), sunday(2027, 9, 31)], ['10:00 10:30 11:00', '10:00 10:30 11:00']); ok('32 dzień zmiany czasu: stałe godziny bez przesunięcia');
    const late = freeSlots({ day: new Date(2026, 11, 5), serviceId: 'x', durationMin: 60, rooms, therapists: [{ ...staly, hours: { 6: ['22:00', '24:00'] } }], shifts: [], busy: [], now });
    assert.equal(times(late), '22:00 22:30 23:00'); ok('33 praca do północy');
    process.env.TZ = 'Asia/Tokyo';
    assert.deepEqual([worksOn(staly, new Date(2026, 11, 5), []), worksOn({ ...staly, hours: { 6: ['18:00', '20:00'] } }, new Date(2026, 11, 5), []), worksOn({ ...staly, hours: { 6: ['18:00', '20:00'] } }, new Date(2026, 11, 6), [])],
      [true, false, true]); ok('34 kropka przy dniu: dzień telefonu, w którym jest ta praca');
    const evening = { ...staly, hours: { 6: ['18:00', '20:00'] } }, late2 = { ...staly, hours: { 6: ['10:00', '18:00'] } };
    assert.deepEqual([weeklyText(evening, new Date(2026, 11, 5)), weeklyText(evening, new Date(2026, 11, 6)), weeklyText(late2, new Date(2026, 11, 5))], [null, '02:00–04:00', '18:00–02:00']);
    process.env.TZ = 'Europe/Warsaw';
    assert.deepEqual([weeklyText(evening, new Date(2026, 11, 5)), weeklyText(evening, new Date(2026, 11, 6)), weeklyText({ ...staly, hours: { 6: ['22:00', '24:00'] } }, new Date(2026, 11, 5))], ['18:00–20:00', null, '22:00–24:00']);
    ok('35 grafik: napis „Stałe godziny” zgodny z kropką przy dniu');
    // dwie osoby i dwa dni pracy: za granicą te same chwile i te same osoby co w Polsce
    const two = (zone) => {
      process.env.TZ = zone;
      return [4, 5, 6, 7].flatMap((d) => freeSlots({ day: new Date(2026, 11, d), serviceId: 'x', durationMin: 60, rooms, shifts: [], busy: [], now: new Date(Date.UTC(2026, 11, 1)),
        therapists: [{ ...staly, hours: { 5: ['14:00', '20:00'], 6: ['10:00', '14:00'] } }, { ...gosc, hours: { 6: ['12:00', '18:00'] } }] })).map((x) => `${x.start.toISOString()} ${x.therapistId}`);
    };
    const pl2 = two('Europe/Warsaw'); assert.equal(pl2.length, 26);
    for (const zone of ZONES) assert.deepEqual(two(zone), pl2, zone);
    ok('36 dwie osoby i dwa dni pracy na telefonie w innej strefie');
  } finally { if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz; }
}
