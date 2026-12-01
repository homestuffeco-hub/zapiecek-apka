// Testy liczenia wolnych godzin masażu. Uruchom: node --experimental-strip-types tests/slots.test.mjs
import { freeSlots } from '../src/slots.ts';
import assert from 'node:assert/strict';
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
