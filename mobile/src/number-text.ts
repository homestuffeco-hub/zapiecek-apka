// Liczba z pola tekstowego, czytana wszędzie tak samo: przecinek albo kropka, „1 200,50” ze spacją tysięcy.
// Puste pole = null, wszystko inne = NaN: ekran odmawia, nigdy nie zgaduje („49,50” to nie 4950, „12 50” to nie 1250).

export function numberFromText(text: string): number | null {
  const t = text.trim();
  if (t === '') return null;
  const m = /^(-?)(\d{1,3}(?:\s\d{3})+|\d*)(?:[.,](\d*))?$/.exec(t);
  if (!m || !(m[2] || m[3])) return NaN;
  return Number(`${m[1]}${m[2].replace(/\s/g, '') || 0}.${m[3] || 0}`);
}

/** Kwota w złotych: najwyżej dwa miejsca po przecinku, więc „1.200” (kropka zamiast spacji) to pomyłka, a nie 1,20 zł. */
export const moneyFromText = (text: string): number | null => (/[.,]\d{3,}\s*$/.test(text) ? NaN : numberFromText(text));

/** Kwota tak, jak czyta ją baza: „2500,50” → „2500.5”, puste → „”. Tekst, który nie jest kwotą, nie idzie do bazy („1.200” to nie 1,20 zł). */
export function moneyForDb(text: string | undefined): string {
  const t = (text ?? '').trim(), n = moneyFromText(t);
  if (Number.isNaN(n)) throw new Error(`Nie rozumiem kwoty „${t}”. Wpisz np. 1200 albo 1200,50.`);
  return n == null ? '' : String(n);
}
