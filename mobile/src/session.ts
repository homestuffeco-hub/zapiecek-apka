// Kto korzysta z aplikacji i w jakim trybie. Start aplikacji: bootstrap() w app/_layout.tsx.
import { useSyncExternalStore } from 'react';
import { afterLogin } from './login-memory';
import { syncTheme } from './appearance';
import { syncConfig } from './app-config';
import { syncClosures } from './closures';
import { AppState } from 'react-native';
import { call, fetchMe, getMode, initBackend, onBackendChange, setAutoRefresh, type Me, type Mode } from './backend';
import { tickClock } from './clock';
import { clearCatalog, refreshCatalog, reloadCatalog, setCatalogScope } from './catalog';
import { clearAvailability, getRules, reloadAvailability } from './availability';
import { clearContent, reloadContent } from './content';
import { reloadPromotions } from './promotions';
import { clearSauna, reloadEvents, reloadSauna } from './sauna';
import { dropStalePush, registerForPush } from './notifications';
import { reloadInbox } from './push';
import { loadMySettings } from './settings';
import { loadMyVouchers, loadShop } from './vouchers';
import { loadMyPasses, loadPassShop } from './passes';
import { loadWallet } from './loyalty';
import { hideReviewed } from './reviews';

export type MyBooking = {
  id: string; status: string; kind: 'masaz' | 'sauna' | 'wydarzenie'; service: string | null; minutes: number | null;
  seats: number | null; price: number | null; // wieczór i wydarzenie: cena za osobę × seats
  therapist: string | null; room: string | null; start: string | null; end: string | null;
  therapistId?: string | null; // 0026: masaż → portfel dukatów tego masażysty
  pass?: { number: number; title: string; entries: number } | null; // opłacone karnetem (app_my_bookings → booking_pass)
  voucher?: { number: number; title: string; kind: 'amount' | 'service'; amount: number | null } | null; // opłacone bonem (0020)
  serviceId?: string | null; variantId?: string | null;
  dukaty?: { points: number; value: number } | null; // część zapłacona dukatami (0021)
  due?: number | null; // do zapłaty na miejscu (cena − bon − dukaty; karnet = 0; null = cena nieustalona)
  promotion?: string | null; // zarezerwowane w promocji (0049)
  package?: boolean; packageMain?: boolean; // pakiet masaż + wieczór: druga część aktualna; cała cena jest przy części głównej
  settled?: boolean; // właściciel rozliczył wizytę (dukaty i pieczątka przyznane)
};

// Do kiedy klient sam odwoła rezerwację w aplikacji — ta sama zasada co w bazie (cancel_booking):
// masaż i wydarzenie — do rozpoczęcia, wieczór w saunie — do zamknięcia zapisów (2 h przed końcem).
export function cancelDeadline(b: MyBooking): Date | null {
  if (b.kind === 'sauna' && b.end) return new Date(new Date(b.end).getTime() - 2 * 3_600_000);
  // masaż: gdy właściciel włączył pilnowanie okna (0072), klient odwołuje w aplikacji tylko do cancelHours przed wizytą
  const r = getRules();
  if (b.kind === 'masaz' && b.start && r.cancelEnforce && r.cancelHours != null) return new Date(new Date(b.start).getTime() - r.cancelHours * 3_600_000);
  return b.start ? new Date(b.start) : null;
}
// Wizyta jeszcze przed nami albo trwa (app_my_bookings zwraca też wizyty z ostatniej doby).
export const notOver = (b: MyBooking, now = new Date()) => {
  const end = b.end ? new Date(b.end) : b.start ? new Date(b.start) : null;
  return !end || end > now;
};
export type SessionState = {
  ready: boolean;
  mode: Mode;
  me: Me | null;
  isOwner: boolean; // może zarządzać ofertą i grafikiem wszystkich
  bookings: MyBooking[];
  error: string | null;
};

// isOwner na starcie = false: zanim baza powie, kim jest użytkownik, nikt nie widzi przycisków właściciela
// (wcześniej przez 1–3 s po uruchomieniu każdy klient widział „Panel właściciela”, „Grafik”, „Plan dnia”).
let state: SessionState = { ready: false, mode: 'demo', me: null, isOwner: false, bookings: [], error: null };
const listeners = new Set<() => void>();
const set = (patch: Partial<SessionState>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useSession = () => useSyncExternalStore(subscribe, () => state, () => state);
export const getSessionState = () => state;

// Właściciel: w podglądzie (connector właściciela) i w trybie przykładowym zawsze; w aplikacji — konto z rolą admin.
const ownerFor = (mode: Mode, me: Me | null) => mode !== 'live' || me?.role === 'admin';

const loadBookings = async () => hideReviewed((await call<MyBooking[]>('app_my_bookings')) ?? [], (b) => !notOver(b));

export async function refreshSession() {
  const mode = getMode();
  let me: Me | null = null;
  let bookings: MyBooking[] = [];
  let error: string | null = null;
  try {
    me = await fetchMe();
    if (me) bookings = await loadBookings();
  } catch (e) {
    error = (e as Error).message;
  }
  const isOwner = ownerFor(mode, me);
  setCatalogScope(isOwner);
  // konto pokazujemy od razu; ustawienia, skrzynka, bony i karnety dochodzą równolegle (wcześniej po kolei, 4 × czekanie)
  set({ mode, me, isOwner, bookings, error });
  // pamięć logowania na tym telefonie + ostrzeżenie „to nowe konto” (src/login-memory.ts)
  if (mode === 'live') afterLogin(me).catch(() => {});
  await Promise.all([
    loadMySettings(!!me).catch(() => {}),
    reloadInbox(!!me).catch(() => {}),
    loadMyVouchers(!!me).catch(() => {}),
    loadMyPasses(!!me).catch(() => {}),
    loadWallet(!!me).catch(() => {}),
  ]);
  if (me) registerForPush().then((t) => { if (t) loadMySettings(true).catch(() => {}); }).catch(() => {});
  else if (mode === 'live' && !error) dropStalePush().catch(() => {});
  return { mode, isOwner };
}

let started = false;
let load: () => Promise<void> = async () => {};
export const retry = () => load();
export async function bootstrap() {
  if (started) return;
  started = true;
  await initBackend();
  // tryb znany od razu (ekrany nie pokazują „Dane przykładowe” w prawdziwej aplikacji, zanim przyjdą dane)
  set({ mode: getMode(), isOwner: ownerFor(getMode(), null) });
  if (getMode() !== 'demo') { clearCatalog(); clearAvailability(); clearSauna(); clearContent(); }
  syncTheme().catch(() => {}); // kolory właściciela z bazy (src/appearance.ts)
  syncConfig().catch(() => {}); // teksty, marka i przełączniki funkcji od właściciela (src/app-config.ts, 0071)
  syncClosures().catch(() => {}); // zamknięcia i święta: komunikat na Starcie i dni „nieczynne” w kalendarzu (src/closures.ts, 0073)
  load = async () => {
    const { isOwner } = await refreshSession();
    try {
      await Promise.all([reloadCatalog(isOwner), reloadAvailability(), reloadSauna(), reloadEvents(), reloadContent(), reloadPromotions().catch(() => {}), loadShop().catch(() => {}), loadPassShop().catch(() => {})]);
      lastFresh = Date.now();
      set({ ready: true, mode: getMode(), error: null });
    } catch (e) {
      set({ ready: true, mode: getMode(), error: (e as Error).message });
    }
  };
  onBackendChange(() => { load(); });
  // Telefon trzyma aplikację w tle godzinami: po powrocie — dzisiejsza data, ważne logowanie i świeże wolne terminy.
  AppState.addEventListener('change', (st) => {
    if (st === 'active') {
      tickClock();
      setAutoRefresh(true);
      refreshIfStale(2 * 60_000);
    } else {
      setAutoRefresh(false);
    }
  });
  await load();
}

// The catalog is here too, because prices and price rules (0077) change on another phone and the summary must show what the database will store.
// Wolne terminy, wieczory, wydarzenia, moje wizyty i zamknięcia — ponownie z bazy, jeśli są starsze niż maxAgeMs
// (w tym czasie inni klienci rezerwują i odwołują, a właściciel może dodać zamknięcie). Woła to powrót do aplikacji i wejście na ekran rezerwacji.
let lastFresh = 0;
export async function refreshIfStale(maxAgeMs = 60_000) {
  if (!state.ready || Date.now() - lastFresh < maxAgeMs) return;
  lastFresh = Date.now();
  await Promise.allSettled([refreshCatalog(), reloadAvailability(), reloadSauna(), reloadEvents(), refreshBookings(), syncClosures()]);
}

export async function refreshBookings() {
  if (!state.me) return;
  try { set({ bookings: await loadBookings() }); } catch {}
}
