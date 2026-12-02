// „Zapłać dukatami” — w Moich wizytach i po rezerwacji (gdy nie ma pasującego bonu). Baza: pay_booking_with_dukaty (0021).
import { getMode } from './backend';
import { dukaty, getWallet, loadWallet, payWithDukaty, redeemLimits, unpayDukaty, zl, type Wallet } from './loyalty';
import { getSessionState, refreshBookings, type MyBooking } from './session';
import { confirmAsk, notify } from './ui';

// Cena całej wizyty (wieczór i wydarzenie: cena za osobę × osoby).
export const bookingTotal = (b: MyBooking) => (b.price == null ? null : b.kind === 'masaz' ? b.price : b.price * (b.seats ?? 1));

// Ile dukatów można wydać na tę wizytę (null = nie da się).
export function dukatyFor(b: MyBooking, w: Wallet | null) {
  if (!w || !w.loggedIn || !w.rules.enabled || b.pass || b.dukaty || b.settled) return null;
  const total = bookingTotal(b);
  const lim = redeemLimits(w.rules, total, b.due === undefined ? total : b.due, w.balance);
  return lim.canPay ? lim : null;
}

export function askPayWithDukaty(b: MyBooking, onDone?: () => void) {
  const w = getWallet();
  const lim = dukatyFor(b, w);
  if (!w || !lim) { onDone?.(); return; }
  const pts = lim.suggested;
  const value = Math.round(pts * w.rules.valuePer100) / 100;
  confirmAsk('Zapłacić dukatami?',
    `Masz ${dukaty(w.balance)} (${zl(w.value)}). Za tę wizytę zapłacisz ${dukaty(pts)} = ${zl(value)} mniej na miejscu.`
      + (pts < w.balance ? ` Zostanie Ci ${dukaty(w.balance - pts)}.` : '') + ' Odwołasz wizytę — dukaty wrócą.',
    `Zapłać ${dukaty(pts)}`, async () => {
      try {
        const r = await payWithDukaty(b.id, pts);
        await refreshBookings();
        notify('Opłacone dukatami 💰', `${zl(r.value)} mniej do zapłaty${r.toPay != null ? ` — na miejscu ${zl(r.toPay)}` : ''}. Zostało Ci ${dukaty(r.balance)}.`);
      } catch (e) {
        notify('Nie udało się zapłacić dukatami', `${(e as Error).message} Rezerwacja jest zapisana — zapłacisz na miejscu.`);
      }
      onDone?.();
    }, onDone);
}

export function askUnpayDukaty(b: MyBooking) {
  if (!b.dukaty) return;
  confirmAsk('Zrezygnować z dukatów?', `${dukaty(b.dukaty.points)} wróci do Twojego portfela, a całość zapłacisz na miejscu.`, 'Tak, oddaj dukaty', async () => {
    try { await unpayDukaty(b.id); await refreshBookings(); notify('Dukaty wróciły do portfela'); } catch (e) { notify('Nie udało się', (e as Error).message); }
  });
}

// Po udanej rezerwacji (bez bonu): jeśli w portfelu starczy dukatów — zapytaj. Zwraca true, gdy zapytano.
export async function offerDukatyAfterBooking(bookingId: string | null, onDone?: () => void): Promise<boolean> {
  if (!bookingId || getMode() !== 'live') return false;
  await Promise.all([refreshBookings(), loadWallet().catch(() => {})]);
  const b = getSessionState().bookings.find((x) => x.id === bookingId);
  if (!b || !dukatyFor(b, getWallet())) return false;
  askPayWithDukaty(b, onDone);
  return true;
}
