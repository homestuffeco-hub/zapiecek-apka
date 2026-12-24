// Wieczory w saunie i wydarzenia. Dane z bazy (app_sauna_evenings, app_events) albo przykładowe (tryb bez połączenia).
// Limitu miejsc, terminów zapisów i uprawnień pilnuje baza — tu jest odczyt, wywołania i prosta symulacja dla trybu przykładowego.
import { useSyncExternalStore } from 'react';
import { ApiError, call, getMode, refreshed, sureWrite } from './backend';
import { warsawAt, warsawHM } from './closures';
import { parseEventPeople, parseRemoved, type EventPeople, type RemovedEvent } from './event-people';
import { demoSettlement, parseSettlement, type Settlement } from './loyalty';
import { DEMO_RULES } from './massage-rules';
import { demoSpendPass } from './passes';
import { eventsDemo, eventTypesDemo, saunaDemo } from './mock';
import { plural } from './plural';
import { isoDate } from './slots';

export type EveningStatus = 'open' | 'full' | 'closed' | 'private' | 'past';
export type Evening = {
  date: string; // RRRR-MM-DD (dzień w Polsce)
  sessionId: string | null; // wieczór zapisany w bazie (po pierwszej rezerwacji albo zmianie właściciela)
  start: Date | null; end: Date | null;
  capacity: number; taken: number; left: number; price: number | null;
  status: EveningStatus; override: boolean; ownHours: boolean; // ownHours: własne godziny tylko tego dnia (0075)
  mine: number; waiting: number; meWaiting: boolean;
};
export type WeekHours = Record<string, [string, string]>; // „0” = niedziela … „6” = sobota; brak dnia = zamknięte
export type Sauna = {
  serviceId: string; name: string; short: string; description: string; price: number | null; capacity: number;
  hours: WeekHours; closesBeforeEndMin: number; evenings: Evening[];
};
export type EventStatus = 'open' | 'full' | 'started' | 'past' | 'cancelled' | 'private';
export type EventType = { id: string; name: string };
export type SaunaEvent = {
  id: string; typeId: string; type: string; title: string; description: string; start: Date; end: Date;
  capacity: number; taken: number; left: number; price: number | null; cancelled: boolean;
  mine: number; waiting: number; meWaiting: boolean; status: EventStatus;
  photos: string[]; // ścieżki w koszu „media” (0047); pierwsze = okładka
  hideSeats: boolean; // klient nie widzi liczby wolnych miejsc (0054)
  withRental?: boolean; // tylko właściciel: w tych godzinach sauna jest też wynajęta, za jego zgodą (0056)
};
export type EventDraft = {
  id?: string | null; typeId: string; title: string; description: string; start: Date; end: Date; capacity: number; price: number | null;
  photos?: string[]; // brak = bez zmian (0049)
  hideSeats?: boolean; // brak = bez zmian (0054; nowe wydarzenie: ukryte)
};
export type Guest = {
  bookingId: string; name: string; bookedBy: string | null; email: string | null; phone: string | null;
  note: string | null; seats: number; source: string; createdAt: string;
  pass?: boolean; price?: number | null; settle?: Settlement; // rozliczenie (0021)
};
export type Waiting = { name: string; email: string | null; phone: string | null; seats: number; createdAt: string };
export type GuestList = { guests: Guest[]; waiting: Waiting[] };

export const PREVIEW_NO_BOOKING = 'W podglądzie rezerwacje są wyłączone — klient rezerwuje w aplikacji po zalogowaniu.';

// ---------- stan ----------
type State = { sauna: Sauna | null; types: EventType[]; events: SaunaEvent[]; ownerEvents: SaunaEvent[]; loaded: boolean }; // loaded = lista wydarzeń przyszła z bazy
let state: State = { sauna: null, types: [], events: [], ownerEvents: [], loaded: false };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useSauna = () => useSyncExternalStore(subscribe, () => state, () => state);
export const getSaunaState = () => state;
export function clearSauna() { set({ sauna: null, types: [], events: [], ownerEvents: [], loaded: false }); }

let loadDays = 14;

// ---------- odczyt ----------
export type Raw = Record<string, unknown>;
const num = (v: unknown) => Number(v ?? 0);
const price = (v: unknown) => (v == null ? null : Number(v));
const date = (v: unknown) => (v ? new Date(String(v)) : null);

export function parseEvening(r: Raw): Evening {
  return {
    date: String(r.date), sessionId: (r.sessionId as string) ?? null, start: date(r.start), end: date(r.end),
    capacity: num(r.capacity), taken: num(r.taken), left: num(r.left), price: price(r.price),
    status: r.status as EveningStatus, override: !!r.override, ownHours: !!r.ownHours, mine: num(r.mine), waiting: num(r.waiting), meWaiting: !!r.meWaiting,
  };
}
function parseSauna(r: Raw): Sauna {
  return {
    serviceId: String(r.serviceId), name: String(r.name ?? 'Wieczór w saunie'), short: String(r.short ?? ''),
    description: String(r.description ?? ''), price: price(r.price), capacity: num(r.capacity),
    hours: (r.hours as WeekHours) ?? {}, closesBeforeEndMin: num(r.closesBeforeEndMin ?? 120),
    evenings: ((r.evenings as Raw[]) ?? []).map(parseEvening),
  };
}
function parseEvent(r: Raw): SaunaEvent {
  return {
    id: String(r.id), typeId: String(r.typeId), type: String(r.type ?? ''), title: String(r.title ?? ''),
    description: String(r.description ?? ''), start: new Date(String(r.start)), end: new Date(String(r.end)),
    capacity: num(r.capacity), taken: num(r.taken), left: num(r.left), price: price(r.price), cancelled: !!r.cancelled,
    mine: num(r.mine), waiting: num(r.waiting), meWaiting: !!r.meWaiting, status: r.status as EventStatus,
    photos: ((r.photos as unknown[]) ?? []).map(String), hideSeats: r.hideSeats !== false, withRental: r.withRental === true,
  };
}

export async function reloadSauna(days?: number) {
  if (days) loadDays = Math.min(62, Math.max(loadDays, days));
  if (getMode() === 'demo') { set({ sauna: demoSauna() }); return; }
  const r = await call<Raw | null>('app_sauna_evenings', { p_from: null, p_days: loadDays });
  set({ sauna: r ? parseSauna(r) : null });
}

// Wieczory na dłuższy okres (promocje) — bez zmieniania listy na ekranie Sauna.
export async function fetchEvenings(days: number): Promise<Evening[]> {
  if (getMode() === 'demo') return demoSauna().evenings;
  const r = await call<Raw | null>('app_sauna_evenings', { p_from: null, p_days: Math.min(62, Math.max(1, days)) });
  return r ? parseSauna(r).evenings : [];
}

export async function reloadEvents() {
  if (getMode() === 'demo') {
    const now = new Date();
    set({ types: eventTypesDemo, events: demoEvents().filter((e) => !e.cancelled && e.end > now).map((e) => finishDemoEvent(e)), loaded: true });
    return;
  }
  const r = await call<{ types?: EventType[]; events?: Raw[] }>('app_events', { p_all: false });
  set({ types: r?.types ?? [], events: (r?.events ?? []).map(parseEvent), loaded: true });
}

// Widok właściciela: także odwołane i minione (30 dni wstecz), bez usuniętych z listy (0069).
export async function reloadOwnerEvents() {
  if (getMode() === 'demo') {
    const since = Date.now() - 30 * 86_400_000;
    set({ types: eventTypesDemo, ownerEvents: demoEvents().filter((e) => !e.hidden && +e.end > since).map((e) => finishDemoEvent(e)) });
    return;
  }
  const r = await call<{ types?: EventType[]; events?: Raw[] }>('app_events', { p_all: true });
  set({ types: r?.types ?? [], ownerEvents: (r?.events ?? []).map(parseEvent) });
}

// „Usuń z listy” (0069): minione albo odwołane znika tylko z Panelu; bilety, utarg i dukaty zostają w bazie.
// Nadchodzące trzeba najpierw odwołać (saunaAdmin.removeEvent). Ta sama zasada co w bazie.
const hideable = (e: { cancelled: boolean; end: Date }, now = Date.now()) => e.cancelled || +e.end <= now;
const dropOwnerEvents = (gone: (e: SaunaEvent) => boolean) => set({ ownerEvents: state.ownerEvents.filter((x) => !gone(x)) });

export async function hideEvent(id: string) {
  if (getMode() === 'demo') {
    const e = demoEvents().find((x) => x.id === id);
    if (!e) throw new ApiError('Nie ma takiego wydarzenia.');
    if (!hideable(e)) throw new ApiError('Najpierw odwołaj to wydarzenie.');
    e.hidden = true;
  } else {
    await call('admin_hide_event', { p_id: id });
  }
  dropOwnerEvents((x) => x.id === id); // karta znika od razu, lista z bazy zaraz potem
  await refreshed(reloadOwnerEvents());
}

// „Usuń wszystkie minione”: zwraca, ile wydarzeń zniknęło z listy (te, które lista pokazuje: 30 dni wstecz).
export async function hideOldEvents(): Promise<number> {
  let n: number;
  if (getMode() === 'demo') {
    const now = Date.now(), since = now - 30 * 86_400_000;
    const gone = demoEvents().filter((e) => !e.hidden && +e.end > since && hideable(e, now));
    gone.forEach((e) => { e.hidden = true; });
    n = gone.length;
  } else {
    n = Number((await call<number>('admin_hide_old_events')) ?? 0);
  }
  if (n > 0) dropOwnerEvents((x) => x.status === 'past' || x.status === 'cancelled');
  await refreshed(reloadOwnerEvents());
  return n;
}

const refreshAll = () => refreshed(reloadSauna(), reloadEvents(), state.ownerEvents.length ? reloadOwnerEvents() : null);

// ---------- zmiana na ekranie zaraz po udanym zapisie (świeże dane z bazy zaraz ją zastąpią; bez sieci zostaje ona) ----------
type Seats = Pick<Evening, 'taken' | 'left' | 'mine' | 'waiting' | 'meWaiting'> & { status: 'full' };
function patchEvening(match: (e: Evening) => boolean, change: (e: Evening) => Partial<Evening>) {
  if (state.sauna) set({ sauna: { ...state.sauna, evenings: state.sauna.evenings.map((e) => (match(e) ? { ...e, ...change(e) } : e)) } });
}
// termin = wydarzenie albo wieczór (po numerze, a wieczór bez numeru po dacie)
function patchTerm(sessionId: string | null, day: string | null, change: (t: Evening | SaunaEvent) => Partial<Seats>) {
  patchEvening((e) => (sessionId ? e.sessionId === sessionId : e.date === day), change);
  const up = (e: SaunaEvent) => (e.id === sessionId ? { ...e, ...change(e) } : e);
  set({ events: state.events.map(up), ownerEvents: state.ownerEvents.map(up) });
}
const takeSeats = (t: Evening | SaunaEvent, n: number): Partial<Seats> =>
  ({ taken: t.taken + n, left: Math.max(0, t.left - n), ...(t.status === 'open' && t.left <= n ? { status: 'full' as const } : {}) });
// Zapisane wydarzenie na obu listach: właściciela zawsze, klienta tylko nadchodzące.
function putEvent(e: SaunaEvent) {
  const put = (list: SaunaEvent[]) => [...list.filter((x) => x.id !== e.id), e].sort((a, b) => +a.start - +b.start);
  set({ ownerEvents: put(state.ownerEvents), events: e.status === 'open' || e.status === 'full' ? put(state.events) : state.events.filter((x) => x.id !== e.id) });
}
const knownEvent = (id: string | null | undefined) => state.ownerEvents.find((x) => x.id === id) ?? state.events.find((x) => x.id === id);

// ---------- pomocnicze do ekranów ----------
export const includedList = (s: Sauna | null) => (s?.description ?? '').split('\n').map((x) => x.trim()).filter(Boolean);
export const eveningOn = (iso: string) => state.sauna?.evenings.find((e) => e.date === iso) ?? null;
export const nextEvent = (events: SaunaEvent[]) => events.find((e) => e.status === 'open' || e.status === 'full') ?? null;
// Zakładka Wydarzenia z rozwiniętym najbliższym wydarzeniem (Paweł, 16.12.2026). Nowa wartość = nowe wejście, więc działa za każdym razem.
export const nearestEventHref = () => ({ pathname: '/wydarzenia' as const, params: { najblizsze: String(Date.now()) } });
// Godziny pracy sauny wpisywane ręcznie (uwagi nr 40–42). „0:00” na końcu = północ, czyli 24:00; koniec po początku — jak w bazie.
export type Hours = [string, string];
const minutes = (hm: string) => { const [h, m] = hm.split(':').map(Number); return h * 60 + (m || 0); };
export const endHM = (to: string) => (to === '00:00' ? '24:00' : to);
export const hoursError = ([from, to]: Hours) => (minutes(endHM(to)) <= minutes(from) ? 'Koniec musi być później niż początek (tego samego dnia).' : null);
export const hoursOf = (e: Pick<Evening, 'start' | 'end'>): Hours | null => (e.start && e.end ? [warsawHM(e.start), endHM(warsawHM(e.end))] : null);
const hoursPatch = (day: string, [from, to]: Hours) => ({ start: warsawAt(day, from), end: warsawAt(day, endHM(to)) });
/** „10:00–24:00” — północ tak samo jak w polach godzin (nie „00:00”). */
export const hoursText = (e: Pick<Evening, 'start' | 'end'>) => hoursOf(e)?.join('–') ?? '';
/** Demo: the day closed by hand by the owner (the "Sauna czynna" switch of that day), as rental_closed_days() in the database.
 *  A weekday merely closed in the usual week does not count: it does not block private rental (0085). */
export const demoClosedByHand = (day: string): boolean => { const e = demoEvening(day); return e.status === 'closed' && e.override; };
/** Zwykłe godziny dnia tygodnia, w który wypada ta data; null = w zwykłym tygodniu zamknięte. */
export const weekHoursOn = (s: Sauna, iso: string): Hours | null => s.hours[String(dateOf(iso).getDay())] ?? null;
export const eveningStatusLabel = (e: Evening) =>
  ({ open: 'otwarte', full: 'brak miejsc', closed: 'nieczynne', private: 'wynajęte', past: 'zapisy zamknięte' })[e.status];
export const eventStatusLabel = (e: SaunaEvent) =>
  ({ open: 'zapisy otwarte', full: 'brak miejsc', started: 'trwa', past: 'odbyło się', cancelled: 'odwołane', private: 'wynajęte' })[e.status];

// Wydarzenie na wynajętym terminie (0056): baza odmawia tym kodem, ekran pyta właściciela i ponawia z allowRental.
export const isRentalConflict = (e: unknown) => e instanceof ApiError && e.code === 'ZR001';
// Potwierdzone wynajmy w trybie przykładowym — dopisuje je owner.ts.
export const demoRentals = new Map<string, { start: Date; end: Date }>();
const demoRented = (start: Date, end: Date) => [...demoRentals.values()].find((r) => +r.start < +end && +start < +r.end) ?? null;

// Ukryta liczba miejsc (0054): pusta sala zniechęca, więc zamiast „zostało 20 z 25” jest sam fakt. „Ostatnie” tylko, gdy to prawda.
export const seatsNote = (e: Pick<SaunaEvent, 'hideSeats' | 'left' | 'capacity'>) =>
  !e.hideSeats ? null : e.left <= Math.min(5, Math.ceil(e.capacity * 0.2)) ? 'Ostatnie miejsca' : 'Są wolne miejsca';
// Ile biletów da się wybrać naraz: tyle, ile właściciel dopuszcza w jednej rezerwacji (zasada eventMaxSeats, 0072).
// Przy ukrytej liczbie wolnych miejsc licznik jej nie zdradza.
export const maxTickets = (e: Pick<SaunaEvent, 'hideSeats' | 'left'>, maxSeats: number) => (e.hideSeats ? maxSeats : Math.max(1, Math.min(maxSeats, e.left)));

// Zapis zwykłego tygodnia: dni, które zostają otwarte mimo zamknięcia dnia tygodnia. Nic nie zamyka się samo, decyduje właściciel (0083).
export type KeptDays = { keptWithGuests: number; keptByHand: number };
export function weekSavedText({ keptWithGuests: g, keptByHand: h }: KeptDays): string {
  const stay = (n: number) => plural(n, 'zostaje otwarty', 'zostają otwarte', 'zostaje otwartych');
  const parts = [
    g ? `${g} ${plural(g, 'dzień', 'dni', 'dni')} z zapisanymi gośćmi ${stay(g)}. Żeby zamknąć, najpierw odwołaj rezerwacje.` : null,
    h ? `${h} ${plural(h, 'dzień ustawiony', 'dni ustawione', 'dni ustawionych')} ręcznie ${stay(h)}. Żeby zamknąć, użyj przełącznika przy dniu.` : null,
  ].filter(Boolean);
  return parts.length ? parts.join('\n\n') : 'Dni z własnymi godzinami i potwierdzone wynajmy zostają bez zmian.';
}

// Wydarzenie w godzinach wieczoru zajmuje saunę (0038 — baza też nie przyjmie wtedy rezerwacji).
export const eventDuring = (events: SaunaEvent[], e: Evening) =>
  !!e.start && !!e.end && events.some((x) => !x.cancelled && x.start < e.end! && x.end > e.start!);

// ---------- rezerwacje klienta ----------
export async function bookEvening(day: string, seats: number, passId: string | null = null): Promise<string> {
  const mode = getMode();
  if (mode === 'preview') throw new ApiError(PREVIEW_NO_BOOKING);
  if (mode === 'demo') {
    const ev = demoEvening(day);
    demoCheck(ev.status === 'closed', 'Tego dnia sauna jest nieczynna.');
    demoCheck(ev.status === 'private', 'W tym czasie obiekt jest wynajęty na wydarzenie prywatne.');
    demoCheck(ev.status === 'past', 'Zapisy na ten wieczór są już zamknięte.');
    demoSeats(seats, ev.left, false);
    const s = demoSession(day);
    s.taken += seats; s.mine += seats; s.meWaiting = false;
    if (passId) demoSpendPass(passId, seats);
    await reloadSauna();
    return 'demo';
  }
  const id = await call<string>('book_sauna_evening', { p_date: day, p_seats: seats, ...(passId ? { p_pass: passId } : {}) });
  patchTerm(null, day, (t) => ({ ...takeSeats(t, seats), mine: t.mine + seats, meWaiting: false }));
  await refreshed(reloadSauna());
  return id;
}

export async function bookEvent(id: string, seats: number, passId: string | null = null): Promise<string> {
  const mode = getMode();
  if (mode === 'preview') throw new ApiError(PREVIEW_NO_BOOKING);
  if (mode === 'demo') {
    const e = demoEvents().find((x) => x.id === id);
    if (!e) throw new ApiError('Nie ma takiego terminu.');
    const f = finishDemoEvent(e);
    demoCheck(f.status === 'cancelled', 'To wydarzenie zostało odwołane.');
    demoCheck(f.status === 'started' || f.status === 'past', 'To wydarzenie już się rozpoczęło.');
    demoSeats(seats, f.left, false);
    e.taken += seats; e.mine += seats; e.meWaiting = false;
    if (passId) demoSpendPass(passId, seats);
    await reloadEvents();
    return 'demo';
  }
  const bookingId = await call<string>('book_session', { p_session: id, p_seats: seats, ...(passId ? { p_pass: passId } : {}) });
  patchTerm(id, null, (t) => ({ ...takeSeats(t, seats), mine: t.mine + seats, meWaiting: false }));
  await refreshed(reloadEvents());
  return bookingId;
}

export async function joinWaitlist(sessionId: string, seats: number) {
  const mode = getMode();
  if (mode === 'preview') throw new ApiError(PREVIEW_NO_BOOKING);
  if (mode === 'demo') {
    const t = demoTarget(sessionId);
    if (t && !t.meWaiting) { t.meWaiting = true; t.waiting += 1; }
  } else {
    await call('join_waitlist', { p_session: sessionId, p_seats: seats });
    patchTerm(sessionId, null, (t) => (t.meWaiting ? {} : { meWaiting: true, waiting: t.waiting + 1 }));
  }
  await refreshAll();
}

export async function leaveWaitlist(sessionId: string) {
  const mode = getMode();
  if (mode === 'preview') throw new ApiError(PREVIEW_NO_BOOKING);
  if (mode === 'demo') {
    const t = demoTarget(sessionId);
    if (t && t.meWaiting) { t.meWaiting = false; t.waiting = Math.max(0, t.waiting - 1); }
  } else {
    await call('leave_waitlist', { p_session: sessionId });
    patchTerm(sessionId, null, (t) => (t.meWaiting ? { meWaiting: false, waiting: Math.max(0, t.waiting - 1) } : {}));
  }
  await refreshAll();
}

// ---------- panel właściciela ----------
export const saunaAdmin = {
  // Zapisuje tylko podane pola. Zwraca, ile dni zostało otwartych mimo zamknięcia dnia tygodnia.
  async saveSettings(p: { price?: number | null; capacity?: number; description?: string; hours?: WeekHours }): Promise<KeptDays> {
    if (getMode() === 'demo') {
      const kept: KeptDays = { keptWithGuests: 0, keptByHand: 0 }, before = demo.hours;
      if (p.price !== undefined) demo.price = p.price;
      if (p.capacity !== undefined) demo.capacity = p.capacity;
      if (p.description !== undefined) demo.description = p.description.trim();
      if (p.hours) demo.hours = { ...p.hours };
      for (const [day, s] of demo.evenings) {
        if (s.hours) continue;
        const dow = String(dateOf(day).getDay()), open = !!demo.hours[dow];
        if (s.override) { if (s.open && !open && before[dow]) kept.keptByHand += 1; continue; }
        if (!open && s.taken > 0) { s.open = true; kept.keptWithGuests += 1; } else { delete s.open; }
      }
      await reloadSauna();
      return kept;
    }
    const r = await call<Partial<KeptDays> | null>('admin_save_sauna_settings', { p });
    if (state.sauna) set({ sauna: { ...state.sauna, ...p } });
    await refreshed(reloadSauna());
    return { keptWithGuests: r?.keptWithGuests ?? 0, keptByHand: r?.keptByHand ?? 0 }; // baza sprzed 0083 nie liczy dni ustawionych ręcznie
  },

  async setEvening(day: string, open: boolean, capacity: number | null = null) {
    if (getMode() === 'demo') {
      const s = demoSession(day);
      demoCheck(!open && s.taken > 0, `Na ten dzień zapisało się ${s.taken} os. — najpierw odwołaj ich rezerwacje.`);
      demoCheck(capacity != null && capacity < s.taken, `Zapisanych jest już ${s.taken} os. — limit nie może być mniejszy.`);
      s.open = open; s.override = true;
      if (capacity != null) s.capacity = capacity;
    } else {
      await call('admin_set_sauna_evening', { p_date: day, p_open: open, p_capacity: capacity });
      const usual = state.sauna && weekHoursOn(state.sauna, day);
      patchEvening((e) => e.date === day, (e) => ({ status: open ? 'open' : 'closed', override: true,
        ...(open && !e.start && usual ? hoursPatch(day, usual) : {}), ...(capacity == null ? {} : { capacity, left: Math.max(0, capacity - e.taken) }) }));
    }
    await refreshed(reloadSauna());
  },

  // Godziny pracy tylko tego dnia (otwierają dzień); null = z powrotem zwykłe godziny tygodnia (0075).
  async setHours(day: string, hours: Hours | null) {
    const bad = hours && hoursError(hours);
    if (bad) throw new ApiError(bad);
    if (getMode() === 'demo') {
      const s = demoSession(day);
      if (hours) {
        demoCheck(+warsawAt(day, endHM(hours[1])) <= Date.now(), 'Te godziny już dziś minęły — wpisz późniejszy koniec.');
        s.hours = [hours[0], endHM(hours[1])]; s.open = true;
      } else if (s.hours) {
        const usual = demo.hours[String(dateOf(day).getDay())];
        demoCheck(!usual && s.taken > 0, `W zwykłym tygodniu ten dzień jest zamknięty, a zapisanych jest już ${s.taken} os. — najpierw odwołaj ich rezerwacje.`);
        delete s.hours;
        if (!usual) { delete s.open; delete s.override; }
      }
    } else {
      await call('admin_set_sauna_hours', { p_date: day, p_from: hours?.[0] ?? null, p_to: hours ? endHM(hours[1]) : null });
      const now = hours ?? (state.sauna && weekHoursOn(state.sauna, day)); // bez własnych godzin wraca zwykły tydzień
      patchEvening((e) => e.date === day, (e) => ({ ownHours: !!hours, ...(now ? { ...hoursPatch(day, now), ...(e.status === 'closed' ? { status: 'open' } : {}) } : { status: 'closed' }) }));
    }
    await refreshed(reloadSauna());
  },

  // Cena za osobę tylko na ten jeden wieczór (null = bez własnej ceny).
  async setPrice(day: string, value: number | null) {
    if (getMode() === 'demo') demoSession(day).price = value;
    else {
      await call('admin_set_evening_price', { p_date: day, p_price: value });
      patchEvening((e) => e.date === day, () => ({ price: value ?? state.sauna?.price ?? null }));
    }
    await refreshed(reloadSauna());
  },

  // Ceny z 7 dni od podanego wieczoru na te same dni tydzień później. Zwraca liczbę ustawionych wieczorów.
  async copyWeek(from: string): Promise<number> {
    let n = 0;
    if (getMode() === 'demo') {
      const start = dateOf(from);
      const iso = (add: number) => isoDate(new Date(start.getFullYear(), start.getMonth(), start.getDate() + add));
      for (let i = 0; i < 7; i++) {
        const value = demo.evenings.get(iso(i))?.price;
        if (value != null) { demoSession(iso(i + 7)).price = value; n += 1; }
      }
    } else {
      n = await call<number>('admin_copy_week_prices', { p_from: from });
    }
    await refreshed(reloadSauna());
    return n;
  },

  async guests(sessionId: string | null, day: string | null): Promise<GuestList> {
    if (getMode() === 'demo') {
      const t = sessionId ? demoTarget(sessionId) : day ? demo.evenings.get(day) : null;
      return { guests: (t?.guests ?? []).map((g) => ({ ...g, settle: demoSettlement(g.bookingId, null) })), waiting: [] };
    }
    const r = await call<{ guests: Raw[]; waiting: Waiting[] }>('admin_session_guests', { p_session: sessionId, p_date: day });
    return {
      guests: (r?.guests ?? []).map((g) => ({
        ...(g as unknown as Guest), pass: !!g.pass, price: g.price == null ? null : Number(g.price), settle: 'due' in g ? parseSettlement(g) : undefined,
      })),
      waiting: r?.waiting ?? [],
    };
  },

  // known: rezerwacje widoczne na liście przed dopisaniem. Gdy odpowiedź zginie w sieci, sprawdzamy, czy doszła nowa, żeby gość nie zajął miejsc dwa razy.
  async addGuest(a: { sessionId: string | null; day: string | null; seats: number; name: string; phone: string; known?: string[] }) {
    if (getMode() === 'demo') {
      const name = a.name.trim();
      demoCheck(!name, 'Wpisz imię i nazwisko gościa.');
      const t = a.sessionId ? demoTarget(a.sessionId) : demoSession(a.day!);
      if (!t) throw new ApiError('Nie ma takiego terminu.');
      const cap = 'capacity' in t && typeof t.capacity === 'number' ? t.capacity : demo.capacity;
      demoSeats(a.seats, cap - t.taken, true);
      t.taken += a.seats;
      t.guests.push({ bookingId: `g-${Date.now().toString(36)}`, name, bookedBy: null, email: null, phone: a.phone.trim() || null,
        note: a.phone.trim() ? `tel. ${a.phone.trim()}` : null, seats: a.seats, source: 'admin', createdAt: new Date().toISOString() });
    } else {
      const { known } = a, name = a.name.trim();
      await sureWrite<unknown>(() => call('admin_add_guest', { p_session: a.sessionId, p_date: a.day, p_seats: a.seats, p_name: a.name, p_phone: a.phone }),
        known ? async () => (await saunaAdmin.guests(a.sessionId, a.day)).guests.some((g) => !known.includes(g.bookingId) && g.source === 'admin' && g.seats === a.seats && g.name === name) || null : null,
        'Nie wiemy, czy gość został dopisany. Sprawdź na liście, zanim dopiszesz go drugi raz.');
      patchTerm(a.sessionId, a.day, (t) => takeSeats(t, a.seats));
    }
    await refreshAll();
  },

  // Część pakietu: co jest drugą częścią (null = to nie pakiet albo druga część już się zaczęła).
  async packageInfo(bookingId: string): Promise<{ promotion: string; other: string; start: string } | null> {
    return getMode() === 'demo' ? null : call('booking_package_info', { p_booking: bookingId });
  },

  // byClient: to klient zrezygnował (0088), bez tego odwołujemy my; keepOther: druga część pakietu zostaje do decyzji klienta (0095)
  async cancelGuest(bookingId: string, byClient = false, keepOther = false) {
    if (getMode() === 'demo') {
      for (const t of [...demo.evenings.values(), ...demoEvents()]) {
        const g = t.guests.find((x) => x.bookingId === bookingId);
        if (g) { t.guests = t.guests.filter((x) => x !== g); t.taken = Math.max(0, t.taken - g.seats); }
      }
    } else {
      await (keepOther ? call('admin_cancel_package_part', { p_booking: bookingId }) : call('cancel_booking', { p_booking: bookingId, ...(byClient ? { p_by_client: true } : {}) }));
    }
    await refreshAll();
  },

  // Kto dostanie wiadomość o zmianie albo odwołaniu, a do kogo zadzwonić (0088). Pytamy PRZED zapisem. null = baza jeszcze tego nie umie.
  async eventContacts(id: string): Promise<EventPeople | null> {
    if (getMode() === 'demo') {
      const e = demoEvents().find((x) => x.id === id);
      if (!e) throw new ApiError('Nie ma takiego wydarzenia.');
      const toCall = e.guests.map((g) => ({ name: g.name, phone: g.phone, seats: g.seats })); // w przykładzie goście z listy są dopisani ręcznie
      return { guests: e.taken, notified: Math.max(0, e.taken - toCall.reduce((n, g) => n + g.seats, 0)), toCall, inPackage: 0 };
    }
    try {
      return parseEventPeople(await call('admin_event_contacts', { p_session: id }));
    } catch (e) {
      if (['PGRST202', '42883'].includes((e as ApiError).code ?? '')) return null;
      throw e;
    }
  },

  async saveEvent(e: EventDraft, allowRental = false): Promise<string> {
    if (getMode() === 'demo') {
      demoCheck(!e.title.trim(), 'Wpisz nazwę wydarzenia.');
      demoCheck(+e.end <= +e.start, 'Koniec musi być później niż początek.');
      const list = demoEvents();
      const old = e.id ? list.find((x) => x.id === e.id) : null;
      demoCheck(!old && +e.start <= Date.now(), 'Wydarzenie musi być w przyszłości.');
      demoCheck(!!old && e.capacity < old.taken, `Zapisanych jest już ${old?.taken} os. — limit nie może być mniejszy.`);
      const rent = demoRented(e.start, e.end), moved = !old || +old.start !== +e.start || +old.end !== +e.end;
      if (rent && moved && !allowRental) {
        const p2 = (x: number) => String(x).padStart(2, '0'), hm = (d: Date) => `${p2(d.getHours())}:${p2(d.getMinutes())}`;
        throw new ApiError(`W tym czasie sauna jest wynajęta (${p2(rent.start.getDate())}.${p2(rent.start.getMonth() + 1)} ${hm(rent.start)}–${hm(rent.end)}).`, 'ZR001');
      }
      const row = { typeId: e.typeId, title: e.title.trim(), description: e.description.trim(), start: e.start, end: e.end, capacity: e.capacity, price: e.price, hideSeats: e.hideSeats ?? old?.hideSeats ?? true };
      let id = e.id ?? '';
      if (old) Object.assign(old, row);
      else {
        id = `e-${Date.now().toString(36)}`;
        list.push({ id, ...row, taken: 0, cancelled: false, mine: 0, waiting: 0, meWaiting: false, guests: [] });
        list.sort((a, b) => +a.start - +b.start);
      }
      await Promise.all([reloadEvents(), reloadOwnerEvents()]);
      return id;
    }
    const id = await call<string>('admin_save_event', { p: {
      id: e.id ?? null, typeId: e.typeId, title: e.title, description: e.description,
      start: e.start.toISOString(), end: e.end.toISOString(), capacity: e.capacity, price: e.price, ...(e.photos ? { photos: e.photos } : {}),
      ...(e.hideSeats === undefined ? {} : { hideSeats: e.hideSeats }), ...(allowRental ? { allowRental: true } : {}),
    } });
    // nowe wydarzenie musi być na liście także bez świeżych danych, inaczej właściciel dodałby je drugi raz
    const old = knownEvent(id), taken = old?.taken ?? 0, left = Math.max(0, e.capacity - taken);
    putEvent({
      id, typeId: e.typeId, type: state.types.find((t) => t.id === e.typeId)?.name ?? old?.type ?? '', title: e.title.trim(), description: e.description.trim(),
      start: e.start, end: e.end, capacity: e.capacity, taken, left, price: e.price, cancelled: old?.cancelled ?? false,
      mine: old?.mine ?? 0, waiting: old?.waiting ?? 0, meWaiting: old?.meWaiting ?? false, photos: e.photos ?? old?.photos ?? [], hideSeats: e.hideSeats ?? old?.hideSeats ?? true,
      withRental: old?.withRental || allowRental, status: old && old.status !== 'open' && old.status !== 'full' ? old.status : left > 0 ? 'open' : 'full',
    });
    await refreshed(reloadEvents(), reloadOwnerEvents());
    return id;
  },

  // Powiela zapisane wydarzenie o `days` dni; baza liczy dni w czasie lokalnym (godzina zostaje ta sama przez zmianę czasu).
  async duplicateEvent(id: string, days = 7, allowRental = false): Promise<string> {
    if (getMode() === 'demo') {
      const e = demoEvents().find((x) => x.id === id);
      if (!e) throw new ApiError('Nie ma takiego wydarzenia.');
      const shift = (d: Date) => { const n = new Date(d); n.setDate(n.getDate() + days); return n; };
      return saunaAdmin.saveEvent({ id: null, typeId: e.typeId, title: e.title, description: e.description, start: shift(e.start), end: shift(e.end), capacity: e.capacity, price: e.price, hideSeats: e.hideSeats }, allowRental);
    }
    const copy = await call<string>('admin_duplicate_event', { p_id: id, p_days: days, ...(allowRental ? { p_allow_rental: true } : {}) });
    const from = knownEvent(id);
    if (from) {
      const later = (d: Date) => { const n = new Date(d); n.setDate(n.getDate() + days); return n; };
      putEvent({ ...from, id: copy, start: later(from.start), end: later(from.end), taken: 0, left: from.capacity, mine: 0, waiting: 0, meWaiting: false,
        cancelled: false, status: 'open', withRental: allowRental });
    }
    await refreshed(reloadEvents(), reloadOwnerEvents());
    return copy;
  },
  async removeEvent(id: string): Promise<RemovedEvent> {
    let r: RemovedEvent;
    if (getMode() === 'demo') {
      const { notified, toCall } = (await saunaAdmin.eventContacts(id))!;
      const list = demoEvents();
      const e = list.find((x) => x.id === id);
      if (!e) throw new ApiError('Nie ma takiego wydarzenia.');
      if (e.taken === 0) { list.splice(list.indexOf(e), 1); r = { deleted: true, cancelledBookings: 0 }; }
      else { e.cancelled = true; r = { deleted: false, cancelledBookings: e.guests.length || 1, notified, toCall }; }
    } else {
      r = parseRemoved(await call('admin_remove_event', { p_id: id }));
      const e = knownEvent(id);
      if (r.deleted) { dropOwnerEvents((x) => x.id === id); set({ events: state.events.filter((x) => x.id !== id) }); }
      else if (e) putEvent({ ...e, cancelled: true, status: 'cancelled' });
    }
    await refreshed(reloadEvents(), reloadOwnerEvents());
    return r;
  },
};

// ---------- tryb przykładowy (bez połączenia z bazą) ----------
type DemoTarget = { taken: number; mine: number; waiting: number; meWaiting: boolean; guests: Guest[] };
type DemoEvening = DemoTarget & { open?: boolean; hours?: Hours; capacity?: number; override?: boolean; price?: number | null };
type DemoEvent = Omit<SaunaEvent, 'left' | 'status' | 'type' | 'photos'> & { guests: Guest[]; hidden?: boolean };
const demo = {
  price: null as number | null,
  capacity: saunaDemo.capacity,
  description: saunaDemo.description,
  hours: Object.fromEntries(['0', '1', '2', '3', '4', '5', '6'].map((k) => [k, saunaDemo.hours])) as WeekHours,
  evenings: new Map<string, DemoEvening>(),
  seeded: false,
  events: null as DemoEvent[] | null,
};
const dateOf = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
function demoCheck(bad: boolean, message: string) { if (bad) throw new ApiError(message); }
function demoSeats(seats: number, left: number, byOwner: boolean) {
  const max = DEMO_RULES.eventMaxSeats;
  demoCheck(!Number.isInteger(seats) || seats < 1 || (!byOwner && seats > max), `Jedna rezerwacja to od 1 do ${max} osób. Większa grupa? Napisz do nas.`);
  demoCheck(left <= 0, 'Brak wolnych miejsc.');
  demoCheck(seats > left, `Wolnych miejsc: ${left}.`);
}
function seed() {
  if (demo.seeded) return;
  demo.seeded = true;
  const t = new Date();
  for (const [off, n] of Object.entries(saunaDemo.takenByOffset)) {
    const day = isoDate(new Date(t.getFullYear(), t.getMonth(), t.getDate() + Number(off)));
    demo.evenings.set(day, { taken: n, mine: 0, waiting: n >= saunaDemo.capacity ? 3 : 0, meWaiting: false, guests: [] });
  }
}
function demoSession(day: string): DemoEvening {
  seed();
  let s = demo.evenings.get(day);
  if (!s) { s = { taken: 0, mine: 0, waiting: 0, meWaiting: false, guests: [] }; demo.evenings.set(day, s); }
  return s;
}
function demoTarget(sessionId: string): DemoTarget | null {
  if (sessionId.startsWith('demo-')) return demoSession(sessionId.slice(5));
  return demoEvents().find((e) => e.id === sessionId) ?? null;
}
function demoEvening(day: string, now = new Date()): Evening {
  seed();
  const s = demo.evenings.get(day);
  const rule = demo.hours[String(dateOf(day).getDay())];
  const open = s?.open ?? !!rule;
  const [a, b] = s?.hours ?? rule ?? ['17:00', '23:00'];
  const known = !!s?.hours || !!rule || !!s?.override;
  const start = known ? warsawAt(day, a) : null;
  const end = known ? warsawAt(day, b) : null;
  const capacity = s?.capacity ?? demo.capacity;
  const taken = s?.taken ?? 0;
  const status: EveningStatus = !open ? 'closed'
    : end && +now >= +end - 2 * 3_600_000 ? 'past'
    : taken >= capacity ? 'full' : 'open';
  return {
    date: day, sessionId: s ? `demo-${day}` : null, start, end, capacity, taken, left: Math.max(capacity - taken, 0),
    price: s?.price ?? demo.price, status, override: !!s?.override, ownHours: !!s?.hours, mine: s?.mine ?? 0, waiting: s?.waiting ?? 0, meWaiting: !!s?.meWaiting,
  };
}
function demoSauna(): Sauna {
  const t = new Date();
  return {
    serviceId: 'demo-sauna', name: saunaDemo.name, short: saunaDemo.short, description: demo.description, price: demo.price,
    capacity: demo.capacity, hours: { ...demo.hours }, closesBeforeEndMin: 120,
    evenings: Array.from({ length: loadDays }, (_, i) => demoEvening(isoDate(new Date(t.getFullYear(), t.getMonth(), t.getDate() + i)))),
  };
}
function demoEvents(): DemoEvent[] {
  if (!demo.events) {
    const t = new Date();
    demo.events = eventsDemo.map((e) => {
      const [h, m] = e.start.split(':').map(Number);
      const start = new Date(t.getFullYear(), t.getMonth(), t.getDate() + e.inDays, h, m);
      return { id: e.id, typeId: e.typeId, title: e.title, description: e.description, start, end: new Date(+start + e.minutes * 60_000),
        capacity: e.capacity, taken: e.taken, price: null, cancelled: false, mine: 0, waiting: e.taken >= e.capacity ? 2 : 0, meWaiting: false, guests: [], hideSeats: true };
    });
  }
  return demo.events;
}
function finishDemoEvent(e: DemoEvent, now = new Date()): SaunaEvent {
  const status: EventStatus = e.cancelled ? 'cancelled' : now >= e.end ? 'past' : now >= e.start ? 'started' : e.taken >= e.capacity ? 'full' : 'open';
  const { guests: _g, hidden: _h, ...rest } = e;
  return { ...rest, type: eventTypesDemo.find((x) => x.id === e.typeId)?.name ?? '', left: Math.max(e.capacity - e.taken, 0), status, photos: [], withRental: !!demoRented(e.start, e.end) };
}
