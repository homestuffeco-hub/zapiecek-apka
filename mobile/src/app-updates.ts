// Automatyczne aktualizacje aplikacji (EAS Update, expo-updates).
//
// Nowa wersja ekranów (JavaScript) przychodzi sama, bez instalowania nowego pliku:
// - przy starcie aplikacji: sprawdzamy i pobieramy w tle; jeśli zdążymy w pierwszych sekundach
//   (klient jeszcze nic nie robi) — od razu przeładowujemy na nową wersję;
// - po powrocie do aplikacji po dłuższej przerwie (≥ 10 min w tle) — jak wyżej; gotową wcześniej
//   pobraną wersję włączamy od razu;
// - w każdym innym przypadku nowa wersja włącza się przy następnym uruchomieniu (robi to też sam
//   moduł expo-updates — `checkAutomatically: ON_LOAD` w app.json).
// Nigdy nie przeładowujemy po krótkim wyjściu z aplikacji (np. po kod z WhatsAppa, logowanie Google),
// żeby nie zgubić tego, co klient właśnie wpisuje.
// Na stronie (podgląd, testy) i w trybie deweloperskim nic się nie dzieje.
import { AppState, Platform } from 'react-native';
import * as Updates from 'expo-updates';

const AWAY_MS = 10 * 60_000;   // tyle w tle = powrót traktujemy jak nowe uruchomienie
const FRESH_MS = 8_000;        // nowa wersja pobrana w tym czasie od startu/powrotu → przeładuj od razu

let busy = false;
let ready = false;             // nowa wersja pobrana i czeka na włączenie
let backgroundAt = 0;

function enabled(): boolean {
  return Platform.OS !== 'web' && !__DEV__ && Updates.isEnabled;
}

async function checkAndFetch(): Promise<void> {
  if (busy) return;
  busy = true;
  try {
    const check = await Updates.checkForUpdateAsync();
    if (!check.isAvailable) return;
    const fetched = await Updates.fetchUpdateAsync();
    if (fetched.isNew) ready = true;
  } catch {
    // brak internetu, serwer niedostępny — spróbujemy następnym razem
  } finally {
    busy = false;
  }
}

function reload(): void {
  Updates.reloadAsync().catch(() => {});
}

async function updateNowIfFresh(): Promise<void> {
  const started = Date.now();
  await checkAndFetch();
  if (ready && Date.now() - started < FRESH_MS) reload();
}

/** Włącza automatyczne aktualizacje; zwraca funkcję sprzątającą (dla useEffect). */
export function startAutoUpdates(): () => void {
  if (!enabled()) return () => {};
  updateNowIfFresh();
  const sub = AppState.addEventListener('change', (state) => {
    if (state === 'background') { backgroundAt = Date.now(); return; }
    if (state !== 'active' || !backgroundAt) return;
    const away = Date.now() - backgroundAt;
    backgroundAt = 0;
    if (away < AWAY_MS) return;
    if (ready) reload();
    else updateNowIfFresh();
  });
  return () => sub.remove();
}

/** Krótki opis wersji do ekranu Konto (pomaga przy zgłaszaniu problemów). */
export function versionLabel(appVersion: string | undefined): string {
  const base = `Wersja ${appVersion ?? '—'}`;
  if (!enabled() || Updates.isEmbeddedLaunch || !Updates.createdAt) return base;
  const d = Updates.createdAt;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${base} · aktualizacja ${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
