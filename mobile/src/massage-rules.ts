// Przerwy i zasady rezerwacji masażu (0065, 0072) — wszystko ustawiają właściciel i masażyści, tu tylko liczenie.
// Przerwa po wizycie: ten zabieg u tej osoby → ta osoba → ogólna Zapiecka. Tak samo liczy baza (massage_break).
// Od 0072: limity właściciela jako pola (dni naprzód, masaże na klienta, miejsca na wydarzeniu, „Dowolna osoba”,
// pilnowane odwołanie) i własne zasady masażysty (wyprzedzenie, wizyty dziennie).
import type { Busy } from './slots';

export type BreakRow = { therapistId: string; variantId: string | null; minutes: number };
export type TherapistRule = { leadMin: number | null; maxPerDay: number | null };
export type MassageRules = {
  breakMin: number;            // przerwa masażysty po każdym masażu
  stepMin: number;             // co ile minut pokazywać godziny
  leadMin: number;             // najpóźniej tyle minut przed wizytą
  cancelHours: number | null;  // do ilu godzin przed wizytą bezpłatne odwołanie; null = nic nie piszemy
  breaks: BreakRow[];
  maxAheadDays: number;        // najdalej tyle dni naprzód
  maxOpen: number;             // zaplanowane masaże na klienta
  eventMaxSeats: number;       // miejsca w jednej rezerwacji na wydarzenie
  anyPerson: boolean;          // klient może wybrać „Dowolna osoba”
  cancelEnforce: boolean;      // baza odrzuca odwołanie po oknie cancelHours
  therapists: Record<string, TherapistRule>; // własne zasady masażystów (id → zasady)
};
// Baza sprzed 0065 nie przysyła zasad: zostaje dawne zachowanie, bez przerwy; sprzed 0072 — dotychczasowe limity.
export const OLD_RULES: MassageRules = {
  breakMin: 0, stepMin: 30, leadMin: 120, cancelHours: null, breaks: [],
  maxAheadDays: 180, maxOpen: 8, eventMaxSeats: 20, anyPerson: true, cancelEnforce: false, therapists: {},
};
export const DEMO_RULES: MassageRules = { ...OLD_RULES, breakMin: 30 };

const num = (v: unknown, from: number, or: number) => (typeof v === 'number' && Number.isFinite(v) && v >= from ? v : or);
const bool = (v: unknown, or: boolean) => (typeof v === 'boolean' ? v : or);
const optNum = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);

/** Zasady z bazy (app_availability.rules): brakujące klucze = dotychczasowe zachowanie; lista masażystów z tablicy na mapę. */
export function readRules(r: (Partial<Omit<MassageRules, 'therapists'>> & { therapists?: unknown }) | null | undefined): MassageRules {
  if (!r) return OLD_RULES;
  const therapists: Record<string, TherapistRule> = {};
  for (const t of Array.isArray(r.therapists) ? (r.therapists as { id?: unknown; leadMin?: unknown; maxPerDay?: unknown }[]) : []) {
    if (typeof t?.id === 'string') therapists[t.id] = { leadMin: optNum(t.leadMin), maxPerDay: optNum(t.maxPerDay) };
  }
  return {
    breakMin: num(r.breakMin, 0, OLD_RULES.breakMin), stepMin: num(r.stepMin, 5, OLD_RULES.stepMin), leadMin: num(r.leadMin, 0, OLD_RULES.leadMin),
    cancelHours: typeof r.cancelHours === 'number' ? r.cancelHours : null, breaks: Array.isArray(r.breaks) ? r.breaks : [],
    maxAheadDays: num(r.maxAheadDays, 1, OLD_RULES.maxAheadDays), maxOpen: num(r.maxOpen, 1, OLD_RULES.maxOpen), eventMaxSeats: num(r.eventMaxSeats, 1, OLD_RULES.eventMaxSeats),
    anyPerson: bool(r.anyPerson, true), cancelEnforce: bool(r.cancelEnforce, false), therapists,
  };
}

// Dni masażu na listach klienta: dziś + tyle, na ile naprzód pozwala właściciel. Baza oddaje wolne terminy najwyżej
// na 62 dni naraz (app_availability), więc dłuższe wyprzedzenie i tak pokazuje dwa miesiące.
export const DAYS_FETCHED = 62;
export const daysShown = (r: Pick<MassageRules, 'maxAheadDays'>): number => Math.min(r.maxAheadDays + 1, DAYS_FETCHED - 1);

/** Kto masuje: wskazana osoba, jeśli robi ten masaż; „Dowolna osoba” tylko, gdy właściciel na to pozwala; null = klient ma wybrać. */
export const pickedWho = (picked: string | null, able: string[], anyPerson: boolean): string | null =>
  (picked && able.includes(picked) ? picked : anyPerson ? 'any' : null);
/** To samo, ale bez pytania: przy wyłączonej „Dowolnej osobie” pierwsza, która robi ten masaż; null = nikt go nie robi. */
export const whoFor = (picked: string | null, able: string[], anyPerson: boolean): string | null => pickedWho(picked, able, anyPerson) ?? able[0] ?? null;

/** Wyprzedzenie dla tej osoby: własne masażysty albo ogólne. */
export const leadFor = (r: MassageRules, therapistId: string): number => r.therapists[therapistId]?.leadMin ?? r.leadMin;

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

/** Do kiedy klient sam odwoła rezerwację — jak cancel_booking w bazie: masaż i wydarzenie do rozpoczęcia, wieczór w saunie do zamknięcia
 *  zapisów (2 h przed końcem). Gdy właściciel włączył pilnowanie okna (0072), masaż i cały pakiet z masażem (0083) tylko do `cancelHours` przed masażem. */
export function cancelUntil(b: { kind: 'masaz' | 'sauna' | 'wydarzenie'; start: string | null; end: string | null; packageMassageStart?: string | null },
  r: Pick<MassageRules, 'cancelEnforce' | 'cancelHours'>): Date | null {
  const own = b.kind === 'sauna' && b.end ? Date.parse(b.end) - 2 * 3_600_000 : b.start ? Date.parse(b.start) : null;
  const massage = b.kind === 'masaz' ? b.start : b.packageMassageStart;
  const limit = massage && r.cancelEnforce && r.cancelHours != null ? Date.parse(massage) - r.cancelHours * 3_600_000 : null;
  const until = own == null ? limit : limit == null ? own : Math.min(own, limit);
  return until == null ? null : new Date(until);
}
