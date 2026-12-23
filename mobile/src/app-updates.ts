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
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { Alert, AppState, Linking, Platform } from 'react-native';
import * as Updates from 'expo-updates';
import { versionAdvice, type AppVersionInfo } from './version';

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

// ── Nowy plik do instalacji ────────────────────────────────────────────────────────────────
// Zmiany natywne (nowy moduł, uprawnienia) wymagają nowego APK — tego nie da się przysłać „samo”.
// Strona www publikuje app-version.json (tools/site-download.mjs): najnowsza wersja, minimalna i link.
// Starsza niż minimalna → komunikat przy każdym uruchomieniu; starsza niż najnowsza → najwyżej co 3 dni.
// Aplikacja ze sklepu (profil „production” w eas.json, kanał „store”) aktualizuje się tylko przez sklep: Google zabrania
// proponowania pliku spoza niego, więc tam tego pytania nie ma.
const STORE_CHANNEL = 'store';
const VERSION_URL = 'https://sauna-zapiecek.expo.app/app-version.json';
const ASKED_KEY = 'zapiecek.versionAsked.v1';
const ASK_EVERY_MS = 3 * 24 * 3600_000;

/** Wersja zainstalowanego pliku (runtimeVersion = wersja aplikacji w app.json przy budowaniu). */
export function installedVersion(): string | undefined {
  return Updates.runtimeVersion ?? Constants.expoConfig?.version ?? undefined;
}

async function checkInstallVersion(): Promise<void> {
  if (Platform.OS !== 'android' || Updates.channel === STORE_CHANNEL) return; // iPhone — w przyszłości ze sklepu
  let info: AppVersionInfo | null = null;
  try {
    const r = await fetch(`${VERSION_URL}?t=${Date.now()}`);
    if (r.ok) info = (await r.json()) as AppVersionInfo;
  } catch {
    return;
  }
  const advice = versionAdvice(installedVersion(), info);
  if (advice === 'ok' || !info) return;
  const target = info;
  if (advice === 'suggest') {
    try {
      const raw = await AsyncStorage.getItem(ASKED_KEY);
      const last = raw ? (JSON.parse(raw) as { v?: string; at?: number }) : null;
      if (last?.v === target.latest && Date.now() - (last.at ?? 0) < ASK_EVERY_MS) return;
      await AsyncStorage.setItem(ASKED_KEY, JSON.stringify({ v: target.latest, at: Date.now() }));
    } catch {
      // bez pamięci — zapytamy, najwyżej raz na uruchomienie
    }
  }
  const open = () => { Linking.openURL(target.page ?? target.url).catch(() => {}); };
  if (advice === 'required') {
    Alert.alert('Potrzebna nowa wersja aplikacji',
      `Ta wersja jest już nieaktualna. Pobierz wersję ${target.latest} — zainstaluje się w miejsce obecnej, a Twoje konto zostaje.`,
      [{ text: 'Pobierz', onPress: open }], { cancelable: false });
  } else {
    Alert.alert('Nowa wersja aplikacji',
      `Jest nowa wersja ${target.latest}. Zainstaluje się w miejsce obecnej, a Twoje konto zostaje.`,
      [{ text: 'Później', style: 'cancel' }, { text: 'Pobierz', onPress: open }]);
  }
}

/** Włącza automatyczne aktualizacje; zwraca funkcję sprzątającą (dla useEffect). */
export function startAutoUpdates(): () => void {
  if (!enabled()) return () => {};
  updateNowIfFresh();
  const versionTimer = setTimeout(() => { checkInstallVersion(); }, 4000);
  const sub = AppState.addEventListener('change', (state) => {
    if (state === 'background') { backgroundAt = Date.now(); return; }
    if (state !== 'active' || !backgroundAt) return;
    const away = Date.now() - backgroundAt;
    backgroundAt = 0;
    if (away < AWAY_MS) return;
    if (ready) reload();
    else updateNowIfFresh();
  });
  return () => { clearTimeout(versionTimer); sub.remove(); };
}

/** Krótki opis wersji do ekranu Konto (pomaga przy zgłaszaniu problemów). */
export function versionLabel(appVersion: string | undefined): string {
  const base = `Wersja ${appVersion ?? '—'}`;
  if (!enabled() || Updates.isEmbeddedLaunch || !Updates.createdAt) return base;
  const d = Updates.createdAt;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${base} · aktualizacja ${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
