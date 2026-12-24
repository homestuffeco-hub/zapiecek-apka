// Co powiedzieć przed anulowaniem karnetu (0090).
// Starsza baza nie zna tych liczb: wtedy funkcje oddają null albo dawny, krótszy tekst.
import { entriesText, passWorthLeft, type Pass } from './passes';
import { plural } from './plural';
import { money } from './shop';

type Info = { refundAmount?: number | null; futureVisits?: number; paidOnline?: boolean };

/** Ile najwyżej oddać i skąd ta kwota. `worth` = wartość niewykorzystanej części, zanim cokolwiek wróciło online. */
function refundLine(x: Info, worth: number, why: string): string | null {
  if (x.refundAmount == null) return null;
  const back = Math.round((worth - x.refundAmount) * 100) / 100;
  if (x.refundAmount <= 0) return back > 0 ? 'Nie ma nic do oddania: pieniądze wróciły już przez płatności online.' : 'Nie ma nic do oddania.';
  return [`Do oddania najwyżej ${money(x.refundAmount)}: ${why}${back > 0 ? `, z tego ${money(back)} wróciło już przez płatności online` : ''}.`,
    x.paidOnline ? 'Klient zapłacił online, więc pieniądze oddasz w Panelu, w „Płatności online”: po anulowaniu ta wpłata pojawi się tam na górze, w „Do wyjaśnienia”.' : null].filter(Boolean).join(' ');
}
export const passRefund = (p: Pass) =>
  refundLine(p, passWorthLeft(p), `${plural(p.left, 'zostało', 'zostały', 'zostało')} ${entriesText(p.left)} z ${p.entries} (karnet kosztował ${money(p.price)})`);

/** Przyszłe wizyty opłacone tym karnetem: baza nie pozwoli go anulować, dopóki ich nie odwołasz. null = nie ma takich wizyt. */
export function futureVisitsText(n: number | undefined): string | null {
  if (!n) return null;
  return `Tym karnetem ${plural(n, 'opłacona jest', 'opłacone są', 'opłaconych jest')} ${n} ${plural(n, 'przyszła wizyta', 'przyszłe wizyty', 'przyszłych wizyt')}. `
    + `Najpierw odwołaj ${n === 1 ? 'ją' : 'je'} w Planie dnia, potem anuluj karnet.`;
}
