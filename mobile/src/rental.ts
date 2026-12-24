// Sauna na wyłączność (0028): cennik pakietów, kalkulator ceny (ten sam co w bazie — rental_quote), prośba o termin,
// „Moje prośby”, cennik właściciela. Tryb przykładowy — wszystko w pamięci telefonu.
import { useSyncExternalStore } from 'react';
import { ApiError, call, getMode, refreshed, savedUserId, sureWrite } from './backend';
import { getCatalog, newId } from './catalog';
import { warsawAt, warsawDay, warsawHM } from './closures';
import { demoAddInquiry } from './owner';
import { plural } from './plural';
import { demoClosedByHand, getSaunaState, reloadEvents, type Raw } from './sauna';

export type WhiskMode = 'none' | 'free' | 'paid';
export type RentalPackage = {
  key: string; name: string; description: string; visible: boolean; price: number; hours: number;
  includedPeople: number | null; extraPerson: number; freeEvery: number | null; maxPeople: number | null;
  whisks: WhiskMode; whiskSetPrice: number; whiskSetCount: number; whiskExtra: number; fullPeople: number | null; fullHours: number | null;
  resourceId?: string | null; // 0081: linked sauna / jacuzzi (informational); null = none, no key = the database keeps the stored link
};
/** Najpóźniejszy koniec godzin wynajmu w Panelu (minuty od północy): 24:00, czyli do północy. */
export const RENTAL_END_MAX = 24 * 60;
/** Godziny jednego dnia tygodnia: ["HH:MM", "HH:MM"] albo null = tego dnia nie wynajmujemy. */
export type DayHours = [string, string] | null;
export type RentalSettings = {
  enabled: boolean; intro: string; openFrom: string; openTo: string; maxDaysAhead: number;
  minHoursAhead: number; // stored for old apps only; since 0085 the rule is cutoffTime
  cutoffTime: string; // 0085: 'HH:MM', requests for a day are accepted until this time of the day before (Polish time)
  // 0073: klucz '1'..'7' (ISO: poniedziałek = 1); brak klucza = godziny ogólne openFrom–openTo, null = dzień bez wynajmu
  hoursByDay: Record<string, DayHours>;
  packages: RentalPackage[];
};
export type QuoteItem = {
  key: string; name: string; base: number; hours: number; extraPeople: number; freePeople: number; extraPrice: number;
  whiskPrice: number; whisksFree: boolean; full: boolean; price: number;
};
export type Quote = { items: QuoteItem[]; total: number; hours: number; people: number; whisks: number };
export type RentalStatus = 'new' | 'offer_sent' | 'accepted' | 'rejected' | 'cancelled';
export type MyRental = {
  id: string; status: RentalStatus; items: { key?: string; name: string; price: number; hours: number }[]; quote: number | null; price: number | null;
  start: Date | null; end: Date | null; people: number | null; whisks: number | null; createdAt: string;
  cancelledByOwner?: boolean; // 0059: odwołał Zapiecek (a nie klient wycofał prośbę)
};
export type RentalRequest = { packages: string[]; people: number; whisks: number; date: string; time: string; name: string; phone: string; email: string; message: string };

export const RENTAL_STATUS: Record<RentalStatus, string> = {
  new: 'Czeka na potwierdzenie', offer_sent: 'Odpowiedzieliśmy — sprawdź telefon', accepted: 'Potwierdzone', rejected: 'Termin niedostępny', cancelled: 'Wycofane',
};
// „Moje wizyty” w Koncie: wynajmy, które jeszcze się nie skończyły (wycofane znikają; odmowa i odwołanie przez Zapiecek zostają do dnia wynajmu).
export const upcomingRentals = (list: MyRental[], now: Date) => list
  .filter((r) => (r.status !== 'cancelled' || !!r.cancelledByOwner) && !!r.end && r.end > now)
  .sort((a, b) => +(a.start ?? 0) - +(b.start ?? 0));
// Wynajem → „Moje prośby” (uwaga nr 36): tylko sprawy w toku — czekające na odpowiedź i potwierdzone, dopóki termin się nie skończył.
// Odmowy, wycofane, odwołane i minione znikają z zakładki (odmowy i odwołania do dnia terminu są w Konto → Moje wizyty).
export const activeRentals = (list: MyRental[], now: Date) => list
  .filter((r) => (r.status === 'new' || r.status === 'offer_sent' || r.status === 'accepted') && (!r.end || r.end > now));
export const rentalLabel = (r: MyRental) => (r.status === 'cancelled' && r.cancelledByOwner ? 'Odwołane przez Zapiecek' : RENTAL_STATUS[r.status]);
export const canWithdraw = (r: MyRental) => r.status === 'new' || r.status === 'offer_sent';
// „Usuń” w Moich wizytach (uwaga nr 39): odmowa i odwołanie; znika tylko u klienta, właściciel dalej je widzi.
export const canRemove = (r: Pick<MyRental, 'status'>) => r.status === 'rejected' || r.status === 'cancelled';
export const PREVIEW_NO_RENTAL = 'W podglądzie wysyłanie próśb jest wyłączone — klient wysyła je w aplikacji. Prośby widzisz w Panelu → Zapytania o wynajem.';

// Domyślny cennik = kartka właściciela (08.12.2026) — taki sam jak rental_defaults() w bazie.
export const DEFAULT_RENTAL: RentalSettings = {
  enabled: true,
  intro: 'Sauna tylko dla Twojej grupy — urodziny, wieczór panieński, spotkanie z przyjaciółmi. Wybierz, co chcesz wynająć, policz cenę i wyślij prośbę o termin. Potwierdzimy go telefonicznie albo w aplikacji.',
  openFrom: '10:00', openTo: '23:00', minHoursAhead: 24, cutoffTime: '22:00', maxDaysAhead: 180, hoursByDay: {},
  packages: [
    { key: 'dry', name: 'Duża sauna sucha', description: 'Rozpalona specjalnie dla Was. Witki zawsze gratis.', visible: true, price: 240, hours: 3,
      includedPeople: 4, extraPerson: 60, freeEvery: 11, maxPeople: 15, whisks: 'free', whiskSetPrice: 0, whiskSetCount: 2, whiskExtra: 0, fullPeople: null, fullHours: null },
    { key: 'wet', name: 'Mała sauna mokra', description: 'Parowa sauna do 6 osób. W komplecie (6 osób) macie 4 godziny i witki bez limitu gratis.', visible: true,
      price: 250, hours: 3, includedPeople: 6, extraPerson: 0, freeEvery: null, maxPeople: 6, whisks: 'paid', whiskSetPrice: 50, whiskSetCount: 2, whiskExtra: 10,
      fullPeople: 6, fullHours: 4 },
    { key: 'jacuzzi', name: 'Jacuzzi', description: 'Gorąca kąpiel pod gołym niebem — jedna cena bez względu na liczbę osób.', visible: true, price: 300, hours: 3,
      includedPeople: null, extraPerson: 0, freeEvery: null, maxPeople: null, whisks: 'none', whiskSetPrice: 0, whiskSetCount: 2, whiskExtra: 0, fullPeople: null, fullHours: null },
  ],
};

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const zl = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(2).replace('.', ',')} zł`;
const osob = (n: number) => `${n} ${plural(n, 'osoba', 'osoby', 'osób')}`;
const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + (m || 0); };
const toHHMM = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
// HH:MM 00:00–23:59 plus 24:00 (midnight as the end of the day); '24:30' is not a time and PostgreSQL rejects it
const HM = /^(?:[01]\d|2[0-3]):[0-5]\d$|^24:00$/;
const isHM = (v: unknown): v is string => typeof v === 'string' && HM.test(v);
const isCutoff = (v: unknown): v is string => isHM(v) && v !== '24:00';

// ---------- dni tygodnia (0073) ----------
// Jak w bazie (to_char(date, 'ID')): poniedziałek = '1' … niedziela = '7'.
export const WEEKDAYS: { key: string; name: string; short: string }[] = [
  { key: '1', name: 'poniedziałek', short: 'pon' }, { key: '2', name: 'wtorek', short: 'wt' }, { key: '3', name: 'środa', short: 'śr' },
  { key: '4', name: 'czwartek', short: 'czw' }, { key: '5', name: 'piątek', short: 'pt' }, { key: '6', name: 'sobota', short: 'sob' },
  { key: '7', name: 'niedziela', short: 'nd' },
];
// „w sobotę”, „we wtorek” — do zdania o dniu bez wynajmu
const WEEKDAY_IN: Record<string, string> = {
  '1': 'w poniedziałek', '2': 'we wtorek', '3': 'w środę', '4': 'w czwartek', '5': 'w piątek', '6': 'w sobotę', '7': 'w niedzielę',
};
/** Dzień tygodnia ISO ('1' = poniedziałek … '7' = niedziela) dla daty RRRR-MM-DD. Liczony w UTC z samych cyfr daty — bez przesunięć strefy telefonu. */
export function isoWeekday(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return String(dow === 0 ? 7 : dow);
}
const dayEntry = (s: RentalSettings, key: string): DayHours | undefined => (s.hoursByDay ? s.hoursByDay[key] : undefined);
/** Godziny wynajmu w dniu RRRR-MM-DD: własne dla tego dnia tygodnia, ogólne, gdy dzień ich nie ma; null = tego dnia nie wynajmujemy. */
export function hoursFor(s: RentalSettings, date: string): DayHours {
  const h = dayEntry(s, isoWeekday(date));
  return h === undefined ? [s.openFrom, s.openTo] : h;
}
/** Opis dnia w Panelu: „12:00–20:00”, „nie wynajmujemy” albo „jak ogólne (10:00–23:00)”. */
export function dayHoursLabel(s: RentalSettings, key: string): string {
  const h = dayEntry(s, key);
  if (h === undefined) return `jak ogólne (${s.openFrom}–${s.openTo})`;
  return h === null ? 'nie wynajmujemy' : `${h[0]}–${h[1]}`;
}
/** Zdanie pod kalendarzem klienta w dniu bez wynajmu: „W niedzielę nie wynajmujemy.”. */
export function rentalDayNote(s: RentalSettings, date: string): string | null {
  if (hoursFor(s, date) !== null) return null;
  const when = WEEKDAY_IN[isoWeekday(date)];
  return `${when[0].toUpperCase()}${when.slice(1)} nie wynajmujemy.`;
}
/** Po zmianie godzin ogólnych: własne godziny dni przycięte do nowych granic (zapis w bazie tego wymaga);
 *  dzień, który w ogóle się w nich nie mieści, wraca do godzin ogólnych. Dni bez wynajmu (null) zostają. */
export function clampHoursByDay(hb: Record<string, DayHours>, openFrom: string, openTo: string): Record<string, DayHours> {
  const out: Record<string, DayHours> = {};
  for (const [k, h] of Object.entries(hb)) {
    if (h === null) { out[k] = null; continue; }
    const from = Math.max(toMin(h[0]), toMin(openFrom)), to = Math.min(toMin(h[1]), toMin(openTo));
    if (from < to) out[k] = [toHHMM(from), toHHMM(to)];
  }
  return out;
}

// Kalkulator — dokładnie jak rental_quote w bazie (te same komunikaty błędów).
export function quote(s: RentalSettings, keys: string[], people: number, whisks: number): Quote {
  if (!keys.length) throw new ApiError('Wybierz, co chcesz wynająć.');
  if (!Number.isFinite(people) || people < 1) throw new ApiError('Podaj liczbę osób.');
  if (people > 100) throw new ApiError('Tak dużą grupę ustalimy telefonicznie — napisz w zapytaniu o cały obiekt.');
  if (new Set(keys).size !== keys.length) throw new ApiError('Każdą rzecz wybierz raz.');
  const w = Math.max(0, Math.floor(whisks || 0));
  let used = false;
  const items: QuoteItem[] = keys.map((k) => {
    const p = s.packages.find((x) => x.key === k && x.visible);
    if (!p) throw new ApiError('Tej oferty już nie ma — odśwież ekran.');
    if (p.maxPeople != null && people > p.maxPeople) throw new ApiError(`${p.name} — najwyżej ${osob(p.maxPeople)}.`);
    const extra = p.includedPeople == null ? 0 : Math.max(people - p.includedPeople, 0);
    const free = p.includedPeople != null && p.freeEvery ? Math.min(extra, Math.floor(people / p.freeEvery)) : 0;
    const full = p.fullPeople != null && people >= p.fullPeople;
    const hours = full && p.fullHours != null ? p.fullHours : p.hours;
    const extraPrice = (extra - free) * (p.extraPerson || 0);
    let whiskPrice = 0;
    if (p.whisks === 'paid' && !full && w > 0 && !used) {
      whiskPrice = p.whiskSetPrice + Math.max(w - (p.whiskSetCount || 2), 0) * p.whiskExtra;
      used = true;
    }
    return { key: k, name: p.name, base: p.price, hours, extraPeople: extra - free, freePeople: free, extraPrice, whiskPrice,
      whisksFree: p.whisks === 'free' || (p.whisks === 'paid' && full), full, price: p.price + extraPrice + whiskPrice };
  });
  return { items, total: items.reduce((a, i) => a + i.price, 0), hours: Math.max(...items.map((i) => i.hours)), people, whisks: used ? w : 0 };
}

// „240 zł · 3 h · do 4 osób, każda kolejna +60 zł · 11. osoba gratis · najwyżej 15 · witki gratis”
export function packageSummary(p: RentalPackage): string {
  const parts = [`${zl(p.price)} · ${p.hours} h`];
  if (p.includedPeople != null && p.extraPerson > 0) parts.push(`do ${p.includedPeople} os., każda kolejna +${zl(p.extraPerson)}`);
  else if (p.includedPeople != null && p.maxPeople == null) parts.push(`do ${p.includedPeople} os.`);
  else if (p.includedPeople == null) parts.push('bez względu na liczbę osób');
  if (p.freeEvery) parts.push(`${p.freeEvery}. osoba gratis`);
  if (p.maxPeople != null) parts.push(`najwyżej ${p.maxPeople} os.`);
  if (p.fullPeople != null && p.fullHours != null && p.fullHours !== p.hours) parts.push(`w komplecie (${p.fullPeople} os.) ${p.fullHours} h`);
  if (p.whisks === 'free') parts.push('witki gratis');
  if (p.whisks === 'paid') parts.push(`witki: ${p.whiskSetCount} szt. ${zl(p.whiskSetPrice)}${p.whiskExtra ? `, kolejna ${zl(p.whiskExtra)}` : ''}${p.fullPeople ? ' (w komplecie gratis)' : ''}`);
  return parts.join(' · ');
}

// Linijka rachunku: „Duża sauna sucha · 3 h: 240 zł + 6 os. × 60 zł (1 osoba gratis) = 600 zł”
export function itemLine(i: QuoteItem, s: RentalSettings): string {
  const p = s.packages.find((x) => x.key === i.key);
  const bits = [zl(i.base)];
  if (i.extraPeople > 0 && p) bits.push(`${i.extraPeople} os. × ${zl(p.extraPerson)}`);
  if (i.whiskPrice > 0) bits.push(`witki ${zl(i.whiskPrice)}`);
  const tail = [i.freePeople > 0 ? `${osob(i.freePeople)} gratis` : null, i.whisksFree ? 'witki gratis' : null].filter(Boolean).join(', ');
  return `${i.name} · ${i.hours} h: ${bits.join(' + ')}${bits.length > 1 ? ` = ${zl(i.price)}` : ''}${tail ? ` (${tail})` : ''}`;
}

// Godziny początku: co godzinę od początku godzin wynajmu, tak żeby wynajem skończył się do ich końca.
// Z datą (RRRR-MM-DD) — godziny tego dnia tygodnia (hoursFor; dzień bez wynajmu = pusta lista); bez daty — godziny ogólne.
export function startTimes(s: RentalSettings, hours: number, date?: string): string[] {
  const range: DayHours = date ? hoursFor(s, date) : [s.openFrom, s.openTo];
  if (!range) return [];
  const out: string[] = [];
  for (let m = toMin(range[0]); m + hours * 60 <= toMin(range[1]); m += 60) out.push(toHHMM(m));
  return out;
}
// Początek w danym dniu w czasie polskim, także na telefonie w innej strefie (0083); „24:00” = północ na końcu dnia.
export const startOf = warsawAt;
/** First day (YYYY-MM-DD, Polish time) a rental request can still be sent for (0085, note no. 47): tomorrow until cutoffTime, then the day after tomorrow. */
export function firstRentalDay(s: Pick<RentalSettings, 'cutoffTime'>, now = new Date()): string {
  const noon = +startOf(warsawDay(now), '12:00'); // add days from noon, so a DST change cannot shift the day
  return warsawDay(new Date(noon + (warsawHM(now) < s.cutoffTime ? 1 : 2) * 86_400_000));
}
/** Timestamp of the start of that day: every rental hour of it is available. */
export const earliestRentalStart = (s: Pick<RentalSettings, 'cutoffTime'>, now = new Date()): number => +startOf(firstRentalDay(s, now), '00:00');
const tooLateText = (s: Pick<RentalSettings, 'cutoffTime'>) =>
  `Prośby o wynajem przyjmujemy najpóźniej dzień wcześniej, do ${s.cutoffTime}. Na ten dzień jest już za późno — wybierz inny dzień.`;
type Span = { start: Date; end: Date };
export const overlaps = (busy: Span[], start: Date, end: Date) => busy.some((b) => +b.start < +end && +start < +b.end);
/** Zajęte odcinki zahaczające o ten dzień: kalendarz liczy każdy dzień osobno. */
export const busyOn = <T extends Span>(busy: T[], date: string): T[] => {
  const from = +startOf(date, '00:00'), to = +startOf(date, '24:00');
  return busy.filter((b) => +b.start < to && from < +b.end);
};
/** Godziny początku do rozważenia tego dnia: co godzinę w godzinach wynajmu, a do tego koniec odcinka zajętego od północy
 *  (np. wydarzenie skończone o 10:30) — jeszcze bez odsiewu zajętych i za bliskich „teraz”. */
function candidateTimes(s: RentalSettings, hours: number, date: string, taken: Span[]): string[] {
  const range = hoursFor(s, date);
  if (!range) return [];
  const midnight = +startOf(date, '00:00');
  const opens = taken.filter((b) => +b.start <= midnight && warsawDay(b.end) === date).map((b) => toMin(warsawHM(b.end)))
    .filter((m) => m >= toMin(range[0]) && m + hours * 60 <= toMin(range[1])).map(toHHMM);
  return [...new Set([...startTimes(s, hours, date), ...opens])].sort();
}
/** Godziny początku do wyboru: jak wyżej, bez zajętych i wcześniejszych niż `earliest`. */
export function freeTimes(s: RentalSettings, hours: number, date: string, busy: Span[], earliest = 0): string[] {
  const taken = busyOn(busy, date);
  return candidateTimes(s, hours, date, taken).filter((t) => {
    const a = startOf(date, t);
    return +a >= earliest && !overlaps(taken, a, new Date(+a + hours * 3_600_000));
  });
}

/** Dlaczego dnia nie da się wybrać (uwagi Pawła nr 44–45: samo „brak” nic nie mówiło). null = są wolne godziny.
 *  off — tego dnia tygodnia nie wynajmujemy; closed — sauna nieczynna cały dzień; late — prośby na ten dzień przyjmowaliśmy do cutoffTime dnia poprzedniego;
 *  event — wydarzenie; taken — potwierdzony wynajem; short — godziny wynajmu tego dnia za krótkie na tyle godzin. */
export type DayReason = 'off' | 'closed' | 'late' | 'event' | 'taken' | 'short' | null;
export const DAY_REASON_LABEL: Record<Exclude<DayReason, null>, string> = {
  off: 'nieczynne', closed: 'nieczynne', late: 'za późno', event: 'wydarzenie', taken: 'zajęte', short: 'za krótko',
};
/** `events` — wydarzenia z pamięci aplikacji (app_events): tylko po nich odróżniamy wydarzenie od wynajmu, bo baza oddaje same godziny. */
export function dayReason(s: RentalSettings, hours: number, date: string, busy: Span[], earliest: number, events: Span[] = []): DayReason {
  if (hoursFor(s, date) === null) return 'off';
  const taken = busyOn(busy, date), from = +startOf(date, '00:00'), to = +startOf(date, '24:00'), len = hours * 3_600_000;
  if (taken.some((b) => +b.start <= from && +b.end >= to)) return 'closed';
  const isEvent = (b: Span) => events.some((e) => +e.start === +b.start && +e.end === +b.end);
  const fitting = candidateTimes(s, hours, date, taken).map((t) => +startOf(date, t));
  if (!fitting.length) return 'short';
  const inTime = fitting.filter((a) => a >= earliest);
  if (!inTime.length) return 'late';
  const blocks = inTime.map((a) => taken.filter((b) => +b.start < a + len && a < +b.end));
  if (blocks.some((bs) => !bs.length)) return null;
  return blocks.flat().some(isEvent) ? 'event' : 'taken';
}
/** Zdanie pod kalendarzem dla wybranego dnia bez wolnych godzin. */
export function dayReasonText(s: RentalSettings, hours: number, date: string, reason: DayReason): string | null {
  switch (reason) {
    case 'off': return `${rentalDayNote(s, date)} Wybierz inny dzień.`;
    case 'closed': return 'Tego dnia sauna jest nieczynna — wybierz inny dzień.';
    case 'late': return tooLateText(s);
    case 'event': return 'Tego dnia sauna jest zajęta przez wydarzenie — wybierz inny dzień.';
    case 'taken': return 'Tego dnia sauna jest już wynajęta — wybierz inny dzień.';
    case 'short': return `Godziny wynajmu tego dnia są za krótkie na ${hours} h — wybierz inny dzień.`;
    default: return null;
  }
}

// ---------- stan ----------
type State = { settings: RentalSettings | null; busy: { start: Date; end: Date }[]; mine: MyRental[]; mineLoaded: boolean; error: string | null };
let state: State = { settings: null, busy: [], mine: [], mineLoaded: false, error: null };
let lastLoaded = 0;
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useRental = () => useSyncExternalStore(subscribe, () => state, () => state);
export const getRentalState = () => state;
const isDemo = () => getMode() === 'demo';

const n = (v: unknown, d: number) => (v == null || v === '' ? d : Number(v));
const nn = (v: unknown) => (v == null || v === '' ? null : Number(v));
export const parsePackage = (r: Raw): RentalPackage => ({
  key: String(r.key ?? ''), name: String(r.name ?? ''), description: String(r.description ?? ''), visible: r.visible !== false,
  price: n(r.price, 0), hours: n(r.hours, 3), includedPeople: nn(r.includedPeople), extraPerson: n(r.extraPerson, 0), freeEvery: nn(r.freeEvery),
  maxPeople: nn(r.maxPeople), whisks: r.whisks === 'free' || r.whisks === 'paid' ? r.whisks : 'none', whiskSetPrice: n(r.whiskSetPrice, 0),
  whiskSetCount: n(r.whiskSetCount, 2), whiskExtra: n(r.whiskExtra, 0), fullPeople: nn(r.fullPeople), fullHours: nn(r.fullHours),
  ...(r.resourceId === undefined ? {} : { resourceId: r.resourceId ? String(r.resourceId) : null }),
});
// hoursByDay z bazy — ostrożnie: tylko klucze '1'..'7', wartość null albo dwie godziny „HH:MM” (od przed do); reszta pominięta = godziny ogólne.
const parseHoursByDay = (v: unknown): Record<string, DayHours> => {
  const out: Record<string, DayHours> = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const w of WEEKDAYS) {
    if (!(w.key in v)) continue;
    const h = (v as Record<string, unknown>)[w.key];
    if (h === null) out[w.key] = null;
    else if (Array.isArray(h) && h.length === 2 && isHM(h[0]) && isHM(h[1]) && toMin(h[0]) < toMin(h[1])) out[w.key] = [h[0], h[1]];
  }
  return out;
};
export const parseSettings = (r: Raw | null | undefined): RentalSettings => ({
  enabled: r?.enabled !== false, intro: String(r?.intro ?? ''), openFrom: String(r?.openFrom ?? '10:00'), openTo: String(r?.openTo ?? '23:00'),
  minHoursAhead: n(r?.minHoursAhead, 24), cutoffTime: isCutoff(r?.cutoffTime) ? r.cutoffTime : DEFAULT_RENTAL.cutoffTime, maxDaysAhead: n(r?.maxDaysAhead, 180), hoursByDay: parseHoursByDay(r?.hoursByDay),
  packages: ((r?.packages as Raw[]) ?? []).map(parsePackage),
});
const d = (v: unknown) => (v ? new Date(String(v)) : null);
const parseMine = (r: Raw): MyRental => ({
  id: String(r.id), status: (r.status as RentalStatus) ?? 'new',
  items: ((r.packages as Raw[]) ?? []).map((i) => ({ key: i.key == null ? undefined : String(i.key), name: String(i.name ?? ''), price: Number(i.price ?? 0), hours: Number(i.hours ?? 0) })),
  quote: nn(r.quote), price: nn(r.price), start: d(r.start), end: d(r.end), people: nn(r.people), whisks: nn(r.whisks), createdAt: String(r.createdAt ?? ''),
  cancelledByOwner: r.cancelledByOwner === true,
});

// demo: the dry sauna is linked to the sample resource, so Zasoby and the price list say the same
let demoSettings: RentalSettings = { ...clone(DEFAULT_RENTAL), packages: clone(DEFAULT_RENTAL.packages).map((p) => (p.key === 'dry' ? { ...p, resourceId: 'sauna-sucha' } : p)) };
/** Demo only (src/resources.ts): keys of the price list items linked to this resource. */
export const demoLinkedPackages = (resourceId: string) => demoSettings.packages.filter((p) => p.resourceId === resourceId).map((p) => p.key);
/** Demo only: a hidden resource loses its links, as in admin_archive_resource. Returns the unlinked keys. */
export function demoUnlinkPackages(resourceId: string): string[] {
  const keys = demoLinkedPackages(resourceId);
  demoSettings = { ...demoSettings, packages: demoSettings.packages.map((p) => (p.resourceId === resourceId ? { ...p, resourceId: null } : p)) };
  return keys;
}
let demoMine: MyRental[] = [];
let demoSeq = 0;

// Dni zamknięte ręcznie przez właściciela, w całości zajęte — w bazie rental_closed_days(). Godziny pracy sauny dla gości wynajmu nie ograniczają (0085).
function demoClosedDays(days = 62): Span[] {
  const noon = +startOf(warsawDay(new Date()), '12:00'); // południe: zmiana czasu nie przesunie dnia
  return Array.from({ length: days }, (_, i) => warsawDay(new Date(noon + i * 86_400_000))).filter(demoClosedByHand)
    .map((day) => ({ start: startOf(day, '00:00'), end: startOf(day, '24:00') }));
}

export async function loadRental() {
  if (isDemo()) {
    await reloadEvents(); // wydarzenia zajmują saunę — w bazie robi to app_rental (0055)
    set({ settings: { ...demoSettings, packages: demoSettings.packages.filter((p) => p.visible) },
      busy: [...getSaunaState().events.map((e) => ({ start: e.start, end: e.end })), ...demoClosedDays()], error: null });
    lastLoaded = Date.now();
    return;
  }
  try {
    const r = await call<Raw>('app_rental');
    set({ settings: parseSettings(r), busy: ((r?.busy as Raw[]) ?? []).map((b) => ({ start: new Date(String(b.start)), end: new Date(String(b.end)) })), error: null });
    lastLoaded = Date.now();
  } catch (e) {
    set({ error: (e as Error).message }); // ekran bez cennika pokaże błąd i „Spróbuj ponownie” zamiast wiecznego „Wczytuję…”
    throw e;
  }
}
/** Po powrocie do aplikacji na zakładce Wynajem (uwaga nr 45): cennik i zajęte terminy mogły się zmienić na innym telefonie. */
export async function refreshRentalIfStale(maxAgeMs = 60_000) {
  if (Date.now() - lastLoaded < maxAgeMs) return;
  await loadRental();
}

let asked = 0, shown = 0; // spóźniona odpowiedź nie cofa nowszej listy ani nie pokazuje wynajmów osoby, która się wylogowała
export async function loadMyRentals(loggedIn: boolean) {
  const n = ++asked;
  if (isDemo()) { set({ mine: [...demoMine], mineLoaded: true }); return; }
  const mine = getMode() === 'live' && loggedIn ? ((await call<Raw[]>('app_my_rentals')) ?? []).map(parseMine) : [];
  if (n < shown) return;
  shown = n;
  set({ mine, mineLoaded: loggedIn }); // pusta lista gościa to nie sprawdzona lista osoby, która się zaraz zaloguje
}

export async function submitRental(f: RentalRequest): Promise<{ total: number }> {
  const mode = getMode();
  if (mode === 'preview') throw new ApiError(PREVIEW_NO_RENTAL);
  if (mode === 'demo') {
    if (f.name.trim().length < 2) throw new ApiError('Wpisz imię i nazwisko.');
    if (!f.phone.trim()) throw new ApiError('Podaj numer telefonu — potwierdzimy termin.');
    if (!f.date || !f.time) throw new ApiError('Wybierz dzień i godzinę.');
    const q = quote(demoSettings, f.packages, f.people, f.whisks);
    const start = startOf(f.date, f.time), end = new Date(+start + q.hours * 3_600_000);
    // te same zasady i kolejność co w bazie (0085): najpierw termin prośby, potem wydarzenie i dzień zamknięty ręcznie
    if (f.date < firstRentalDay(demoSettings)) throw new ApiError(tooLateText(demoSettings));
    if (overlaps(getSaunaState().events, start, end)) throw new ApiError('W tym terminie jest wydarzenie — wybierz inny dzień albo godzinę.');
    if (demoClosedByHand(f.date)) throw new ApiError('Tego dnia sauna jest zamknięta — wybierz inny dzień.');
    // godziny dnia tygodnia — jak rental_check_day_hours w bazie (0073)
    const dayHours = hoursFor(demoSettings, f.date);
    if (!dayHours) throw new ApiError('W tym dniu nie wynajmujemy sauny — wybierz inny dzień.');
    if (toMin(f.time) < toMin(dayHours[0]) || toMin(f.time) + q.hours * 60 > toMin(dayHours[1])) {
      throw new ApiError(`W tym dniu wynajem jest możliwy w godzinach ${dayHours[0]}–${dayHours[1]} — wybierz inną godzinę.`);
    }
    const id = `r-${Date.now().toString(36)}-${++demoSeq}`; // sam zegar dawał ten sam numer dwóm prośbom w jednej milisekundzie
    demoMine.unshift({ id, status: 'new', items: q.items.map((i) => ({ name: i.name, price: i.price, hours: i.hours })), quote: q.total, price: null,
      start, end, people: f.people, whisks: q.whisks || null, createdAt: new Date().toISOString() });
    demoAddInquiry({ id, status: 'new', kind: 'sauna', name: f.name.trim(), company: null, phone: f.phone.trim(), email: f.email.trim() || null,
      people: f.people, when: `${f.date.split('-').reverse().join('.')}, ${f.time}`, message: f.message.trim() || null, ownerNote: null, price: null,
      start, end, bookingId: null, createdAt: new Date().toISOString(), packages: q.items.map((i) => ({ key: i.key, name: i.name, price: i.price, hours: i.hours })),
      quote: q.total, whisks: q.whisks || null, hasAccount: true });
    await loadMyRentals(true);
    return { total: q.total };
  }
  const before = state.mineLoaded ? new Set(state.mine.map((x) => x.id)) : null;
  const loggedIn = !!(await savedUserId()); // gość bez konta wysyła prośbę, ale nie ma listy próśb
  const r = await sureWrite<Raw>(() => call<Raw>('submit_private_sauna', { p: { ...f, email: f.email.trim() || null, message: f.message.trim() || null } }), async () => {
    await loadMyRentals(true);
    if (!before) throw new Error('nie wiadomo, które prośby na liście są wcześniejsze');
    const start = startOf(f.date, f.time);
    const mine = state.mine.find((x) => !before.has(x.id) && x.status === 'new' && +(x.start ?? 0) === +start && x.people === f.people
      && x.items.length === f.packages.length && x.items.every((i) => !i.key || f.packages.includes(i.key)) && (x.whisks == null || x.whisks === f.whisks));
    return mine ? { total: mine.quote } : null;
  }, 'Nie wiemy, czy prośba do nas dotarła. Zanim wyślesz drugi raz, sprawdź w Koncie albo zadzwoń.');
  await refreshed(loadMyRentals(loggedIn), loadRental());
  return { total: Number(r?.total ?? 0) };
}

export async function cancelMyRental(id: string) {
  if (isDemo()) {
    const r = demoMine.find((x) => x.id === id);
    if (!r || (r.status !== 'new' && r.status !== 'offer_sent')) throw new ApiError('Tej prośby nie można już wycofać.');
    r.status = 'cancelled';
  } else {
    await sureWrite<unknown>(() => call('cancel_my_rental_request', { p_id: id }), async () => {
      await loadMyRentals(true);
      const mine = state.mine.find((x) => x.id === id);
      if (!mine) throw new Error('wycofana prośba zostaje na liście, więc jej brak niczego nie dowodzi');
      return mine.status === 'cancelled' ? true : null;
    }, 'Nie wiemy, czy prośba jest wycofana. Sprawdź w Koncie, gdy wróci internet.');
    set({ mine: state.mine.map((x) => (x.id === id ? { ...x, status: 'cancelled' } : x)) });
  }
  await refreshed(loadMyRentals(true));
}

export async function hideMyRental(id: string) {
  if (isDemo()) {
    const r = demoMine.find((x) => x.id === id);
    if (!r) throw new ApiError('Nie ma takiego wynajmu.');
    if (!canRemove(r)) throw new ApiError(r.status === 'accepted' ? 'Ten wynajem jest potwierdzony. Żeby go odwołać, zadzwoń do nas.' : 'Najpierw wycofaj tę prośbę.');
    demoMine = demoMine.filter((x) => x !== r);
  } else {
    await call('hide_my_rental', { p_id: id });
  }
  set({ mine: state.mine.filter((x) => x.id !== id) }); // karta znika od razu, lista z bazy zaraz potem
  await refreshed(loadMyRentals(true));
}

// ---------- właściciel ----------
export async function loadRentalAdmin(): Promise<RentalSettings> {
  if (isDemo()) return clone(demoSettings);
  return parseSettings(await call<Raw>('admin_rental_settings'));
}
export async function saveRentalAdmin(s: RentalSettings): Promise<RentalSettings> {
  if (isDemo()) {
    for (const p of s.packages) {
      if (p.name.trim().length < 2 || p.name.trim().length > 60) throw new ApiError('Nazwa pozycji: od 2 do 60 znaków.');
      if (!(p.price >= 0) || p.price > 20000) throw new ApiError(`${p.name} — cena: od 0 do 20000.`);
      if (!(p.hours >= 1) || p.hours > 12) throw new ApiError(`${p.name} — godziny: od 1 do 12.`);
      if (p.resourceId && !getCatalog().saunas.some((r) => r.id === p.resourceId)) throw new ApiError('Wybierz saunę albo jacuzzi z listy zasobów.');
    }
    if (s.openTo <= s.openFrom) throw new ApiError('Koniec godzin wynajmu musi być później niż początek.');
    if (!isCutoff(s.cutoffTime)) throw new ApiError('Godzinę przyjmowania próśb wpisz jak 22:00.');
    // godziny na dni tygodnia — te same zasady i komunikaty co admin_save_rental_settings (0073)
    for (const w of WEEKDAYS) {
      const h = dayEntry(s, w.key);
      if (h == null) continue;
      if (!isHM(h[0]) || !isHM(h[1]) || toMin(h[0]) >= toMin(h[1])) throw new ApiError(`Godziny dla dnia „${w.name}” są nieprawidłowe.`);
      if (toMin(h[0]) < toMin(s.openFrom) || toMin(h[1]) > toMin(s.openTo)) {
        throw new ApiError(`Godziny dla dnia „${w.name}” muszą mieścić się w ogólnych godzinach wynajmu ${s.openFrom}–${s.openTo}.`);
      }
    }
    // no resourceId key = the stored link of the same item stays (0081)
    const kept = (p: RentalPackage) => (p.key && p.resourceId === undefined ? demoSettings.packages.find((o) => o.key === p.key)?.resourceId : p.resourceId);
    demoSettings = clone({ ...s, hoursByDay: parseHoursByDay(s.hoursByDay), packages: s.packages.map((p) => ({ ...p, key: p.key || newId('p'), resourceId: kept(p) })) });
    await loadRental();
    return loadRentalAdmin();
  }
  const saved = await call<Raw>('admin_save_rental_settings', { p: s }); // oddaje zapisany cennik razem z kluczami nowych pozycji
  await refreshed(loadRental());
  return parseSettings(saved);
}
