// Reports for the owner (0079, Panel → Raporty): date ranges, formatting and reading the admin_report answer.
// Pure functions only (no backend, no react-native). Days are Polish calendar days, whatever the phone's time zone.
// Test: tests/reports.test.mjs. Loading the data: reports-api.ts.
import type { PayMethod, Revenue } from './settlement';

export type RangeKind = 'today' | 'week' | 'month' | 'prevMonth' | 'custom';
export type DateRange = { from: string; to: string };

export type DayTotal = { day: string; total: number; count: number };
export type PromotionRow = { id: string; title: string; bookings: number; revenue: number; archived: boolean };
/** Minutes; `emptyMin` = working time without a visit, `outsideMin` = visits outside the working hours, `pct` null = no working hours. */
export type OccupancyRow = {
  id: string; name: string; color: string | null; workMin: number; bookedMin: number; emptyMin: number; outsideMin: number; pct: number | null;
};
export type Report = {
  from: string; to: string;
  revenue: Revenue & { therapists: NonNullable<Revenue['therapists']> };
  days: DayTotal[];
  rentals: { count: number; total: number };
  vouchers: { sold: number; soldValue: number; redeemed: number; redeemedValue: number };
  passes: { sold: number; soldValue: number; used: number; usedValue: number };
  /** The therapists' share of the sales above (0084); `sauna` = the sauna part of their vouchers, which belongs to the owner. */
  byTherapists: { vouchers: number; sauna: number; passes: number };
  clients: { new: number; returning: number; unknown: number };
  promotions: PromotionRow[];
  occupancy: OccupancyRow[];
};

// ===== Dates =====
const DAY = 86_400_000;
const pad = (n: number) => String(n).padStart(2, '0');
const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const isoUtc = (ms: number) => {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
};
/** Midnight UTC of a calendar day; NaN when there is no such day (31.02). Used only to count days, never as a moment in time. */
const dayMs = (iso: string): number => {
  const m = DAY_RE.exec(iso);
  if (!m) return NaN;
  const ms = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  return isoUtc(ms) === iso ? ms : NaN;
};
export const addDays = (iso: string, n: number) => isoUtc(dayMs(iso) + n * DAY);

// EU summer time: UTC+2 from the last Sunday of March to the last Sunday of October, 01:00 UTC. No Intl, as in closures.ts.
const lastSundayUtc = (year: number, month: number) => {
  const lastDay = new Date(Date.UTC(year, month + 1, 0));
  return Date.UTC(year, month, lastDay.getUTCDate() - lastDay.getUTCDay(), 1);
};
/** The day it is in Poland at this moment. */
export function todayWarsaw(now: Date): string {
  const ms = now.getTime(), year = now.getUTCFullYear();
  const summer = ms >= lastSundayUtc(year, 2) && ms < lastSundayUtc(year, 9);
  return isoUtc(ms + (summer ? 2 : 1) * 3_600_000);
}

/** Whole week (Monday–Sunday) or whole month around `today`. 'custom' starts as this month until the owner types own dates. */
export function rangeFor(kind: RangeKind, today: string): DateRange {
  if (kind === 'today') return { from: today, to: today };
  if (kind === 'week') {
    const from = addDays(today, -((new Date(dayMs(today)).getUTCDay() + 6) % 7));
    return { from, to: addDays(from, 6) };
  }
  const [y, m] = today.split('-').map(Number);
  const first = m - 1 - (kind === 'prevMonth' ? 1 : 0); // -1 = December of the year before, Date.UTC handles it
  return { from: isoUtc(Date.UTC(y, first, 1)), to: isoUtc(Date.UTC(y, first + 1, 0)) };
}

/** 'DD.MM.RRRR' (also 'D.M.RRRR') → 'YYYY-MM-DD'; null when it is not a real date. */
export function parsePlDate(text: string): string | null {
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(text.trim());
  if (!m) return null;
  const iso = `${m[3]}-${pad(+m[2])}-${pad(+m[1])}`;
  return Number.isNaN(dayMs(iso)) ? null : iso;
}
/** '1.12.2026' */
export const plDate = (iso: string) => `${+iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
/** '1.12' */
export const plDay = (iso: string) => `${+iso.slice(8, 10)}.${iso.slice(5, 7)}`;

/** Same rules and texts as admin_report. null = the range is fine. */
export function rangeProblem(from: string | null, to: string | null): string | null {
  const a = dayMs(from ?? ''), b = dayMs(to ?? '');
  if (Number.isNaN(a) || Number.isNaN(b) || a > b) return 'Wybierz zakres dat.';
  return (b - a) / DAY > 366 ? 'Najwyżej rok naraz.' : null;
}

// ===== Numbers =====
/** '850 zł', '12 345,50 zł'; non-breaking spaces keep the amount in one line. */
export function money(n: number): string {
  const [whole, cents] = (Number.isInteger(n) ? String(n) : n.toFixed(2)).split('.');
  return `${whole.replace(/\B(?=(\d{3})+$)/g, '\u00A0')}${cents ? `,${cents}` : ''}\u00A0zł`;
}
/** '0 min', '45 min', '12 h', '12 h 30 min' */
export function fmtHours(min: number): string {
  const total = Math.max(0, Math.round(min)), h = Math.floor(total / 60), m = total % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}
/** Whole percent of `b`; null when there is nothing to compare with. */
export const pct = (a: number, b: number): number | null => (b > 0 ? Math.round((100 * a) / b) : null);
/** Bar length in percent, 0..100. */
export const barWidth = (value: number, max: number) => (max > 0 ? Math.min(100, Math.max(0, (100 * value) / max)) : 0);

export const TOP_DAYS = 10;
/** Rows of the "days" card. Up to 31 days: every day so far, also those without takings; longer: the best days only. */
export function dayRows(r: Pick<Report, 'from' | 'to' | 'days'>, today: string): { rows: DayTotal[]; top: boolean } {
  const length = (dayMs(r.to) - dayMs(r.from)) / DAY + 1;
  if (length > 31) {
    return { rows: [...r.days].sort((a, b) => b.total - a.total || a.day.localeCompare(b.day)).slice(0, TOP_DAYS), top: true };
  }
  const rows: DayTotal[] = [];
  for (let i = 0; i < length; i++) {
    const day = addDays(r.from, i), found = r.days.find((d) => d.day === day);
    if (found) rows.push(found);
    else if (day <= today) rows.push({ day, total: 0, count: 0 });
  }
  return { rows, top: false };
}

// ===== Reading the database answer (missing keys never crash the screen) =====
type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {});
const rowsOf = (v: unknown): Raw[] => (Array.isArray(v) ? v.map(obj) : []);
const num = (v: unknown): number => { const n = Number(v ?? 0); return Number.isFinite(n) ? n : 0; };
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

export function parseReport(raw: unknown, from: string, to: string): Report {
  const r = obj(raw), rev = obj(r.revenue), k = obj(rev.byKind), m = obj(rev.byMethod);
  const rent = obj(r.rentals), v = obj(r.vouchers), p = obj(r.passes), c = obj(r.clients);
  const byMethod: Record<PayMethod, number> = { cash: num(m.cash), card: num(m.card), blik: num(m.blik), transfer: num(m.transfer), other: num(m.other) };
  return {
    from, to,
    revenue: {
      from, to, total: num(rev.total), count: num(rev.count), byMethod,
      byKind: { masaz: num(k.masaz), sauna: num(k.sauna), wydarzenie: num(k.wydarzenie), inne: num(k.inne) },
      vouchersSold: num(rev.vouchersSold), passesSold: num(rev.passesSold), unsettled: num(rev.unsettled),
      therapists: rowsOf(rev.therapists).map((t) => ({ id: String(t.id ?? ''), name: str(t.name), color: str(t.color) || null, total: num(t.total), count: num(t.count) })),
    },
    days: rowsOf(r.days).map((d) => ({ day: str(d.day), total: num(d.total), count: num(d.count) })).filter((d) => DAY_RE.test(d.day)),
    rentals: { count: num(rent.count), total: num(rent.total) },
    vouchers: { sold: num(v.sold), soldValue: num(v.soldValue), redeemed: num(v.redeemed), redeemedValue: num(v.redeemedValue) },
    passes: { sold: num(p.sold), soldValue: num(p.soldValue), used: num(p.used), usedValue: num(p.usedValue) },
    byTherapists: { vouchers: num(rev.vouchersSoldTherapists), sauna: num(rev.vouchersSaunaFromTherapists), passes: num(rev.passesSoldTherapists) },
    clients: { new: num(c.new), returning: num(c.returning), unknown: num(c.unknown) },
    promotions: rowsOf(r.promotions).map((x) => ({ id: String(x.id ?? ''), title: str(x.title), bookings: num(x.bookings), revenue: num(x.revenue), archived: x.archived === true })),
    occupancy: rowsOf(r.occupancy).map((o) => ({
      id: String(o.id ?? ''), name: str(o.name), color: str(o.color) || null, workMin: num(o.workMin), bookedMin: num(o.bookedMin),
      emptyMin: num(o.emptyMin), outsideMin: num(o.outsideMin), pct: o.pct == null ? null : num(o.pct),
    })),
  };
}
