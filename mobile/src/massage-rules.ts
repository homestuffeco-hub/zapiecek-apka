// Przerwy i zasady rezerwacji masażu (0065, 0072) — wszystko ustawiają właściciel i masażyści, tu tylko liczenie.
// Przerwa po wizycie: ten zabieg u tej osoby → ta osoba → ogólna Zapiecka. Tak samo liczy baza (massage_break).
// Od 0072: limity właściciela jako pola (dni naprzód, masaże na klienta, miejsca na wydarzeniu, „Dowolna osoba”,
// pilnowane odwołanie) i własne zasady masażysty (wyprzedzenie, wizyty dziennie).
import { plural } from './plural';
import type { Busy } from './slots';

export type BreakRow = { therapistId: string; variantId: string | null; minutes: number };
export type TherapistRule = { leadMin: number | null; maxPerDay: number | null };
export type MassageRules = {
  breakMin: number;            // przerwa masażysty po każdym masażu
  stepMin: number;             // co ile minut pokazywać godziny
  leadMin: number;             // najpóźniej tyle minut przed wizytą
  cancelHours: number | null;  // do ilu godzin przed masażem albo wydarzeniem bezpłatne odwołanie; null = bez okna, nic nie piszemy
  breaks: BreakRow[];
  maxAheadDays: number;        // najdalej tyle dni naprzód
  maxOpen: number;             // zaplanowane masaże na klienta
  eventMaxSeats: number;       // miejsca w jednej rezerwacji na wydarzenie
  anyPerson: boolean;          // klient może wybrać „Dowolna osoba”
  cancelEnforce: boolean;      // baza odrzuca odwołanie po oknie cancelHours
  therapists: Record<string, TherapistRule>; // własne zasady masażystów (id → zasady)
};
// Baza sprzed 0065 nie przysyła zasad: zostaje dawne zachowanie, bez przerwy; sprzed 0072 — dotychczasowe limity.
// Odwołanie: do 3 godzin przed (decyzja z 23.12.2026), tak samo jak domyślne zasady w bazie od 0088.
export const OLD_RULES: MassageRules = {
  breakMin: 0, stepMin: 30, leadMin: 120, cancelHours: 3, breaks: [],
  maxAheadDays: 180, maxOpen: 8, eventMaxSeats: 20, anyPerson: true, cancelEnforce: true, therapists: {},
};
export const DEMO_RULES: MassageRules = { ...OLD_RULES, breakMin: 30 };

const num = (v: unknown, from: number, or: number) => (typeof v === 'number' && Number.isFinite(v) && v >= from ? v : or);
const bool = (v: unknown, or: boolean) => (typeof v === 'boolean' ? v : or);
const optNum = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);

/** Zasady z bazy (app_availability.rules): brakujące klucze = domyślne z OLD_RULES; lista masażystów z tablicy na mapę.
 *  Odwołanie: jawne null („bez okna”) i false („nie pilnuj”) z bazy zostają, bo tak ustawił właściciel. */
export function readRules(r: (Partial<Omit<MassageRules, 'therapists'>> & { therapists?: unknown }) | null | undefined): MassageRules {
  if (!r) return OLD_RULES;
  const therapists: Record<string, TherapistRule> = {};
  for (const t of Array.isArray(r.therapists) ? (r.therapists as { id?: unknown; leadMin?: unknown; maxPerDay?: unknown }[]) : []) {
    if (typeof t?.id === 'string') therapists[t.id] = { leadMin: optNum(t.leadMin), maxPerDay: optNum(t.maxPerDay) };
  }
  return {
    breakMin: num(r.breakMin, 0, OLD_RULES.breakMin), stepMin: num(r.stepMin, 5, OLD_RULES.stepMin), leadMin: num(r.leadMin, 0, OLD_RULES.leadMin),
    cancelHours: r.cancelHours === undefined ? OLD_RULES.cancelHours : optNum(r.cancelHours), breaks: Array.isArray(r.breaks) ? r.breaks : [],
    maxAheadDays: num(r.maxAheadDays, 1, OLD_RULES.maxAheadDays), maxOpen: num(r.maxOpen, 1, OLD_RULES.maxOpen), eventMaxSeats: num(r.eventMaxSeats, 1, OLD_RULES.eventMaxSeats),
    anyPerson: bool(r.anyPerson, true), cancelEnforce: r.cancelEnforce === undefined ? OLD_RULES.cancelEnforce : bool(r.cancelEnforce, false), therapists,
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

/** Klient sam już nie odwoła wizyty o tej godzinie. Wizyta na dziś bywa po terminie już w chwili rezerwacji, więc trzeba to powiedzieć przed nią. */
export const tooLate = (r: CancelRules, start?: Date | null, now = new Date()): boolean =>
  !!(r.cancelEnforce && r.cancelHours && start && +start - +now <= r.cancelHours * 3_600_000);
const lessThan = (h: number | null) => `Do wizyty zostało mniej niż ${h === 1 ? 'godzina' : `${h} ${plural(h ?? 0, 'godzina', 'godziny', 'godzin')}`}`;
/** Zamiast returnText, gdy termin minął, np. lateText(r, 'bon przepada'). */
export const lateText = (r: CancelRules, what: string) => `${lessThan(r.cancelHours)}. Gdy zrezygnujesz, ${what}.`;

/** Zdanie o odwołaniu, zgodne z regulaminem; `start` = wybrana godzina. Gdy właściciel nie pilnuje okna, po terminie nic nie przepada, więc drugiego zdania nie ma. */
export const cancelText = (r: CancelRules, start?: Date | null) => (r.cancelHours == null ? ''
  : tooLate(r, start) ? `${lessThan(r.cancelHours)}, więc nie odwołasz jej już bezpłatnie. Gdy zrezygnujesz, wpłata, bon lub wejście z karnetu przepada.`
  : `Bezpłatnie odwołasz do ${r.cancelHours === 0 ? 'rozpoczęcia wizyty' : `${r.cancelHours} ${plural(r.cancelHours, 'godziny', 'godzin', 'godzin')} przed`}.`
    + (r.cancelEnforce ? ' Później wpłata, bon lub wejście z karnetu przepada.' : ''));

/** Co z bonem, karnetem albo dukatami po odwołaniu, np. returnText(r, 'bon wróci', 'przepada'). Ta sama zasada co cancelText i cancel_booking. */
export const returnText = (r: CancelRules, back: string, lost: string) => (r.cancelEnforce && r.cancelHours
  ? `Odwołasz wizytę najpóźniej ${r.cancelHours} ${plural(r.cancelHours, 'godzinę', 'godziny', 'godzin')} przed: ${back}. Później ${lost}.`
  : `Odwołasz wizytę przed jej rozpoczęciem: ${back}.`);

/** Start ekranu Masaż z linku /masaz?t=<osoba>&s=<masaż>: wskazana osoba i masaż; sama osoba = pierwszy masaż, który ona robi. */
export function startFrom<S extends { id: string }, T extends { id: string }>(link: { t?: string; s?: string }, services: S[], staff: T[], does: (t: T, s: S) => boolean): { service: S | undefined; person: string | null } {
  const person = staff.find((x) => x.id === link.t);
  const service = services.find((x) => x.id === link.s) ?? (person && services.find((x) => does(person, x))) ?? services[0];
  return { service, person: person?.id ?? null };
}

/** Uwagi do wizyty razem z odpowiedziami na pytania: tyle znaków przyjmie baza (set_my_booking_note). */
export const NOTE_MAX = 500;
/** Długość tak, jak liczy ją baza: emotka to jeden znak (w JavaScript `length` daje dwa). */
export const noteLength = (text: string): number => [...text].length;
/** Prośba o skrócenie; null = uwagi się zmieszczą. */
export function noteProblem(text: string): string | null {
  const over = noteLength(text) - NOTE_MAX;
  return over > 0 ? `Skróć uwagi albo odpowiedzi o ${over} ${plural(over, 'znak', 'znaki', 'znaków')}.` : null;
}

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

/** Tyle z rezerwacji potrzeba do odwołania (MyBooking ma te pola; starsza baza nie poda części z nich). */
export type Cancellable = {
  kind: 'masaz' | 'sauna' | 'wydarzenie'; start: string | null; end: string | null;
  package?: boolean; packageMassageStart?: string | null; pass?: unknown; voucher?: unknown; dukaty?: unknown; settled?: boolean;
  cancelUntil?: string | null; // koniec okna odwołania z bazy (0088); starsza baza go nie poda
};
type CancelRules = Pick<MassageRules, 'cancelEnforce' | 'cancelHours'>;

/** Druga część pakietu na liście moich wizyt (masaż i wieczór albo wydarzenie); null = to nie pakiet albo nie ma jej na liście. */
export const otherPart = <T extends Cancellable>(b: T, list: T[]): T | null => (b.package ? list.find((x) => x !== b && !!x.package
  && ((!!b.start && x.packageMassageStart === b.start) || (!!x.start && b.packageMassageStart === x.start))) ?? null : null);

/** Do kiedy klient sam odwoła rezerwację — te same warunki co cancel_booking w bazie (0088); null = bez ograniczenia.
 *  Okno `cancelHours` (gdy `cancelEnforce`): przed masażem albo wydarzeniem, w pakiecie przed wcześniejszym z nich. Nowa baza podaje je sama,
 *  bo po przeniesieniu wydarzenia jest dłuższe (co najmniej doba na decyzję).
 *  Wieczór w saunie okna nie ma: do 2 h przed końcem, a opłacony albo z pakietu do rozpoczęcia. */
export function cancelUntil(b: Cancellable, r: CancelRules, other?: Cancellable | null): Date | null {
  const H = 3_600_000, at = (x: string | null | undefined) => (x ? Date.parse(x) : Infinity);
  const evening = b.kind === 'sauna';
  const used = !!(b.package || b.packageMassageStart || other || b.pass || b.voucher || b.dukaty); // po rozpoczęciu wieczoru wejście jest wykorzystane
  const own = evening && b.end ? Math.min(at(b.end) - 2 * H, used ? at(b.start) : Infinity) : at(b.start);
  const rest = Math.min(at(b.packageMassageStart), at(other?.start)); // druga część pakietu już się zaczęła
  const guarded = Math.min(evening ? Infinity : at(b.start), at(b.packageMassageStart), other && other.kind !== 'sauna' ? at(other.start) : Infinity);
  const free = b.cancelUntil !== undefined ? at(b.cancelUntil) : r.cancelHours != null ? guarded - r.cancelHours * H : Infinity;
  const until = Math.min(own, rest, r.cancelEnforce ? free : Infinity);
  return until === Infinity ? null : new Date(until);
}

/** Czy pokazać „Odwołaj”: przed terminem i nic (także druga część pakietu) nie jest jeszcze rozliczone. */
export function canCancelNow(b: Cancellable, r: CancelRules, now: Date, other?: Cancellable | null): boolean {
  if (b.settled || other?.settled) return false;
  const until = cancelUntil(b, r, other);
  return !until || until > now;
}
