// Przerwy i godziny masażu (0065) — wszystko ustawiają właściciel i masażyści, tu tylko liczenie.
// Przerwa po wizycie: ten zabieg u tej osoby → ta osoba → ogólna Zapiecka. Tak samo liczy baza (massage_break).
import type { Busy } from './slots';

export type BreakRow = { therapistId: string; variantId: string | null; minutes: number };
export type MassageRules = {
  breakMin: number;            // przerwa masażysty po każdym masażu
  stepMin: number;             // co ile minut pokazywać godziny
  leadMin: number;             // najpóźniej tyle minut przed wizytą
  cancelHours: number | null;  // do ilu godzin przed wizytą bezpłatne odwołanie; null = nic nie piszemy
  breaks: BreakRow[];
};
// Baza sprzed 0065 nie przysyła zasad: zostaje dawne zachowanie, bez przerwy.
export const OLD_RULES: MassageRules = { breakMin: 0, stepMin: 30, leadMin: 120, cancelHours: null, breaks: [] };
export const DEMO_RULES: MassageRules = { ...OLD_RULES, breakMin: 30 };

const num = (v: unknown, from: number, or: number) => (typeof v === 'number' && Number.isFinite(v) && v >= from ? v : or);
export function readRules(r: Partial<MassageRules> | null | undefined): MassageRules {
  if (!r) return OLD_RULES;
  return {
    breakMin: num(r.breakMin, 0, OLD_RULES.breakMin), stepMin: num(r.stepMin, 5, OLD_RULES.stepMin), leadMin: num(r.leadMin, 0, OLD_RULES.leadMin),
    cancelHours: typeof r.cancelHours === 'number' ? r.cancelHours : null, breaks: Array.isArray(r.breaks) ? r.breaks : [],
  };
}

/** Własna przerwa wpisana dokładnie tutaj (bez szukania szerzej); null = nie ustawiono. */
export const ownBreak = (r: MassageRules, therapistId: string, variantId: string | null): number | null =>
  r.breaks.find((b) => b.therapistId === therapistId && b.variantId === variantId)?.minutes ?? null;

export const breakFor = (r: MassageRules, therapistId: string, variantId: string | null | undefined): number =>
  (variantId ? ownBreak(r, therapistId, variantId) : null) ?? ownBreak(r, therapistId, null) ?? r.breakMin;

export const cancelText = (r: MassageRules) => (r.cancelHours == null ? '' : r.cancelHours === 0 ? 'Bezpłatna zmiana lub odwołanie do rozpoczęcia wizyty.'
  : `Bezpłatna zmiana lub odwołanie do ${r.cancelHours} h przed wizytą.`);

/** Godzina po masażu i przerwie, np. 12:00 + 90 + 30 → „14:00” (przykład przy ustawieniach). */
export function nextAfter(from: string, minutes: number, breakMin: number): string {
  const [h, m] = from.split(':').map(Number);
  const t = (h * 60 + m + minutes + breakMin) % (24 * 60);
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

/**
 * Wizyta wpisywana ręcznie (właściciel, masażysta): czy zabraknie przerwy przed nią albo po niej. Tylko do pytania „mimo to?”.
 * Wizyty nachodzące na siebie odrzuca baza, więc tu ich nie liczymy. `skipStart`: zmieniana wizyta nie koliduje sama ze sobą.
 */
export function missingBreak(busy: Busy[], therapistId: string, start: Date, end: Date, breakMin: number, skipStart?: Date | null): 'before' | 'after' | null {
  const MIN = 60_000;
  const visits = busy.filter((b) => b.therapistId === therapistId && b.roomId && +b.start !== (skipStart ? +skipStart : NaN));
  if (visits.some((b) => b.end <= start && +start < +b.end + (b.breakMin ?? 0) * MIN)) return 'before';
  if (visits.some((b) => b.start >= end && +b.start < +end + breakMin * MIN)) return 'after';
  return null;
}
