// Loading the owner's report (0079). live / preview: admin_report; demo: sample numbers worked out from the range,
// so the same range always shows the same report and all parts add up. Test: tests/reports.test.mjs.
import { ApiError, call, getMode } from './backend';
import type { PayMethod } from './settlement';
import { addDays, parseReport, pct, rangeProblem, todayWarsaw, type Report } from './reports';

export async function loadReport(from: string, to: string): Promise<Report> {
  const problem = rangeProblem(from, to);
  if (problem) throw new ApiError(problem);
  if (getMode() === 'demo') return demoReport(from, to, todayWarsaw(new Date()));
  return parseReport(await call('admin_report', { p_from: from, p_to: to }), from, to);
}

const PRICES = [170, 220, 150, 250, 190];
const PAID_WITH: PayMethod[] = ['card', 'cash', 'blik'];

/** Sample report. Days after `today` stay empty, like in the real one. */
export function demoReport(from: string, to: string, today: string): Report {
  const r = parseReport({}, from, to);
  const people = [
    { id: 't-ania', name: 'Ania', color: '#B5712E', total: 0, count: 0, workMin: 0, bookedMin: 0, outsideMin: 0 },
    { id: 't-darek', name: 'Darek', color: '#2E6B4E', total: 0, count: 0, workMin: 0, bookedMin: 0, outsideMin: 0 },
  ];
  const last = to < today ? to : today;
  let visits = 0;
  for (let day = from; day <= last; day = addDays(day, 1)) {
    const n = Math.round(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
    const weekday = (n + 3) % 7; // 0 = Monday (1.01.1970 was a Thursday)
    if (weekday === 6) continue; // closed on Sundays
    people[0].workMin += 480;
    if (weekday % 2) people[1].workMin += 240;
    const count = 2 + (n % 3);
    let total = 0;
    for (let i = 0; i < count; i++) {
      const who = weekday % 2 && i === 1 ? people[1] : people[0];
      const price = PRICES[(n + i) % PRICES.length];
      who.total += price; who.count++; who.bookedMin += 60;
      r.revenue.byMethod[PAID_WITH[(n + i) % 3]] += price;
      total += price;
    }
    visits += count;
    r.revenue.total += total; r.revenue.byKind.masaz += total;
    r.days.push({ day, total, count });
  }
  r.revenue.count = visits;
  if (!visits) return r;

  people[0].outsideMin = 60;
  r.revenue.unsettled = 1;
  r.revenue.therapists = people.filter((p) => p.count).map(({ id, name, color, total, count }) => ({ id, name, color, total, count })).sort((a, b) => b.total - a.total);
  r.revenue.vouchersSold = 300; r.revenue.passesSold = 765;
  r.vouchers = { sold: 2, soldValue: 300, redeemed: 1, redeemedValue: 200 };
  r.passes = { sold: 1, soldValue: 765, used: 2, usedValue: 306 };
  r.byTherapists = { vouchers: 100, sauna: 50, passes: 0 };
  r.rentals = { count: 1, total: 480 };
  const unknown = Math.floor(visits / 4), fresh = Math.ceil(visits / 5);
  r.clients = { new: fresh, returning: Math.floor((visits - unknown - fresh) / 2), unknown };
  r.promotions = [{ id: 'promo-demo', title: 'Masaż i wieczór w saunie', bookings: 1, revenue: r.days[0].total > 250 ? 250 : r.days[0].total, archived: false }];
  r.occupancy = people.filter((p) => p.workMin).map((p) => ({
    id: p.id, name: p.name, color: p.color, workMin: p.workMin, bookedMin: p.bookedMin, emptyMin: p.workMin - p.bookedMin,
    outsideMin: p.outsideMin, pct: pct(p.bookedMin, p.workMin),
  }));
  return r;
}
