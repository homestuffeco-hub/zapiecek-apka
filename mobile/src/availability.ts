// Zajętość gabinetów i masażystów + dyżury (grafik) — z bazy (app_availability) albo przykładowe.
import { useSyncExternalStore } from 'react';
import { ApiError, call, getMode } from './backend';
import { demoSpendPass } from './passes';
import { busy as demoBusy } from './mock';
import type { Busy, Shift } from './slots';
import { shiftStore } from './store';

type State = { busy: Busy[]; shifts: Shift[]; loadedAt: number };
let state: State = { busy: demoBusy, shifts: shiftStore.get(), loadedAt: 0 };
const listeners = new Set<() => void>();
const set = (next: State) => { state = next; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useAvailability = () => useSyncExternalStore(subscribe, () => state, () => state);
shiftStore.subscribe(() => { if (getMode() === 'demo') set({ ...state, shifts: shiftStore.get() }); });

type Row = { roomId: string | null; therapistId: string | null; start: string; end: string; id?: string };
const DAYS_AHEAD = 15;

export function clearAvailability() { set({ busy: [], shifts: [], loadedAt: 0 }); }

// Zajętość na dłuższy okres (kalendarz promocji) — bez zmieniania stanu ekranu Masaż.
export async function fetchAvailability(days: number): Promise<{ busy: Busy[]; shifts: Shift[] }> {
  if (getMode() === 'demo') return { busy: demoBusy, shifts: shiftStore.get() };
  const from = new Date(); from.setHours(0, 0, 0, 0);
  const to = new Date(from.getTime() + days * 86_400_000);
  const r = await call<{ busy: Row[]; shifts: Row[] }>('app_availability', { p_from: from.toISOString(), p_to: to.toISOString() });
  return {
    busy: (r?.busy ?? []).map((b) => ({ roomId: b.roomId, therapistId: b.therapistId, start: new Date(b.start), end: new Date(b.end) })),
    shifts: (r?.shifts ?? []).map((s) => ({ id: s.id!, therapistId: s.therapistId!, start: new Date(s.start), end: new Date(s.end) })),
  };
}
export async function reloadAvailability() {
  set({ ...(await fetchAvailability(DAYS_AHEAD)), loadedAt: Date.now() });
}

// Dyżury: masażysta swoje, właściciel wszystkich (pilnuje baza). Zwraca komunikat błędu albo null.
export async function addShift(therapistId: string, start: Date, end: Date): Promise<string | null> {
  if (getMode() === 'demo') return shiftStore.add({ therapistId, start, end });
  try {
    await call('shift_add', { p_therapist: therapistId, p_start: start.toISOString(), p_end: end.toISOString() });
    await reloadAvailability();
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

export async function removeShift(id: string): Promise<string | null> {
  if (getMode() === 'demo') {
    const s = shiftStore.get().find((x) => x.id === id);
    if (s && demoBusy.some((b) => b.therapistId === s.therapistId && b.start < s.end && s.start < b.end)) {
      return 'Masz w tym czasie klientów — najpierw przenieś ich wizyty.';
    }
    shiftStore.remove(id);
    return null;
  }
  try {
    await call('shift_remove', { p_id: id });
    await reloadAvailability();
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

// Rezerwacja masażu. W podglądzie wyłączona (rezerwuje zalogowany klient w aplikacji).
export async function bookMassage(b: { serviceId: string; variantId: string; roomId: string; therapistId: string; start: Date; durationMin: number; passId?: string | null }) {
  const mode = getMode();
  if (mode === 'preview') throw new ApiError('W podglądzie rezerwacje są wyłączone — klient rezerwuje w aplikacji po zalogowaniu.');
  if (mode === 'demo') {
    demoBusy.push({ roomId: b.roomId, therapistId: b.therapistId, start: b.start, end: new Date(b.start.getTime() + b.durationMin * 60_000) });
    set({ ...state, busy: [...demoBusy] });
    if (b.passId) demoSpendPass(b.passId, 1);
    return 'demo';
  }
  const id = await call<string>('book_appointment', {
    p_service: b.serviceId, p_resource: b.roomId, p_provider: b.therapistId, p_start: b.start.toISOString(), p_variant: b.variantId,
    ...(b.passId ? { p_pass: b.passId } : {}),
  });
  await reloadAvailability();
  return id;
}

export async function cancelBooking(id: string) {
  await call('cancel_booking', { p_booking: id });
  await reloadAvailability();
}
