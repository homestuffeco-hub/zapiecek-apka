// Co klient straci albo musi zapisać, zanim usunie konto. Te same punkty co na stronie „Jak usunąć konto i dane”, część „Zanim usuniesz konto”.
// Czysta funkcja — test: tests/account-delete.test.mjs.
import { dukaty } from './loyalty';
import { entriesText, type Pass } from './passes';
import { plural } from './plural';
import type { MyRental } from './rental';
import { isoDate } from './slots';
import type { Voucher } from './vouchers';

type Owned = {
  passes: Pick<Pass, 'number' | 'state' | 'left' | 'validUntil'>[];
  vouchers: Pick<Voucher, 'number' | 'state' | 'validUntil'>[];
  returning: { voucher?: { number: number } | null; pass?: { number: number; entries: number } | null }[]; // przyszłe wizyty, za które zapłata wróci po odwołaniu
  dukaty: number; // razem u Zapiecka i u masażystów
  rentals: Pick<MyRental, 'status' | 'end'>[];
  loaded: boolean; // false = części danych nie udało się wczytać
  now: Date;
};
const list = (x: string[]) => (x.length < 2 ? x.join('') : `${x.slice(0, -1).join(', ')} i ${x[x.length - 1]}`);

export function deleteWarnings(o: Owned): string[] {
  const out: string[] = [];
  // usunięcie konta odwoła te wizyty i odda zapłatę: „Wykorzystany” bon albo karnet znowu będzie ważny
  const again = (x: { state: string; validUntil: string | null }) => x.state === 'used' && (!x.validUntil || x.validUntil >= isoDate(o.now));
  const back = (nr: number) => o.returning.reduce((n, b) => n + (b.pass?.number === nr ? b.pass.entries : 0), 0);
  const passes = o.passes.filter((p) => p.state === 'active' || (back(p.number) > 0 && again(p))).map((p) => ({ number: p.number, left: p.left + back(p.number) })).filter((p) => p.left > 0);
  const vouchers = o.vouchers.filter((v) => v.state === 'active' || (again(v) && o.returning.some((b) => b.voucher?.number === v.number)));
  const many = (n: number, one: string, more: string) => (n === 1 ? one : more);
  if (passes.length) {
    out.push(`${many(passes.length, 'Karnet', 'Karnety')} nr ${list(passes.map((p) => `${p.number} (${plural(p.left, 'zostało', 'zostały', 'zostało')} ${entriesText(p.left)})`))}: zapisz ${many(passes.length, 'numer', 'numery')} i zadzwoń do nas, zanim usuniesz konto.`);
  }
  if (vouchers.length) {
    const nr = list(vouchers.map((v) => String(v.number)));
    out.push(vouchers.length === 1 ? `Bon nr ${nr} pozostanie ważny, ale zniknie z aplikacji: zapisz jego kod.` : `Bony nr ${nr} pozostaną ważne, ale znikną z aplikacji: zapisz ich kody.`);
  }
  if (o.dukaty > 0) out.push(`Stracisz ${dukaty(o.dukaty)}.`);
  if (o.rentals.some((r) => r.status === 'accepted' && (!r.end || r.end > o.now))) out.push('Potwierdzony wynajem sauny nie odwoła się sam. Jeśli z niego rezygnujesz, zadzwoń do nas.');
  if (!o.loaded) out.push('Nie udało się teraz sprawdzić, czy masz karnet, bon, dukaty albo wynajem. Zajrzyj tam, zanim usuniesz konto.');
  return out;
}
