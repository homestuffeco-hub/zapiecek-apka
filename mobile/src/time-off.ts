// Wolne masażysty (0072, edycja na maxa M1): daty wpisywane po polsku („24.12.2026”), całe dni w czasie telefonu.
// Czyste funkcje — test: tests/rules.test.mjs.

/** „24.12.2026”, „24-12-2026”, „24/12/2026”, „24.12.26” → data (północ czasu telefonu); niepoprawna → null. */
export function parsePlDate(text: string): Date | null {
  const m = /^\s*(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{2}|\d{4})\s*$/.exec(text);
  if (!m) return null;
  const d = Number(m[1]), mo = Number(m[2]), y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || y < 2020 || y > 2100) return null;
  const date = new Date(y, mo - 1, d);
  return date.getMonth() === mo - 1 && date.getDate() === d ? date : null;
}

const pad = (n: number) => String(n).padStart(2, '0');
export const fmtPlDate = (d: Date) => `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;

/** Całe dni od `from` do `to` włącznie: [północ pierwszego dnia, północ dnia po ostatnim). */
export function wholeDays(from: Date, to: Date): { start: Date; end: Date } {
  const start = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  const end = new Date(to.getFullYear(), to.getMonth(), to.getDate() + 1);
  return { start, end };
}

/** Opis wolnego na liście: całe dni → „24.12.2026” albo „24.12.2026 – 26.12.2026”; godziny (np. z Google) → z godzinami. */
export function describeTimeOff(start: Date, end: Date): string {
  const midnight = (d: Date) => d.getHours() === 0 && d.getMinutes() === 0;
  if (midnight(start) && midnight(end)) {
    const last = new Date(end.getTime() - 86_400_000);
    return fmtPlDate(start) === fmtPlDate(last) ? fmtPlDate(start) : `${fmtPlDate(start)} – ${fmtPlDate(last)}`;
  }
  const hm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return fmtPlDate(start) === fmtPlDate(end) ? `${fmtPlDate(start)}, ${hm(start)}–${hm(end)}` : `${fmtPlDate(start)} ${hm(start)} – ${fmtPlDate(end)} ${hm(end)}`;
}

/** Sprawdzenie formularza „od – do”: komunikat albo zakres. */
export function timeOffRange(fromText: string, toText: string): { error: string } | { start: Date; end: Date } {
  const from = parsePlDate(fromText);
  const to = toText.trim() ? parsePlDate(toText) : from;
  if (!from) return { error: 'Wpisz dzień początku, np. 24.12.2026.' };
  if (!to) return { error: 'Wpisz dzień końca, np. 26.12.2026 (albo zostaw puste = ten sam dzień).' };
  if (to < from) return { error: 'Koniec wolnego jest przed początkiem.' };
  const r = wholeDays(from, to);
  if ((r.end.getTime() - r.start.getTime()) / 86_400_000 > 92) return { error: 'Jedno wolne może trwać najwyżej 92 dni — dłuższe wpisz w częściach.' };
  return r;
}
