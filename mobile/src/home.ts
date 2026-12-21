// Układ ekranu Start ustawiany przez właściciela (app_home_layout / admin_save_home_layout, migracja 0037).
// Gdy baza nie odpowiada albo nie ma jeszcze układu — kolejność domyślna.
import { useSyncExternalStore } from 'react';
import type { FeatureKey, Features } from './app-config';
import { call, getMode } from './backend';

export const PANEL_TARGETS = [
  { to: '/masaz', name: 'Masaż' },
  { to: '/wynajem', name: 'Wynajem' },
  { to: '/wydarzenia', name: 'Wydarzenia' },
  { to: '/bony', name: 'Bony' },
  { to: '/karnety', name: 'Karnety' },
  { to: '/lawka', name: 'Forum' },
  { to: '/wiedza', name: 'Wiedza' },
  { to: '/konto', name: 'Konto' },
] as const;
export type PanelTarget = (typeof PANEL_TARGETS)[number]['to'];

export type Panel = {
  id: string;
  hidden?: boolean;
  title?: string;
  text?: string;
  image?: string | null;
  button?: string;
  to?: PanelTarget | null;
};

// Kolejność domyślna = przykład właściciela z 12.12.2026, reszta paneli za nim.
export const BUILTIN = [
  { id: 'promocje', name: 'Promocje i aktualności' },
  { id: 'wydarzenia', name: 'Najbliższe wydarzenie' },
  { id: 'wylacznosc', name: 'Zarezerwuj saunę na wyłączność' },
  { id: 'masaz', name: 'Masaż w Zapiecku / następna wizyta' },
  { id: 'profil', name: 'Mój profil' },
  { id: 'portfel', name: 'Mój portfel' },
  { id: 'skroty', name: 'Przyciski skrótów' },
  { id: 'zasady', name: 'Zasady saunowania' },
] as const;

export const isCustom = (id: string) => id.startsWith('wlasny-');

// Panele wbudowane należące do funkcji, które właściciel może wyłączyć (0071): wyłączona = panel znika ze Startu.
const PANEL_FEATURE: Record<string, FeatureKey> = { wydarzenia: 'wydarzenia', wylacznosc: 'wynajem', portfel: 'dukaty' };
export const panelOn = (features: Features, id: string): boolean => { const k = PANEL_FEATURE[id]; return k ? features[k] : true; };
export const panelName = (p: Panel) => BUILTIN.find((b) => b.id === p.id)?.name ?? (p.title?.trim() || 'Nowy panel');
export const newPanel = (): Panel => ({ id: `wlasny-${Date.now().toString(36)}`, title: '', text: '', button: '', image: null, to: null });

// Zapisana kolejność zostaje; nieznane panele znikają, brakujące wbudowane dochodzą na końcu.
export function normalizePanels(raw: unknown): Panel[] {
  const list = (raw as { panels?: unknown } | null)?.panels;
  const saved = (Array.isArray(list) ? (list as Panel[]) : []).filter(
    (p) => p && typeof p.id === 'string' && (isCustom(p.id) || BUILTIN.some((b) => b.id === p.id)),
  );
  return [...saved, ...BUILTIN.filter((b) => !saved.some((p) => p.id === b.id)).map((b) => ({ id: b.id }))];
}

export function movePanel(panels: Panel[], index: number, step: -1 | 1): Panel[] {
  const to = index + step;
  if (to < 0 || to >= panels.length) return panels;
  const next = [...panels];
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}

type State = { panels: Panel[]; loaded: boolean };
let state: State = { panels: normalizePanels(null), loaded: false };
const listeners = new Set<() => void>();
const set = (next: State) => { state = next; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

export const useHomeLayout = () => useSyncExternalStore(subscribe, () => state, () => state);

export async function loadHomeLayout() {
  try {
    const raw = await call('app_home_layout');
    set({ panels: normalizePanels(raw), loaded: true });
  } catch {
    set({ ...state, loaded: true });
  }
}

export async function saveHomeLayout(panels: Panel[]) {
  // tryb przykładowy (bez bazy): układ tylko do czasu zamknięcia aplikacji
  if (getMode() === 'demo') return set({ panels, loaded: true });
  const saved = await call('admin_save_home_layout', { p: { panels } });
  set({ panels: normalizePanels(saved), loaded: true });
}
