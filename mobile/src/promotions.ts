// Promocje budowane przez właściciela (0044): masaż i/lub wieczór w saunie w jednej cenie, daty, limit, dukaty.
// Klient: karta na Start + rezerwacja pakietu (book_promotion). Właściciel: Panel → Promocje.
import { useSyncExternalStore } from 'react';
import { ApiError, call, getMode, refreshed } from './backend';
import { formatPrice } from './catalog';
import { moneyFromText } from './number-text';
import { cleanUnusedPhotos, cleanUnusedTherapistPhotos } from './photos';
import type { Raw, SaunaEvent } from './sauna';
import { isoDate } from './slots';

export type EveningMode = 'none' | 'any' | 'dates';
// 0057: bilet na wydarzenie w pakiecie, pora masażu względem wydarzenia/wieczoru, kilka cen w jednej promocji
export type EventMode = 'none' | 'any' | 'types' | 'events';
export type MassageTiming = 'any' | 'same_day' | 'before';
export type PriceOption = { label: string; people: number; price: number };
/** Najniższa cena z 30 dni przed obniżką (0095): '' = jedna cena, inaczej nazwa wariantu. Wpisuje ją ten, kto ustawia promocję. */
export type LowestPrices = Record<string, number>;
export type PromoState = 'live' | 'scheduled' | 'expired' | 'soldout' | 'unavailable' | 'hidden';
export type Promotion = {
  id: string; title: string; body: string; image: string | null; photos: string[];
  therapistId: string | null; therapistName: string | null; // promocja masażysty (0061); null = Zapiecek
  serviceId: string | null; variantId: string | null; serviceName: string | null; minutes: number | null;
  massageDates: string[]; // dni masażu wyznaczone przez właściciela (0051); puste = każdy dzień w okresie promocji
  eveningMode: EveningMode; eveningDates: string[]; eveningSeats: number;
  eventMode: EventMode; eventTypes: string[]; eventIds: string[]; massageTiming: MassageTiming;
  options: PriceOption[]; // puste = jedna cena (price, eveningSeats); inaczej price = najtańszy wariant
  lowest: LowestPrices;
  price: number; validFrom: string | null; validTo: string | null; maxUses: number | null; used: number; left: number | null;
  dukaty: boolean; visible: boolean; sort: number; state: PromoState;
};
export type PromoDraft = {
  id?: string; title: string; body: string; serviceId: string | null; variantId: string | null; massageDates: string[];
  eveningMode: EveningMode; eveningDates: string[]; eveningSeats: number; price: number;
  eventMode: EventMode; eventTypes: string[]; eventIds: string[]; massageTiming: MassageTiming; options: PriceOption[];
  validFrom: string | null; validTo: string | null; maxUses: number | null; dukaty: boolean; visible: boolean; photos: string[];
  lowest: LowestPrices;
};

export const STATE_LABEL: Record<PromoState, string> = {
  live: 'aktywna', scheduled: 'zaplanowana', expired: 'zakończona', soldout: 'wyprzedana', unavailable: 'masaż niedostępny — popraw promocję', hidden: 'ukryta',
};
export const MODE_LABEL: Record<EveningMode, string> = { none: 'Bez wieczoru w saunie', any: 'Każdy wieczór w okresie promocji', dates: 'Wybrane wieczory' };
export const EVENT_MODE_LABEL: Record<Exclude<EventMode, 'none'>, string> = { any: 'Każde wydarzenie w okresie promocji', types: 'Wybrane rodzaje', events: 'Wybrane wydarzenia' };
export const TIMING_LABEL: Record<MassageTiming, string> = { any: 'Dowolny dzień', same_day: 'Tego samego dnia', before: 'Tego samego dnia, przed sauną' };

const s = (v: unknown) => (v == null ? null : String(v));
export const parsePromotion = (r: Raw): Promotion => ({
  id: String(r.id), title: String(r.title ?? ''), body: String(r.body ?? ''), image: s(r.image), photos: ((r.photos as unknown[]) ?? []).map(String),
  therapistId: s(r.providerId), therapistName: s(r.providerName),
  serviceId: s(r.serviceId), variantId: s(r.variantId), serviceName: s(r.serviceName), minutes: r.minutes == null ? null : Number(r.minutes),
  massageDates: ((r.massageDates as unknown[]) ?? []).map(String),
  eveningMode: (r.eveningMode === 'any' || r.eveningMode === 'dates' ? r.eveningMode : 'none') as EveningMode,
  eveningDates: ((r.eveningDates as unknown[]) ?? []).map(String), eveningSeats: Number(r.eveningSeats ?? 1),
  eventMode: (['any', 'types', 'events'].includes(String(r.eventMode)) ? r.eventMode : 'none') as EventMode,
  eventTypes: ((r.eventTypes as unknown[]) ?? []).map(String), eventIds: ((r.eventIds as unknown[]) ?? []).map(String),
  massageTiming: (r.massageTiming === 'same_day' || r.massageTiming === 'before' ? r.massageTiming : 'any') as MassageTiming,
  options: ((r.options as Raw[]) ?? []).map((o) => ({ label: String(o.label ?? ''), people: Number(o.people ?? 1), price: Number(o.price ?? 0) })),
  price: Number(r.price ?? 0), validFrom: s(r.validFrom), validTo: s(r.validTo), maxUses: r.maxUses == null ? null : Number(r.maxUses),
  used: Number(r.used ?? 0), left: r.left == null ? null : Number(r.left),
  lowest: Object.fromEntries(Object.entries((r.lowest as Raw | null) ?? {}).map(([k, v]) => [k, Number(v)] as const).filter(([, v]) => v > 0)),
  dukaty: r.dukaty !== false, visible: r.visible !== false, sort: Number(r.sort ?? 0), state: (String(r.state ?? 'live')) as PromoState,
});

// ---------- najniższa cena z 30 dni przed obniżką (0095) ----------
const LOWEST = 'Najniższa cena z 30 dni przed obniżką';
export const lowestFor = (p: Pick<Promotion, 'lowest'>, option: string | null): number | null => p.lowest[option ?? ''] ?? null;
/** Zdanie obok ceny: „Najniższa cena z 30 dni przed obniżką: 170 zł”, przy kilku cenach osobno dla każdej. */
export function lowestText(p: Pick<Promotion, 'lowest' | 'options'>): string | null {
  if (!p.options.length) { const x = lowestFor(p, null); return x === null ? null : `${LOWEST}: ${formatPrice(x)}`; }
  const each = p.options.flatMap((o) => { const x = lowestFor(p, o.label); return x === null ? [] : [`${o.label} ${formatPrice(x)}`]; });
  return each.length ? `${LOWEST}: ${each.join(', ')}` : null;
}
/** Sam masaż w niższej cenie to zwykła obniżka, więc klient musi widzieć najniższą cenę. Pakiet z sauną ma swoją cenę i nie zawsze jest obniżką. */
export const lowestMissing = (p: Pick<Promotion, 'lowest' | 'options' | 'serviceId' | 'eveningMode' | 'eventMode'>): boolean =>
  !!p.serviceId && p.eveningMode === 'none' && p.eventMode === 'none'
  && (p.options.length ? p.options.some((o) => lowestFor(p, o.label) === null) : lowestFor(p, null) === null);
/** Pola z formularza → zapis; null = któraś kwota jest zła. Puste pole = brak najniższej ceny. */
export function readLowest(rows: { label: string; text: string }[]): LowestPrices | null {
  const out: LowestPrices = {};
  for (const r of rows) {
    if (!r.text.trim()) continue;
    const x = moneyFromText(r.text);
    if (x === null || !(x > 0 && x <= 10000)) return null;
    out[r.label.trim()] = x;
  }
  return out;
}
const sameLowest = (a: LowestPrices, b: LowestPrices) => {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => a[k] === b[k]);
};
/** Promocja jest zapisana, tylko bez najniższej ceny. `promoId` pozwala poprawić tę samą promocję zamiast zakładać drugą. */
export class LowestNotSaved extends ApiError {
  promoId: string;
  constructor(promoId: string, why: string) { super(`Promocja jest zapisana, ale bez najniższej ceny z 30 dni. ${why}`); this.promoId = promoId; }
}
async function saveLowest(id: string, d: PromoDraft, before: LowestPrices | undefined) {
  if (sameLowest(d.lowest, before ?? {})) return;
  try { await call('set_promotion_lowest', { p_id: id, p_prices: d.lowest }); } catch (e) { throw new LowestNotSaved(id, (e as Error).message); }
}

// Prawdziwa data RRRR-MM-DD (2026-02-31 → false)
export function validDate(iso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const [y, m, d] = iso.split('-').map(Number);
  const x = new Date(y, m - 1, d);
  return x.getFullYear() === y && x.getMonth() === m - 1 && x.getDate() === d;
}
// Czy masaż z promocji wolno zarezerwować w tym dniu (tak samo w bazie: book_promotion)
export const massageDayAllowed = (p: Pick<Promotion, 'massageDates' | 'validFrom' | 'validTo'>, iso: string) =>
  p.massageDates.length ? p.massageDates.includes(iso) : (!p.validFrom || iso >= p.validFrom) && (!p.validTo || iso <= p.validTo);

// Wydarzenia, na które klient może kupić tę promocję (tak samo w bazie: book_promotion)
export const promoEvents = (p: Pick<Promotion, 'eventMode' | 'eventTypes' | 'eventIds' | 'validFrom' | 'validTo'>, events: SaunaEvent[], seats: number) =>
  p.eventMode === 'none' ? [] : events.filter((e) => e.status === 'open' && e.left >= seats && (p.eventMode === 'events' ? p.eventIds.includes(e.id)
    : (p.eventMode === 'any' || p.eventTypes.includes(e.typeId)) && (!p.validFrom || isoDate(e.start) >= p.validFrom) && (!p.validTo || isoDate(e.start) <= p.validTo)));
// Czy masaż o tej godzinie pasuje do wydarzenia albo wieczoru zaczynającego się o „anchor”
export const massageFits = (timing: MassageTiming, start: Date, minutes: number, anchor: Date) =>
  timing === 'any' || (isoDate(start) === isoDate(anchor) && (timing === 'same_day' || +start + minutes * 60_000 <= +anchor));

// Ile dni wieczorów wczytać, żeby zobaczyć wszystkie z promocji (baza oddaje najwyżej 62 dni naraz).
export function eveningDaysNeeded(p: Pick<Promotion, 'eveningMode' | 'eveningDates' | 'validTo'>, today: string): number {
  if (p.eveningMode === 'none') return 0;
  const last = p.eveningMode === 'dates' ? [...p.eveningDates].sort().pop() ?? null : p.validTo;
  if (!last) return 30;
  const day = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d) / 86_400_000; };
  return Math.min(62, Math.max(1, day(last) - day(today) + 1));
}

// 'RRRR-MM-DD' → '12.12'
export const shortDate = (iso: string | null) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}` : '');
// „do 31.12”, „od 20.12 do 31.12”, „od 20.12”, ''
export function periodText(p: { validFrom: string | null; validTo: string | null }): string {
  if (p.validFrom && p.validTo) return `od ${shortDate(p.validFrom)} do ${shortDate(p.validTo)}`;
  if (p.validTo) return `do ${shortDate(p.validTo)}`;
  if (p.validFrom) return `od ${shortDate(p.validFrom)}`;
  return '';
}

// ---------- stan klienta ----------
type State = { list: Promotion[]; loaded: boolean };
let state: State = { list: [], loaded: false };
const listeners = new Set<() => void>();
const set = (next: State) => { state = next; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const usePromotions = () => useSyncExternalStore(subscribe, () => state, () => state);

async function fetchPromotions() {
  if (getMode() === 'demo') { set({ list: [], loaded: true }); return; }
  const r = await call<Raw[]>('app_promotions');
  set({ list: (r ?? []).map(parsePromotion), loaded: true });
}
/** Zwykłe wczytanie (start aplikacji, wejście na Start): promocje są dodatkiem, więc przy błędzie zostaje poprzednia lista.
 *  `loaded` zostaje wtedy bez zmian: ekran promocji nie może mówić „nie jest już dostępna”, gdy baza nie odpowiedziała. */
export async function reloadPromotions() {
  try { await fetchPromotions(); } catch { /* stara lista */ }
}
// Po zapisie (backend.ts → refreshed). Na liście klienta są tylko promocje aktywne, więc ukryta albo usunięta znika z niej na pewno.
// Czy zapisana na nowo jest aktywna (daty, limit, masaż w ofercie), rozstrzyga baza: wtedy zostaje tylko znak, że dane są nieświeże.
const drop = (id: string) => set({ ...state, list: state.list.filter((p) => p.id !== id) });

export async function bookPromotion(b: { promoId: string; roomId?: string | null; therapistId?: string | null; start?: Date | null; eveningDate?: string | null; forName?: string;
  eventId?: string | null; option?: number | null; price?: number }) {
  const mode = getMode();
  if (mode === 'preview') throw new ApiError('W podglądzie rezerwacje są wyłączone — klient rezerwuje w aplikacji po zalogowaniu.');
  if (mode === 'demo') throw new ApiError('W trybie przykładowym nie da się zarezerwować promocji.');
  const r = await call<{ bookingId: string; eveningBookingId: string | null; price: number }>('book_promotion', {
    p_promo: b.promoId, p_resource: b.roomId ?? null, p_provider: b.therapistId ?? null, p_start: b.start ? b.start.toISOString() : null,
    p_evening: b.eveningDate ?? null, p_for_name: b.forName ?? null, p_event: b.eventId ?? null, p_option: b.option ?? null, p_price: b.price ?? null,
  });
  // jedno miejsce z limitu mniej; ostatnie zajęte = promocja znika
  set({ ...state, list: state.list.map((p) => (p.id === b.promoId ? { ...p, used: p.used + 1, left: p.left == null ? null : p.left - 1 } : p))
    .filter((p) => p.left == null || p.left > 0) });
  await refreshed(fetchPromotions());
  return r;
}

// ---------- właściciel ----------
const noDemo = () => { if (getMode() === 'demo') throw new ApiError('W trybie przykładowym nie da się zmieniać promocji.'); };
export const promoAdmin = {
  async list(): Promise<Promotion[]> {
    if (getMode() === 'demo') return [];
    return ((await call<Raw[]>('admin_promotions')) ?? []).map(parsePromotion);
  },
  /** `before` = najniższe ceny sprzed zmiany: bez zmiany nie ma drugiego zapisu. */
  async save(d: PromoDraft, before?: LowestPrices): Promise<string> {
    noDemo();
    const id = await call<string>('admin_save_promotion', { p: {
      id: d.id ?? null, title: d.title, body: d.body, serviceId: d.serviceId, variantId: d.variantId, massageDates: d.massageDates, eveningMode: d.eveningMode,
      eveningDates: d.eveningDates, eveningSeats: d.eveningSeats, price: d.price, validFrom: d.validFrom, validTo: d.validTo,
      eventMode: d.eventMode, eventTypes: d.eventTypes, eventIds: d.eventIds, massageTiming: d.massageTiming, options: d.options,
      maxUses: d.maxUses, dukaty: d.dukaty, visible: d.visible, photos: d.photos, // zdjęcia w tym samym zapisie (0049)
    } });
    cleanUnusedPhotos();
    if (!d.visible) drop(id);
    try { await saveLowest(id, d, before); } finally { await refreshed(fetchPromotions()); }
    return id;
  },
  async setVisible(id: string, visible: boolean) {
    noDemo();
    await call('admin_set_promotion_visible', { p_id: id, p_visible: visible });
    if (!visible) drop(id);
    await refreshed(fetchPromotions());
  },
  async duplicate(id: string): Promise<string> { noDemo(); return call<string>('admin_duplicate_promotion', { p_id: id }); },
  async remove(id: string): Promise<'deleted' | 'archived'> {
    noDemo();
    const r = await call<'deleted' | 'archived'>('admin_delete_promotion', { p_id: id });
    drop(id);
    await refreshed(fetchPromotions());
    cleanUnusedPhotos();
    return r;
  },
};

// ---------- masażysta: promocje na własne masaże (0061) ----------
export const myPromotions = {
  async list(): Promise<Promotion[]> { return getMode() === 'demo' ? [] : ((await call<Raw[]>('therapist_promotions')) ?? []).map(parsePromotion); },
  async save(d: PromoDraft, before?: LowestPrices): Promise<string> {
    noDemo();
    const id = await call<string>('therapist_save_promotion', { p: { promotion: { id: d.id ?? null, title: d.title, body: d.body, serviceId: d.serviceId, variantId: d.variantId, price: d.price, options: d.options,
      massageDates: d.massageDates, validFrom: d.validFrom, validTo: d.validTo, maxUses: d.maxUses, dukaty: d.dukaty, visible: d.visible, photos: d.photos } } });
    cleanUnusedTherapistPhotos();
    if (!d.visible) drop(id);
    try { await saveLowest(id, d, before); } finally { await refreshed(fetchPromotions()); }
    return id;
  },
  async action(id: string, action: 'show' | 'hide' | 'duplicate' | 'delete'): Promise<string> {
    noDemo();
    const r = await call<string>('therapist_promotion_action', { p: { promotionId: id, action } });
    if (action === 'delete') cleanUnusedTherapistPhotos();
    if (action === 'hide' || action === 'delete') drop(id);
    await refreshed(fetchPromotions());
    return r;
  },
};

export const draftOf = (p: Promotion | null): PromoDraft => p ? {
  id: p.id, title: p.title, body: p.body, serviceId: p.serviceId, variantId: p.variantId, massageDates: p.massageDates, eveningMode: p.eveningMode, eveningDates: p.eveningDates,
  eveningSeats: p.eveningSeats, price: p.price, validFrom: p.validFrom, validTo: p.validTo, maxUses: p.maxUses, dukaty: p.dukaty, visible: p.visible, photos: p.photos,
  eventMode: p.eventMode, eventTypes: p.eventTypes, eventIds: p.eventIds, massageTiming: p.massageTiming, options: p.options, lowest: p.lowest,
} : {
  title: '', body: '', serviceId: null, variantId: null, massageDates: [], eveningMode: 'any', eveningDates: [], eveningSeats: 2, price: 0,
  validFrom: null, validTo: null, maxUses: null, dukaty: true, visible: true, photos: [],
  eventMode: 'none', eventTypes: [], eventIds: [], massageTiming: 'any', options: [], lowest: {},
};
