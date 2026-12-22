// Zamknięcia i święta (migracja 0073): przerwa całego obiektu, gabinetów masażu albo sauny z komunikatem dla klientów.
// Rezerwacje w tym czasie blokuje baza; tu jest odczyt, zapis z Panelu i czyste funkcje dla ekranów (baner, dni w kalendarzu).
// Dni liczone w czasie polskim (Europe/Warsaw) jak w bazie, niezależnie od strefy telefonu. Bez react-native — test: tests/closures.test.mjs.
import { useSyncExternalStore } from 'react';
import { ApiError, call, getMode } from './backend';
import { busy as demoBusy } from './mock';
import { plural } from './plural';

export type ClosureScope = 'all' | 'massage' | 'sauna';
/** `start`/`end` — ISO (UTC); koniec jest wyłączny: zamknięcie 24–26.12 kończy się o północy 27.12 czasu polskiego. */
export type Closure = { id: string; scope: ClosureScope; start: string; end: string; message: string; note?: string };

export const CLOSURE_SCOPES: { id: ClosureScope; label: string; hint: string }[] = [
  { id: 'all', label: 'Cały obiekt', hint: 'masaże, sauna, wydarzenia i wynajem' },
  { id: 'massage', label: 'Gabinety masażu', hint: 'tylko wizyty u masażystów' },
  { id: 'sauna', label: 'Sauna i wydarzenia', hint: 'wieczory, wydarzenia i wynajem' },
];
export function scopeLabel(scope: ClosureScope): string {
  return CLOSURE_SCOPES.find((s) => s.id === scope)?.label ?? CLOSURE_SCOPES[0].label;
}
export const MESSAGE_MAX = 200;
export const NOTE_MAX = 200;
const MAX_DAYS = 92; // jak w bazie (admin_save_closure): dłuższe zamknięcie właściciel wpisuje w częściach
const DAY = 86_400_000;
const pad = (n: number) => String(n).padStart(2, '0');

// ---------- czas polski ----------
// Reguły UE: czas letni (UTC+2) od ostatniej niedzieli marca 01:00 UTC do ostatniej niedzieli października 01:00 UTC, poza tym UTC+1.
// Liczone wprost, bez Intl — ten sam wynik na każdym telefonie i w testach, niezależnie od strefy urządzenia.
const lastSundayUtc = (year: number, month: number, hour: number) => {
  const lastDay = new Date(Date.UTC(year, month + 1, 0));
  return Date.UTC(year, month, lastDay.getUTCDate() - lastDay.getUTCDay(), hour);
};
/** Przesunięcie czasu polskiego wobec UTC (w minutach) w danej chwili. */
export function warsawOffsetMin(ms: number): number {
  const year = new Date(ms).getUTCFullYear();
  return ms >= lastSundayUtc(year, 2, 1) && ms < lastSundayUtc(year, 9, 1) ? 120 : 60;
}
/** Dzień RRRR-MM-DD, jaki w tej chwili jest w Polsce. */
export function warsawDay(d: Date): string {
  const t = new Date(d.getTime() + warsawOffsetMin(d.getTime()) * 60_000);
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}
/** Godzina „GG:MM” czasu polskiego, niezależnie od strefy telefonu. */
export function warsawHM(d: Date): string {
  const t = new Date(d.getTime() + warsawOffsetMin(d.getTime()) * 60_000);
  return `${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}`;
}
/** Chwila, w której w Polsce jest ten dzień i godzina („24:00” = północ na końcu dnia). */
export function warsawAt(day: string, hm: string): Date {
  const [y, m, d] = day.split('-').map(Number), [h, min] = hm.split(':').map(Number);
  const utc = Date.UTC(y, m - 1, d, h, min);
  return new Date(utc - warsawOffsetMin(utc - warsawOffsetMin(utc) * 60_000) * 60_000);
}
/** Północ czasu polskiego dnia RRRR-MM-DD (+ `plusDays`) jako chwila UTC. */
function warsawMidnight(day: string, plusDays = 0): Date {
  const [y, m, d] = day.split('-').map(Number);
  const utcMidnight = Date.UTC(y, m - 1, d + plusDays);
  // północ w Polsce to 22:00 albo 23:00 UTC dnia poprzedniego; zmiana czasu wypada o 01:00 UTC, więc przesunięcie o 22:00 jest już właściwe
  return new Date(utcMidnight - warsawOffsetMin(utcMidnight - 2 * 3_600_000) * 60_000);
}
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const validDay = (s: string) => DAY_RE.test(s) && warsawDay(warsawMidnight(s)) === s;

// ---------- czyste funkcje dla ekranów ----------
/** Pierwszy i ostatni dzień zamknięcia (RRRR-MM-DD w Polsce); ostatni = dzień przed wyłącznym końcem. */
export function closureDays(c: Closure): { first: string; last: string } {
  return { first: warsawDay(new Date(c.start)), last: warsawDay(new Date(Date.parse(c.end) - 1)) };
}
/** Zakres dla bazy: od północy pierwszego dnia do północy po ostatnim (czas polski), jako ISO. */
export function closureRange(firstDay: string, lastDay: string): { start: string; end: string } {
  return { start: warsawMidnight(firstDay).toISOString(), end: warsawMidnight(lastDay, 1).toISOString() };
}
const covers = (c: Closure, kind: 'massage' | 'sauna' | 'any') => kind === 'any' || c.scope === 'all' || c.scope === kind;
/** Zamknięcie obejmujące dzień (RRRR-MM-DD) dla masaży albo sauny; „cały obiekt” liczy się dla obu. */
export function closureOn(list: Closure[], day: string, kind: 'massage' | 'sauna'): Closure | null {
  return list.find((c) => {
    if (!covers(c, kind)) return false;
    const { first, last } = closureDays(c);
    return first <= day && day <= last;
  }) ?? null;
}
/** Najbliższe (po początku) zamknięcie, które jeszcze trwa albo zacznie się w ciągu `withinDays` dni. */
export function nearestClosure(list: Closure[], kind: 'massage' | 'sauna' | 'any', now: Date, withinDays = 14): Closure | null {
  const limit = now.getTime() + withinDays * DAY;
  return list
    .filter((c) => covers(c, kind) && Date.parse(c.end) > now.getTime() && Date.parse(c.start) < limit)
    .sort(byStart)[0] ?? null;
}
const dm = (day: string) => `${day.slice(8, 10)}.${day.slice(5, 7)}`;
const dmy = (day: string) => `${dm(day)}.${day.slice(0, 4)}`;
/** „24.12–26.12.2026”, przez Nowy Rok „30.12.2026–02.01.2027”, jeden dzień „24.12.2026”. */
export function describeClosure(c: Closure): string {
  const { first, last } = closureDays(c);
  if (first === last) return dmy(first);
  return first.slice(0, 4) === last.slice(0, 4) ? `${dm(first)}–${dmy(last)}` : `${dmy(first)}–${dmy(last)}`;
}
export function closureBannerTitle(c: Closure): string {
  const when = describeClosure(c);
  if (c.scope === 'massage') return `Gabinety masażu nieczynne ${when}`;
  if (c.scope === 'sauna') return `Sauna nieczynna ${when}`;
  return `Nieczynne ${when}`;
}
/** Komunikat właściciela, a gdy go nie ma — zwykła informacja o zamknięciu. */
export function closureText(c: Closure): string {
  const message = c.message.trim();
  if (message) return message;
  return c.scope === 'massage' ? 'W tym czasie nie ma wizyt u masażystów.' : 'W tym czasie nie przyjmujemy rezerwacji.';
}

// ---------- odczyt z bazy ----------
type Raw = Record<string, unknown>;
const SCOPES = new Set<string>(CLOSURE_SCOPES.map((s) => s.id));
const iso = (v: unknown) => { const t = Date.parse(String(v)); return Number.isFinite(t) ? new Date(t).toISOString() : String(v); };
const byStart = (a: Closure, b: Closure) => Date.parse(a.start) - Date.parse(b.start);
export function parseClosure(r: Raw): Closure {
  const c: Closure = {
    id: String(r.id), scope: SCOPES.has(String(r.scope)) ? (r.scope as ClosureScope) : 'all',
    start: iso(r.start), end: iso(r.end), message: String(r.message ?? ''),
  };
  if (typeof r.note === 'string') c.note = r.note;
  return c;
}

// ---------- stan publiczny (Start, Wydarzenia, Masaż) ----------
let state: Closure[] = [];
const listeners = new Set<() => void>();
const set = (list: Closure[]) => { state = [...list].sort(byStart); listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useClosures = () => useSyncExternalStore(subscribe, () => state, () => state);
export const getClosures = () => state;

/** Przy starcie i po każdej zmianie w Panelu: trwające i nadchodzące zamknięcia. Błąd (brak sieci, stara baza) zostawia, co było. */
export async function syncClosures(): Promise<void> {
  if (getMode() === 'demo') { set(demoList().filter((c) => current(c))); return; }
  set(((await call<Raw[] | null>('app_closures')) ?? []).map(parseClosure));
}

// ---------- Panel właściciela ----------
export async function loadClosuresAdmin(): Promise<Closure[]> {
  if (getMode() === 'demo') return demoList().filter((c) => current(c)).map((c) => ({ ...c }));
  return ((await call<Raw[] | null>('admin_closures')) ?? []).map(parseClosure).sort(byStart);
}

export type ClosureInput = { id?: string; scope: ClosureScope; firstDay: string; lastDay: string; message: string; note: string; force?: boolean };

/** Sprawdzenie przed wysłaniem — te same zasady i komunikaty co baza; null = w porządku. Dni jako RRRR-MM-DD. */
export function closureProblem(i: ClosureInput, now = new Date()): string | null {
  if (!SCOPES.has(i.scope)) return 'Wybierz, czego dotyczy zamknięcie: cały obiekt, gabinety albo sauna.';
  if (!validDay(i.firstDay)) return 'Wpisz dzień początku, np. 24.12.2026.';
  if (!validDay(i.lastDay)) return 'Wpisz dzień końca, np. 26.12.2026.';
  if (i.lastDay < i.firstDay) return 'Koniec zamknięcia musi być po początku.';
  const r = closureRange(i.firstDay, i.lastDay);
  if ((Date.parse(r.end) - Date.parse(r.start)) / DAY > MAX_DAYS) return `Zamknięcie może trwać najwyżej ${MAX_DAYS} dni.`;
  if (Date.parse(r.end) <= now.getTime()) return 'To zamknięcie już minęło.';
  if (i.message.trim().length > MESSAGE_MAX) return `Komunikat dla klientów może mieć najwyżej ${MESSAGE_MAX} znaków.`;
  if (i.note.trim().length > NOTE_MAX) return `Notatka może mieć najwyżej ${NOTE_MAX} znaków.`;
  return null;
}

/** Zapis (nowe albo z `id`). Gdy w tym terminie są już rezerwacje, baza odmawia kodem ZC001 — ekran pyta i ponawia z `force`. */
export async function saveClosure(input: ClosureInput): Promise<Closure> {
  const problem = closureProblem(input);
  if (problem) throw new ApiError(problem);
  const range = closureRange(input.firstDay, input.lastDay);
  const p = {
    ...(input.id ? { id: input.id } : {}), scope: input.scope, start: range.start, end: range.end,
    message: input.message.trim(), note: input.note.trim(), ...(input.force ? { force: true } : {}),
  };
  const saved = getMode() === 'demo' ? demoSave(p) : parseClosure((await call<Raw | null>('admin_save_closure', { p })) ?? {});
  await syncClosures().catch(() => {});
  return saved;
}

export async function deleteClosure(id: string): Promise<void> {
  if (getMode() === 'demo') demoDelete(id);
  else await call('admin_delete_closure', { p_id: id });
  await syncClosures().catch(() => {});
}

// Baza odmawia tym kodem, gdy w terminie są rezerwacje (jak isRentalConflict w src/sauna.ts). W podglądzie na claude.ai (connector)
// kod SQLSTATE ginie w treści błędu — wtedy odmowę poznajemy po początku komunikatu, żeby właściciel mógł zapisać mimo to.
export const isClosureConflict = (e: unknown): boolean =>
  e instanceof ApiError && (e.code === 'ZC001' || /^W tym terminie są już rezerwacje: /.test(e.message));

// ---------- tryb przykładowy (bez połączenia z bazą) ----------
const current = (c: Closure, now = Date.now()) => Date.parse(c.end) > now;
let demo: Closure[] | null = null;
let demoSeq = 0; // dwa zapisy w tej samej milisekundzie dostają różne id
const demoList = () => demo ?? (demo = demoClosures(new Date()));

/** Przykładowe zamknięcia: święta 24–26 grudnia (najbliższe, które jeszcze przed nami) i jednodniowe szkolenie masażystów za ok. 10 dni. */
export function demoClosures(now: Date): Closure[] {
  const thisYear = Number(warsawDay(now).slice(0, 4));
  const year = Date.parse(closureRange(`${thisYear}-12-24`, `${thisYear}-12-26`).end) > now.getTime() ? thisYear : thisYear + 1;
  const xmas = closureRange(`${year}-12-24`, `${year}-12-26`);
  const trainingDay = warsawDay(new Date(now.getTime() + 10 * DAY));
  const training = closureRange(trainingDay, trainingDay);
  const list: Closure[] = [
    { id: 'demo-swieta', scope: 'all', start: xmas.start, end: xmas.end, message: 'Wesołych Świąt! Wracamy 27 grudnia.', note: 'Boże Narodzenie' },
    { id: 'demo-szkolenie', scope: 'massage', start: training.start, end: training.end, message: 'Szkolenie masażystów.', note: '' },
  ];
  return list.sort(byStart);
}

function demoSave(p: { id?: string; scope: ClosureScope; start: string; end: string; message: string; note: string; force?: boolean }): Closure {
  const list = demoList();
  if (p.id && !list.some((c) => c.id === p.id)) throw new ApiError('Nie ma takiego zamknięcia.');
  // jak w bazie: zamknięcie na dni z rezerwacjami wymaga potwierdzenia (kod ZC001); tu liczą się przykładowe masaże
  if (!p.force && p.scope !== 'sauna') {
    const s = Date.parse(p.start), e = Date.parse(p.end);
    const n = demoBusy.filter((b) => b.roomId && b.therapistId && b.start.getTime() < e && s < b.end.getTime()).length;
    if (n) throw new ApiError(`W tym terminie są już rezerwacje: ${n} ${plural(n, 'masaż', 'masaże', 'masaży')}. Zapisz mimo to, jeśli sam je przeniesiesz albo odwołasz.`, 'ZC001');
  }
  const saved: Closure = { id: p.id ?? `c-${Date.now().toString(36)}-${++demoSeq}`, scope: p.scope, start: p.start, end: p.end, message: p.message, note: p.note };
  const i = list.findIndex((c) => c.id === saved.id);
  if (i >= 0) list[i] = saved; else list.push(saved);
  list.sort(byStart);
  return { ...saved };
}

function demoDelete(id: string) {
  const list = demoList();
  const i = list.findIndex((c) => c.id === id);
  if (i < 0) throw new ApiError('Nie ma takiego zamknięcia.');
  list.splice(i, 1);
}
