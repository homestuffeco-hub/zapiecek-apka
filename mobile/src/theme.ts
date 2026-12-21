// Kolory aplikacji klienta. Właściciel wybiera paletę dla wszystkich (Panel → Wygląd, migracja 0023),
// każdy może na swoim telefonie wybrać inną (Konto → Wygląd). Feedback klienta 08.12.2026: „kolory są super ważne”.
//
// Jak to działa: `C` to jeden obiekt z kolorami, czytany przez style ekranów przy starcie aplikacji.
// Paletę nakłada src/theme-boot.ts ZANIM wczytają się ekrany (index.js), więc zmiana palety = ponowne uruchomienie
// aplikacji (robi to samo src/appearance.ts). Panel właściciela (src/admin-ui.tsx, `A`) zostaje jasny — to narzędzie.
//
// Każda paleta podaje tylko kilka kolorów bazowych; reszta (linie, pasek, karty promocji, przyciski) liczy się sama,
// a test (tests/theme.test.mjs) pilnuje czytelności: tekst ≥ 4,5:1 wobec tła i kart (norma WCAG AA).

export type PaletteId = 'drewno' | 'las' | 'noc' | 'kamien' | 'roz' | 'lawenda' | 'len' | 'mandala' | 'mandala-jasna';
export type ThemeChoice = { palette: PaletteId | 'custom'; accent?: string; dark?: boolean };
type Base = { bg: string; surface: string; text: string; muted: string; accent: string; danger: string; dark: boolean; second?: string }; // second: drugi kolor (karty promocji i banery)
export type Palette = Base & { id: PaletteId | 'custom'; name: string; hint: string };

export const PALETTES: Palette[] = [
  { id: 'drewno', name: 'Drewno i bursztyn', hint: 'ciepło sauny — obecne kolory', dark: true,
    bg: '#1C1714', surface: '#2A221D', text: '#F3EBE1', muted: '#C9B9A8', accent: '#D9A05B', danger: '#E07A6B' },
  { id: 'noc', name: 'Noc saunowa', hint: 'granat i złoto', dark: true,
    bg: '#10162A', surface: '#1A2238', text: '#F2EFE7', muted: '#BCC2D1', accent: '#E3B95F', danger: '#EE8C7E' },
  { id: 'las', name: 'Las', hint: 'zieleń i mech', dark: true,
    bg: '#131A15', surface: '#1D2620', text: '#EDF2EA', muted: '#B7C4B4', accent: '#B5CC8E', danger: '#E58A7B' },
  { id: 'kamien', name: 'Kamień i miedź', hint: 'grafit, spokojnie', dark: true,
    bg: '#181818', surface: '#242424', text: '#EFEDEA', muted: '#BDBAB5', accent: '#D29A6A', danger: '#E5806F' },
  { id: 'roz', name: 'Róż pudrowy', hint: 'jasno, delikatnie', dark: false,
    bg: '#FBF4F2', surface: '#FFFFFF', text: '#3B2A2C', muted: '#6E5A5C', accent: '#A44A5A', danger: '#B3261E' },
  { id: 'lawenda', name: 'Lawenda', hint: 'jasno, relaks', dark: false,
    bg: '#F6F3FB', surface: '#FFFFFF', text: '#2D2840', muted: '#625C78', accent: '#6B4FB0', danger: '#B3261E' },
  { id: 'len', name: 'Len i szałwia', hint: 'jasno, naturalnie', dark: false,
    bg: '#F4F1E9', surface: '#FFFFFF', text: '#2B2922', muted: '#625D50', accent: '#52704A', danger: '#B3261E' },
  // kolory odczytane ze zdjęcia mandali Pawła (uwaga nr 30, 19.12.2026): złoto, błękit, róż na czerni
  { id: 'mandala', name: 'Mandala', hint: 'złoto i błękit na czerni', dark: true, second: '#15AAD0',
    bg: '#171613', surface: '#24221E', text: '#F5EFE4', muted: '#C9C1B2', accent: '#E3A620', danger: '#EC8A93' },
  { id: 'mandala-jasna', name: 'Mandala jasna', hint: 'błękit i złoto na jasnym', dark: false, second: '#E3A620',
    bg: '#F3F6F5', surface: '#FFFFFF', text: '#1F2A2D', muted: '#55625F', accent: '#0B7189', danger: '#B3261E' },
];
export const DEFAULT_THEME: ThemeChoice = { palette: 'drewno' };

// ---------- kolory: kontrast i mieszanie ----------
const hex = (h: string) => { const v = h.replace('#', ''); return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16)); };
const toHex = (rgb: number[]) => '#' + rgb.map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0')).join('').toUpperCase();
export const isHex = (h: unknown): h is string => typeof h === 'string' && /^#[0-9A-Fa-f]{6}$/.test(h);
export function mix(a: string, b: string, t: number) { const x = hex(a), y = hex(b); return toHex(x.map((v, i) => v + (y[i] - v) * t)); }
function lum(h: string) {
  return hex(h).map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; })
    .reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
}
export function contrast(a: string, b: string) { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); }
// Najmniejsza zmiana koloru, przy której ma kontrast ≥ min wobec wszystkich teł (rozjaśnia na ciemnym, przyciemnia na jasnym).
export function readable(color: string, backs: string[], dark: boolean, min = 4.5) {
  for (let t = 0; t <= 1.0001; t += 0.02) {
    const c = mix(color, dark ? '#FFFFFF' : '#000000', t);
    if (backs.every((b) => contrast(c, b) >= min)) return c;
  }
  return dark ? '#FFFFFF' : '#000000';
}
const bestOn = (bg: string, a: string, b: string) => (contrast(a, bg) >= contrast(b, bg) ? a : b);
// Napis na dowolnym kolorze (np. kolor masażysty na przycisku): biały albo prawie czarny — co czytelniejsze.
export const onColor = (bg: string) => (isHex(bg) ? bestOn(bg, '#FFFFFF', '#1C1714') : '#FFFFFF');

// Paleta z własnym kolorem przewodnim (właściciel albo klient): baza ciemna jak „Drewno” albo jasna jak „Len”.
export function customPalette(accent: string, dark: boolean): Palette {
  const base = PALETTES.find((p) => p.id === (dark ? 'drewno' : 'len'))!;
  const acc = isHex(accent) ? accent.toUpperCase() : base.accent;
  // tło i karty lekko w odcieniu wybranego koloru, żeby całość była spójna
  const bg = mix(base.bg, acc, dark ? 0.06 : 0.05), surface = dark ? mix(base.surface, acc, 0.06) : '#FFFFFF';
  return { ...base, id: 'custom', name: 'Własny kolor', hint: acc, bg, surface,
    accent: readable(acc, [bg, surface], dark) };
}

export function paletteFor(choice: ThemeChoice | null | undefined): Palette {
  if (choice?.palette === 'custom' && isHex(choice.accent)) return customPalette(choice.accent, choice.dark !== false);
  return PALETTES.find((p) => p.id === choice?.palette) ?? PALETTES[0];
}
export const sameChoice = (a: ThemeChoice | null | undefined, b: ThemeChoice | null | undefined) =>
  paletteFor(a).id === paletteFor(b).id && (paletteFor(a).id !== 'custom' || (paletteFor(a).accent === paletteFor(b).accent && paletteFor(a).dark === paletteFor(b).dark));

// Karta w odcieniu akcentu — słabszy odcień, jeśli mocniejszy pogorszyłby czytelność napisów na niej.
function tint(p: Palette, t: number, fronts: string[]) {
  const color = p.second ?? p.accent;
  for (let x = t; x > 0; x -= 0.02) {
    const c = mix(p.surface, color, x);
    if (fronts.every((f) => contrast(f, c) >= 4.5)) return c;
  }
  return p.surface;
}

// Wszystkie kolory ekranów z kilku bazowych.
export function tokens(p: Palette) {
  const line = mix(p.surface, p.text, p.dark ? 0.12 : 0.14);
  return {
    dark: p.dark,
    bg: p.bg, surface: p.surface, line, text: p.text, muted: p.muted, accent: p.accent, danger: p.danger,
    onAccent: bestOn(p.accent, p.dark ? p.bg : '#FFFFFF', p.dark ? '#FFFFFF' : p.text),
    onDanger: bestOn(p.danger, '#FFFFFF', p.dark ? p.bg : '#000000'),
    bar: p.dark ? mix(p.bg, p.surface, 0.35) : '#FFFFFF',          // pasek zakładek
    promo: tint(p, p.dark ? 0.2 : 0.12, [p.text]),                  // karta promocji
    soft: tint(p, p.dark ? 0.12 : 0.08, [p.text, p.accent]),         // baner kampanii
    dashed: mix(p.surface, p.text, p.dark ? 0.2 : 0.25),            // przerywane ramki
    disabled: mix(p.bg, p.text, 0.4),
  };
}

export const C = {
  ...tokens(PALETTES[0]),
  palette: 'drewno' as string,
  panelBg: '#F6F1EA',
  panelText: '#1C1714',
};

// Nakłada paletę na `C`. Działa w pełni tylko przed wczytaniem ekranów (theme-boot) — potem trzeba przeładować aplikację.
export function applyTheme(choice: ThemeChoice | null | undefined) {
  const p = paletteFor(choice);
  Object.assign(C, tokens(p), { palette: p.id });
}

// Kolory MARKI (nie palety): baner logo stoi na kremie tła logo mandali — w każdej palecie tak samo (od 21.12.2026;
// `dark` = ciemny brąz starego logo, zostaje dla ekranu startowego i ikony do czasu nowego APK).
export const BRAND = { dark: '#1C1714', cream: '#FBF7EE' };

export const R = { sm: 10, md: 14, lg: 18 };
export const S = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20 };

// Tło profilu (0058): jak w aplikacji, jasne, ciemne albo w kolorze masażysty — napisy zawsze czytelne.
export type ProfileColors = { dark: boolean; bg: string; surface: string; line: string; text: string; muted: string; accent: string };
export function profileTheme(own: string, kind?: string): ProfileColors {
  const color = isHex(own) ? own : C.accent;
  if (kind === 'light' || kind === 'dark') return tokens(customPalette(color, kind === 'dark'));
  if (kind === 'color') {
    const bg = mix(color, '#000000', 0.68), surface = mix(color, '#000000', 0.56);
    return { dark: true, bg, surface, line: mix(surface, '#FFFFFF', 0.16), text: readable('#FFFFFF', [bg, surface], true), muted: readable(mix(color, '#FFFFFF', 0.72), [bg, surface], true), accent: readable(color, [bg, surface], true) };
  }
  return { dark: C.dark, bg: C.bg, surface: C.surface, line: C.line, text: C.text, muted: C.muted, accent: readable(color, [C.bg, C.surface], C.dark) };
}
