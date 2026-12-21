// Sauna na wyłączność (0028): cennik pakietów, kalkulator ceny (ten sam co w bazie — rental_quote), prośba o termin,
// „Moje prośby”, cennik właściciela. Tryb przykładowy — wszystko w pamięci telefonu.
import { useSyncExternalStore } from 'react';
import { ApiError, call, getMode } from './backend';
import { demoAddInquiry } from './owner';
import { plural } from './plural';
import { getSaunaState, reloadEvents, type Raw } from './sauna';

export type WhiskMode = 'none' | 'free' | 'paid';
export type RentalPackage = {
  key: string; name: string; description: string; visible: boolean; price: number; hours: number;
  includedPeople: number | null; extraPerson: number; freeEvery: number | null; maxPeople: number | null;
  whisks: WhiskMode; whiskSetPrice: number; whiskSetCount: number; whiskExtra: number; fullPeople: number | null; fullHours: number | null;
};
export type RentalSettings = {
  enabled: boolean; intro: string; openFrom: string; openTo: string; minHoursAhead: number; maxDaysAhead: number; packages: RentalPackage[];
};
export type QuoteItem = {
  key: string; name: string; base: number; hours: number; extraPeople: number; freePeople: number; extraPrice: number;
  whiskPrice: number; whisksFree: boolean; full: boolean; price: number;
};
export type Quote = { items: QuoteItem[]; total: number; hours: number; people: number; whisks: number };
export type RentalStatus = 'new' | 'offer_sent' | 'accepted' | 'rejected' | 'cancelled';
export type MyRental = {
  id: string; status: RentalStatus; items: { name: string; price: number; hours: number }[]; quote: number | null; price: number | null;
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
export const PREVIEW_NO_RENTAL = 'W podglądzie wysyłanie próśb jest wyłączone — klient wysyła je w aplikacji. Prośby widzisz w Panelu → Zapytania o wynajem.';

// Domyślny cennik = kartka właściciela (08.12.2026) — taki sam jak rental_defaults() w bazie.
export const DEFAULT_RENTAL: RentalSettings = {
  enabled: true,
  intro: 'Sauna tylko dla Twojej grupy — urodziny, wieczór panieński, spotkanie z przyjaciółmi. Wybierz, co chcesz wynająć, policz cenę i wyślij prośbę o termin. Potwierdzimy go telefonicznie albo w aplikacji.',
  openFrom: '10:00', openTo: '23:00', minHoursAhead: 24, maxDaysAhead: 180,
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

// Godziny początku: co godzinę od openFrom, tak żeby wynajem skończył się do openTo.
export function startTimes(s: RentalSettings, hours: number): string[] {
  const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + (m || 0); };
  const out: string[] = [];
  for (let m = toMin(s.openFrom); m + hours * 60 <= toMin(s.openTo); m += 60) out.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
  return out;
}
// Początek w danym dniu (czas telefonu — w Polsce = czas obiektu).
export const startOf = (date: string, time: string) => { const [y, mo, d] = date.split('-').map(Number); const [h, m] = time.split(':').map(Number); return new Date(y, mo - 1, d, h, m); };
export const overlaps = (busy: { start: Date; end: Date }[], start: Date, end: Date) => busy.some((b) => +b.start < +end && +start < +b.end);

// ---------- stan ----------
type State = { settings: RentalSettings | null; busy: { start: Date; end: Date }[]; mine: MyRental[]; mineLoaded: boolean };
let state: State = { settings: null, busy: [], mine: [], mineLoaded: false };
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
});
export const parseSettings = (r: Raw | null | undefined): RentalSettings => ({
  enabled: r?.enabled !== false, intro: String(r?.intro ?? ''), openFrom: String(r?.openFrom ?? '10:00'), openTo: String(r?.openTo ?? '23:00'),
  minHoursAhead: n(r?.minHoursAhead, 24), maxDaysAhead: n(r?.maxDaysAhead, 180), packages: ((r?.packages as Raw[]) ?? []).map(parsePackage),
});
const d = (v: unknown) => (v ? new Date(String(v)) : null);
const parseMine = (r: Raw): MyRental => ({
  id: String(r.id), status: (r.status as RentalStatus) ?? 'new',
  items: ((r.packages as Raw[]) ?? []).map((i) => ({ name: String(i.name ?? ''), price: Number(i.price ?? 0), hours: Number(i.hours ?? 0) })),
  quote: nn(r.quote), price: nn(r.price), start: d(r.start), end: d(r.end), people: nn(r.people), whisks: nn(r.whisks), createdAt: String(r.createdAt ?? ''),
  cancelledByOwner: r.cancelledByOwner === true,
});

let demoSettings: RentalSettings = clone(DEFAULT_RENTAL);
let demoMine: MyRental[] = [];

export async function loadRental() {
  if (isDemo()) {
    await reloadEvents(); // wydarzenia zajmują saunę — w bazie robi to app_rental (0055)
    set({ settings: { ...demoSettings, packages: demoSettings.packages.filter((p) => p.visible) }, busy: getSaunaState().events.map((e) => ({ start: e.start, end: e.end })) });
    return;
  }
  const r = await call<Raw>('app_rental');
  set({ settings: parseSettings(r), busy: ((r?.busy as Raw[]) ?? []).map((b) => ({ start: new Date(String(b.start)), end: new Date(String(b.end)) })) });
}

export async function loadMyRentals(loggedIn: boolean) {
  if (isDemo()) { set({ mine: [...demoMine], mineLoaded: true }); return; }
  if (getMode() !== 'live' || !loggedIn) { set({ mine: [], mineLoaded: true }); return; }
  set({ mine: ((await call<Raw[]>('app_my_rentals')) ?? []).map(parseMine), mineLoaded: true });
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
    if (overlaps(state.busy, start, end)) throw new ApiError('W tym terminie jest wydarzenie — wybierz inny dzień albo godzinę.');
    const id = `r-${Date.now().toString(36)}`;
    demoMine.unshift({ id, status: 'new', items: q.items.map((i) => ({ name: i.name, price: i.price, hours: i.hours })), quote: q.total, price: null,
      start, end, people: f.people, whisks: q.whisks || null, createdAt: new Date().toISOString() });
    demoAddInquiry({ id, status: 'new', kind: 'sauna', name: f.name.trim(), company: null, phone: f.phone.trim(), email: f.email.trim() || null,
      people: f.people, when: `${f.date.split('-').reverse().join('.')}, ${f.time}`, message: f.message.trim() || null, ownerNote: null, price: null,
      start, end, bookingId: null, createdAt: new Date().toISOString(), packages: q.items.map((i) => ({ key: i.key, name: i.name, price: i.price, hours: i.hours })),
      quote: q.total, whisks: q.whisks || null, hasAccount: true });
    await loadMyRentals(true);
    return { total: q.total };
  }
  const r = await call<Raw>('submit_private_sauna', { p: { ...f, email: f.email.trim() || null, message: f.message.trim() || null } });
  await Promise.all([loadMyRentals(true).catch(() => {}), loadRental().catch(() => {})]);
  return { total: Number(r?.total ?? 0) };
}

export async function cancelMyRental(id: string) {
  if (isDemo()) {
    const r = demoMine.find((x) => x.id === id);
    if (!r || (r.status !== 'new' && r.status !== 'offer_sent')) throw new ApiError('Tej prośby nie można już wycofać.');
    r.status = 'cancelled';
  } else {
    await call('cancel_my_rental_request', { p_id: id });
  }
  await loadMyRentals(true);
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
    }
    if (s.openTo <= s.openFrom) throw new ApiError('Koniec godzin wynajmu musi być później niż początek.');
    demoSettings = clone({ ...s, packages: s.packages.map((p, i) => ({ ...p, key: p.key || `p${i + 1}` })) });
  } else {
    await call('admin_save_rental_settings', { p: s });
  }
  await loadRental().catch(() => {});
  return loadRentalAdmin();
}
