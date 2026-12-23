// „Zapłać dukatami” — w Moich wizytach i po rezerwacji (gdy nie ma pasującego bonu). Baza: pay_booking_with_dukaty (0021).
import { getAvailability } from './availability';
import { getMode, refreshed, sureWrite, type ApiError } from './backend';
import { dukaty, getWallet, loadWallet, payWithDukaty, redeemLimits, unpayDukaty, walletFor, zl, type Wallet } from './loyalty';
import { cancelUntil, lateText, otherPart, returnText, type MassageRules } from './massage-rules';
import { getSessionState, refreshBookings, type MyBooking } from './session';
import { failTitle, freshVisit } from './sure-booking';
import { confirmAsk, notify } from './ui';

// Cena całej wizyty (wieczór i wydarzenie: cena za osobę × osoby).
export const bookingTotal = (b: MyBooking) => (b.price == null ? null : b.kind === 'masaz' ? b.price : b.price * (b.seats ?? 1));

// Portfel tej wizyty: masaż → dukaty u masażysty, reszta → Zapiecek (osobne portfele, 0026).
const bookingWallet = (b: MyBooking, w: Wallet | null) => (w && w.loggedIn ? walletFor(w, b.kind === 'masaz' ? b.therapistId : null) : null);
const at = (name: string | null) => (name ? ` u: ${name}` : '');

// Ile dukatów można wydać na tę wizytę (null = nie da się).
export function dukatyFor(b: MyBooking, w: Wallet | null) {
  const bw = bookingWallet(b, w);
  if (!bw || !bw.rules.enabled || b.pass || b.dukaty || b.settled) return null;
  const total = bookingTotal(b);
  const lim = redeemLimits(bw.rules, total, b.due === undefined ? total : b.due, bw.balance);
  return lim.canPay ? { ...lim, balance: bw.balance } : null;
}

// Dukaty wracają także po późnym odwołaniu (regulamin, 0088), inaczej niż bon i karnet. Przepadają tylko przy nieobecności.
export const dukatyReturnText = (r: Pick<MassageRules, 'cancelEnforce' | 'cancelHours'>, late = false) =>
  `${late ? lateText(r, 'zadzwoń: dukaty wrócą') : returnText(r, 'dukaty wrócą', 'zadzwoń, dukaty też wrócą')} Przepadają, gdy nie przyjdziesz i nie odwołasz wizyty.`;

/** Zapisana wizyta, której klient sam już nie odwoła (termin właściciela minął, w pakiecie licząc od wcześniejszej części). */
export function lateVisit(b: MyBooking | null | undefined, r: MassageRules): boolean {
  if (!b || !r.cancelEnforce || !r.cancelHours) return false;
  const until = cancelUntil(b, r, otherPart(b, getSessionState().bookings));
  return !!until && +until <= Date.now();
}

/** Zapłata się nie zapisała. Wizytę mógł już opłacić drugi telefon albo obsługa, więc „zapłacisz na miejscu” mówimy dopiero po sprawdzeniu w bazie. */
export async function payFailed(e: unknown, id: string, how: 'voucher' | 'dukaty', title: string) {
  const { code, message } = e as ApiError;
  const b = code === 'unsure' ? null : await freshVisit(id).catch(() => null);
  if (b && (b.pass || b[how] || b.due === 0)) {
    notify('Zapłata jest już zapisana', b.due == null ? undefined : b.due > 0 ? `Na miejscu zostaje ${zl(b.due)}.` : 'Na miejscu nic nie płacisz.');
  } else {
    notify(failTitle(e, title), `${message}${b ? ` Rezerwacja jest zapisana — ${b.voucher || b.dukaty ? 'resztę zapłacisz' : 'zapłacisz'} na miejscu.` : ''}`);
  }
}

export function askPayWithDukaty(b: MyBooking, onDone?: () => void) {
  const w = getWallet();
  const lim = dukatyFor(b, w);
  const bw = bookingWallet(b, w);
  if (!bw || !lim) { onDone?.(); return; }
  const pts = lim.suggested;
  const value = Math.round(pts * bw.rules.valuePer100) / 100;
  const { rules } = getAvailability();
  confirmAsk('Zapłacić dukatami?',
    `Masz ${dukaty(bw.balance)}${at(bw.name)} (${zl(bw.value)}). Za tę wizytę zapłacisz ${dukaty(pts)} = ${zl(value)} mniej na miejscu.`
      + (pts < bw.balance ? ` Zostanie Ci ${dukaty(bw.balance - pts)}${at(bw.name)}.` : '') + ` ${dukatyReturnText(rules, lateVisit(b, rules))}`,
    `Zapłać ${dukaty(pts)}`, async () => {
      try {
        const r = await sureWrite(() => payWithDukaty(b.id, pts), async () => {
          const x = await freshVisit(b.id);
          if (!x?.dukaty) return null;
          await refreshed(loadWallet());
          return { ...x.dukaty, toPay: x.due ?? null, balance: bw.balance - x.dukaty.points };
        }, 'Nie wiemy, czy dukaty zostały użyte. Rezerwacja jest zapisana, a zapłatę sprawdzisz w Koncie.');
        await refreshBookings();
        notify('Opłacone dukatami 💰', `${zl(r.value)} mniej do zapłaty${r.toPay != null ? ` — na miejscu ${zl(r.toPay)}` : ''}. Zostało Ci ${dukaty(r.balance)}.`);
      } catch (e) {
        await payFailed(e, b.id, 'dukaty', 'Nie udało się zapłacić dukatami');
        loadWallet().catch(() => {}); // po odmowie saldo na przycisku mogło być nieaktualne
      }
      onDone?.();
    }, onDone);
}

export function askUnpayDukaty(b: MyBooking, onDone?: () => void) {
  if (!b.dukaty) { onDone?.(); return; }
  confirmAsk('Zrezygnować z dukatów?', `${dukaty(b.dukaty.points)} wróci do Twojego portfela, a całość zapłacisz na miejscu.`, 'Tak, oddaj dukaty', async () => {
    try {
      await sureWrite<unknown>(() => unpayDukaty(b.id), async () => {
        const x = await freshVisit(b.id);
        if (!x || x.dukaty) return null;
        await refreshed(loadWallet());
        return true;
      }, 'Nie wiemy, czy dukaty wróciły. Sprawdź w Koncie, gdy wróci internet.');
      await refreshBookings();
      notify('Dukaty wróciły do portfela');
    } catch (e) {
      notify(failTitle(e, 'Nie udało się'), (e as Error).message);
      if ((e as ApiError).code !== 'unsure') await refreshBookings();
    }
    onDone?.();
  }, onDone);
}

// Po udanej rezerwacji (bez bonu): jeśli w portfelu starczy dukatów — zapytaj. Zwraca true, gdy zapytano.
export async function offerDukatyAfterBooking(bookingId: string | null, onDone?: () => void): Promise<boolean> {
  if (!bookingId || getMode() !== 'live') return false;
  await refreshed(refreshBookings(), loadWallet());
  const b = getSessionState().bookings.find((x) => x.id === bookingId);
  if (!b || !dukatyFor(b, getWallet())) return false;
  askPayWithDukaty(b, onDone);
  return true;
}
