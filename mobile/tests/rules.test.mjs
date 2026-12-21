// node --experimental-strip-types --import ./tests/register.mjs tests/rules.test.mjs
// Zasady rezerwacji (0072, edycja na maxa, partia 4): limity właściciela jako pola, własne zasady masażysty w wolnych godzinach.
import assert from 'node:assert/strict';
import { OLD_RULES, leadFor, readRules } from '../src/massage-rules.ts';
import { freeSlots } from '../src/slots.ts';
import { describeTimeOff, fmtPlDate, parsePlDate, timeOffRange, wholeDays } from '../src/time-off.ts';

let ok = 0;
const t = (name, fn) => { fn(); ok++; console.log('ok', name); };

t('stara baza bez nowych kluczy: dotychczasowe limity', () => {
  const r = readRules({ breakMin: 30, stepMin: 30, leadMin: 120, cancelHours: null, breaks: [] });
  assert.equal(r.maxAheadDays, 180);
  assert.equal(r.maxOpen, 8);
  assert.equal(r.eventMaxSeats, 20);
  assert.equal(r.anyPerson, true);
  assert.equal(r.cancelEnforce, false);
  assert.deepEqual(r.therapists, {});
  assert.deepEqual(readRules(null), OLD_RULES);
});
t('nowe klucze z bazy, lista masażystów na mapę, śmieci pomijane', () => {
  const r = readRules({ maxAheadDays: 30, maxOpen: 2, eventMaxSeats: 5, anyPerson: false, cancelEnforce: true,
    therapists: [{ id: 'ania', leadMin: 1440, maxPerDay: 3 }, { id: 'darek', leadMin: null, maxPerDay: null }, { leadMin: 5 }, 'x'] });
  assert.equal(r.maxAheadDays, 30);
  assert.equal(r.anyPerson, false);
  assert.equal(r.cancelEnforce, true);
  assert.deepEqual(r.therapists, { ania: { leadMin: 1440, maxPerDay: 3 }, darek: { leadMin: null, maxPerDay: null } });
  assert.equal(leadFor(r, 'ania'), 1440);
  assert.equal(leadFor(r, 'darek'), 120, 'brak własnego = ogólne');
  assert.equal(leadFor(r, 'nikt'), 120);
  assert.equal(readRules({ maxOpen: 0, eventMaxSeats: -1, anyPerson: 'tak' }).maxOpen, 8, 'wartości poza zakresem = domyślne');
});

// Wolne godziny: jedna osoba, jeden gabinet, poniedziałek 7.01.2030 10–18, „teraz” = niedziela 6.01.2030 12:00.
const day = new Date(2030, 0, 7);
const now = new Date(2030, 0, 6, 12, 0);
const hours = { 1: ['10:00', '18:00'] };
const ania = { id: 'ania', name: 'Ania', external: false, hours, breakMin: 0 };
const darek = { id: 'darek', name: 'Darek', external: false, hours, breakMin: 0 };
const rooms = [{ id: 'r1', name: 'Gabinet 1', bufferMin: 0 }];
const base = { day, serviceId: 's1', durationMin: 60, rooms, shifts: [], busy: [], stepMin: 60, leadMin: 120, now };

t('własne wyprzedzenie masażysty: 48 h chowa jej jutrzejsze godziny, inna osoba zostaje', () => {
  const both = freeSlots({ ...base, therapists: [ania, darek] });
  assert.equal(both.length, 8, 'bez zasad: 10:00–17:00');
  const withLead = freeSlots({ ...base, therapists: [ania, darek], therapistRules: { ania: { leadMin: 48 * 60 } } });
  assert.equal(withLead.length, 8);
  assert.ok(withLead.every((s) => s.therapistId === 'darek'), 'wszystkie godziny u Darka');
  assert.equal(freeSlots({ ...base, therapists: [ania], therapistRules: { ania: { leadMin: 48 * 60 } } }).length, 0, 'sama Ania: nic na jutro');
  const partial = freeSlots({ ...base, therapists: [ania], therapistRules: { ania: { leadMin: 24 * 60 } } });
  assert.deepEqual(partial.map((s) => s.time), ['12:00', '13:00', '14:00', '15:00', '16:00', '17:00'], 'wyprzedzenie 24 h: od 12:00');
});
t('limit wizyt dziennie: po komplecie osoba znika z tego dnia', () => {
  const busy = [{ roomId: 'r1', therapistId: 'ania', start: new Date(2030, 0, 7, 10, 0), end: new Date(2030, 0, 7, 11, 0), breakMin: 0 }];
  const free = freeSlots({ ...base, busy, therapists: [ania], therapistRules: { ania: { maxPerDay: 1 } } });
  assert.equal(free.length, 0, 'Ania ma już 1 wizytę = komplet');
  const two = freeSlots({ ...base, busy, therapists: [ania], therapistRules: { ania: { maxPerDay: 2 } } });
  assert.ok(two.length > 0 && two.every((s) => s.time !== '10:00'), 'limit 2: wolne poza zajętą godziną');
  const other = freeSlots({ ...base, busy, therapists: [ania, darek], therapistRules: { ania: { maxPerDay: 1 } } });
  assert.ok(other.length > 0 && other.every((s) => s.therapistId === 'darek'), 'komplet u Ani = godziny u Darka');
  const offDay = freeSlots({ ...base, busy: [{ ...busy[0], start: new Date(2030, 0, 8, 10, 0), end: new Date(2030, 0, 8, 11, 0) }], therapists: [ania], therapistRules: { ania: { maxPerDay: 1 } } });
  assert.equal(offDay.length, 8, 'wizyta innego dnia nie liczy się do limitu');
});

t('daty wolnego po polsku: różne zapisy, niepoprawne odrzucone', () => {
  assert.equal(fmtPlDate(parsePlDate('24.12.2026')), '24.12.2026');
  assert.equal(fmtPlDate(parsePlDate('1-2-2027')), '01.02.2027');
  assert.equal(fmtPlDate(parsePlDate(' 5/3/27 ')), '05.03.2027');
  for (const bad of ['31.02.2026', '2026-12-24', '24.13.2026', 'jutro', '', '24.12.1999']) assert.equal(parsePlDate(bad), null, bad);
});
t('całe dni i opis wolnego', () => {
  const r = wholeDays(new Date(2026, 11, 24, 15, 30), new Date(2026, 11, 26));
  assert.deepEqual([r.start.getTime(), r.end.getTime()], [new Date(2026, 11, 24).getTime(), new Date(2026, 11, 27).getTime()]);
  assert.equal(describeTimeOff(r.start, r.end), '24.12.2026 – 26.12.2026');
  const one = wholeDays(new Date(2026, 11, 24), new Date(2026, 11, 24));
  assert.equal(describeTimeOff(one.start, one.end), '24.12.2026');
  assert.equal(describeTimeOff(new Date(2026, 11, 24, 9, 0), new Date(2026, 11, 24, 11, 30)), '24.12.2026, 09:00–11:30', 'godziny z Google');
});
t('formularz od–do: puste „do” = jeden dzień, błędy po polsku, limit 92 dni', () => {
  const one = timeOffRange('24.12.2026', '');
  assert.ok('start' in one && describeTimeOff(one.start, one.end) === '24.12.2026');
  assert.ok('error' in timeOffRange('', '24.12.2026'));
  assert.ok('error' in timeOffRange('26.12.2026', '24.12.2026'));
  assert.ok('error' in timeOffRange('01.01.2027', '01.06.2027'));
  assert.ok('start' in timeOffRange('01.01.2027', '31.03.2027'));
});

console.log(`${ok}/${ok} OK`);
