// Ustawienia aplikacji od właściciela (migracja 0071, „edycja na maxa”, partia 2): teksty, marka i przełączniki funkcji.
// Baza trzyma tylko to, co właściciel zmienił (app_config / admin_save_config); wartości domyślne są tutaj, więc stara baza
// i tryb przykładowy działają bez zmian. Kopia ostatnich ustawień leży w telefonie (boot-store), żeby zakładki i logo były
// właściwe od pierwszego rysowania. Czyste funkcje testuje tests/app-config.test.mjs.
import { useSyncExternalStore } from 'react';
import { call, getMode } from './backend';
import { parseBookingForm, type BookingForm } from './booking-form';
import { readBootJson, writeBootJson } from './boot-store';

// ===== Funkcje (przełączniki) =====
export type FeatureKey = 'wydarzenia' | 'wynajem' | 'blog' | 'forum' | 'bony' | 'karnety' | 'dukaty' | 'promocje';
export type Features = Record<FeatureKey, boolean>;
export const FEATURE_LIST: { key: FeatureKey; label: string; hint: string }[] = [
  { key: 'wydarzenia', label: 'Wydarzenia saunowe', hint: 'Zakładka Wydarzenia, karta na Start i bilety. W Panelu: Wydarzenia i Rodzaje wydarzeń.' },
  { key: 'wynajem', label: 'Sauna na wyłączność', hint: 'Zakładka Wynajem, karta na Start, kalkulator i prośby o wynajem. W Panelu: cennik wynajmu.' },
  { key: 'blog', label: 'Blog (wiedza)', hint: 'Zakładka Blog z artykułami. W Panelu: Blog — wiedza.' },
  { key: 'forum', label: 'Forum', hint: 'Rozmowy gości: karta w Blogu i skrót na Start. W Panelu: Forum.' },
  { key: 'bony', label: 'Bony podarunkowe', hint: 'Sklep z bonami, Moje bony, skrót na Start. W Panelu: Bony.' },
  { key: 'karnety', label: 'Karnety', hint: 'Sklep z karnetami, Moje karnety, skrót na Start. W Panelu: Karnety.' },
  { key: 'dukaty', label: 'Program lojalnościowy', hint: 'Portfel z dukatami i kartą wizyt na Start i w Koncie. W Panelu: Program lojalnościowy.' },
  { key: 'promocje', label: 'Promocje', hint: 'Karty promocji na Start i rezerwacja pakietów. W Panelu: Promocje.' },
];
export const FEATURE_DEFAULTS: Features = { wydarzenia: true, wynajem: true, blog: true, forum: true, bony: true, karnety: true, dukaty: true, promocje: true };

// Która funkcja odpowiada za ekran pod tym adresem (null = zawsze dostępny). Używane przy skrótach, kafelkach i kartach.
const ROUTE_FEATURES: [RegExp, FeatureKey][] = [
  [/wydarze|goscie/, 'wydarzenia'], [/wynajem|wylacznosc/, 'wynajem'], [/\/bon|moje-bony/, 'bony'], [/karnet/, 'karnety'],
  [/portfel|lojalnosc|dukaty|kampania/, 'dukaty'], [/lawka|forum/, 'forum'], [/wiedza|artykul|blog/, 'blog'], [/promocj/, 'promocje'],
];
export function featureForRoute(to: string): FeatureKey | null {
  const path = to.toLowerCase().split('?')[0];
  return ROUTE_FEATURES.find(([re]) => re.test(path))?.[1] ?? null;
}
/** Czy ekran pod tym adresem jest włączony (adresy bez przypisanej funkcji zawsze tak). */
export function routeOn(features: Features, to: string): boolean {
  const f = featureForRoute(to);
  return f ? features[f] : true;
}

// ===== Marka =====
export type LogoBg = 'cream' | 'dark' | 'app';
export type Brand = { name: string; tagline: string; logoPath: string | null; heroPath: string | null; logoBg: LogoBg; logoOn: boolean; heroOn: boolean };
export const BRAND_DEFAULTS: Brand = { name: 'Sauna Zapiecek', tagline: 'Para z Serca', logoPath: null, heroPath: null, logoBg: 'cream', logoOn: true, heroOn: true };
export const LOGO_BG_LIST: { key: LogoBg; label: string }[] = [{ key: 'cream', label: 'Krem (jak w logo)' }, { key: 'dark', label: 'Ciemne' }, { key: 'app', label: 'Jak w aplikacji' }];

// ===== Teksty =====
export type TextGroup = 'zakladki' | 'start' | 'ekrany' | 'lojalnosc';
export type TextDef = { key: string; label: string; def: string; max: number; group: TextGroup; hint?: string };
export const TEXT_GROUPS: { id: TextGroup; title: string; hint: string }[] = [
  { id: 'zakladki', title: 'Zakładki na dole', hint: 'Krótko: na wąskim telefonie jest 6–7 zakładek obok siebie.' },
  { id: 'start', title: 'Ekran Start', hint: 'Powitanie u góry, nad kartami.' },
  { id: 'ekrany', title: 'Nagłówki i podpisy ekranów', hint: 'To, co klient czyta na górze zakładek.' },
  { id: 'lojalnosc', title: 'Program lojalnościowy: nazwa punktów', hint: 'Trzy formy, jak „1 dukat / 2 dukaty / 5 dukatów”, i nazwa programu w nagłówkach.' },
];
export const TEXTS: TextDef[] = [
  { key: 'tab.start', label: 'Zakładka Start', def: 'Start', max: 14, group: 'zakladki' },
  { key: 'tab.wydarzenia', label: 'Zakładka Wydarzenia', def: 'Wydarzenia', max: 14, group: 'zakladki' },
  { key: 'tab.wynajem', label: 'Zakładka Wynajem', def: 'Wynajem', max: 14, group: 'zakladki' },
  { key: 'tab.masaz', label: 'Zakładka Masaż', def: 'Masaż', max: 14, group: 'zakladki' },
  { key: 'tab.blog', label: 'Zakładka Blog', def: 'Blog', max: 14, group: 'zakladki' },
  { key: 'tab.konto', label: 'Zakładka Konto', def: 'Konto', max: 14, group: 'zakladki' },
  { key: 'tab.panel', label: 'Zakładka Panel (obsługa)', def: 'Panel', max: 14, group: 'zakladki' },
  { key: 'home.hello', label: 'Mały napis nad powitaniem', def: 'Dzień dobry', max: 40, group: 'start' },
  { key: 'home.greeting', label: 'Powitanie', def: 'Witaj w Zapiecku', max: 60, group: 'start' },
  { key: 'home.subtitle', label: 'Napis pod powitaniem', def: 'Studzianki · ul. Podgórna 11', max: 80, group: 'start', hint: 'np. adres albo godziny otwarcia' },
  { key: 'masaz.title', label: 'Masaż: nagłówek', def: 'Masaż', max: 30, group: 'ekrany' },
  { key: 'masaz.cta', label: 'Masaż: duży przycisk', def: 'Zarezerwuj masaż ›', max: 40, group: 'ekrany' },
  { key: 'masaz.ctaHint', label: 'Masaż: podpis pod przyciskiem', def: 'Wybierz masaż, osobę, dzień i godzinę', max: 100, group: 'ekrany' },
  { key: 'wydarzenia.title', label: 'Wydarzenia: nagłówek', def: 'Wydarzenia saunowe', max: 40, group: 'ekrany' },
  { key: 'wydarzenia.intro', label: 'Wydarzenia: podpis', def: 'Noce saunowe, ceremonie, warsztaty — zarezerwuj miejsce', max: 120, group: 'ekrany' },
  { key: 'wynajem.title', label: 'Wynajem: nagłówek', def: 'Sauna na wyłączność', max: 40, group: 'ekrany' },
  { key: 'blog.title', label: 'Blog: nagłówek', def: 'Blog', max: 30, group: 'ekrany' },
  { key: 'blog.forumTitle', label: 'Blog: karta Forum', def: '💬 Forum — rozmowy gości', max: 50, group: 'ekrany' },
  { key: 'blog.forumHint', label: 'Blog: podpis karty Forum', def: 'Zapytaj, podziel się wrażeniami, podrzuć pomysł Zapieckowi ›', max: 120, group: 'ekrany' },
  { key: 'blog.section', label: 'Blog: tytuł listy artykułów', def: 'Wiedza', max: 30, group: 'ekrany' },
  { key: 'blog.intro', label: 'Blog: podpis listy', def: 'Jak saunować, przeciwwskazania, ceremonie i masaże', max: 120, group: 'ekrany' },
  { key: 'konto.title', label: 'Konto: nagłówek', def: 'Konto', max: 30, group: 'ekrany' },
  { key: 'kontakt.telefon', label: 'Telefon do nas', def: '793 463 105', max: 20, group: 'ekrany', hint: 'Klient dzwoni jednym dotknięciem, np. gdy minął termin odwołania. Wpisz „brak”, żeby numeru nie pokazywać.' },
  { key: 'dukaty.one', label: 'Jeden punkt (1 …)', def: 'dukat', max: 20, group: 'lojalnosc' },
  { key: 'dukaty.few', label: 'Kilka punktów (2, 3, 4 …)', def: 'dukaty', max: 20, group: 'lojalnosc' },
  { key: 'dukaty.many', label: 'Wiele punktów (5, 10, 100 …)', def: 'dukatów', max: 20, group: 'lojalnosc' },
  { key: 'dukaty.program', label: 'Nazwa programu', def: 'Dukaty', max: 30, group: 'lojalnosc', hint: 'np. „Program Dukaty” na karcie w aplikacji' },
];
export const TEXT_DEFAULTS: Record<string, string> = Object.fromEntries(TEXTS.map((t) => [t.key, t.def]));

// ===== Dokumenty: wygląd PDF bonu i regulamin karnetów (W11) =====
export type Documents = { voucherLogoOn: boolean; voucherHeadline: string; voucherFooter: string; voucherAccent: string; passRules: string };
export const DOCUMENTS_DEFAULTS: Documents = {
  voucherLogoOn: true, voucherHeadline: 'BON PODARUNKOWY',
  voucherFooter: 'ul. Podgórna 11, 16-010 Studzianki · termin zarezerwujesz w aplikacji albo telefonicznie',
  voucherAccent: '#9A5F24', passRules: '',
};
const HEX = /^#[0-9A-Fa-f]{6}$/;

// ===== Stan =====
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const str = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() && v.trim().length <= max ? v.trim() : null);
const MEDIA = /^site\/[A-Za-z0-9_/.-]{1,200}\.(jpe?g|png|webp)$/;
const media = (v: unknown): string | null => (typeof v === 'string' && MEDIA.test(v) && !v.includes('..') ? v : null);

export function parseDocuments(raw: unknown): Partial<Documents> {
  const d = obj(raw);
  const out: Partial<Documents> = {};
  if (typeof d.voucherLogoOn === 'boolean') out.voucherLogoOn = d.voucherLogoOn;
  const h = str(d.voucherHeadline, 40); if (h) out.voucherHeadline = h;
  const f = str(d.voucherFooter, 200); if (f) out.voucherFooter = f;
  if (typeof d.voucherAccent === 'string' && HEX.test(d.voucherAccent)) out.voucherAccent = d.voucherAccent.toUpperCase();
  const r = str(d.passRules, 2000); if (r) out.passRules = r;
  return out;
}

/** To, co trzyma baza (tylko zmiany właściciela), po odsianiu śmieci; formularz od razu nałożony na domyślne. */
export type SavedConfig = { texts: Record<string, string>; brand: Partial<Brand>; features: Partial<Features>; bookingForm: BookingForm; documents: Partial<Documents> };
/** To, czego używają ekrany: zmiany nałożone na wartości domyślne. */
export type AppConfig = { texts: Record<string, string>; brand: Brand; features: Features; bookingForm: BookingForm; documents: Documents };
export const EMPTY_SAVED: SavedConfig = { texts: {}, brand: {}, features: {}, bookingForm: parseBookingForm(null), documents: {} };

/** Odczyt odporny na śmieci (stara baza, zły zapis w telefonie): nieznane klucze i złe typy pomija. */
export function parseSaved(raw: unknown): SavedConfig {
  const r = obj(raw);
  const texts: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj(r.texts))) if (/^[a-z]+(\.[a-zA-Z0-9]+){1,3}$/.test(k)) { const s = str(v, 300); if (s) texts[k] = s; }
  const b = obj(r.brand);
  const brand: Partial<Brand> = {};
  const name = str(b.name, 60); if (name) brand.name = name;
  const tagline = str(b.tagline, 80); if (tagline) brand.tagline = tagline;
  const logoPath = media(b.logoPath); if (logoPath) brand.logoPath = logoPath;
  const heroPath = media(b.heroPath); if (heroPath) brand.heroPath = heroPath;
  if (b.logoBg === 'cream' || b.logoBg === 'dark' || b.logoBg === 'app') brand.logoBg = b.logoBg;
  if (typeof b.logoOn === 'boolean') brand.logoOn = b.logoOn;
  if (typeof b.heroOn === 'boolean') brand.heroOn = b.heroOn;
  const f = obj(r.features);
  const features: Partial<Features> = {};
  for (const { key } of FEATURE_LIST) if (typeof f[key] === 'boolean') features[key] = f[key] as boolean;
  return { texts, brand, features, bookingForm: parseBookingForm(r.bookingForm), documents: parseDocuments(r.documents) };
}

/** Zmiany właściciela nałożone na wartości domyślne. */
export function resolveConfig(saved: SavedConfig): AppConfig {
  return {
    texts: { ...saved.texts }, brand: { ...BRAND_DEFAULTS, ...saved.brand }, features: { ...FEATURE_DEFAULTS, ...saved.features },
    bookingForm: saved.bookingForm, documents: { ...DOCUMENTS_DEFAULTS, ...saved.documents },
  };
}

/** Tekst dla klucza: własny właściciela albo domyślny (nieznany klucz → pusty napis, żeby ekran nie pokazał „undefined”). */
export const textOf = (cfg: AppConfig, key: string): string => cfg.texts[key] ?? TEXT_DEFAULTS[key] ?? '';

/** Tryb przykładowy: nałożenie zmian jednej części na zapis (tak jak robi to admin_save_config w bazie). */
export function mergeSaved(saved: SavedConfig, section: keyof SavedConfig, patch: Record<string, unknown>): SavedConfig {
  const cur: Record<string, unknown> = { ...saved[section] };
  for (const [k, v] of Object.entries(patch)) {
    if (v === null || v === undefined || (typeof v === 'string' && !v.trim())) delete cur[k]; else cur[k] = v;
  }
  return parseSaved({ ...saved, [section]: cur });
}

type State = { saved: SavedConfig; cfg: AppConfig; loaded: boolean };
const boot = parseSaved(readBootJson('config'));
let state: State = { saved: boot, cfg: resolveConfig(boot), loaded: false };
const listeners = new Set<() => void>();
const set = (saved: SavedConfig, loaded = true) => { state = { saved, cfg: resolveConfig(saved), loaded }; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

export const useConfig = () => useSyncExternalStore(subscribe, () => state.cfg, () => state.cfg);
export const useSavedConfig = () => useSyncExternalStore(subscribe, () => state, () => state);
export const getConfig = () => state.cfg;

/** Przy starcie (i po powrocie do aplikacji): ustawienia z bazy. Stara baza bez 0071 albo brak sieci = zostaje, co było. */
export async function syncConfig(): Promise<void> {
  if (getMode() === 'demo') { set(state.saved); return; }
  try {
    const raw = await call('app_config');
    const saved = parseSaved(raw);
    set(saved);
    writeBootJson('config', saved).catch(() => {});
  } catch {
    set(state.saved);
  }
}

/** Właściciel zapisuje jedną część: klucze w `patch` to tylko to, co się zmienia (pusty tekst / null = domyślne). */
export async function saveConfig(section: keyof SavedConfig, patch: Record<string, unknown>): Promise<AppConfig> {
  if (getMode() === 'demo') { set(mergeSaved(state.saved, section, patch)); return state.cfg; }
  const raw = await call('admin_save_config', { p_section: section, p: patch });
  const saved = parseSaved(raw);
  set(saved);
  writeBootJson('config', saved).catch(() => {});
  return state.cfg;
}
