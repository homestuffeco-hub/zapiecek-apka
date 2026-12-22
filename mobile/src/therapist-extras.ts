// Therapist profile extras (M5, migration 0074): languages, certificates and trainings, specialties, gallery.
// Pure helpers without react-native, so unit tests run in plain Node. The database enforces the same limits;
// these checks only give an instant Polish hint before the save round-trip.

export const LANGUAGES: { code: string; name: string; speaks: string }[] = [
  { code: 'pl', name: 'polski', speaks: 'po polsku' },
  { code: 'en', name: 'angielski', speaks: 'po angielsku' },
  { code: 'de', name: 'niemiecki', speaks: 'po niemiecku' },
  { code: 'uk', name: 'ukraiński', speaks: 'po ukraińsku' },
  { code: 'ru', name: 'rosyjski', speaks: 'po rosyjsku' },
  { code: 'be', name: 'białoruski', speaks: 'po białorusku' },
  { code: 'lt', name: 'litewski', speaks: 'po litewsku' },
  { code: 'fr', name: 'francuski', speaks: 'po francusku' },
  { code: 'es', name: 'hiszpański', speaks: 'po hiszpańsku' },
  { code: 'it', name: 'włoski', speaks: 'po włosku' },
  { code: 'cs', name: 'czeski', speaks: 'po czesku' },
];

export type Certificate = { name: string; year: number | null; photo: string | null };
export type Extras = { gallery: string[]; certificates: Certificate[]; specialties: string[]; languages: string[] };

export const MAX_GALLERY = 30;
export const MAX_CERTIFICATES = 20;
export const MAX_SPECIALTIES = 15;
export const MIN_CERTIFICATE_YEAR = 1950;

type Speaker = { languages?: readonly string[] | null };

const byCode = (code: string) => LANGUAGES.find((l) => l.code === code);
// Polish name of a language ('angielski'); an unknown code is shown as it is.
export const languageName = (code: string) => byCode(code)?.name ?? code;

// Known codes only, in LANGUAGES order, each once — the order the UI shows everywhere (Polish first).
const known = (codes: readonly string[] | null | undefined) => LANGUAGES.filter((l) => codes?.includes(l.code)).map((l) => l.code);

// 'Mówi po polsku i angielsku' / 'Mówi po polsku, angielsku i niemiecku' / '' when nothing known.
export function speaksLine(codes: readonly string[] | null | undefined): string {
  const forms = known(codes).map((c) => byCode(c)!.speaks.replace(/^po /, ''));
  if (!forms.length) return '';
  const last = forms[forms.length - 1];
  const head = forms.slice(0, -1);
  return `Mówi po ${head.length ? `${head.join(', ')} i ${last}` : last}`;
}

// Languages anybody on the list speaks (LANGUAGES order, each once) — the 'Język masażysty' chips on the massage screen.
export const languagesOf = (therapists: readonly Speaker[]) => known(therapists.flatMap((t) => t.languages ?? []));

// code null/undefined = any language.
export const speaks = (t: Speaker, code: string | null | undefined) => !code || (t.languages ?? []).includes(code);

// Same rules as the database: name 1–80 characters, year 1950..next year or none.
export function certificateProblem(c: Certificate, year = new Date().getFullYear()): string | null {
  const name = (c.name ?? '').trim();
  if (!name) return 'Wpisz nazwę certyfikatu albo szkolenia.';
  if (name.length > 80) return 'Nazwa certyfikatu jest za długa (max 80 znaków).';
  if (c.year != null && (!Number.isInteger(c.year) || c.year < MIN_CERTIFICATE_YEAR || c.year > year + 1)) return `Rok: od ${MIN_CERTIFICATE_YEAR} do ${year + 1}.`;
  return null;
}

// Specialty: 2–40 characters after trimming.
export function specialtyProblem(s: string): string | null {
  const v = s.trim();
  if (!v) return 'Wpisz specjalizację.';
  if (v.length < 2) return 'Specjalizacja jest za krótka (min 2 znaki).';
  if (v.length > 40) return 'Specjalizacja jest za długa (max 40 znaków).';
  return null;
}

// Adds a specialty: trims and collapses spaces, no repeats (case-insensitive), at most MAX_SPECIALTIES.
// On a problem the list comes back unchanged together with the message.
export function addSpecialty(list: readonly string[], s: string): { list: string[]; problem: string | null } {
  const v = s.trim().replace(/\s+/g, ' ');
  const problem = specialtyProblem(v);
  if (problem) return { list: [...list], problem };
  if (list.some((x) => x.trim().toLowerCase() === v.toLowerCase())) return { list: [...list], problem: 'Ta specjalizacja już jest na liście.' };
  if (list.length >= MAX_SPECIALTIES) return { list: [...list], problem: `Najwyżej ${MAX_SPECIALTIES} specjalizacji.` };
  return { list: [...list, v], problem: null };
}

// 'Kurs masażu tkanek głębokich · 2021' or just the name.
export const certificateLine = (c: Certificate) => (c.year != null ? `${c.name} · ${c.year}` : c.name);

// First problem of the whole set before saving (the screen shows it; the database checks again).
export function extrasProblem(x: Extras, year = new Date().getFullYear()): string | null {
  if (x.gallery.length > MAX_GALLERY) return `Najwyżej ${MAX_GALLERY} zdjęć w galerii.`;
  if (x.certificates.length > MAX_CERTIFICATES) return `Najwyżej ${MAX_CERTIFICATES} certyfikatów.`;
  for (const c of x.certificates) { const p = certificateProblem(c, year); if (p) return p; }
  if (x.specialties.length > MAX_SPECIALTIES) return `Najwyżej ${MAX_SPECIALTIES} specjalizacji.`;
  for (const s of x.specialties) { const p = specialtyProblem(s); if (p) return p; }
  if (x.languages.some((c) => !byCode(c))) return 'Wybierz języki z listy.';
  return null;
}

// Values from the database or the demo cache: older rows have no such columns, so anything odd becomes [] and
// malformed entries are dropped instead of crashing a screen.
export const cleanStrings = (x: unknown): string[] => (Array.isArray(x) ? x.filter((v): v is string => typeof v === 'string' && v.trim() !== '') : []);
export function cleanCertificates(x: unknown): Certificate[] {
  if (!Array.isArray(x)) return [];
  const out: Certificate[] = [];
  for (const c of x) {
    if (!c || typeof c !== 'object') continue;
    const { name, year, photo } = c as Record<string, unknown>;
    if (typeof name !== 'string' || !name.trim()) continue;
    const y = typeof year === 'number' ? year : typeof year === 'string' && year.trim() ? Number(year) : NaN;
    out.push({ name: name.trim(), year: Number.isInteger(y) ? y : null, photo: typeof photo === 'string' && photo ? photo : null });
  }
  return out;
}
