// Katalog masaży, kategorii, masażystów i gabinetów — edytowany przez właściciela w Panelu.
// Tryb live/preview: dane z bazy (funkcje app_catalog / admin_* z migracji 0005), po każdej zmianie świeży odczyt.
// Tryb demo: dane przykładowe w pamięci (+ zapis w przeglądarce), ta sama logika co w bazie.
import { useSyncExternalStore } from 'react';
import { ApiError, call, getMode, myTherapistId, refreshed } from './backend';
import { rooms as demoRooms } from './mock';
import { cleanUnusedPhotos, cleanUnusedTherapistPhotos } from './photos';
import { parseRules, priceAt, type PriceRule } from './price-rules';
import { seedCatalog } from './seed';
import type { OpeningHours, Room } from './slots';
import { cleanCertificates, cleanStrings, type Certificate } from './therapist-extras';

export type Badge = 'new' | 'popular' | 'promo';
export const BADGES: { id: Badge; label: string }[] = [
  { id: 'new', label: 'Nowość' },
  { id: 'popular', label: 'Popularne' },
  { id: 'promo', label: 'Promocja' },
];
export const badgeLabel = (b?: Badge | null) => BADGES.find((x) => x.id === b)?.label;

// providerId (0058): czas, który do wspólnego masażu dodał jeden masażysta — tylko u niego
export type Variant = { id: string; minutes: number; price: number | null; label?: string | null; providerId?: string | null };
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
  providerId?: string | null; // własny masaż masażysty (0058); brak = wspólny, Zapiecka
  photos?: string[]; // ścieżki w koszu „media”; pierwsze = okładka
};
export type ProfileBg = 'app' | 'light' | 'dark' | 'color';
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
  texts?: Record<string, { short: string; description: string }>; // własne opisy wspólnych masaży (0058)
  selfManage?: boolean; // „Sam zarządza swoją ofertą” — przełącznik właściciela (0058)
  profileBg?: ProfileBg; // tło profilu u klienta (0058)
  gallery?: string[]; // photo paths for the gallery on the client card (0074)
  certificates?: Certificate[]; // certificates and trainings (0074)
  specialties?: string[]; // specialties, 2–40 characters each (0074)
  languages?: string[]; // language codes pl, en, de… (0074; names in src/therapist-extras.ts)
};
/** A sauna or another place (jacuzzi…) from Panel → Zasoby (0081). */
export type Sauna = { id: string; name: string; kind: 'sauna' | 'other'; capacity: number };
export type Catalog = { version: number; categories: Category[]; services: Service[]; therapists: Therapist[]; rooms?: Room[]; saunas?: Sauna[]; priceRules?: PriceRule[] };
// the catalog in use always has the lists of price rules (0077) and saunas (0081); [] = none, also from an older database
export type LoadedCatalog = Catalog & { priceRules: PriceRule[]; saunas: Sauna[] };

/** Saunas from app_catalog, in the database order; malformed entries are dropped. */
export function parseSaunas(v: unknown): Sauna[] {
  if (!Array.isArray(v)) return [];
  return (v as (Record<string, unknown> | null)[]).flatMap((s) => (s && s.id && s.name && (s.kind === 'sauna' || s.kind === 'other')
    ? [{ id: String(s.id), name: String(s.name), kind: s.kind, capacity: Number(s.capacity) || 1 }] : []));
}

// ---------- stan ----------
export const demoSaunas: Sauna[] = [{ id: 'sauna-sucha', name: 'Sauna sucha', kind: 'sauna', capacity: 15 }];
const KEY = 'zapiecek.catalog.v1';
function loadDemo(): LoadedCatalog {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    if (raw) {
      const c = JSON.parse(raw) as Catalog;
      if (c.version === seedCatalog.version) return { ...c, rooms: demoRooms, saunas: demoSaunas, priceRules: parseRules(c.priceRules) };
    }
  } catch {}
  return { ...structuredClone(seedCatalog), rooms: demoRooms, saunas: demoSaunas, priceRules: [] };
}

let state: LoadedCatalog = loadDemo();
let loaded = false; // czy dane z bazy już przyszły (live/preview)
const listeners = new Set<() => void>();
function commit(next: LoadedCatalog) {
  state = next;
  if (getMode() === 'demo') {
    try { globalThis.localStorage?.setItem(KEY, JSON.stringify({ ...state, rooms: undefined, saunas: undefined })); } catch {}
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
type ApiCatalog = { categories: Category[]; services: Service[]; therapists: Therapist[]; rooms: Room[]; saunas?: unknown; priceRules?: unknown };
// Prawdziwa aplikacja nie pokazuje danych przykładowych: do czasu wczytania z bazy lista jest pusta.
export function clearCatalog() {
  loaded = false;
  commit({ version: seedCatalog.version, categories: [], services: [], therapists: [], rooms: [], saunas: [], priceRules: [] });
}
let asked = 0, shown = 0; // spóźniona odpowiedź nie cofa nowszego katalogu (ani nie pokazuje ukrytych masaży po wylogowaniu właściciela)
export async function reloadCatalog(includeHidden: boolean) {
  if (getMode() === 'demo') { if (!state.services.length || !state.rooms?.length) commit(loadDemo()); return; }
  const n = ++asked;
  const c = await call<ApiCatalog>('app_catalog', { p_include_hidden: includeHidden });
  if (!c || n < shown) return;
  shown = n;
  loaded = true;
  commit({
    version: seedCatalog.version,
    categories: c.categories ?? [],
    services: (c.services ?? []).map(parseService),
    therapists: (c.therapists ?? []).map((t) => ({ ...t, serviceIds: t.serviceIds ?? [], hours: t.hours ?? undefined,
      prices: Object.fromEntries(Object.entries(t.prices ?? {}).map(([k, v]) => [k, { offered: v.offered !== false, price: v.price == null ? null : Number(v.price) }])),
      // 0074: an older database has no such keys → [] ; malformed entries are dropped
      gallery: cleanStrings(t.gallery), certificates: cleanCertificates(t.certificates), specialties: cleanStrings(t.specialties), languages: cleanStrings(t.languages) })),
    rooms: c.rooms ?? [], // the owner's order (0081): do not sort by name
    saunas: parseSaunas(c.saunas),
    priceRules: parseRules(c.priceRules),
  });
}
const parseService = (s: Service): Service => ({ ...s, photos: s.photos ?? [], variants: (s.variants ?? []).map((v) => ({ ...v, price: v.price == null ? null : Number(v.price) })) });
let lastIncludeHidden = false;
export function setCatalogScope(includeHidden: boolean) { lastIncludeHidden = includeHidden; }
const refresh = () => reloadCatalog(lastIncludeHidden);
/** Fresh read after a change saved outside this file (price rules, src/price-rules-api.ts). */
export const refreshCatalog = refresh;
/** Demo mode only: the rules saved in src/price-rules-api.ts, so that Masaż shows them at once. */
export function setDemoPriceRules(priceRules: PriceRule[]) { if (getMode() === 'demo') commit({ ...state, priceRules }); }
/** Demo mode only: rooms and saunas changed in src/resources.ts, so that Masaż and the rental price list show them at once. */
export function setDemoResources(rooms: Room[], saunas: Sauna[]) { if (getMode() === 'demo') commit({ ...state, rooms, saunas }); }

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
// Własny masaż (0058) wykonuje tylko jego autor, wspólny — każdy, kto go ma na liście.
export const therapistDoes = (t: Therapist, serviceId: string) => {
  const owner = state.services.find((s) => s.id === serviceId)?.providerId;
  return t.active && (owner ? owner === t.id : t.allServices || t.serviceIds.includes(serviceId));
};
// „Masaż Ani · u: Ania” — na listach, gdzie stoją obok siebie masaże wspólne i własne
export const serviceLabel = (s: Service) => { const t = s.providerId ? state.therapists.find((x) => x.id === s.providerId) : null; return t ? `${s.name} · u: ${t.name}` : s.name; };
// Opis masażu u danej osoby: jej własny albo (puste pole) opis Zapiecka.
export const serviceText = (s: Service, t?: Therapist | null) => ({ short: t?.texts?.[s.id]?.short || s.short, description: t?.texts?.[s.id]?.description || s.description });
// Cennik masażysty (0025): brak wpisu = robi ten czas za cenę Zapiecka.
export const offersVariant = (t: Therapist, v: Variant) => (!v.providerId || v.providerId === t.id) && t.prices?.[v.id]?.offered !== false;
export const priceFor = (t: Therapist | null | undefined, v: Variant): number | null => {
  const o = t?.prices?.[v.id];
  return o && o.offered && o.price != null ? Number(o.price) : v.price;
};
// Price on a given day and hour (0077): the base price from the price list + at most one rule. The database counts the same when booking.
export const priceForAt = (t: Therapist | null | undefined, s: Service, v: Variant, at: Date, rules: PriceRule[] = state.priceRules): number | null =>
  priceAt(priceFor(t, v), rules, { providerId: t?.id ?? null, serviceId: s.id, variantId: v.id }, at);
/** Is there any active rule that may change the price of this massage: Zapiecek's or this therapist's (no therapist = Zapiecek's only). */
export const hasRulesFor = (s: Service, rules: PriceRule[], therapistId?: string | null) =>
  rules.some((r) => r.active && (r.providerId === null || r.providerId === therapistId) && (!r.serviceId || r.serviceId === s.id) && (!r.variantId || s.variants.some((v) => v.id === r.variantId)));
// „150 zł” albo „150–190 zł”, gdy ceny różnią się między masażystami (wybór „Dowolna osoba”)
export function priceText(ts: Therapist[], v: Variant) {
  const ps = ts.filter((t) => offersVariant(t, v)).map((t) => priceFor(t, v)).filter((p): p is number => p != null);
  if (!ps.length) return formatPrice(v.price);
  const lo = Math.min(...ps), hi = Math.max(...ps);
  return lo === hi ? formatPrice(lo) : `${lo.toLocaleString('pl-PL')}–${formatPrice(hi)}`;
}

// Walidacja przed zapisem — natychmiastowa podpowiedź (baza sprawdza to samo jeszcze raz).
export function validateService(s: Service, among: Service[] = state.services.filter((x) => (x.providerId ?? null) === (s.providerId ?? null))): string[] {
  const e: string[] = [];
  if (!s.name.trim()) e.push('Wpisz nazwę masażu.');
  if (s.name.trim().length > 60) e.push('Nazwa jest za długa (max 60 znaków).');
  if (s.short.length > 120) e.push('Krótki opis jest za długi (max 120 znaków).');
  if (!s.variants.length) e.push('Dodaj przynajmniej jeden czas trwania.');
  if (s.variants.some((v) => v.minutes < 5 || v.minutes > 480)) e.push('Czas masażu musi być od 5 do 480 minut.');
  if (s.variants.some((v) => Number.isNaN(v.price))) e.push('Nie rozumiem ceny. Wpisz np. 1200 albo 1200,50.');
  if (s.variants.some((v) => v.price != null && v.price < 0)) e.push('Cena nie może być ujemna.');
  const dup = among.find((x) => x.id !== s.id && !x.archived && x.name.trim().toLowerCase() === s.name.trim().toLowerCase());
  if (dup) e.push(`Masaż „${dup.name}” już istnieje.`);
  return e;
}

const live = () => getMode() !== 'demo';
const errText = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : String(e));

// Świeży katalog z bazy po udanym zapisie. Każda akcja nanosi zmianę na ekran sama (tak samo w trybie przykładowym),
// więc bez sieci widać to, co zapisano, a nie stare dane.
const fresh = async () => { if (live()) await refreshed(refresh()); };
const put = <T extends { id: string }>(list: T[], x: T): T[] => (list.some((y) => y.id === x.id) ? list.map((y) => (y.id === x.id ? x : y)) : [...list, x]);
const patchTherapist = (id: string | null | undefined, change: (t: Therapist) => Partial<Therapist>) =>
  commit({ ...state, therapists: state.therapists.map((t) => (t.id === id ? { ...t, ...change(t) } : t)) });
function putDoes(therapistId: string | null | undefined, serviceId: string, on: boolean) {
  const all = state.services.filter((x) => !x.archived).map((x) => x.id);
  patchTherapist(therapistId, (t) => {
    const current = t.allServices ? all : t.serviceIds;
    const next = on ? Array.from(new Set([...current, serviceId])) : current.filter((id) => id !== serviceId);
    const everything = all.every((id) => next.includes(id));
    return { allServices: everything, serviceIds: everything ? [] : next };
  });
}

// ---------- akcje właściciela (w bazie i na ekranie, w trybie demo tylko na ekranie) ----------
export const catalog = {
  async saveService(s: Service): Promise<string> {
    const clean: Service = { ...s, name: s.name.trim(), short: s.short.trim(), description: s.description.trim(),
      variants: [...s.variants].sort((a, b) => a.minutes - b.minutes) };
    const id = live() ? await call<string>('admin_save_service', { p: clean }) : clean.id;
    if (live()) cleanUnusedPhotos();
    commit({ ...state, services: put(state.services, { ...clean, id }) });
    await fresh();
    return id;
  },
  async duplicateService(id: string): Promise<string> {
    const nid = live() ? await call<string>('admin_duplicate_service', { p_id: id }) : newId('s');
    const s = state.services.find((x) => x.id === id);
    if (!s) { await fresh(); return nid; }
    let name = `${s.name} (kopia)`;
    for (let n = 2; state.services.some((x) => !x.archived && x.name.toLowerCase() === name.toLowerCase()); n++) name = `${s.name} (kopia ${n})`;
    const copy: Service = { ...structuredClone(s), id: nid, name, visible: false, badge: null,
      variants: s.variants.map((v) => ({ ...v, id: newId('v') })) };
    const i = state.services.findIndex((x) => x.id === id);
    const list = [...state.services]; list.splice(i + 1, 0, copy);
    commit({ ...state, services: list });
    await fresh();
    return nid;
  },
  async setVisible(id: string, visible: boolean) {
    if (live()) await call('admin_set_service_visible', { p_id: id, p_visible: visible });
    commit({ ...state, services: state.services.map((x) => (x.id === id ? { ...x, visible } : x)) });
    await fresh();
  },
  async archiveService(id: string) {
    if (live()) await call('admin_archive_service', { p_id: id });
    commit({ ...state, services: state.services.map((x) => (x.id === id ? { ...x, archived: true, badge: null } : x)) });
    await fresh();
  },
  async restoreService(id: string) {
    if (live()) await call('admin_restore_service', { p_id: id });
    commit({ ...state, services: state.services.map((x) => (x.id === id ? { ...x, archived: false, visible: false } : x)) });
    await fresh();
  },
  // przesuń w górę/dół w obrębie kategorii
  async moveService(id: string, dir: -1 | 1) {
    if (live()) await call('admin_move_service', { p_id: id, p_dir: dir });
    const s = state.services.find((x) => x.id === id);
    const same = state.services.filter((x) => x.categoryId === s?.categoryId && !x.archived);
    const other = same[same.findIndex((x) => x.id === id) + dir];
    if (other) {
      const list = [...state.services];
      const a = list.findIndex((x) => x.id === id), b = list.findIndex((x) => x.id === other.id);
      [list[a], list[b]] = [list[b], list[a]];
      commit({ ...state, services: list });
    }
    await fresh();
  },
  // kategorie — zwracają komunikat błędu albo null
  async addCategory(name: string): Promise<string | null> {
    const n = name.trim();
    if (!n) return 'Wpisz nazwę kategorii.';
    let id = newId('c');
    if (live()) {
      try { id = await call<string>('admin_save_category', { p: { name: n } }); } catch (e) { return errText(e); }
    } else if (state.categories.some((c) => c.name.toLowerCase() === n.toLowerCase())) return 'Taka kategoria już jest.';
    commit({ ...state, categories: [...state.categories, { id, name: n, sort: state.categories.length }] });
    await fresh();
    return null;
  },
  async renameCategory(id: string, name: string): Promise<string | null> {
    const n = name.trim();
    if (!n) return 'Nazwa nie może być pusta.';
    if (live()) {
      try { await call('admin_save_category', { p: { id, name: n } }); } catch (e) { return errText(e); }
    }
    commit({ ...state, categories: state.categories.map((c) => (c.id === id ? { ...c, name: n } : c)) });
    await fresh();
    return null;
  },
  async moveCategory(id: string, dir: -1 | 1) {
    if (live()) await call('admin_move_category', { p_id: id, p_dir: dir });
    const list = [...state.categories].sort((a, b) => a.sort - b.sort);
    const i = list.findIndex((c) => c.id === id), j = i + dir;
    if (j >= 0 && j < list.length) {
      [list[i], list[j]] = [list[j], list[i]];
      commit({ ...state, categories: list.map((c, k) => ({ ...c, sort: k })) });
    }
    await fresh();
  },
  // usunięcie kategorii nie kasuje masaży — trafiają do „Bez kategorii”
  async removeCategory(id: string) {
    if (live()) await call('admin_delete_category', { p_id: id });
    commit({ ...state, categories: state.categories.filter((c) => c.id !== id),
      services: state.services.map((s) => (s.categoryId === id ? { ...s, categoryId: null } : s)) });
    await fresh();
  },
  // masażyści
  async saveTherapist(t: Therapist): Promise<string> {
    const clean = { ...t, name: t.name.trim(), bio: t.bio.trim() };
    const id = live() ? await call<string>('admin_save_therapist', { p: clean }) : clean.id;
    commit({ ...state, therapists: put(state.therapists, { ...clean, id }) });
    await fresh();
    return id;
  },
  /** Zmiana z Panelu: świeża osoba z bazy + tylko pola ruszone na ekranie. Do bazy idzie całość, bo brak pola znaczy tam wartość domyślną. */
  async editTherapist(id: string, change: Partial<Therapist>): Promise<string> {
    if (live()) await refresh();
    const t = state.therapists.find((x) => x.id === id);
    if (!t) throw new ApiError('Nie ma już tej osoby na liście.');
    return catalog.saveTherapist({ ...t, ...change });
  },
  // 'deleted' albo 'deactivated' (masażysta z historią wizyt jest tylko wyłączany)
  async removeTherapist(id: string): Promise<string> {
    const r = live() ? await call<string>('admin_delete_therapist', { p_id: id }) : 'deleted';
    if (r === 'deactivated') patchTherapist(id, () => ({ active: false, accountEmail: null })); // 0089: konto odłączone
    else commit({ ...state, therapists: state.therapists.filter((x) => x.id !== id) });
    await fresh();
    return r;
  },
  async moveTherapist(id: string, dir: -1 | 1) {
    if (live()) await call('admin_move_therapist', { p_id: id, p_dir: dir });
    const list = [...state.therapists];
    const i = list.findIndex((x) => x.id === id), j = i + dir;
    if (j >= 0 && j < list.length) {
      [list[i], list[j]] = [list[j], list[i]];
      commit({ ...state, therapists: list });
    }
    await fresh();
  },
  // „Kto wykonuje ten masaż” — przełączane z poziomu masażu.
  async setTherapistDoes(therapistId: string, serviceId: string, on: boolean) {
    if (live()) await call('admin_set_therapist_does', { p_therapist: therapistId, p_service: serviceId, p_on: on });
    putDoes(therapistId, serviceId, on);
    await fresh();
  },
  // Powiązanie masażysty z kontem, które założył w aplikacji (pusty e-mail = odłącz). 'linked' | 'unlinked'
  async linkTherapistAccount(id: string, email: string): Promise<string> {
    const e = email.trim();
    const r = live() ? await call<string>('admin_link_therapist_account', { p_therapist: id, p_email: e }) : e ? 'linked' : 'unlinked';
    patchTherapist(id, () => ({ accountEmail: e || null }));
    await fresh();
    return r;
  },
  // „Sam zarządza swoją ofertą” (0058)
  async setTherapistSelf(id: string, on: boolean) {
    if (live()) await call('admin_set_therapist_self', { p_id: id, p_on: on });
    patchTherapist(id, () => ({ selfManage: on }));
    await fresh();
  },
  resetToSeed() { if (!live()) commit({ ...structuredClone(seedCatalog), rooms: demoRooms, saunas: demoSaunas, priceRules: [] }); },
};

// Własne masaże, opisy i czasy masażysty (0058). `who` = id masażysty tylko wtedy, gdy zmienia je właściciel.
const whoArg = (who?: string) => (who ? { id: who } : {});
const noDemo = () => { if (!live()) throw new ApiError('W trybie przykładowym nie da się zmieniać własnych masaży.', 'demo'); };
export const ownServices = {
  async list(who?: string): Promise<Service[]> {
    if (!live()) return state.services.filter((s) => !!s.providerId && (!who || s.providerId === who));
    return ((await call<Service[]>('therapist_services', { p: whoArg(who) })) ?? []).map(parseService);
  },
  async save(who: string | undefined, s: Service): Promise<string> {
    noDemo();
    const id = await call<string>('therapist_save_service', { p: { ...whoArg(who), service: { ...s, name: s.name.trim(), short: s.short.trim(), description: s.description.trim() } } });
    cleanUnusedTherapistPhotos();
    await fresh();
    return id;
  },
  async action(who: string | undefined, serviceId: string, action: 'show' | 'hide' | 'delete' | 'restore' | 'duplicate' | 'up' | 'down'): Promise<string> {
    noDemo();
    const r = await call<string>('therapist_service_action', { p: { ...whoArg(who), serviceId, action } });
    await fresh();
    return r;
  },
  async saveText(who: string | undefined, x: { serviceId: string; short: string; description: string }) { noDemo(); await call('therapist_save_text', { p: { ...whoArg(who), ...x } }); await fresh(); },
  async saveVariant(who: string | undefined, x: { serviceId: string; variantId?: string; minutes: number; price: number }) { noDemo(); await call('therapist_save_variant', { p: { ...whoArg(who), ...x } }); await fresh(); },
  async removeVariant(who: string | undefined, serviceId: string, variantId: string) { noDemo(); await call('therapist_save_variant', { p: { ...whoArg(who), serviceId, variantId, remove: true } }); await fresh(); },
};

// Czyj wpis zmieniają funkcje bez podanej osoby: w bazie zalogowany masażysta, w trybie przykładowym pierwszy z listy.
const whose = (therapistId?: string) => therapistId ?? (live() ? myTherapistId() : state.therapists[0]?.id);

// Cennik masażysty (0025): robię / nie robię masażu i — dla każdego czasu — robię / nie robię + własna cena (null = cena Zapiecka).
export async function setTherapistService(therapistId: string | undefined, serviceId: string, on: boolean) {
  if (live()) await call('therapist_set_service', { p: { ...(therapistId ? { id: therapistId } : {}), serviceId, on } });
  putDoes(whose(therapistId), serviceId, on);
  await fresh();
}
export async function setTherapistPrice(therapistId: string | undefined, variantId: string, offered: boolean, price: number | null) {
  if (live()) await call('therapist_set_price', { p: { ...(therapistId ? { id: therapistId } : {}), variantId, offered, price } });
  else if (price != null && (!(price >= 0) || price > 5000)) throw new ApiError('Cena od 0 do 5000 zł.', 'demo');
  patchTherapist(whose(therapistId), (t) => {
    const prices = { ...(t.prices ?? {}) };
    if (offered && price == null) delete prices[variantId]; else prices[variantId] = { offered, price: offered ? price : null };
    return { prices };
  });
  await fresh();
}

// Profil masażysty („mały kraj”, migracja 0024): masażysta zapisuje swój, właściciel — każdy (z id).
// Tylko podane pola; photoPath / coverPath = null usuwa zdjęcie.
// gallery / certificates / specialties / languages (0074): whole lists, a missing key leaves the list unchanged.
export type ProfilePatch = { id?: string; name?: string; bio?: string; about?: string; color?: string; photoPath?: string | null; coverPath?: string | null; bg?: ProfileBg;
  gallery?: string[]; certificates?: Certificate[]; specialties?: string[]; languages?: string[] };
export async function saveTherapistProfile(p: ProfilePatch) {
  if (live()) await call('therapist_save_profile', { p });
  patchTherapist(whose(p.id), () => ({
    ...(p.name !== undefined ? { name: p.name.trim() } : {}),
    ...(p.bio !== undefined ? { bio: p.bio.trim() } : {}),
    ...(p.about !== undefined ? { about: p.about.trim() } : {}),
    ...(p.color !== undefined ? { color: p.color.toUpperCase() } : {}),
    ...(p.bg !== undefined ? { profileBg: p.bg } : {}),
    ...(p.photoPath !== undefined ? { photo: p.photoPath } : {}),
    ...(p.coverPath !== undefined ? { cover: p.coverPath } : {}),
    ...(p.gallery !== undefined ? { gallery: [...p.gallery] } : {}),
    ...(p.certificates !== undefined ? { certificates: p.certificates.map((c) => ({ ...c, name: c.name.trim() })) } : {}),
    ...(p.specialties !== undefined ? { specialties: p.specialties.map((s) => s.trim()) } : {}),
    ...(p.languages !== undefined ? { languages: [...p.languages] } : {}),
  }));
  await fresh();
}
