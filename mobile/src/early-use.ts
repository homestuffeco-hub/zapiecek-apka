// 14 dni na zwrot bonu albo karnetu zamówionego w aplikacji (0092). Gdy klient chce nim zapłacić za wizytę przed końcem tych dni, musi to potwierdzić.
// Pytamy raz na bon i raz na karnet, a datę potwierdzenia zapisuje baza. Obiecują to zasady na stronie (site/bony-i-karnety, punkt 6).
// Bez `earlyUntil` nie ma o co pytać: starsza baza, sprzedaż na miejscu, bon bez opłaty, już potwierdzone albo po 14 dniach.
import { call } from './backend';
import { passConfirmed, type Pass } from './passes';
import { confirmAsk } from './ui';

export const EARLY_TEXT = 'Od zakupu tego bonu lub karnetu nie minęło jeszcze 14 dni na zwrot. Potwierdź: chcę skorzystać przed końcem tych 14 dni i wiem, że po pełnym wykonaniu usługi nie można już odstąpić od umowy.';

/** Czy trzeba zapytać; `day` = dzień wizyty (RRRR-MM-DD). Gdy go nie znamy, pytamy. */
export const needsEarly = (item: { earlyUntil?: string | null }, day: string | null | undefined) => !!item.earlyUntil && (!day || day <= item.earlyUntil);

/** Zapis potwierdzenia. Powtórzony niczego nie zmienia, więc po zerwanej sieci wystarczy spróbować jeszcze raz. */
export const confirmEarlyUse = (id: string) => call('confirm_early_use', { p_item: id });

/** Przed rezerwacją opłaconą karnetem. true = można rezerwować, false = klient wybrał „Nie”; błąd = potwierdzenie się nie zapisało. */
export async function earlyPassOk(p: Pass, day: string): Promise<boolean> {
  if (!needsEarly(p, day)) return true;
  const yes = await new Promise<boolean>((answer) =>
    confirmAsk('Wizyta przed końcem 14 dni', EARLY_TEXT, 'Potwierdzam i rezerwuję', () => answer(true), () => answer(false)));
  if (!yes) return false;
  await confirmEarlyUse(p.id);
  passConfirmed(p.id);
  return true;
}
