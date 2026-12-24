// Co powiedzieć przed anulowaniem bonu albo karnetu i przed cofnięciem użycia bonu (0090).
// Starsza baza nie zna tych liczb: wtedy funkcje oddają null albo dawny, krótszy tekst.
import { entriesText, passWorthLeft, type Pass } from './passes';
import { plural } from './plural';
import { money } from './shop';
import { formatDateTime } from './slots';
import { voucherWorthLeft, type Redemption, type Voucher } from './vouchers';

type Info = { refundAmount?: number | null; futureVisits?: number; paidOnline?: boolean };

/** Ile najwyżej oddać i skąd ta kwota. `worth` = wartość niewykorzystanej części, zanim cokolwiek wróciło online. */
function refundLine(x: Info, worth: number, why: string): string | null {
  if (x.refundAmount == null) return null;
  const back = Math.round((worth - x.refundAmount) * 100) / 100;
  if (x.refundAmount <= 0) return back > 0 ? 'Nie ma nic do oddania: pieniądze wróciły już przez płatności online.' : 'Nie ma nic do oddania.';
  return [`Do oddania najwyżej ${money(x.refundAmount)}: ${why}${back > 0 ? `, z tego ${money(back)} wróciło już przez płatności online` : ''}.`,
    x.paidOnline ? 'Klient zapłacił online, więc pieniądze oddasz w Panelu, w „Płatności online”: po anulowaniu ta wpłata pojawi się tam na górze, w „Do wyjaśnienia”.' : null].filter(Boolean).join(' ');
}
export const voucherRefund = (v: Voucher) => (v.source === 'reward' && v.refundAmount != null ? 'Nie ma nic do oddania: ten bon wydaliśmy bez opłaty.'
  : refundLine(v, voucherWorthLeft(v), v.kind === 'amount' ? `na bonie zostało ${money(v.balance)}` : `bon kosztował ${money(v.value)} i nie był użyty`));
export const passRefund = (p: Pass) =>
  refundLine(p, passWorthLeft(p), `${plural(p.left, 'zostało', 'zostały', 'zostało')} ${entriesText(p.left)} z ${p.entries} (karnet kosztował ${money(p.price)})`);

/** Przyszłe wizyty opłacone tym bonem albo karnetem: baza nie pozwoli go anulować, dopóki ich nie odwołasz. null = nie ma takich wizyt. */
export function futureVisitsText(n: number | undefined, what: 'bon' | 'karnet'): string | null {
  if (!n) return null;
  return `${what === 'bon' ? 'Tym bonem' : 'Tym karnetem'} ${plural(n, 'opłacona jest', 'opłacone są', 'opłaconych jest')} ${n} ${plural(n, 'przyszła wizyta', 'przyszłe wizyty', 'przyszłych wizyt')}. `
    + `Najpierw odwołaj ${n === 1 ? 'ją' : 'je'} w Planie dnia, potem anuluj ${what}.`;
}

/** Pytanie przed cofnięciem użycia bonu. bookingId = bonem opłacono rezerwację; bez niego bon wykorzystano w recepcji. */
export function undoQuestion(v: Voucher, r: Redemption): string {
  const back = v.kind === 'amount' ? `${r.amount == null ? 'Kwota' : money(r.amount)} wróci na bon` : 'Bon znowu będzie aktywny';
  if (!r.bookingId) return `${back}.`;
  if (r.bookingCancelled) return `Ta wizyta jest odwołana. ${back}.`; // klient zrezygnował po terminie, a właściciel jednak oddaje
  return [`Tym bonem klient zapłacił za rezerwację. ${back}, a wizyta zostaje: klient zapłaci za nią na miejscu.`,
    v.evening && v.eveningBookingId ? 'Wejście na saunę z tego bonu też zostanie odwołane, a klient dostanie wiadomość.' : null,
    'Jeśli wizyta jest już rozliczona, najpierw cofnij jej rozliczenie.'].filter(Boolean).join(' ');
}
/** Po wykorzystaniu bonu: ile na nim zostało według bazy. */
export const usedText = (v: Voucher | void): string => (v && v.kind === 'amount' && v.balance ? `Na bonie zostało ${money(v.balance)}.` : 'Bon wykorzystany w całości.');
/** Co baza odwołała razem z cofnięciem; undefined = nic. */
export const undoneText = (v: Voucher): string | undefined =>
  (v.cancelledVisit ? `Odwołane razem z tym: ${[v.cancelledVisit.title, v.cancelledVisit.start ? formatDateTime(new Date(v.cancelledVisit.start)) : null].filter(Boolean).join(', ')}.` : undefined);
