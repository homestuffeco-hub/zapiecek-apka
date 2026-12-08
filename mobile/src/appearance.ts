// Wygląd aplikacji w trakcie działania: paleta właściciela z bazy (app_theme / admin_save_theme, migracja 0023)
// i własny wybór na tym telefonie. Kolory nakłada theme-boot przy starcie — po zmianie aplikacja się przeładowuje.
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { call, getMode } from './backend';
import { C, DEFAULT_THEME, sameChoice, type ThemeChoice } from './theme';
import { readThemeSync, writeTheme, type StoredTheme } from './theme-store';

type State = { owner: ThemeChoice | null; mine: ThemeChoice | null; loaded: boolean };
const boot = (globalThis as { __ZAPIECEK_THEME_BOOT__?: StoredTheme | null }).__ZAPIECEK_THEME_BOOT__ ?? null;
let state: State = { owner: boot?.owner ?? null, mine: boot?.mine ?? null, loaded: false };
const listeners = new Set<() => void>();
const set = (p: Partial<State>) => { state = { ...state, ...p }; listeners.forEach((l) => l()); };
export const useAppearance = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => state, () => state);

// paleta, która powinna być widoczna na tym telefonie
const effective = (s: { owner: ThemeChoice | null; mine: ThemeChoice | null }) => s.mine ?? s.owner ?? DEFAULT_THEME;
const applied = (): ThemeChoice => ({ palette: C.palette as ThemeChoice['palette'] });

export async function reloadApp() {
  if (Platform.OS === 'web') { globalThis.location?.reload(); return; }
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { reloadAppAsync } = require('expo') as typeof import('expo');
  await reloadAppAsync('Zmiana kolorów aplikacji');
}

// Zapisuje wybór i przeładowuje, jeśli kolory na ekranie są inne. Bez działającego zapisu nie przeładowuje
// (inaczej aplikacja przeładowywałaby się w kółko) — wtedy nowe kolory pojawią się dopiero, gdy zapis zadziała.
async function persist(next: { owner: ThemeChoice | null; mine: ThemeChoice | null }, reload: boolean) {
  set(next);
  const saved = await writeTheme(next);
  const visible = sameChoice(effective(next), currentlyVisible());
  if (saved && reload && !visible) await reloadApp();
  return saved;
}
function currentlyVisible(): ThemeChoice {
  // własny kolor nie ma nazwy palety — porównujemy po tym, co nałożył theme-boot
  return boot ? effective({ owner: boot.owner, mine: boot.mine }) : applied();
}

// Przy starcie: paleta właściciela z bazy. Pierwsze uruchomienie (nic zapamiętanego) — od razu przeładuj,
// żeby nowy klient od początku widział kolory Zapiecka; później nowa paleta wchodzi przy następnym uruchomieniu.
export async function syncTheme() {
  if (getMode() === 'demo') { set({ loaded: true }); return; }
  try {
    const owner = await call<ThemeChoice>('app_theme');
    const first = !readThemeSync();
    const changed = !sameChoice(owner, state.owner) || first;
    set({ loaded: true });
    if (changed) await persist({ owner, mine: state.mine }, first);
  } catch {
    set({ loaded: true });
  }
}

// Właściciel: paleta dla wszystkich (zapis w bazie). Na tym telefonie od razu, chyba że ma własny wybór.
export async function saveOwnerTheme(choice: ThemeChoice) {
  if (getMode() === 'demo') return persist({ owner: choice, mine: state.mine }, true);
  const owner = await call<ThemeChoice>('admin_save_theme', { p: choice });
  return persist({ owner, mine: state.mine }, true);
}

// Klient (i każdy): własne kolory tylko na tym telefonie; null = jak w Zapiecku.
export async function saveMyTheme(choice: ThemeChoice | null) {
  return persist({ owner: state.owner, mine: choice }, true);
}
