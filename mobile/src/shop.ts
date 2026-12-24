// Wspólne dla karnetów i płatności: sposoby zapłaty, kwoty, daty i drobne teksty list sprzedaży. Czyste funkcje, test: tests/shop.test.mjs.
import { isoDate } from './slots';

export type PaidWith = 'cash' | 'card' | 'blik' | 'transfer' | 'other';
export const PAID_WITH: Record<PaidWith, string> = { cash: 'Gotówka', card: 'Karta', blik: 'BLIK', transfer: 'Przelew', other: 'Inaczej' };
/** Podpis przy ofercie, której klient nie widzi, bo jej czas masażu jest wyłączony. */
export const TIME_OFF = 'Klienci tego nie widzą: ten czas masażu jest wyłączony. Wejdź w edycję i wybierz inny czas.';

// „120 zł”, „120,50 zł”
export const money = (n: number | null | undefined) =>
  n == null ? '' : `${Number.isInteger(Number(n)) ? Number(n) : Number(n).toFixed(2).replace('.', ',')} zł`;
// „2027-05-30” → „30.05.2027”
export const plDate = (iso: string | null | undefined) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '');
export const addMonths = (iso: string, n: number) => {
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(y, m - 1 + n, 1);
  const last = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
  return isoDate(new Date(t.getFullYear(), t.getMonth(), Math.min(d, last)));
};
/** Linijka dla właściciela (0092); null = klient nie musiał potwierdzać albo jeszcze tego nie zrobił. */
export const earlyLine = (v: { earlyAt?: string | null }) =>
  (v.earlyAt ? `Klient potwierdził ${plDate(isoDate(new Date(v.earlyAt)))}, że chce skorzystać przed końcem 14 dni na zwrot.` : null);
/** Pozycja `id` o jedno miejsce w górę albo w dół listy w ofercie. */
export function movedBy<T extends { id: string }>(list: T[], id: string, dir: -1 | 1): T[] {
  const l = [...list], i = l.findIndex((x) => x.id === id), j = i + dir;
  if (i >= 0 && j >= 0 && j < l.length) [l[i], l[j]] = [l[j], l[i]];
  return l;
}
