// Promocje budowane przez właściciela (0044): masaż i/lub wieczór w saunie w jednej cenie, daty, limit, dukaty.
// Klient: karta na Start + rezerwacja pakietu (book_promotion). Właściciel: Panel → Promocje.
import { useSyncExternalStore } from 'react';
import { ApiError, call, getMode } from './backend';
import { cleanUnusedPhotos } from './photos';
import type { Raw } from './sauna';

export type EveningMode = 'none' | 'any' | 'dates';
export type PromoState = 'live' | 'scheduled' | 'expired' | 'soldout' | 'unavailable' | 'hidden';
export type Promotion = {
  id: string; title: string; body: string; image: string | null; photos: string[];
  serviceId: string | null; variantId: string | null; serviceName: string | null; minutes: number | null;
  massageDates: string[]; // dni masażu wyznaczone przez właściciela (0051); puste = każdy dzień w okresie promocji
  eveningMode: EveningMode; eveningDates: string[]; eveningSeats: number;
  price: number; validFrom: string | null; validTo: string | null; maxUses: number | null; used: number; left: number | null;
  dukaty: boolean; visible: boolean; sort: number; state: PromoState;
};
export type PromoDraft = {
  id?: string; title: string; body: string; serviceId: string | null; variantId: string | null; massageDates: string[];
  eveningMode: EveningMode; eveningDates: string[]; eveningSeats: number; price: number;
  validFrom: string | null; validTo: string | null; maxUses: number | null; dukaty: boolean; visible: boolean; photos: string[];
};

export const STATE_LABEL: Record<PromoState, string> = {
  live: 'aktywna', scheduled: 'zaplanowana', expired: 'zakończona', soldout: 'wyprzedana', unavailable: 'masaż niedostępny — popraw promocję', hidden: 'ukryta',
};
export const MODE_LABEL: Record<EveningMode, string> = { none: 'Bez wieczoru w saunie', any: 'Każdy wieczór w okresie promocji', dates: 'Wybrane wieczory' };

const s = (v: unknown) => (v == null ? null : String(v));
export const parsePromotion = (r: Raw): Promotion => ({
  id: String(r.id), title: String(r.title ?? ''), body: String(r.body ?? ''), image: s(r.image), photos: ((r.photos as unknown[]) ?? []).map(String),
  serviceId: s(r.serviceId), variantId: s(r.variantId), serviceName: s(r.serviceName), minutes: r.minutes == null ? null : Number(r.minutes),
  massageDates: ((r.massageDates as unknown[]) ?? []).map(String),
  eveningMode: (r.eveningMode === 'any' || r.eveningMode === 'dates' ? r.eveningMode : 'none') as EveningMode,
  eveningDates: ((r.eveningDates as unknown[]) ?? []).map(String), eveningSeats: Number(r.eveningSeats ?? 1),
  price: Number(r.price ?? 0), validFrom: s(r.validFrom), validTo: s(r.validTo), maxUses: r.maxUses == null ? null : Number(r.maxUses),
  used: Number(r.used ?? 0), left: r.left == null ? null : Number(r.left),
  dukaty: r.dukaty !== false, visible: r.visible !== false, sort: Number(r.sort ?? 0), state: (String(r.state ?? 'live')) as PromoState,
});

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

export async function reloadPromotions() {
  if (getMode() === 'demo') { set({ list: [], loaded: true }); return; }
  try {
    const r = await call<Raw[]>('app_promotions');
    set({ list: (r ?? []).map(parsePromotion), loaded: true });
  } catch {
    set({ ...state, loaded: true });
  }
}

export async function bookPromotion(b: { promoId: string; roomId?: string | null; therapistId?: string | null; start?: Date | null; eveningDate?: string | null; forName?: string }) {
  const mode = getMode();
  if (mode === 'preview') throw new ApiError('W podglądzie rezerwacje są wyłączone — klient rezerwuje w aplikacji po zalogowaniu.');
  if (mode === 'demo') throw new ApiError('W trybie przykładowym nie da się zarezerwować promocji.');
  const r = await call<{ bookingId: string; eveningBookingId: string | null; price: number }>('book_promotion', {
    p_promo: b.promoId, p_resource: b.roomId ?? null, p_provider: b.therapistId ?? null, p_start: b.start ? b.start.toISOString() : null,
    p_evening: b.eveningDate ?? null, p_for_name: b.forName ?? null,
  });
  await reloadPromotions();
  return r;
}

// ---------- właściciel ----------
const noDemo = () => { if (getMode() === 'demo') throw new ApiError('W trybie przykładowym nie da się zmieniać promocji.'); };
export const promoAdmin = {
  async list(): Promise<Promotion[]> {
    if (getMode() === 'demo') return [];
    return ((await call<Raw[]>('admin_promotions')) ?? []).map(parsePromotion);
  },
  async save(d: PromoDraft): Promise<string> {
    noDemo();
    const id = await call<string>('admin_save_promotion', { p: {
      id: d.id ?? null, title: d.title, body: d.body, serviceId: d.serviceId, variantId: d.variantId, massageDates: d.massageDates, eveningMode: d.eveningMode,
      eveningDates: d.eveningDates, eveningSeats: d.eveningSeats, price: d.price, validFrom: d.validFrom, validTo: d.validTo,
      maxUses: d.maxUses, dukaty: d.dukaty, visible: d.visible, photos: d.photos, // zdjęcia w tym samym zapisie (0049)
    } });
    cleanUnusedPhotos();
    await reloadPromotions();
    return id;
  },
  async setVisible(id: string, visible: boolean) { noDemo(); await call('admin_set_promotion_visible', { p_id: id, p_visible: visible }); await reloadPromotions(); },
  async duplicate(id: string): Promise<string> { noDemo(); return call<string>('admin_duplicate_promotion', { p_id: id }); },
  async remove(id: string): Promise<'deleted' | 'archived'> { noDemo(); const r = await call<'deleted' | 'archived'>('admin_delete_promotion', { p_id: id }); await reloadPromotions(); cleanUnusedPhotos(); return r; },
};

export const draftOf = (p: Promotion | null): PromoDraft => p ? {
  id: p.id, title: p.title, body: p.body, serviceId: p.serviceId, variantId: p.variantId, massageDates: p.massageDates, eveningMode: p.eveningMode, eveningDates: p.eveningDates,
  eveningSeats: p.eveningSeats, price: p.price, validFrom: p.validFrom, validTo: p.validTo, maxUses: p.maxUses, dukaty: p.dukaty, visible: p.visible, photos: p.photos,
} : {
  title: '', body: '', serviceId: null, variantId: null, massageDates: [], eveningMode: 'any', eveningDates: [], eveningSeats: 2, price: 0,
  validFrom: null, validTo: null, maxUses: null, dukaty: true, visible: true, photos: [],
};
