// Kto korzysta z aplikacji i w jakim trybie. Start aplikacji: bootstrap() w app/_layout.tsx.
import { useSyncExternalStore } from 'react';
import { afterLogin } from './login-memory';
import { syncTheme } from './appearance';
import { syncConfig } from './app-config';
import { syncClosures } from './closures';
import { AppState } from 'react-native';
import { call, fetchMe, getMode, initBackend, onBackendChange, savedUserId, setAutoRefresh, setOnStale, type Me, type Mode } from './backend';
import { tickClock } from './clock';
import { clearCatalog, refreshCatalog, reloadCatalog, setCatalogScope } from './catalog';
import { clearAvailability, reloadAvailability } from './availability';
import { clearContent, reloadContent } from './content';
import { deskFor, type DeskRights } from './desk';
import { reloadPromotions } from './promotions';
import { clearSauna, reloadEvents, reloadSauna } from './sauna';
import { dropStalePush, registerForPush } from './notifications';
import { reloadInbox } from './push';
import { loadMySettings } from './settings';
import { clearAdminVouchers, clearMyVouchers, loadMyVouchers, loadShop } from './vouchers';
import { clearAdminPasses, clearMyPasses, loadMyPasses, loadPassShop } from './passes';
import { clearOwner } from './owner';
import { clearWallet, loadWallet } from './loyalty';
import { clearForum } from './forum';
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
  partLeft?: boolean; // 0095: drugą część tego pakietu odwołaliśmy my; tę klient zostawia albo odwołuje bez kosztów i bez terminu
  packageMassageStart?: string | null; // 0083: początek masażu z drugiej części pakietu (stara baza nie podaje)
  cancelUntil?: string | null; // 0088: do kiedy bezpłatne odwołanie; null = bez terminu (stara baza nie podaje)
  settled?: boolean; // właściciel rozliczył wizytę (dukaty i pieczątka przyznane)
};

// Wizyta jeszcze przed nami albo trwa (app_my_bookings zwraca też wizyty z ostatniej doby).
export const notOver = (b: MyBooking, now = new Date()) => {
  const end = b.end ? new Date(b.end) : b.start ? new Date(b.start) : null;
  return !end || end > now;
};
export type SessionState = {
  ready: boolean;
  mode: Mode;
  me: Me | null;
  signedIn: boolean; // w telefonie jest zapisane logowanie; bez sieci konto (me) może być jeszcze niewczytane — to nie jest wylogowanie
  isOwner: boolean; // może zarządzać ofertą i grafikiem wszystkich
  desk: DeskRights | null; // rola Recepcja / Menedżer (0094) z przełącznikami od właściciela; null = bez tej roli
  bookings: MyBooking[];
  error: string | null;
  person: number; // rośnie, gdy ktoś się wylogował: klucz ekranów z formularzem. Zalogowanie gościa go nie zmienia, więc jego szkic zostaje
};

// isOwner na starcie = false: zanim baza powie, kim jest użytkownik, nikt nie widzi przycisków właściciela
// (wcześniej przez 1–3 s po uruchomieniu każdy klient widział „Panel właściciela”, „Grafik”, „Plan dnia”).
let state: SessionState = { ready: false, mode: 'demo', me: null, signedIn: false, isOwner: false, desk: null, bookings: [], error: null, person: 0 };
const listeners = new Set<() => void>();
const set = (patch: Partial<SessionState>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useSession = () => useSyncExternalStore(subscribe, () => state, () => state);
export const getSessionState = () => state;
/** Zalogowany, ale konta nie udało się wczytać (brak sieci). To nie jest wylogowanie: ekran mówi „Brak połączenia”, a nie „Zaloguj się”. */
export const accountMissing = (s: SessionState) => s.signedIn && !s.me;

// Właściciel: w podglądzie (connector właściciela) i w trybie przykładowym zawsze; w aplikacji — konto z rolą admin.
const ownerFor = (mode: Mode, me: Me | null) => mode !== 'live' || me?.role === 'admin';

const errText = (e: unknown) => (e as Error).message;

// Wolniejsza odpowiedź sprzed ostatniego pytania nie cofa listy (np. rezerwacja zrobiona w trakcie odświeżania).
let bookingsAsked = 0;
const fetchBookings = async () => hideReviewed((await call<MyBooking[]>('app_my_bookings')) ?? [], (b) => !notOver(b));
async function loadBookings(): Promise<MyBooking[]> {
  const n = ++bookingsAsked;
  const list = await fetchBookings();
  return n === bookingsAsked ? list : state.bookings;
}

const loadMine = (mine: boolean) => Promise.all([
  loadMySettings(mine).catch(() => {}),
  reloadInbox(mine).catch(() => {}),
  loadMyVouchers(mine).catch(() => {}),
  loadMyPasses(mine).catch(() => {}),
  loadWallet(mine).catch(() => {}),
]);
// Listy Panelu z danymi klientów: przy zmianie konta i po zmianie uprawnień recepcji (0094).
function clearPanel() { clearOwner(); clearAdminVouchers(); clearAdminPasses(); }
// Dane jednej osoby znikają od razu: po wylogowaniu i przy zmianie konta, zanim baza cokolwiek odpowie.
function clearPerson() {
  loadMySettings(false).catch(() => {}); reloadInbox(false).catch(() => {});
}

// Kolejne load() mają numery: spóźniona odpowiedź starszej próby niczego już nie zmienia.
let attempt = 0;
// Próba, która dopiero sprawdza zapisane logowanie. Zdarzenia z tej chwili (start aplikacji, logowanie) dołączają do niej,
// zamiast pobierać wszystko drugi i trzeci raz; samo logowanie sprawdzamy wtedy jeszcze raz (to tylko pamięć telefonu).
let checking: Promise<void> | null = null;
let checkAgain = false;
async function whoIsSignedIn(): Promise<string | null> {
  for (;;) {
    checkAgain = false;
    try {
      const id = await savedUserId();
      if (!checkAgain) return id;
    } catch (e) {
      if (!checkAgain) throw e;
    }
  }
}
function load(): Promise<void> {
  if (checking) { checkAgain = true; return checking; }
  checking = loadAll(++attempt);
  return checking;
}

let seen: string | null = null; // czyje logowanie widział ostatni load(), także gdy konta (me) nie udało się wczytać
async function loadAll(n: number) {
  const late = () => n !== attempt;
  const mode = getMode();
  let error: string | null = null;
  let me: Me | null = null;
  try {
    const userId = await whoIsSignedIn();
    checking = null;
    if (seen !== userId) {
      const left = seen !== null;
      seen = userId;
      clearForum(); clearMyVouchers(); clearMyPasses(); clearWallet(); clearPanel(); // także po zalogowaniu gościa: jego puste listy nie znaczą, że ta osoba nic nie ma
      if (left) {
        clearPerson();
        set({ me: null, isOwner: ownerFor(mode, null), desk: null, bookings: [], signedIn: !!userId, error: null, person: state.person + 1 });
      }
    }
    if (userId) me = await fetchMe();
  } catch (e) {
    checking = null;
    error = errText(e);
  }
  if (late()) return;
  if (error) {
    // Błąd sieci to nie wylogowanie: konto, Panel i wizyty tej samej osoby zostają, a ekrany pokazują błąd z „Spróbuj ponownie”.
    set({ mode, signedIn: true, error });
  } else {
    let bookings = me ? state.bookings : [];
    if (me) {
      try { bookings = await loadBookings(); } catch (e) { error = errText(e); }
      if (late()) return;
    }
    const isOwner = ownerFor(mode, me);
    setCatalogScope(isOwner);
    // konto pokazujemy od razu; ustawienia, skrzynka, bony i karnety dochodzą równolegle (wcześniej po kolei, 4 × czekanie)
    set({ mode, me, signedIn: !!me, isOwner, desk: deskFor(mode, me), bookings, error });
    // pamięć logowania na tym telefonie + ostrzeżenie „to nowe konto” (src/login-memory.ts)
    if (mode === 'live') afterLogin(me).catch(() => {});
    if (me) registerForPush().then((t) => { if (t) loadMySettings(true).catch(() => {}); }).catch(() => {});
    else if (mode === 'live') dropStalePush().catch(() => {});
  }
  const id = state.me?.id;
  if (id || !state.signedIn) await loadMine(!!id);
  if (late()) {
    // wylogowanie albo zmiana konta w trakcie: odpowiedzi tamtej osoby mogły przyjść już po sprzątaniu
    if (id && state.me?.id !== id) await loadMine(!!state.me);
    return;
  }
  try {
    await Promise.all([reloadCatalog(state.isOwner), reloadAvailability(), reloadSauna(), reloadEvents(), reloadContent(), reloadPromotions().catch(() => {}), loadShop().catch(() => {}), loadPassShop().catch(() => {})]);
    if (late()) return;
    lastFresh = Date.now();
    set({ ready: true, mode: getMode(), error }); // udany katalog nie kasuje błędu konta: bez niego nie byłoby „Spróbuj ponownie”
  } catch (e) {
    if (!late()) set({ ready: true, mode: getMode(), error: error ?? errText(e) });
  }
}

/** Właściciel może w każdej chwili dać albo odebrać rolę recepcji (0094) i zmienić jej przełączniki: Panel i jego ekrany pytają o to
 *  przy wejściu. Baza i tak odmawia od razu; to tylko chowa kafelki. Bez sieci zostaje, co było. */
export async function refreshRole() {
  const id = state.me?.id, n = attempt;
  if (!id || state.mode !== 'live' || state.isOwner) return;
  let me: Me | null;
  try { me = await fetchMe(); } catch { return; }
  if (!me || n !== attempt || state.me?.id !== id) return;
  if (ownerFor('live', me)) return load(); // został właścicielem: inny katalog i inne ekrany
  if (JSON.stringify([me.desk ?? null, me.therapistId]) !== JSON.stringify([state.me.desk ?? null, state.me.therapistId])) {
    clearPanel(); // np. wyłączone telefony: wczytane wcześniej listy je jeszcze mają. Otwarty ekran wczytuje się od nowa (DeskGate)
    set({ me, desk: deskFor('live', me) });
  }
}

let started = false;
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
  setOnStale((error) => set({ error })); // zapis się udał, ale dane na ekranie są sprzed niego (backend.ts → refreshed)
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
  if (!state.ready) return;
  // ostatnio coś się nie wczytało (konto, wizyty, dane po zapisie): wszystko od nowa, bez czekania, aż dane się zestarzeją
  if (state.error) return load();
  if (Date.now() - lastFresh < maxAgeMs) return;
  lastFresh = Date.now();
  const r = await Promise.allSettled([refreshCatalog(), reloadAvailability(), reloadSauna(), reloadEvents(), refreshBookings(), syncClosures()]);
  if (r.some((x) => x.status === 'rejected')) lastFresh = 0;
}

/** Moje wizyty prosto z bazy. Gdy się nie uda, zostaje stara lista, więc obok pokazujemy błąd ze „Spróbuj ponownie”; ten, kto pyta
 *  po zerwanej sieci, czy zapis doszedł (src/sure-booking.ts), dostaje błąd także do ręki. */
export async function freshBookings(): Promise<MyBooking[]> {
  const id = state.me?.id;
  const n = ++bookingsAsked;
  try {
    const list = await fetchBookings();
    if (n === bookingsAsked && state.me?.id === id) set({ bookings: list });
    return list;
  } catch (e) {
    if (state.me?.id === id) set({ error: errText(e) });
    throw e;
  }
}
export async function refreshBookings() {
  if (state.me) await freshBookings().catch(() => {});
}

/** Po udanym odwołaniu: wizyta (i druga część pakietu) znika z listy od razu, także gdy świeża lista z bazy nie przyjdzie. */
export async function refreshAfterCancel(b: MyBooking) {
  const gone = (x: MyBooking) => x.id === b.id || (!!b.package && !!x.package
    && ((!!b.start && x.packageMassageStart === b.start) || (!!x.start && b.packageMassageStart === x.start)));
  set({ bookings: state.bookings.filter((x) => !gone(x)) });
  await refreshBookings();
}
