// Kto korzysta z aplikacji i w jakim trybie. Start aplikacji: bootstrap() w app/_layout.tsx.
import { useSyncExternalStore } from 'react';
import { call, fetchMe, getMode, initBackend, onBackendChange, type Me, type Mode } from './backend';
import { clearCatalog, reloadCatalog, setCatalogScope } from './catalog';
import { clearAvailability, reloadAvailability } from './availability';
import { clearContent, reloadContent } from './content';
import { clearSauna, reloadEvents, reloadSauna } from './sauna';
import { registerForPush } from './notifications';
import { reloadInbox } from './push';
import { loadMySettings } from './settings';
import { loadMyVouchers, loadShop } from './vouchers';

export type MyBooking = {
  id: string; status: string; kind: 'masaz' | 'sauna' | 'wydarzenie'; service: string | null; minutes: number | null;
  seats: number | null; price: number | null; // wieczór i wydarzenie: cena za osobę × seats
  therapist: string | null; room: string | null; start: string | null; end: string | null;
};
export type SessionState = {
  ready: boolean;
  mode: Mode;
  me: Me | null;
  isOwner: boolean; // może zarządzać ofertą i grafikiem wszystkich
  bookings: MyBooking[];
  error: string | null;
};

let state: SessionState = { ready: false, mode: 'demo', me: null, isOwner: true, bookings: [], error: null };
const listeners = new Set<() => void>();
const set = (patch: Partial<SessionState>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useSession = () => useSyncExternalStore(subscribe, () => state, () => state);
export const getSessionState = () => state;

// Właściciel: w podglądzie (connector właściciela) i w trybie przykładowym zawsze; w aplikacji — konto z rolą admin.
const ownerFor = (mode: Mode, me: Me | null) => mode !== 'live' || me?.role === 'admin';

export async function refreshSession() {
  const mode = getMode();
  let me: Me | null = null;
  let bookings: MyBooking[] = [];
  let error: string | null = null;
  try {
    me = await fetchMe();
    if (me) bookings = (await call<MyBooking[]>('app_my_bookings')) ?? [];
    await loadMySettings(!!me).catch(() => {});
    await reloadInbox(!!me).catch(() => {});
    await loadMyVouchers(!!me).catch(() => {});
    if (me) registerForPush().then((t) => { if (t) loadMySettings(true).catch(() => {}); }).catch(() => {});
  } catch (e) {
    error = (e as Error).message;
  }
  const isOwner = ownerFor(mode, me);
  setCatalogScope(isOwner);
  set({ mode, me, isOwner, bookings, error });
  return { mode, isOwner };
}

let started = false;
let load: () => Promise<void> = async () => {};
export const retry = () => load();
export async function bootstrap() {
  if (started) return;
  started = true;
  await initBackend();
  if (getMode() !== 'demo') { clearCatalog(); clearAvailability(); clearSauna(); clearContent(); }
  load = async () => {
    const { isOwner } = await refreshSession();
    try {
      await Promise.all([reloadCatalog(isOwner), reloadAvailability(), reloadSauna(), reloadEvents(), reloadContent(), loadShop().catch(() => {})]);
      set({ ready: true, mode: getMode(), error: null });
    } catch (e) {
      set({ ready: true, mode: getMode(), error: (e as Error).message });
    }
  };
  onBackendChange(() => { load(); });
  await load();
}

export async function refreshBookings() {
  if (!state.me) return;
  try { set({ bookings: (await call<MyBooking[]>('app_my_bookings')) ?? [] }); } catch {}
}
