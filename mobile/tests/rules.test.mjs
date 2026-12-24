// node --experimental-strip-types --import ./tests/register.mjs tests/rules.test.mjs
// Zasady rezerwacji (0072, edycja na maxa, partia 4): limity właściciela jako pola, własne zasady masażysty w wolnych godzinach,
// odwołanie do 3 godzin przed (0088), długość uwag i wybór z linku.
import assert from 'node:assert/strict';
import * as mr from '../src/massage-rules.ts';
import { OLD_RULES, leadFor, readRules } from '../src/massage-rules.ts';
import { freeSlots } from '../src/slots.ts';
import { describeTimeOff, fmtPlDate, parsePlDate, timeOffRange, wholeDays } from '../src/time-off.ts';

process.env.TZ = 'Europe/Warsaw'; // stałe godziny masażysty są w czasie polskim, a serwer GitHuba liczy w UTC

let ok = 0;
const t = (name, fn) => { fn(); ok++; console.log('ok', name); };

t('stara baza bez nowych kluczy: dotychczasowe limity', () => {
  const r = readRules({ breakMin: 30, stepMin: 30, leadMin: 120, cancelHours: null, breaks: [] });
  assert.equal(r.maxAheadDays, 180);
  assert.equal(r.maxOpen, 8);
  assert.equal(r.eventMaxSeats, 20);
  assert.equal(r.anyPerson, true);
  assert.deepEqual(r.therapists, {});
  assert.deepEqual(readRules(null), OLD_RULES);
});
t('odwołanie: bez klucza 3 godziny i pilnowanie, a jawna wartość z bazy (także null i false) wygrywa', () => {
  const pick = (r) => { const x = readRules(r); return [x.cancelHours, x.cancelEnforce]; };
  assert.deepEqual([pick(null), pick({}), pick({ breakMin: 30 })], [[3, true], [3, true], [3, true]]);
  assert.deepEqual([pick({ cancelHours: null }), pick({ cancelEnforce: false }), pick({ cancelHours: 0, cancelEnforce: null })], [[null, true], [3, false], [0, false]]);
  assert.deepEqual([mr.DEMO_RULES.cancelHours, mr.DEMO_RULES.cancelEnforce], [3, true]);
});
t('zdanie o odwołaniu jak w regulaminie, z liczbą z ustawień', () => {
  const lost = ' Później wpłata, bon lub wejście z karnetu przepada.', say = (cancelHours, cancelEnforce = true) => mr.cancelText({ cancelHours, cancelEnforce });
  assert.equal(mr.cancelText(OLD_RULES), 'Bezpłatnie odwołasz do 3 godzin przed.' + lost);
  assert.equal(say(1), 'Bezpłatnie odwołasz do 1 godziny przed.' + lost);
  assert.equal(say(0), 'Bezpłatnie odwołasz do rozpoczęcia wizyty.' + lost);
  assert.equal(say(24, false), 'Bezpłatnie odwołasz do 24 godzin przed.', 'bez pilnowania okna nic nie przepada');
  assert.equal(say(null), '');
});
t('co wraca po odwołaniu: godziny właściciela, a po terminie przepada', () => {
  const say = (cancelHours, cancelEnforce = true) => mr.returnText({ cancelHours, cancelEnforce }, 'bon wróci', 'przepada');
  assert.equal(mr.returnText(OLD_RULES, 'wejścia wrócą', 'przepadają'), 'Odwołasz wizytę najpóźniej 3 godziny przed: wejścia wrócą. Później przepadają.');
  assert.equal(say(1), 'Odwołasz wizytę najpóźniej 1 godzinę przed: bon wróci. Później przepada.');
  assert.equal(say(24), 'Odwołasz wizytę najpóźniej 24 godziny przed: bon wróci. Później przepada.');
  // bez okna albo bez pilnowania nic nie przepada przed rozpoczęciem, więc nie straszymy
  for (const s of [say(null), say(0), say(3, false)]) assert.equal(s, 'Odwołasz wizytę przed jej rozpoczęciem: bon wróci.');
});
t('uwagi: liczymy znaki tak jak baza, a nadmiar podajemy z odmianą', () => {
  assert.equal(mr.noteLength('Zażółć 🎁'), 8, 'emotka to jeden znak');
  assert.equal(mr.noteProblem('a'.repeat(500)), null);
  assert.equal(mr.noteProblem('🎁'.repeat(500)), null);
  assert.equal(mr.noteProblem('a'.repeat(501)), 'Skróć uwagi albo odpowiedzi o 1 znak.');
  assert.equal(mr.noteProblem('a'.repeat(503)), 'Skróć uwagi albo odpowiedzi o 3 znaki.');
  assert.equal(mr.noteProblem('a'.repeat(512)), 'Skróć uwagi albo odpowiedzi o 12 znaków.');
});
t('link: osoba i masaż z adresu; sama osoba = masaż, który ona robi', () => {
  const services = [{ id: 'm1' }, { id: 'm2' }], staff = [{ id: 'darek', does: 'm1' }, { id: 'ania', does: 'm2' }];
  const from = (link) => { const x = mr.startFrom(link, services, staff, (p, s) => p.does === s.id); return [x.service?.id, x.person]; };
  assert.deepEqual([from({}), from({ s: 'm2' }), from({ t: 'ania' }), from({ t: 'darek', s: 'm1' })], [['m1', null], ['m2', null], ['m2', 'ania'], ['m1', 'darek']]);
  assert.deepEqual(from({ t: 'ktos', s: 'stary' }), ['m1', null], 'nieaktualny link: zwykły początek');
  assert.deepEqual(mr.startFrom({ t: 'ania' }, [], staff, () => false), { service: undefined, person: 'ania' });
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

t('ile dni pokazać: tyle, na ile pozwala właściciel, ale nie więcej, niż baza odda naraz', () => {
  assert.equal(mr.daysShown({ ...OLD_RULES, maxAheadDays: 7 }), 8, 'dziś + 7 dni');
  assert.equal(mr.daysShown({ ...OLD_RULES, maxAheadDays: 30 }), 31);
  assert.equal(mr.daysShown(OLD_RULES), 61, 'pół roku: dwa miesiące, bo baza oddaje najwyżej 62 dni');
  assert.ok(mr.daysShown(OLD_RULES) < mr.DAYS_FETCHED && mr.DAYS_FETCHED <= 62);
});
t('ostatni dzień: godziny dalej niż „tyle dni naprzód” znikają (baza też je odrzuca)', () => {
  assert.deepEqual(freeSlots({ ...base, therapists: [ania], maxAheadDays: 1 }).map((s) => s.time), ['10:00', '11:00', '12:00'], 'teraz jest 12:00, limit 1 dzień');
  assert.equal(freeSlots({ ...base, therapists: [ania], maxAheadDays: 2 }).length, 8);
});
t('kto masuje: „Dowolna osoba” tylko, gdy właściciel na to pozwala', () => {
  assert.equal(mr.whoFor(null, ['ania', 'darek'], true), 'any');
  assert.equal(mr.whoFor('darek', ['ania', 'darek'], true), 'darek');
  assert.equal(mr.whoFor('darek', ['ania'], true), 'any', 'wybrana osoba nie robi tego masażu');
  assert.equal(mr.whoFor(null, ['ania', 'darek'], false), 'ania', 'wyłączone: pierwsza osoba, która robi ten masaż');
  assert.equal(mr.whoFor('darek', ['ania', 'darek'], false), 'darek');
  assert.equal(mr.whoFor('darek', ['ania'], false), 'ania', 'po zmianie masażu nie wraca „Dowolna osoba”');
  assert.equal(mr.whoFor('any', ['ania'], false), 'ania');
  assert.equal(mr.whoFor(null, [], false), null, 'nikt nie robi tego masażu');
});
t('promocja bez wskazanej osoby: przy wyłączonej „Dowolnej osobie” klient wybiera sam', () => {
  assert.equal(mr.pickedWho(null, ['ania', 'darek'], true), 'any');
  assert.equal(mr.pickedWho(null, ['ania', 'darek'], false), null, 'nic nie zaznaczone');
  assert.equal(mr.pickedWho('any', ['ania', 'darek'], false), null, 'wyłączone w trakcie: wybór od nowa');
  assert.equal(mr.pickedWho('ania', ['ania', 'darek'], false), 'ania');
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

t('do kiedy klient sam odwoła: okno przed masażem i wydarzeniem, także w pakiecie (0083, 0088)', () => {
  const on = { ...OLD_RULES, cancelEnforce: true, cancelHours: 24 }, off = { ...OLD_RULES, cancelEnforce: false, cancelHours: 24 };
  const until = (b, r) => mr.cancelUntil(b, r)?.toISOString() ?? null;
  const massage = { kind: 'masaz', start: '2027-01-10T15:00:00Z', end: '2027-01-10T16:00:00Z' };
  const evening = { kind: 'sauna', start: '2027-01-10T16:00:00Z', end: '2027-01-10T22:00:00Z' };
  const event = { kind: 'wydarzenie', start: '2027-01-12T18:00:00Z', end: '2027-01-12T22:00:00Z' };
  // bez pilnowania okna i osobne rezerwacje: jak dotąd
  assert.equal(until(massage, off), '2027-01-10T15:00:00.000Z');
  assert.equal(until(massage, on), '2027-01-09T15:00:00.000Z');
  assert.equal(until(evening, on), '2027-01-10T20:00:00.000Z', 'zapisy zamykają się 2 h przed końcem');
  assert.equal(until(event, on), '2027-01-11T18:00:00.000Z', 'wydarzenie ma to samo okno co masaż');
  assert.equal(until(event, off), '2027-01-12T18:00:00.000Z');
  assert.equal(until(massage, OLD_RULES), '2027-01-10T12:00:00.000Z', 'domyślnie 3 godziny');
  assert.equal(until({ kind: 'masaz', start: null, end: null }, on), null);
  // pakiet: masaż jest w drugiej części
  const packageMassageStart = '2027-01-10T15:00:00Z';
  assert.equal(until({ ...evening, packageMassageStart }, on), '2027-01-09T15:00:00.000Z');
  assert.equal(until({ ...event, packageMassageStart }, on), '2027-01-09T15:00:00.000Z');
  // bez okna: do początku pierwszej części
  assert.equal(until({ ...evening, packageMassageStart }, off), '2027-01-10T15:00:00.000Z');
  assert.equal(until({ ...evening, packageMassageStart }, { ...on, cancelHours: null }), '2027-01-10T15:00:00.000Z');
  // masaż kilka dni po wydarzeniu: liczy się wcześniejszy termin; stara baza nie podaje klucza albo daje null
  assert.equal(until({ ...event, packageMassageStart: '2027-01-20T15:00:00Z' }, on), '2027-01-11T18:00:00.000Z');
  assert.equal(until({ ...massage, packageMassageStart: null }, on), '2027-01-09T15:00:00.000Z');
  // wieczór opłacony albo z pakietu: po rozpoczęciu wejście jest wykorzystane; okna przed samym wieczorem nie ma
  for (const paid of [{ pass: {} }, { voucher: {} }, { dukaty: {} }, { package: true }]) assert.equal(until({ ...evening, ...paid }, on), '2027-01-10T16:00:00.000Z', Object.keys(paid)[0]);
});
t('pakiet przy masażu: druga część z listy wizyt skraca termin, a rozliczona blokuje odwołanie', () => {
  const m = { id: 'm', kind: 'masaz', start: '2027-01-20T15:00:00Z', end: '2027-01-20T16:00:00Z', package: true };
  const w = { id: 'w', kind: 'wydarzenie', start: '2027-01-12T18:00:00Z', end: '2027-01-12T22:00:00Z', package: true, packageMassageStart: m.start };
  const e = { ...w, id: 'e', kind: 'sauna' }, alone = { ...m, id: 'x', package: false };
  const at = (h, m = 0) => new Date(Date.UTC(2027, 0, 12, h, m)), can = (b, now, other) => mr.canCancelNow(b, OLD_RULES, now, other);
  assert.deepEqual([mr.otherPart(m, [alone, m, w]), mr.otherPart(w, [w, m]), mr.otherPart(m, [m]), mr.otherPart(alone, [alone, w])], [w, m, null, null]);
  assert.deepEqual([can(m, at(14, 59), w), can(m, at(15, 1), w), can(w, at(15, 1), m)], [true, false, false], '3 godziny przed wydarzeniem, które jest pierwsze');
  assert.deepEqual([can(m, at(17, 59), e), can(m, at(18, 1), e)], [true, false], 'wieczór nie ma okna, ale po jego rozpoczęciu pakietu się nie odwoła');
  assert.deepEqual([can({ ...m, settled: true }, at(10), w), can(m, at(10), { ...w, settled: true })], [false, false]);
  assert.equal(can({ kind: 'masaz', start: null, end: null }, at(10)), true, 'bez terminu nic nie ogranicza');
});

console.log(`${ok}/${ok} OK`);
