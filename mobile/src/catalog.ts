// Katalog masaży, kategorii, masażystów i gabinetów — edytowany przez właściciela w Panelu.
// Tryb live/preview: dane z bazy (funkcje app_catalog / admin_* z migracji 0005), po każdej zmianie świeży odczyt.
// Tryb demo: dane przykładowe w pamięci (+ zapis w przeglądarce), ta sama logika co w bazie.
import { useSyncExternalStore } from 'react';
import { ApiError, call, getMode } from './backend';
import { rooms as demoRooms } from './mock';
import { seedCatalog } from './seed';
import type { OpeningHours, Room } from './slots';

export type Badge = 'new' | 'popular' | 'promo';
export const BADGES: { id: Badge; label: string }[] = [
  { id: 'new', label: 'Nowość' },
  { id: 'popular', label: 'Popularne' },
  { id: 'promo', label: 'Promocja' },
];
export const badgeLabel = (b?: Badge | null) => BADGES.find((x) => x.id === b)?.label;

export type Variant = { id: string; minutes: number; price: number | null; label?: string | null };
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
  hours?: Partial<OpeningHours> | null; // stałe godziny tygodniowe
  accountEmail?: string | null; // konto do logowania (widzi tylko właściciel i sam masażysta)
  about?: string; // dłuższy opis „o mnie” (migracja 0024)
  photo?: string | null; // ścieżka w koszu „media” (adres: src/media.ts → mediaUrl)
  cover?: string | null; // zdjęcie w tle profilu
  prices?: Record<string, { price: number | null; offered: boolean }>; // cennik masażysty (0025): tylko różnice od cennika Zapiecka
};
export type Catalog = { version: number; categories: Category[]; services: Service[]; therapists: Therapist[]; rooms?: Room[] };

// ---------- stan ----------
const KEY = 'zapiecek.catalog.v1';
function loadDemo(): Catalog {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    if (raw) {
      const c = JSON.parse(raw) as Catalog;
      if (c.version === seedCatalog.version) return { ...c, rooms: demoRooms };
    }
  } catch {}
  return { ...structuredClone(seedCatalog), rooms: demoRooms };
}

let state: Catalog = loadDemo();
let loaded = false; // czy dane z bazy już przyszły (live/preview)
const listeners = new Set<() => void>();
function commit(next: Catalog) {
  state = next;
  if (getMode() === 'demo') {
    try { globalThis.localStorage?.setItem(KEY, JSON.stringify({ ...state, rooms: undefined })); } catch {}
  }
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useCatalog = () => useSyncExternalStore(subscribe, () => state, () => state);
export const getCatalog = () => state;
export const isCatalogLoaded = () => loaded || getMode() === 'demo';
export const roomsOf = (c: Catalog) => c.rooms ?? demoRooms;

export const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

// Odczyt z bazy. includeHidden: panel właściciela (ukryte i zarchiwizowane też).
type ApiCatalog = { categories: Category[]; services: Service[]; therapists: Therapist[]; rooms: Room[] };
// Prawdziwa aplikacja nie pokazuje danych przykładowych: do czasu wczytania z bazy lista jest pusta.
export function clearCatalog() {
  loaded = false;
  commit({ version: seedCatalog.version, categories: [], services: [], therapists: [], rooms: [] });
}
export async function reloadCatalog(includeHidden: boolean) {
  if (getMode() === 'demo') { if (!state.services.length || !state.rooms?.length) commit(loadDemo()); return; }
  const c = await call<ApiCatalog>('app_catalog', { p_include_hidden: includeHidden });
  if (!c) return;
  loaded = true;
  commit({
    version: seedCatalog.version,
    categories: c.categories ?? [],
    services: (c.services ?? []).map((s) => ({ ...s, variants: s.variants ?? [] })),
    therapists: (c.therapists ?? []).map((t) => ({ ...t, serviceIds: t.serviceIds ?? [], hours: t.hours ?? undefined,
      prices: Object.fromEntries(Object.entries(t.prices ?? {}).map(([k, v]) => [k, { offered: v.offered !== false, price: v.price == null ? null : Number(v.price) }])) })),
    rooms: c.rooms ?? [],
  });
}
let lastIncludeHidden = false;
export function setCatalogScope(includeHidden: boolean) { lastIncludeHidden = includeHidden; }
const refresh = () => reloadCatalog(lastIncludeHidden);

// ---------- reguły ----------
export const isBookable = (s: Service) => !s.archived && s.visible !== false && s.variants.length > 0;
// Najniższa cena masażu; z listą masażystów — z ich cennikami (0025), tylko u tych, którzy go robią.
export const minPrice = (s: Service, ts?: Therapist[]) => {
  const who = ts?.filter((t) => therapistDoes(t, s.id));
  const p = (who?.length
    ? s.variants.flatMap((v) => who.filter((t) => offersVariant(t, v)).map((t) => priceFor(t, v)))
    : s.variants.map((v) => v.price)).filter((x): x is number => x != null);
  return p.length ? Math.min(...p) : null;
};
export const formatPrice = (p: number | null) => (p == null ? 'cena do ustalenia' : `${Number(p).toLocaleString('pl-PL')} zł`);
export const variantLabel = (v: Variant) => (v.label ? `${v.label} · ${v.minutes} min` : `${v.minutes} min`);
export const therapistDoes = (t: Therapist, serviceId: string) => t.active && (t.allServices || t.serviceIds.includes(serviceId));
// Cennik masażysty (0025): brak wpisu = robi ten czas za cenę Zapiecka.
export const offersVariant = (t: Therapist, v: Variant) => t.prices?.[v.id]?.offered !== false;
export const priceFor = (t: Therapist | null | undefined, v: Variant): number | null => {
  const o = t?.prices?.[v.id];
  return o && o.offered && o.price != null ? Number(o.price) : v.price;
};
// „150 zł” albo „150–190 zł”, gdy ceny różnią się między masażystami (wybór „Dowolna osoba”)
export function priceText(ts: Therapist[], v: Variant) {
  const ps = ts.filter((t) => offersVariant(t, v)).map((t) => priceFor(t, v)).filter((p): p is number => p != null);
  if (!ps.length) return formatPrice(v.price);
  const lo = Math.min(...ps), hi = Math.max(...ps);
  return lo === hi ? formatPrice(lo) : `${lo.toLocaleString('pl-PL')}–${formatPrice(hi)}`;
}

// Walidacja przed zapisem — natychmiastowa podpowiedź (baza sprawdza to samo jeszcze raz).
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

const live = () => getMode() !== 'demo';
const errText = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : String(e));

// ---------- akcje właściciela (async: w bazie albo lokalnie w trybie demo) ----------
export const catalog = {
  async saveService(s: Service): Promise<string> {
    const clean: Service = { ...s, name: s.name.trim(), short: s.short.trim(), description: s.description.trim(),
      variants: [...s.variants].sort((a, b) => a.minutes - b.minutes) };
    if (live()) {
      const id = await call<string>('admin_save_service', { p: clean });
      await refresh();
      return id;
    }
    const exists = state.services.some((x) => x.id === s.id);
    commit({ ...state, services: exists ? state.services.map((x) => (x.id === s.id ? clean : x)) : [...state.services, clean] });
    return clean.id;
  },
  async duplicateService(id: string): Promise<string> {
    if (live()) {
      const nid = await call<string>('admin_duplicate_service', { p_id: id });
      await refresh();
      return nid;
    }
    const s = state.services.find((x) => x.id === id)!;
    let name = `${s.name} (kopia)`;
    for (let n = 2; state.services.some((x) => !x.archived && x.name.toLowerCase() === name.toLowerCase()); n++) name = `${s.name} (kopia ${n})`;
    const copy: Service = { ...structuredClone(s), id: newId('s'), name, visible: false, badge: null,
      variants: s.variants.map((v) => ({ ...v, id: newId('v') })) };
    const i = state.services.findIndex((x) => x.id === id);
    const list = [...state.services]; list.splice(i + 1, 0, copy);
    commit({ ...state, services: list });
    return copy.id;
  },
  async setVisible(id: string, visible: boolean) {
    if (live()) { await call('admin_set_service_visible', { p_id: id, p_visible: visible }); return refresh(); }
    commit({ ...state, services: state.services.map((x) => (x.id === id ? { ...x, visible } : x)) });
  },
  async archiveService(id: string) {
    if (live()) { await call('admin_archive_service', { p_id: id }); return refresh(); }
    commit({ ...state, services: state.services.map((x) => (x.id === id ? { ...x, archived: true, badge: null } : x)) });
  },
  async restoreService(id: string) {
    if (live()) { await call('admin_restore_service', { p_id: id }); return refresh(); }
    commit({ ...state, services: state.services.map((x) => (x.id === id ? { ...x, archived: false, visible: false } : x)) });
  },
  // przesuń w górę/dół w obrębie kategorii
  async moveService(id: string, dir: -1 | 1) {
    if (live()) { await call('admin_move_service', { p_id: id, p_dir: dir }); return refresh(); }
    const s = state.services.find((x) => x.id === id)!;
    const same = state.services.filter((x) => x.categoryId === s.categoryId && !x.archived);
    const j = same.findIndex((x) => x.id === id) + dir;
    if (j < 0 || j >= same.length) return;
    const other = same[j];
    const list = [...state.services];
    const a = list.findIndex((x) => x.id === id), b = list.findIndex((x) => x.id === other.id);
    [list[a], list[b]] = [list[b], list[a]];
    commit({ ...state, services: list });
  },
  // kategorie — zwracają komunikat błędu albo null
  async addCategory(name: string): Promise<string | null> {
    const n = name.trim();
    if (!n) return 'Wpisz nazwę kategorii.';
    if (live()) {
      try { await call('admin_save_category', { p: { name: n } }); await refresh(); return null; } catch (e) { return errText(e); }
    }
    if (state.categories.some((c) => c.name.toLowerCase() === n.toLowerCase())) return 'Taka kategoria już jest.';
    commit({ ...state, categories: [...state.categories, { id: newId('c'), name: n, sort: state.categories.length }] });
    return null;
  },
  async renameCategory(id: string, name: string): Promise<string | null> {
    const n = name.trim();
    if (!n) return 'Nazwa nie może być pusta.';
    if (live()) {
      try { await call('admin_save_category', { p: { id, name: n } }); await refresh(); return null; } catch (e) { return errText(e); }
    }
    commit({ ...state, categories: state.categories.map((c) => (c.id === id ? { ...c, name: n } : c)) });
    return null;
  },
  async moveCategory(id: string, dir: -1 | 1) {
    if (live()) { await call('admin_move_category', { p_id: id, p_dir: dir }); return refresh(); }
    const list = [...state.categories].sort((a, b) => a.sort - b.sort);
    const i = list.findIndex((c) => c.id === id), j = i + dir;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    commit({ ...state, categories: list.map((c, k) => ({ ...c, sort: k })) });
  },
  // usunięcie kategorii nie kasuje masaży — trafiają do „Bez kategorii”
  async removeCategory(id: string) {
    if (live()) { await call('admin_delete_category', { p_id: id }); return refresh(); }
    commit({ ...state, categories: state.categories.filter((c) => c.id !== id),
      services: state.services.map((s) => (s.categoryId === id ? { ...s, categoryId: null } : s)) });
  },
  // masażyści
  async saveTherapist(t: Therapist): Promise<string> {
    const clean = { ...t, name: t.name.trim(), bio: t.bio.trim() };
    if (live()) {
      const id = await call<string>('admin_save_therapist', { p: clean });
      await refresh();
      return id;
    }
    const exists = state.therapists.some((x) => x.id === t.id);
    commit({ ...state, therapists: exists ? state.therapists.map((x) => (x.id === t.id ? clean : x)) : [...state.therapists, clean] });
    return clean.id;
  },
  // 'deleted' albo 'deactivated' (masażysta z historią wizyt jest tylko wyłączany)
  async removeTherapist(id: string): Promise<string> {
    if (live()) { const r = await call<string>('admin_delete_therapist', { p_id: id }); await refresh(); return r; }
    commit({ ...state, therapists: state.therapists.filter((x) => x.id !== id) });
    return 'deleted';
  },
  async moveTherapist(id: string, dir: -1 | 1) {
    if (live()) { await call('admin_move_therapist', { p_id: id, p_dir: dir }); return refresh(); }
    const list = [...state.therapists];
    const i = list.findIndex((x) => x.id === id), j = i + dir;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    commit({ ...state, therapists: list });
  },
  // „Kto wykonuje ten masaż” — przełączane z poziomu masażu.
  async setTherapistDoes(therapistId: string, serviceId: string, on: boolean) {
    if (live()) { await call('admin_set_therapist_does', { p_therapist: therapistId, p_service: serviceId, p_on: on }); return refresh(); }
    const all = state.services.filter((x) => !x.archived).map((x) => x.id);
    commit({ ...state, therapists: state.therapists.map((t) => {
      if (t.id !== therapistId) return t;
      const current = t.allServices ? all : t.serviceIds;
      const next = on ? Array.from(new Set([...current, serviceId])) : current.filter((id) => id !== serviceId);
      const everything = all.every((id) => next.includes(id));
      return { ...t, allServices: everything, serviceIds: everything ? [] : next };
    }) });
  },
  // Powiązanie masażysty z kontem, które założył w aplikacji (pusty e-mail = odłącz). 'linked' | 'unlinked'
  async linkTherapistAccount(id: string, email: string): Promise<string> {
    if (live()) {
      const r = await call<string>('admin_link_therapist_account', { p_therapist: id, p_email: email.trim() });
      await refresh();
      return r;
    }
    const e = email.trim();
    commit({ ...state, therapists: state.therapists.map((t) => (t.id === id ? { ...t, accountEmail: e || null } : t)) });
    return e ? 'linked' : 'unlinked';
  },
  resetToSeed() { if (!live()) commit({ ...structuredClone(seedCatalog), rooms: demoRooms }); },
};

// Cennik masażysty (0025): robię / nie robię masażu i — dla każdego czasu — robię / nie robię + własna cena (null = cena Zapiecka).
export async function setTherapistService(therapistId: string | undefined, serviceId: string, on: boolean) {
  if (live()) { await call('therapist_set_service', { p: { ...(therapistId ? { id: therapistId } : {}), serviceId, on } }); return refresh(); }
  return catalog.setTherapistDoes(therapistId ?? state.therapists[0].id, serviceId, on);
}
export async function setTherapistPrice(therapistId: string | undefined, variantId: string, offered: boolean, price: number | null) {
  if (live()) { await call('therapist_set_price', { p: { ...(therapistId ? { id: therapistId } : {}), variantId, offered, price } }); return refresh(); }
  if (price != null && (!(price >= 0) || price > 5000)) throw new ApiError('Cena od 0 do 5000 zł.', 'demo');
  commit({ ...state, therapists: state.therapists.map((t) => {
    if (t.id !== (therapistId ?? state.therapists[0].id)) return t;
    const prices = { ...(t.prices ?? {}) };
    if (offered && price == null) delete prices[variantId]; else prices[variantId] = { offered, price: offered ? price : null };
    return { ...t, prices };
  }) });
}

// Profil masażysty („mały kraj”, migracja 0024): masażysta zapisuje swój, właściciel — każdy (z id).
// Tylko podane pola; photoPath / coverPath = null usuwa zdjęcie.
export type ProfilePatch = { id?: string; name?: string; bio?: string; about?: string; color?: string; photoPath?: string | null; coverPath?: string | null };
export async function saveTherapistProfile(p: ProfilePatch) {
  if (live()) { await call('therapist_save_profile', { p }); return refresh(); }
  const id = p.id ?? state.therapists[0]?.id;
  commit({ ...state, therapists: state.therapists.map((t) => (t.id !== id ? t : {
    ...t,
    ...(p.name !== undefined ? { name: p.name.trim() } : {}),
    ...(p.bio !== undefined ? { bio: p.bio.trim() } : {}),
    ...(p.about !== undefined ? { about: p.about.trim() } : {}),
    ...(p.color !== undefined ? { color: p.color.toUpperCase() } : {}),
    ...(p.photoPath !== undefined ? { photo: p.photoPath } : {}),
    ...(p.coverPath !== undefined ? { cover: p.coverPath } : {}),
  })) });
}
