// Liczenie wolnych terminów masażu. Ta sama zasada co w bazie (book_appointment):
// - gabinet jest zajęty przez czas masażu + czas sprzątania (bufor) po nim,
// - masażysta pracuje w swoich godzinach (availability_rules) i po każdym masażu ma przerwę (0065, src/massage-rules.ts),
// - termin jest wolny, gdy jest JEDNOCZEŚNIE wolny masażysta (w pracy, robi ten masaż) i wolny gabinet.
// Baza i tak pilnuje podwójnych rezerwacji — ta funkcja tylko pokazuje klientowi realne wolne godziny.

import { warsawAt, warsawDay } from './closures';

export type OpeningHours = Record<number, [string, string] | null>; // 0 = niedziela … 6 = sobota
export type Room = { id: string; name: string; bufferMin: number };
export type Therapist = {
  id: string;
  name: string;
  external: boolean; // dochodzący
  hours?: Partial<OpeningHours> | null; // stałe godziny tygodniowe w czasie polskim (stały masażysta); brak dnia = nie pracuje
  services?: string[]; // brak = robi wszystkie masaże
  breakMin?: number; // przerwa po liczonym teraz masażu
};
// Dyżur otwarty przez masażystę na konkretny dzień (tabela provider_shifts).
export type Shift = { id: string; therapistId: string; start: Date; end: Date };
// Zajętość z bazy (app_availability):
//  * masaż: roomId + therapistId (koniec masażu, bez sprzątania — sprzątanie dolicza bufor gabinetu),
//  * blokada gabinetu: therapistId = null (sprzątanie, wynajem obiektu) — dokładnie ten czas,
//  * urlop / nieobecność masażysty: roomId = null.
//  * breakMin: przerwa masażysty po tej wizycie (przy blokadach i urlopach brak).
export type Busy = { roomId: string | null; therapistId: string | null; start: Date; end: Date; breakMin?: number };
export type Slot = { time: string; start: Date; roomId: string; therapistId: string };

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};
const pad = (n: number) => String(n).padStart(2, '0');
/** Godzina wpisana ręcznie: „9:15”, „9.15”, „915”, „9” → „09:15” / „09:00”; niepoprawna → null. 24:00 = koniec dnia. */
export function parseHM(text: string): string | null {
  const m = /^(\d{1,2})(?:\s*[:. ]\s*(\d{2}))?$/.exec(text.trim()) ?? /^(\d{1,2})(\d{2})$/.exec(text.trim());
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2] ?? 0);
  return min < 60 && (h < 24 || (h === 24 && min === 0)) ? `${pad(h)}:${pad(min)}` : null;
}
/** Godzina z pola po zmianie tekstu; null = jeszcze nie godzina. Resztka po kasowaniu („1” z „10:00”) się nie liczy, ale „9” wpisane w miejsce „17:00” to 9:00. */
export const typedHM = (before: string, now: string) => (now.length < before.length && now.trim().length < 3 && before.startsWith(now) ? null : parseHM(now));
const addMin = (d: Date, min: number) => new Date(d.getTime() + min * 60_000);

export const doesService = (t: Therapist, serviceId: string) => !t.services || t.services.includes(serviceId);
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
const minOfDay = (d: Date) => d.getHours() * 60 + d.getMinutes();

// Stałe godziny jako minuty od północy dnia `day` na zegarze telefonu. Tydzień masażysty jest w czasie polskim, a telefon może być gdzie indziej:
// jego dzień zahacza wtedy o dwa polskie dni, a praca może zacząć się przed jego północą (minuty ujemne) albo skończyć po niej (ponad 24 h).
function weeklyWindows(hours: Therapist['hours'], day: Date): [number, number][] {
  if (!hours) return [];
  const [y, m, d] = [day.getFullYear(), day.getMonth(), day.getDate()];
  const from = new Date(y, m, d), to = new Date(y, m, d + 1);
  const onClock = (t: Date) => (Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()) - Date.UTC(y, m, d)) / 60_000 + minOfDay(t);
  return [...new Set([warsawDay(from), warsawDay(new Date(+to - 1))])].flatMap((polish): [number, number][] => {
    const weekly = hours[new Date(`${polish}T00:00:00Z`).getUTCDay()];
    if (!weekly) return [];
    const start = warsawAt(polish, weekly[0]), end = warsawAt(polish, weekly[1]);
    return start < to && end > from ? [[onClock(start), onClock(end)]] : [];
  });
}

// Okna pracy masażysty w danym dniu, w minutach od północy: stałe godziny + dyżury.
// Okna stykające się albo nachodzące łączymy w jedno (tak samo liczy baza — provider_works, migracja 0018):
// „Rano” 10–14 + „Popołudnie” 14–18 = praca 10–18, więc wizyta 13:30–14:30 jest możliwa.
export function workWindows(t: Therapist, day: Date, shifts: Shift[]): [number, number][] {
  const raw = weeklyWindows(t.hours, day);
  for (const s of shifts) {
    if (s.therapistId !== t.id || !sameDay(s.start, day)) continue;
    // dyżur do północy (albo dłużej) kończy się dla tego dnia o 24:00
    raw.push([minOfDay(s.start), sameDay(s.end, day) ? minOfDay(s.end) : 24 * 60]);
  }
  raw.sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  for (const w of raw) {
    const last = out[out.length - 1];
    if (last && w[0] <= last[1]) last[1] = Math.max(last[1], w[1]);
    else out.push([w[0], w[1]]);
  }
  return out;
}
export const worksOn = (t: Therapist, day: Date, shifts: Shift[]) => workWindows(t, day, shifts).length > 0;
/** Stałe godziny w tym dniu do pokazania w grafiku, na zegarze telefonu jak dyżury: „10:00–18:00”; null = brak. */
export function weeklyText(t: Therapist, day: Date): string | null {
  const clock = (min: number) => { const m = min === 24 * 60 ? min : ((min % (24 * 60)) + 24 * 60) % (24 * 60); return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`; };
  return weeklyWindows(t.hours, day).map(([from, to]) => `${clock(from)}–${clock(to)}`).join(', ') || null;
}

export function freeSlots(opts: {
  day: Date;
  serviceId: string;
  durationMin: number;
  rooms: Room[];
  therapists: Therapist[]; // kandydaci (wszyscy albo jeden wybrany przez klienta)
  shifts: Shift[];
  busy: Busy[];
  stepMin?: number; // co ile minut pokazywać godziny startu
  leadMin?: number; // najkrótszy czas od teraz do wizyty
  maxAheadDays?: number; // najdalej tyle dni od teraz (0072); brak = bez limitu
  // własne zasady masażystów (0072): leadMin zastępuje ogólne, maxPerDay = najwyżej tyle wizyt tego dnia
  therapistRules?: Record<string, { leadMin?: number | null; maxPerDay?: number | null }>;
  now?: Date;
}): Slot[] {
  const { day, serviceId, durationMin, rooms, busy, stepMin = 30, leadMin = 120, therapistRules = {}, now = new Date() } = opts;
  const visitsOn = (id: string) => busy.filter((b) => b.therapistId === id && b.roomId && sameDay(b.start, day)).length;
  const staff = opts.therapists
    .filter((t) => doesService(t, serviceId))
    .filter((t) => { const max = therapistRules[t.id]?.maxPerDay; return max == null || visitsOn(t.id) < max; }) // komplet wizyt tego dnia
    .map((t) => ({ t, windows: workWindows(t, day, opts.shifts), earliest: addMin(now, therapistRules[t.id]?.leadMin ?? leadMin) }))
    .filter((x) => x.windows.length);
  if (!staff.length) return [];
  const all = staff.flatMap((x) => x.windows);
  const dayFrom = Math.min(...all.map((r) => r[0]));
  const dayTo = Math.max(...all.map((r) => r[1]));
  const latest = opts.maxAheadDays == null ? null : addMin(now, opts.maxAheadDays * 24 * 60);
  const out: Slot[] = [];

  for (let m = dayFrom; m + durationMin <= dayTo && m < 24 * 60; m += stepMin) {
    if (m < 0) continue; // ta godzina jest jeszcze poprzedniego dnia telefonu
    const start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(m / 60), m % 60);
    const end = addMin(start, durationMin);
    if (latest && start > latest) break; // dalej, niż właściciel pozwala rezerwować

    const therapist = staff.find(({ t, windows, earliest }) => {
      if (start < earliest) return false; // za blisko „teraz” dla tej osoby (ogólne albo jej własne wyprzedzenie)
      if (!windows.some(([from, to]) => m >= from && m + durationMin <= to)) return false; // poza jego godzinami
      // przerwa liczy się między dwoma masażami, w obie strony; urlop i blokada (bez gabinetu) kończą się równo
      return !busy.some((b) => b.therapistId === t.id && b.start < addMin(end, b.roomId ? t.breakMin ?? 0 : 0) && start < addMin(b.end, b.roomId ? b.breakMin ?? 0 : 0));
    })?.t;
    if (!therapist) continue;

    const room = rooms.find((r) => {
      const roomEnd = addMin(end, r.bufferMin);
      return !busy.some((b) => b.roomId === r.id && start < (b.therapistId ? addMin(b.end, r.bufferMin) : b.end) && b.start < roomEnd);
    });
    if (!room) continue;

    out.push({ time: `${pad(Math.floor(m / 60))}:${pad(m % 60)}`, start, roomId: room.id, therapistId: therapist.id });
  }
  return out;
}

// Kolejne dni do wyboru w kalendarzu.
const DOW = ['nd', 'pon', 'wt', 'śr', 'czw', 'pt', 'sob'];
const MON = ['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru'];
export type DayItem = { date: Date; key: string; dow: string; num: number; mon: string };

export function nextDays(count: number, from = new Date()): DayItem[] {
  return Array.from({ length: count }, (_, i) => {
    const date = new Date(from.getFullYear(), from.getMonth(), from.getDate() + i);
    return { date, key: date.toDateString(), dow: DOW[date.getDay()], num: date.getDate(), mon: MON[date.getMonth()] };
  });
}

export const dayLabel = (d: DayItem) => `${d.dow}, ${d.num} ${d.mon}`;
const pad2 = (n: number) => String(n).padStart(2, '0');
// np. „pon, 1 gru, 13:00” — bez Intl, działa tak samo na każdym telefonie
export const formatDateTime = (d: Date) => `${DOW[d.getDay()]}, ${d.getDate()} ${MON[d.getMonth()]}, ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
export const formatTime = (d: Date) => `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
export const timeRange = (a: Date, b: Date) => `${formatTime(a)}–${formatTime(b)}`;
// Data w zapisie bazy (RRRR-MM-DD, dzień w Polsce) ↔ dzień do wyświetlenia
export const isoDate = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
export function dayOf(iso: string): DayItem {
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return { date, key: date.toDateString(), dow: DOW[date.getDay()], num: date.getDate(), mon: MON[date.getMonth()] };
}
