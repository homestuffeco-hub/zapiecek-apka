// Panel właściciela: kafelki w grupach z nagłówkami, szukanie i zapamiętane zwinięcie grup (uwaga Pawła nr 35).
// Czyste funkcje bez React — test: tests/panel.test.mjs.
import { plural } from './plural';

export type GroupId = 'moje' | 'dzis' | 'oferta' | 'klienci' | 'tresci';

// „Przypięte” jest pierwsze i pojawia się tylko, gdy właściciel coś przypiął (puste grupy znikają w groupTiles).
export const PANEL_GROUPS: readonly { id: GroupId; title: string }[] = [
  { id: 'moje', title: 'Przypięte' },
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
  payments: number | null; // wpłaty online do wyjaśnienia (0087)
};

const count = (n: number, one: string, few: string, many: string) => `${n} ${plural(n, one, few, many)}`;

/** Wszystkie kafelki Panelu właściciela, każdy z grupą. Podpisy krótkie: przy dużej czcionce mieszczą się w 2 liniach. */
export function ownerTiles(c: PanelCounts): PanelTile[] {
  const vo = c.vouchers, po = c.passes, sauna = c.sauna;
  return [
    { group: 'dzis', label: 'Plan dnia', sub: 'masaże, sauna, zadania', to: '/plan' },
    { group: 'dzis', label: 'Powiadomienia', sub: 'wiadomości i automaty', to: '/admin/push' },
    { group: 'dzis', label: 'Teksty wiadomości', sub: 'przypomnienia, potwierdzenia', to: '/admin/teksty-automatow' },
    { group: 'dzis', label: 'Zapytania o wynajem', sub: c.newInquiries ? count(c.newInquiries, 'nowe', 'nowe', 'nowych') : 'sauna i cały obiekt', to: '/admin/zapytania', alert: c.newInquiries },
    { group: 'dzis', label: 'Bony 🎁', sub: vo?.pending ? `${vo.pending} do opłacenia` : vo ? `${count(vo.active, 'aktywny', 'aktywne', 'aktywnych')} · sprawdź kod` : 'sprzedaj, sprawdź kod', to: '/admin/bony', alert: vo?.pending ?? 0 },
    { group: 'dzis', label: 'Karnety 🎟️', sub: po?.pending ? `${po.pending} do opłacenia` : po ? `${count(po.active, 'aktywny', 'aktywne', 'aktywnych')} · odbij wejście` : 'sprzedaj, odbij wejście', to: '/admin/karnety', alert: po?.pending ?? 0 },
    { group: 'dzis', label: 'Płatności online', sub: c.payments ? `${count(c.payments, 'wpłata', 'wpłaty', 'wpłat')} do wyjaśnienia` : 'BLIK, karta, zwroty', to: '/admin/platnosci', alert: c.payments ?? 0 },

    { group: 'oferta', label: 'Masaże', sub: `${c.services} w ofercie`, to: '/admin/masaze' },
    { group: 'oferta', label: 'Masażyści', sub: `${c.therapists} przyjmuje`, to: '/admin/masazysci' },
    { group: 'oferta', label: 'Kategorie', sub: count(c.categories, 'grupa', 'grupy', 'grup'), to: '/admin/kategorie' },
    { group: 'oferta', label: 'Przerwy i godziny', sub: c.breakMin ? `${c.breakMin} min między masażami` : 'bez przerw między masażami', to: '/przerwy' },
    { group: 'oferta', label: 'Zasoby', sub: 'gabinety, sauny, jacuzzi', to: '/admin/zasoby' },
    { group: 'oferta', label: 'Ceny wg dnia', sub: 'weekendy, święta, godziny', to: '/ceny-dni' },
    { group: 'oferta', label: 'Formularz rezerwacji', sub: 'oświadczenie, własne pytania', to: '/admin/formularz' },
    { group: 'oferta', label: 'Grafik masażystów', sub: 'dyżury i godziny pracy', to: '/grafik' },
    { group: 'oferta', label: 'Wolne masażystów', sub: 'urlopy, wyprzedzenie, limity', to: '/wolne' },
    { group: 'oferta', label: 'Zamknięcia i święta', sub: 'przerwy z komunikatem', to: '/admin/zamkniecia' },
    { group: 'oferta', label: 'Kalendarz Google', sub: 'wizyty w Twoim kalendarzu', to: '/admin/kalendarz' },
    { group: 'oferta', label: 'Godziny pracy sauny', sub: sauna ? `dni i godziny · limit ${sauna.capacity}` : 'dni i godziny', to: '/admin/sauna' },
    { group: 'oferta', label: 'Sauna na wyłączność', sub: 'cennik wynajmu, kalkulator', to: '/admin/wylacznosc' },
    { group: 'oferta', label: 'Wydarzenia', sub: count(c.events, 'nadchodzące', 'nadchodzące', 'nadchodzących'), to: '/admin/wydarzenia' },
    { group: 'oferta', label: 'Rodzaje wydarzeń', sub: 'dodaj, zmień, ukryj, ułóż', to: '/admin/rodzaje-wydarzen' },
    { group: 'oferta', label: 'Promocje', sub: 'pakiety, ceny, daty, limity', to: '/admin/promocje' },

    { group: 'klienci', label: 'Klienci', sub: 'lista, notatki, blokady', to: '/admin/klienci' },
    { group: 'klienci', label: 'Klienci masażystów', sub: 'stali i notatki, u każdego', to: '/moi-klienci' },
    { group: 'klienci', label: 'Opinie', sub: 'oceny i Google', to: '/admin/opinie' },
    { group: 'klienci', label: 'Raporty', sub: 'utarg, klienci, obłożenie', to: '/admin/raporty' },
    { group: 'klienci', label: 'Program lojalnościowy', sub: 'dukaty, kampanie, utarg', to: '/admin/lojalnosc' },
    { group: 'klienci', label: 'Forum', sub: 'zgłoszenia, działy, zasady', to: '/admin/lawka' },

    { group: 'tresci', label: 'Aktualności', sub: c.posts ? `${c.posts} na ekranie Start` : 'promocje i nowości', to: '/admin/aktualnosci' },
    { group: 'tresci', label: 'Blog — wiedza', sub: count(c.articles, 'artykuł', 'artykuły', 'artykułów'), to: '/admin/wiedza' },
    { group: 'tresci', label: 'Ekran główny', sub: 'kolejność i własne panele', to: '/admin/panele' },
    { group: 'tresci', label: 'Opis sauny', sub: 'tekst i zdjęcia', to: '/admin/o-saunie' },
    { group: 'tresci', label: 'Wygląd', sub: 'kolory aplikacji', to: '/admin/wyglad' },
    { group: 'tresci', label: 'Marka i logo', sub: 'nazwa, logo, zdjęcie Startu', to: '/admin/marka' },
    { group: 'tresci', label: 'Teksty aplikacji', sub: 'zakładki, powitanie, napisy', to: '/admin/teksty' },
    { group: 'tresci', label: 'Funkcje aplikacji', sub: 'włącz albo wyłącz części', to: '/admin/funkcje' },
    { group: 'tresci', label: 'Współwłaściciele', sub: 'zaproś, odbierz dostęp', to: '/admin/wlasciciele' },
    { group: 'tresci', label: 'Recepcja / Menedżer', sub: 'kto pomaga i co może', to: '/admin/recepcja' },
  ];
}

/** Kafelki roli Recepcja / Menedżer (0094): tylko to, co baza jej otwiera. Raporty dopiero po włączeniu przełącznika. */
export function deskTiles(c: Pick<PanelCounts, 'newInquiries' | 'vouchers' | 'passes'>, rights: { reports: boolean }): PanelTile[] {
  const same = ownerTiles({ ...c, services: 0, therapists: 0, categories: 0, breakMin: 0, sauna: null, events: 0, posts: 0, articles: 0, payments: null });
  const tile = (to: string, sub?: string): PanelTile => { const x = same.find((t) => t.to === to)!; return { ...x, group: 'dzis', sub: sub ?? x.sub }; };
  return [
    tile('/plan', 'masaże, sauna, rozliczenia'),
    { group: 'dzis', label: 'Znajdź klienta', sub: 'wizyty, karnety i bony', to: '/admin/znajdz-klienta' },
    tile('/admin/zapytania'), tile('/admin/bony'), tile('/admin/karnety'),
    { group: 'dzis', label: 'Goście wydarzeń', sub: 'lista gości, dopisz osobę', to: '/admin/goscie' },
    ...(rights.reports ? [tile('/admin/raporty')] : []),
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

/** Bez zapisu: „Przypięte” i „Dziś” otwarte, reszta zwinięta. */
export function defaultOpen(id: GroupId): boolean {
  return id === 'dzis' || id === 'moje';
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

// ===== Własny układ kafelków (edycja na maxa, W3a): przypinanie na górę i kolejność w grupie.
// Zapis w tym telefonie (AsyncStorage), osobny klucz niż zwinięcie, żeby stary zapis dalej działał.
export const PANEL_LAYOUT_KEY = 'zapiecek.panel.layout.v1';
/** `pinned` — adresy kafelków w grupie „Przypięte” (w tej kolejności); `order` — kolejność adresów w zwykłej grupie. */
export type PanelLayout = { pinned: string[]; order: Partial<Record<Exclude<GroupId, 'moje'>, string[]>> };
export const EMPTY_LAYOUT: PanelLayout = { pinned: [], order: {} };

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** Odczyt zapisu odporny na śmieci: tylko tablice tekstów i znane grupy. */
export function parseLayout(raw: string | null): PanelLayout {
  const out: PanelLayout = { pinned: [], order: {} };
  try {
    const o = raw ? JSON.parse(raw) : null;
    if (!o || typeof o !== 'object') return out;
    out.pinned = strings(o.pinned);
    const order = o.order && typeof o.order === 'object' ? o.order : {};
    for (const g of PANEL_GROUPS) if (g.id !== 'moje' && Array.isArray(order[g.id])) out.order[g.id] = strings(order[g.id]);
  } catch { /* zły zapis — jak bez zapisu */ }
  return out;
}

export const isDefaultLayout = (l: PanelLayout) => l.pinned.length === 0 && Object.values(l.order).every((v) => !v || v.length === 0);

/** Kolejność wg zapisu: znane adresy w zapisanej kolejności, nieznane w zapisie pomijane, brakujące na końcu w kolejności domyślnej. */
function ordered<T extends { to: string }>(tiles: readonly T[], saved: readonly string[] | undefined): T[] {
  if (!saved?.length) return [...tiles];
  const first = saved.map((to) => tiles.find((t) => t.to === to)).filter((t): t is T => !!t);
  return [...first, ...tiles.filter((t) => !saved.includes(t.to))];
}

/** Kafelki po nałożeniu układu właściciela: przypięte trafiają do „Przypięte” (zdjęte ze swojej grupy), reszta w zapisanej kolejności. */
export function applyLayout<T extends { group: GroupId; to: string }>(tiles: readonly T[], layout: PanelLayout): T[] {
  const pinned = layout.pinned.map((to) => tiles.find((t) => t.to === to)).filter((t): t is T => !!t).map((t) => ({ ...t, group: 'moje' as GroupId }));
  const rest = tiles.filter((t) => !layout.pinned.includes(t.to));
  const groups = PANEL_GROUPS.filter((g) => g.id !== 'moje').flatMap((g) => ordered(rest.filter((t) => t.group === g.id), layout.order[g.id as Exclude<GroupId, 'moje'>]));
  return [...pinned, ...groups];
}

/** Przypnij na górę albo odepnij (wraca na swoje miejsce w grupie). */
export function togglePin(layout: PanelLayout, to: string): PanelLayout {
  const pinned = layout.pinned.includes(to) ? layout.pinned.filter((x) => x !== to) : [...layout.pinned, to];
  return { ...layout, pinned };
}

/** Przesuń kafelek o jedno miejsce wcześniej (-1) albo dalej (+1) w jego grupie; `tiles` = kafelki po applyLayout. Na krawędzi nic. */
export function moveTile<T extends { group: GroupId; to: string }>(layout: PanelLayout, tiles: readonly T[], to: string, step: -1 | 1): PanelLayout {
  const tile = tiles.find((t) => t.to === to);
  if (!tile) return layout;
  const list = tiles.filter((t) => t.group === tile.group).map((t) => t.to);
  const i = list.indexOf(to), j = i + step;
  if (j < 0 || j >= list.length) return layout;
  [list[i], list[j]] = [list[j], list[i]];
  if (tile.group === 'moje') return { ...layout, pinned: list };
  return { ...layout, order: { ...layout.order, [tile.group]: list } };
}
