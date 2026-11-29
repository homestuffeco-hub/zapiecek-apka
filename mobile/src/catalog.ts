// Katalog masaży i masażystów — edytowany przez właściciela w Panelu.
// Wersja próbna: dane w pamięci + zapis w przeglądarce (localStorage), żeby zmiany przetrwały odświeżenie.
// Docelowo: ten sam interfejs, ale zapis do Supabase (tabele service_categories, services, service_variants,
// providers, service_providers — migracja 0003). Ekrany nie muszą się wtedy zmieniać.
import { useSyncExternalStore } from 'react';
import type { OpeningHours } from './slots';

export type Badge = 'new' | 'popular' | 'promo';
export const BADGES: { id: Badge; label: string }[] = [
  { id: 'new', label: 'Nowość' },
  { id: 'popular', label: 'Popularne' },
  { id: 'promo', label: 'Promocja' },
];
export const badgeLabel = (b?: Badge | null) => BADGES.find((x) => x.id === b)?.label;

export type Variant = { id: string; minutes: number; price: number | null; label?: string };
export type Category = { id: string; name: string; sort: number };
export type Service = {
  id: string;
  categoryId: string | null;
  name: string;
  short: string;
  description: string;
  badge?: Badge | null;
  visible?: boolean; // false = ukryty przed klientami (domyślnie widoczny)
  archived?: boolean; // „usunięty” — w archiwum, można przywrócić
  variants: Variant[];
};
export type Therapist = {
  id: string;
  name: string;
  bio: string;
  external: boolean; // dochodzi (sam otwiera grafik)
  active: boolean; // przyjmuje klientów
  allServices: boolean; // wykonuje wszystkie masaże
  serviceIds: string[]; // gdy allServices = false
  color: string;
  hours?: Partial<OpeningHours>; // stałe godziny tygodniowe
};
export type Catalog = { version: number; categories: Category[]; services: Service[]; therapists: Therapist[] };

// ---------- stan + zapis ----------
import { seedCatalog } from './seed';
const KEY = 'zapiecek.catalog.v1';

function load(): Catalog {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    if (raw) {
      const c = JSON.parse(raw) as Catalog;
      if (c.version === seedCatalog.version) return c;
    }
  } catch {}
  return structuredClone(seedCatalog);
}

let state: Catalog = load();
const listeners = new Set<() => void>();
function commit(next: Catalog) {
  state = next;
  try { globalThis.localStorage?.setItem(KEY, JSON.stringify(state)); } catch {}
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useCatalog = () => useSyncExternalStore(subscribe, () => state, () => state);
export const getCatalog = () => state;

export const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

// ---------- reguły ----------
export const isBookable = (s: Service) => !s.archived && s.visible !== false && s.variants.length > 0;
export const minPrice = (s: Service) => {
  const p = s.variants.map((v) => v.price).filter((x): x is number => x != null);
  return p.length ? Math.min(...p) : null;
};
export const formatPrice = (p: number | null) => (p == null ? 'cena do ustalenia' : `${p.toLocaleString('pl-PL')} zł`);
export const variantLabel = (v: Variant) => (v.label ? `${v.label} · ${v.minutes} min` : `${v.minutes} min`);
export const therapistDoes = (t: Therapist, serviceId: string) => t.active && (t.allServices || t.serviceIds.includes(serviceId));

// Walidacja przed zapisem — komunikaty po ludzku. Zwraca listę problemów (pusta = OK).
export function validateService(s: Service): string[] {
  const e: string[] = [];
  if (!s.name.trim()) e.push('Wpisz nazwę masażu.');
  if (s.name.trim().length > 60) e.push('Nazwa jest za długa (max 60 znaków).');
  if (s.short.length > 120) e.push('Krótki opis jest za długi (max 120 znaków).');
  if (!s.variants.length) e.push('Dodaj przynajmniej jeden czas trwania.');
  if (s.variants.some((v) => v.minutes < 5 || v.minutes > 480)) e.push('Czas masażu musi być od 5 do 480 minut.');
  if (s.variants.some((v) => v.price != null && (isNaN(v.price) || v.price < 0))) e.push('Cena nie może być ujemna.');
  const dup = state.services.find((x) => x.id !== s.id && !x.archived && x.name.trim().toLowerCase() === s.name.trim().toLowerCase());
  if (dup) e.push(`Masaż „${dup.name}” już istnieje.`);
  return e;
}

// ---------- akcje właściciela ----------
const sortSvc = (list: Service[]) => list; // kolejność = kolejność w tablicy (przestawiana strzałkami)

export const catalog = {
  saveService(s: Service) {
    const exists = state.services.some((x) => x.id === s.id);
    const clean: Service = { ...s, name: s.name.trim(), short: s.short.trim(), description: s.description.trim(),
      variants: [...s.variants].sort((a, b) => a.minutes - b.minutes) };
    commit({ ...state, services: exists ? state.services.map((x) => (x.id === s.id ? clean : x)) : [...state.services, clean] });
  },
  duplicateService(id: string): string {
    const s = state.services.find((x) => x.id === id)!;
    const copy: Service = { ...structuredClone(s), id: newId('s'), name: `${s.name} (kopia)`, visible: false, badge: null,
      variants: s.variants.map((v) => ({ ...v, id: newId('v') })) };
    const i = state.services.findIndex((x) => x.id === id);
    const list = [...state.services]; list.splice(i + 1, 0, copy);
    commit({ ...state, services: list });
    return copy.id;
  },
  setVisible(id: string, visible: boolean) {
    commit({ ...state, services: state.services.map((x) => (x.id === id ? { ...x, visible } : x)) });
  },
  archiveService(id: string) {
    commit({ ...state, services: state.services.map((x) => (x.id === id ? { ...x, archived: true, badge: null } : x)) });
  },
  restoreService(id: string) {
    commit({ ...state, services: state.services.map((x) => (x.id === id ? { ...x, archived: false, visible: false } : x)) });
  },
  // przesuń w górę/dół w obrębie kategorii
  moveService(id: string, dir: -1 | 1) {
    const s = state.services.find((x) => x.id === id)!;
    const same = state.services.filter((x) => x.categoryId === s.categoryId && !x.archived);
    const j = same.findIndex((x) => x.id === id) + dir;
    if (j < 0 || j >= same.length) return;
    const other = same[j];
    const list = [...state.services];
    const a = list.findIndex((x) => x.id === id), b = list.findIndex((x) => x.id === other.id);
    [list[a], list[b]] = [list[b], list[a]];
    commit({ ...state, services: sortSvc(list) });
  },
  // kategorie
  addCategory(name: string): string | null {
    const n = name.trim();
    if (!n) return 'Wpisz nazwę kategorii.';
    if (state.categories.some((c) => c.name.toLowerCase() === n.toLowerCase())) return 'Taka kategoria już jest.';
    commit({ ...state, categories: [...state.categories, { id: newId('c'), name: n, sort: state.categories.length }] });
    return null;
  },
  renameCategory(id: string, name: string): string | null {
    const n = name.trim();
    if (!n) return 'Nazwa nie może być pusta.';
    commit({ ...state, categories: state.categories.map((c) => (c.id === id ? { ...c, name: n } : c)) });
    return null;
  },
  moveCategory(id: string, dir: -1 | 1) {
    const list = [...state.categories].sort((a, b) => a.sort - b.sort);
    const i = list.findIndex((c) => c.id === id), j = i + dir;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    commit({ ...state, categories: list.map((c, k) => ({ ...c, sort: k })) });
  },
  // usunięcie kategorii nie kasuje masaży — trafiają do „Bez kategorii”
  removeCategory(id: string) {
    commit({ ...state, categories: state.categories.filter((c) => c.id !== id),
      services: state.services.map((s) => (s.categoryId === id ? { ...s, categoryId: null } : s)) });
  },
  // masażyści
  saveTherapist(t: Therapist) {
    const clean = { ...t, name: t.name.trim(), bio: t.bio.trim() };
    const exists = state.therapists.some((x) => x.id === t.id);
    commit({ ...state, therapists: exists ? state.therapists.map((x) => (x.id === t.id ? clean : x)) : [...state.therapists, clean] });
  },
  removeTherapist(id: string) {
    commit({ ...state, therapists: state.therapists.filter((x) => x.id !== id) });
  },
  moveTherapist(id: string, dir: -1 | 1) {
    const list = [...state.therapists];
    const i = list.findIndex((x) => x.id === id), j = i + dir;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    commit({ ...state, therapists: list });
  },
  // „Kto wykonuje ten masaż” — przełączane z poziomu masażu.
  setTherapistDoes(therapistId: string, serviceId: string, on: boolean) {
    const all = state.services.filter((x) => !x.archived).map((x) => x.id);
    commit({ ...state, therapists: state.therapists.map((t) => {
      if (t.id !== therapistId) return t;
      const current = t.allServices ? all : t.serviceIds;
      const next = on ? Array.from(new Set([...current, serviceId])) : current.filter((id) => id !== serviceId);
      const everything = all.every((id) => next.includes(id));
      return { ...t, allServices: everything, serviceIds: everything ? [] : next };
    }) });
  },
  resetToSeed() { commit(structuredClone(seedCatalog)); },
};
