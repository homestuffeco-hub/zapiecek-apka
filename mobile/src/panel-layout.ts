// Panel właściciela: kafelki w grupach z nagłówkami, szukanie i zapamiętane zwinięcie grup (uwaga Pawła nr 35).
// Czyste funkcje bez React — test: tests/panel.test.mjs.
import { plural } from './plural';

export type GroupId = 'dzis' | 'oferta' | 'klienci' | 'tresci';

export const PANEL_GROUPS: readonly { id: GroupId; title: string }[] = [
  { id: 'dzis', title: 'Dziś' },
  { id: 'oferta', title: 'Oferta i ceny' },
  { id: 'klienci', title: 'Klienci' },
  { id: 'tresci', title: 'Treści i wygląd' },
];

/** `alert` — ile rzeczy czeka na właściciela (czerwony kafelek, liczy się do etykiety grupy); `warn` — sam czerwony podpis. */
export type PanelTile = { group: GroupId; label: string; sub: string; to: string; alert?: number; warn?: boolean };

/** Liczby, które ekran Panelu już ma z bazy. */
export type PanelCounts = {
  services: number; therapists: number; categories: number; breakMin: number; newInquiries: number;
  vouchers: { pending: number; active: number } | null;
  passes: { pending: number; active: number } | null;
  sauna: { price: number | null; capacity: number } | null;
  events: number; posts: number; articles: number;
};

const count = (n: number, one: string, few: string, many: string) => `${n} ${plural(n, one, few, many)}`;

/** Wszystkie kafelki Panelu właściciela, każdy z grupą. Podpisy krótkie: przy dużej czcionce mieszczą się w 2 liniach. */
export function ownerTiles(c: PanelCounts): PanelTile[] {
  const vo = c.vouchers, po = c.passes, sauna = c.sauna;
  return [
    { group: 'dzis', label: 'Plan dnia', sub: 'masaże, sauna, zadania', to: '/plan' },
    { group: 'dzis', label: 'Powiadomienia', sub: 'wyślij wiadomość, automaty', to: '/admin/push' },
    { group: 'dzis', label: 'Zapytania o wynajem', sub: c.newInquiries ? count(c.newInquiries, 'nowe', 'nowe', 'nowych') : 'sauna i cały obiekt', to: '/admin/zapytania', alert: c.newInquiries },
    { group: 'dzis', label: 'Bony 🎁', sub: vo?.pending ? `${vo.pending} do opłacenia` : vo ? `${count(vo.active, 'aktywny', 'aktywne', 'aktywnych')} · sprawdź kod` : 'sprzedaj, sprawdź kod', to: '/admin/bony', alert: vo?.pending ?? 0 },
    { group: 'dzis', label: 'Karnety 🎟️', sub: po?.pending ? `${po.pending} do opłacenia` : po ? `${count(po.active, 'aktywny', 'aktywne', 'aktywnych')} · odbij wejście` : 'sprzedaj, odbij wejście', to: '/admin/karnety', alert: po?.pending ?? 0 },

    { group: 'oferta', label: 'Masaże', sub: `${c.services} w ofercie`, to: '/admin/masaze' },
    { group: 'oferta', label: 'Masażyści', sub: `${c.therapists} przyjmuje`, to: '/admin/masazysci' },
    { group: 'oferta', label: 'Kategorie', sub: count(c.categories, 'grupa', 'grupy', 'grup'), to: '/admin/kategorie' },
    { group: 'oferta', label: 'Przerwy i godziny', sub: c.breakMin ? `${c.breakMin} min między masażami` : 'bez przerw między masażami', to: '/przerwy' },
    { group: 'oferta', label: 'Grafik masażystów', sub: 'dyżury i godziny pracy', to: '/grafik' },
    { group: 'oferta', label: 'Kalendarz Google', sub: 'wizyty w Twoim kalendarzu', to: '/admin/kalendarz' },
    { group: 'oferta', label: 'Sauna', sub: sauna ? `${sauna.price == null ? 'ustaw cenę' : `${sauna.price} zł`} · limit ${sauna.capacity}` : 'wieczory', to: '/admin/sauna', warn: !!sauna && sauna.price == null },
    { group: 'oferta', label: 'Sauna na wyłączność', sub: 'cennik wynajmu, kalkulator', to: '/admin/wylacznosc' },
    { group: 'oferta', label: 'Wydarzenia', sub: count(c.events, 'nadchodzące', 'nadchodzące', 'nadchodzących'), to: '/admin/wydarzenia' },
    { group: 'oferta', label: 'Rodzaje wydarzeń', sub: 'dodaj, zmień, ukryj, ułóż', to: '/admin/rodzaje-wydarzen' },
    { group: 'oferta', label: 'Promocje', sub: 'pakiety, ceny, daty, limity', to: '/admin/promocje' },

    { group: 'klienci', label: 'Opinie', sub: 'oceny i Google', to: '/admin/opinie' },
    { group: 'klienci', label: 'Program lojalnościowy', sub: 'dukaty, kampanie, utarg', to: '/admin/lojalnosc' },
    { group: 'klienci', label: 'Forum', sub: 'zgłoszenia, działy, zasady', to: '/admin/lawka' },

    { group: 'tresci', label: 'Aktualności', sub: c.posts ? `${c.posts} na ekranie Start` : 'promocje i nowości', to: '/admin/aktualnosci' },
    { group: 'tresci', label: 'Blog — wiedza', sub: count(c.articles, 'artykuł', 'artykuły', 'artykułów'), to: '/admin/wiedza' },
    { group: 'tresci', label: 'Ekran główny', sub: 'kolejność i własne panele', to: '/admin/panele' },
    { group: 'tresci', label: 'Opis sauny', sub: 'tekst i zdjęcia', to: '/admin/o-saunie' },
    { group: 'tresci', label: 'Wygląd', sub: 'kolory aplikacji', to: '/admin/wyglad' },
  ];
}

export type PanelGroup<T> = { id: GroupId; title: string; tiles: T[]; waiting: number };

/** Kafelki w grupach, w kolejności PANEL_GROUPS; puste grupy pomija (np. przy szukaniu). */
export function groupTiles<T extends { group: GroupId; alert?: number }>(tiles: readonly T[]): PanelGroup<T>[] {
  return PANEL_GROUPS.map((g) => {
    const mine = tiles.filter((t) => t.group === g.id);
    return { id: g.id, title: g.title, tiles: mine, waiting: mine.reduce((s, t) => s + (t.alert ?? 0), 0) };
  }).filter((g) => g.tiles.length > 0);
}

/** Etykieta przy nagłówku grupy: „1 nowe”, „2 nowe”, „5 nowych” (zapytania, zamówienia); 0 → pusta. */
export function waitingLabel(n: number): string {
  return n > 0 ? count(n, 'nowe', 'nowe', 'nowych') : '';
}

const PL: Record<string, string> = { ą: 'a', ć: 'c', ę: 'e', ł: 'l', ń: 'n', ó: 'o', ś: 's', ź: 'z', ż: 'z' };

/** Do porównań: małe litery, bez polskich znaków, pojedyncze spacje. */
export function norm(s: string): string {
  return s.toLowerCase().replace(/[ąćęłńóśźż]/g, (ch) => PL[ch] ?? ch).replace(/\s+/g, ' ').trim();
}

/** Kafelki pasujące do szukanego tekstu (nazwa albo podpis; każde słowo musi pasować). Pusty tekst → wszystkie. */
export function filterTiles<T extends { label: string; sub: string }>(tiles: readonly T[], query: string): T[] {
  const words = norm(query).split(' ').filter(Boolean);
  if (!words.length) return [...tiles];
  return tiles.filter((t) => {
    const hay = norm(`${t.label} ${t.sub}`);
    return words.every((w) => hay.includes(w));
  });
}

// Zwinięcie grup zapamiętane na tym telefonie (AsyncStorage; na webie ten sam klucz w localStorage).
export const PANEL_STORE_KEY = 'zapiecek.panel.v1';
export type OpenState = Partial<Record<GroupId, boolean>>;

/** Bez zapisu: „Dziś” otwarta, reszta zwinięta. */
export function defaultOpen(id: GroupId): boolean {
  return id === 'dzis';
}

/** Czy grupa jest otwarta: grupa, w której coś czeka, otwiera się sama przy wejściu, chyba że właściciel
 *  w tej wizycie sam ją dotknął (`touched`); poza tym jego zapisany wybór, a bez niego — domyślnie. */
export function isOpen(id: GroupId, saved: OpenState | null, waiting: number, touched: boolean): boolean {
  if (waiting > 0 && !touched) return true;
  return saved?.[id] ?? defaultOpen(id);
}

/** Odczyt zapisu odporny na śmieci: tylko znane grupy i wartości tak/nie. */
export function parseSaved(raw: string | null): OpenState {
  const out: OpenState = {};
  try {
    const o = raw ? JSON.parse(raw) : null;
    if (o && typeof o === 'object') for (const g of PANEL_GROUPS) if (typeof o[g.id] === 'boolean') out[g.id] = o[g.id];
  } catch { /* zły zapis — jak bez zapisu */ }
  return out;
}
