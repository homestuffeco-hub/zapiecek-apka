// node --experimental-strip-types --import ./tests/register.mjs tests/reports.test.mjs
// Raporty (0079): zakresy dat w czasie polskim, zapis dat i godzin, odczyt odpowiedzi bazy, spójność danych przykładowych.
import assert from 'node:assert/strict';
globalThis.__ZAPIECEK_MODE__ = 'demo';
const { initBackend } = await import('../src/backend.ts');
await initBackend();
const { addDays, barWidth, dayRows, fmtHours, money, parsePlDate, parseReport, pct, plDate, plDay, rangeFor, rangeProblem, todayWarsaw } = await import('../src/reports.ts');
const { demoReport, loadReport } = await import('../src/reports-api.ts');

let ok = 0;
const t = async (name, fn) => { await fn(); ok++; console.log('ok', name); };
const sum = (list, f) => list.reduce((a, x) => a + f(x), 0);

await t('dziś w Polsce: północ zimą (+1 h) i latem (+2 h)', () => {
  assert.equal(todayWarsaw(new Date('2026-12-22T22:59:59Z')), '2026-12-22');
  assert.equal(todayWarsaw(new Date('2026-12-22T23:00:00Z')), '2026-12-23');
  assert.equal(todayWarsaw(new Date('2026-07-01T21:59:59Z')), '2026-07-01');
  assert.equal(todayWarsaw(new Date('2026-07-01T22:00:00Z')), '2026-07-02');
  assert.equal(todayWarsaw(new Date('2026-12-31T23:30:00Z')), '2027-01-01');
});
await t('dziś w Polsce: dni zmiany czasu (29.03 i 25.10.2026)', () => {
  assert.equal(todayWarsaw(new Date('2026-03-28T22:30:00Z')), '2026-03-28', 'przed zmianą jeszcze +1 h');
  assert.equal(todayWarsaw(new Date('2026-03-29T22:30:00Z')), '2026-03-30', 'po zmianie +2 h');
  assert.equal(todayWarsaw(new Date('2026-10-24T22:30:00Z')), '2026-10-25', 'przed zmianą jeszcze +2 h');
  assert.equal(todayWarsaw(new Date('2026-10-25T22:30:00Z')), '2026-10-25', 'po zmianie +1 h');
});
await t('zakres: dziś', () => assert.deepEqual(rangeFor('today', '2026-12-22'), { from: '2026-12-22', to: '2026-12-22' }));
await t('zakres: tydzień od poniedziałku do niedzieli', () => {
  const week = { from: '2026-12-21', to: '2026-12-27' };
  for (const d of ['2026-12-21', '2026-12-22', '2026-12-27']) assert.deepEqual(rangeFor('week', d), week, d);
});
await t('zakres: tydzień przez Nowy Rok i przez zmianę czasu', () => {
  for (const d of ['2026-12-29', '2026-12-31', '2027-01-01', '2027-01-03']) assert.deepEqual(rangeFor('week', d), { from: '2026-12-28', to: '2027-01-03' }, d);
  assert.deepEqual(rangeFor('week', '2027-01-04'), { from: '2027-01-04', to: '2027-01-10' });
  assert.deepEqual(rangeFor('week', '2026-10-25'), { from: '2026-10-19', to: '2026-10-25' });
});
await t('zakres: ten miesiąc, także luty w roku przestępnym', () => {
  assert.deepEqual(rangeFor('month', '2026-12-22'), { from: '2026-12-01', to: '2026-12-31' });
  assert.deepEqual(rangeFor('month', '2027-02-10'), { from: '2027-02-01', to: '2027-02-28' });
  assert.deepEqual(rangeFor('month', '2028-02-29'), { from: '2028-02-01', to: '2028-02-29' });
});
await t('zakres: poprzedni miesiąc, ze stycznia na grudzień', () => {
  assert.deepEqual(rangeFor('prevMonth', '2027-01-15'), { from: '2026-12-01', to: '2026-12-31' });
  assert.deepEqual(rangeFor('prevMonth', '2026-12-31'), { from: '2026-11-01', to: '2026-11-30' });
  assert.deepEqual(rangeFor('prevMonth', '2027-03-31'), { from: '2027-02-01', to: '2027-02-28' });
});
await t('data wpisana ręcznie', () => {
  assert.equal(parsePlDate('22.12.2026'), '2026-12-22');
  assert.equal(parsePlDate(' 1.2.2026 '), '2026-02-01');
  assert.equal(parsePlDate('29.02.2028'), '2028-02-29');
  for (const bad of ['31.02.2026', '29.02.2027', '0.12.2026', '1.13.2026', '1.12.26', '2026-12-01', '', 'dziś']) assert.equal(parsePlDate(bad), null, bad);
});
await t('zapis dat', () => {
  assert.equal(plDate('2026-12-01'), '1.12.2026');
  assert.equal(plDate('2026-02-22'), '22.02.2026');
  assert.equal(plDay('2026-12-01'), '1.12');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  for (const d of ['2026-12-01', '2027-02-28']) assert.equal(parsePlDate(plDate(d)), d, 'zapis i odczyt się zgadzają');
});
await t('godziny', () => {
  assert.deepEqual([0, 45, 60, 720, 750, 61, -5].map(fmtHours), ['0 min', '45 min', '1 h', '12 h', '12 h 30 min', '1 h 1 min', '0 min']);
});
await t('kwoty: tysiące oddzielone twardą spacją', () => {
  const shown = [0, 850, 1000, 12345.5, 1234567, 170.05, -1500].map((n) => money(n));
  assert.deepEqual(shown.map((s) => s.replaceAll('\u00A0', '_')), ['0_zł', '850_zł', '1_000_zł', '12_345,50_zł', '1_234_567_zł', '170,05_zł', '-1_500_zł']);
});
await t('procent: zaokrąglenie i brak podstawy', () => {
  assert.equal(pct(25, 40), 63);
  assert.equal(pct(1, 3), 33);
  assert.equal(pct(0, 10), 0);
  assert.equal(pct(5, 0), null);
});
await t('szerokość paska zawsze 0–100', () => {
  assert.equal(barWidth(50, 200), 25);
  assert.equal(barWidth(300, 200), 100);
  assert.equal(barWidth(-1, 200), 0);
  assert.equal(barWidth(5, 0), 0);
});
await t('błędy zakresu jak w bazie', () => {
  assert.equal(rangeProblem('2026-12-01', '2026-12-01'), null);
  assert.equal(rangeProblem('2026-12-02', '2026-12-01'), 'Wybierz zakres dat.');
  assert.equal(rangeProblem(null, '2026-12-01'), 'Wybierz zakres dat.');
  assert.equal(rangeProblem('2026-02-31', '2026-12-01'), 'Wybierz zakres dat.');
  assert.equal(rangeProblem('2026-01-01', addDays('2026-01-01', 366)), null);
  assert.equal(rangeProblem('2026-01-01', addDays('2026-01-01', 367)), 'Najwyżej rok naraz.');
});
await t('dni: krótki zakres pokazuje też puste dni, ale nie przyszłe', () => {
  const days = [{ day: '2026-12-21', total: 170, count: 1 }];
  const r = dayRows({ from: '2026-12-20', to: '2026-12-26', days }, '2026-12-22');
  assert.equal(r.top, false);
  assert.deepEqual(r.rows.map((x) => [x.day, x.total]), [['2026-12-20', 0], ['2026-12-21', 170], ['2026-12-22', 0]]);
});
await t('dni: 31 dni to pełna lista, 32 dni to 10 najlepszych', () => {
  const days = Array.from({ length: 32 }, (_, i) => ({ day: addDays('2026-10-01', i), total: i * 10, count: 1 }));
  const full = dayRows({ from: '2026-10-01', to: '2026-10-31', days: days.slice(0, 31) }, '2026-12-22');
  assert.equal(full.top, false);
  assert.equal(full.rows.length, 31);
  const top = dayRows({ from: '2026-10-01', to: '2026-11-01', days }, '2026-12-22');
  assert.equal(top.top, true);
  assert.equal(top.rows.length, 10);
  assert.equal(top.rows[0].day, '2026-11-01');
  assert.equal(days[0].total, 0, 'dane wejściowe bez zmian');
});
await t('odpowiedź bazy: braki nie wywracają ekranu, liczby z tekstu', () => {
  const empty = parseReport(null, '2026-12-01', '2026-12-31');
  assert.equal(empty.revenue.total, 0);
  assert.deepEqual([empty.days, empty.promotions, empty.occupancy, empty.revenue.therapists], [[], [], [], []]);
  const r = parseReport({
    revenue: { total: '170.50', count: 1, byMethod: { card: 170.5 }, therapists: null },
    days: [{ day: '2026-12-02', total: 170.5, count: 1 }, {}],
    clients: { new: 1, returning: 2, unknown: 3 }, promotions: [{ id: 'p', title: 'Zima', bookings: 2, revenue: 300, archived: true }],
    occupancy: [{ id: 'a', name: 'Ania', color: null, workMin: 0, bookedMin: 0, emptyMin: 0, outsideMin: 60, pct: null }],
  }, '2026-12-01', '2026-12-31');
  assert.equal(r.revenue.total, 170.5);
  assert.equal(r.revenue.byMethod.card, 170.5);
  assert.equal(r.days.length, 1);
  assert.deepEqual(r.clients, { new: 1, returning: 2, unknown: 3 });
  assert.equal(r.promotions[0].archived, true);
  assert.equal(r.occupancy[0].pct, null);
  const { byTherapists } = parseReport({ revenue: { vouchersSoldTherapists: '120', vouchersSaunaFromTherapists: 50, passesSoldTherapists: 300 } }, '2026-12-01', '2026-12-31');
  assert.deepEqual([byTherapists, empty.byTherapists], [{ vouchers: 120, sauna: 50, passes: 300 }, { vouchers: 0, sauna: 0, passes: 0 }]);
});
await t('dane przykładowe: sumy się zgadzają i są powtarzalne', () => {
  const r = demoReport('2026-12-01', '2026-12-31', '2026-12-22');
  assert.deepEqual(r, demoReport('2026-12-01', '2026-12-31', '2026-12-22'));
  const total = r.revenue.total;
  assert.ok(total > 0);
  assert.equal(sum(r.days, (d) => d.total), total);
  assert.equal(sum(r.days, (d) => d.count), r.revenue.count);
  assert.equal(sum(Object.values(r.revenue.byMethod), (x) => x), total);
  assert.equal(sum(Object.values(r.revenue.byKind), (x) => x), total);
  assert.equal(sum(r.revenue.therapists, (x) => x.total), total);
  assert.equal(r.revenue.therapists.length, 2);
  assert.ok(r.days.every((d) => d.day <= '2026-12-22'), 'bez przyszłych dni');
  for (const o of r.occupancy) assert.equal(o.bookedMin + o.emptyMin, o.workMin);
});
await t('dane przykładowe: przyszły zakres jest pusty, zły zakres daje komunikat', async () => {
  assert.equal(demoReport('2027-01-01', '2027-01-31', '2026-12-22').revenue.total, 0);
  assert.equal((await loadReport('2026-11-01', '2026-11-30')).from, '2026-11-01');
  await assert.rejects(loadReport('2026-12-02', '2026-12-01'), /Wybierz zakres dat\./);
});
console.log(`${ok}/${ok} OK`);
