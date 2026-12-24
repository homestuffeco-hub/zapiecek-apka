// „Zapłać bonem” — po rezerwacji i w „Moich wizytach”. Baza: pay_booking_with_voucher / unpay_booking_voucher (migracja 0020).
import { getAvailability } from './availability';
import { ApiError, call, getMode, refreshed, sureWrite } from './backend';
import { confirmEarlyUse, EARLY_TEXT, needsEarly } from './early-use';
import { cancelUntil, lateText, otherPart, returnText, type MassageRules } from './massage-rules';
import { getSessionState, refreshBookings, type MyBooking } from './session';
import { zl } from './settlement';
import { failTitle, freshVisit } from './sure-booking';
import { confirmAsk, notify } from './ui';
import { bestVoucher, loadMyVouchers, money, plDate, type Voucher, type VoucherNeed } from './vouchers';

export { bestVoucher, voucherFits, type VoucherNeed } from './vouchers';

const worth = (v: Voucher) => (v.kind === 'amount' ? `zostało ${money(v.balance)}` : 'na tę usługę');

/** Zapisana wizyta, której klient sam już nie odwoła (termin właściciela minął, w pakiecie licząc od wcześniejszej części). */
export function lateVisit(b: MyBooking | null | undefined, r: MassageRules): boolean {
  if (!b || !r.cancelEnforce || !r.cancelHours) return false;
  const until = cancelUntil(b, r, otherPart(b, getSessionState().bookings));
  return !!until && +until <= Date.now();
}

/** Zapłata się nie zapisała. Wizytę mógł już opłacić drugi telefon albo obsługa, więc „zapłacisz na miejscu” mówimy dopiero po sprawdzeniu w bazie. */
async function payFailed(e: unknown, id: string, title: string) {
  const { code, message } = e as ApiError;
  const b = code === 'unsure' ? null : await freshVisit(id).catch(() => null);
  if (b && (b.pass || b.voucher || b.due === 0)) {
    notify('Zapłata jest już zapisana', b.due == null ? undefined : b.due > 0 ? `Na miejscu zostaje ${zl(b.due)}.` : 'Na miejscu nic nie płacisz.');
  } else {
    notify(failTitle(e, title), `${message}${b ? ' Rezerwacja jest zapisana — zapłacisz na miejscu.' : ''}`);
  }
}

// evening = the sauna evening booked together with the massage (a massage + sauna voucher, 0084)
export async function payWithVoucher(bookingId: string, voucherId: string): Promise<{ paid: number | null; toPay: number; evening: string | null }> {
  if (getMode() !== 'live') throw new ApiError('Płatność bonem działa w aplikacji po zalogowaniu.');
  const r = await sureWrite(() => call<{ paid: number | null; toPay: number; evening?: string | null }>('pay_booking_with_voucher', { p_booking: bookingId, p_voucher: voucherId }), async () => {
    const b = await freshVisit(bookingId);
    return b?.voucher ? { paid: b.voucher.amount, toPay: b.due ?? 0, evening: b.promotion ? null : otherPart(b, getSessionState().bookings)?.id } : null;
  }, 'Nie wiemy, czy bon został użyty. Rezerwacja jest zapisana, a zapłatę sprawdzisz w Koncie.');
  await refreshed(refreshBookings(), loadMyVouchers(true));
  return { paid: r?.paid == null ? null : Number(r.paid), toPay: Number(r?.toPay ?? 0), evening: r?.evening ?? null };
}

export async function unpayVoucher(bookingId: string) {
  if (getMode() !== 'live') throw new ApiError('Płatność bonem działa w aplikacji po zalogowaniu.');
  await sureWrite<unknown>(() => call('unpay_booking_voucher', { p_booking: bookingId }), async () => {
    const b = await freshVisit(bookingId);
    return b && !b.voucher ? true : null;
  }, 'Nie wiemy, czy bon wrócił. Sprawdź w Koncie, gdy wróci internet.');
  await refreshed(refreshBookings(), loadMyVouchers(true));
}

// Pytanie „Zapłacić bonem?” z wynikiem w komunikacie.
export function askPayWithVoucher(bookingId: string, v: Voucher, onDone?: () => void) {
  const { rules } = getAvailability();
  const { bookings } = getSessionState(), visit = bookings.find((b) => b.id === bookingId);
  // bon płaci za cały pakiet, więc o 14 dniach decyduje jego wcześniejsza część (w promocji masaż bywa innego dnia niż sauna)
  const firstDay = [visit?.start, visit && otherPart(visit, bookings)?.start].flatMap((x) => (x ? [x.slice(0, 10)] : [])).sort()[0];
  const late = lateVisit(visit, rules), early = needsEarly(v, firstDay);
  confirmAsk('Zapłacić bonem?', `${v.title} (nr ${v.number}) — ${worth(v)}, ważny do ${plDate(v.validUntil)}.${v.evening ? ' Wejście na saunę tego samego dnia jest w cenie.' : ''} ${late ? lateText(rules, 'bon przepada') : returnText(rules, 'bon wróci', 'przepada')}${early ? `\n\n${EARLY_TEXT}` : ''}`,
    early ? 'Potwierdzam i płacę bonem' : 'Zapłać bonem', async () => {
      try {
        if (early) await confirmEarlyUse(v.id);
        const r = await payWithVoucher(bookingId, v.id);
        notify('Opłacone bonem 🎁', r.toPay > 0 ? `Z bonu: ${money(r.paid)}. Resztę (${money(r.toPay)}) zapłacisz na miejscu.`
          : `Na miejscu nic nie płacisz.${r.evening ? ' Wieczór w saunie tego dnia też jest zapisany.' : ''}`);
      } catch (e) {
        await payFailed(e, bookingId, 'Nie udało się zapłacić bonem');
        loadMyVouchers(true).catch(() => {}); // po odmowie saldo na przycisku mogło być nieaktualne
      }
      onDone?.();
    }, onDone);
}

// Po udanej rezerwacji: jeśli klient ma pasujący bon — zapytaj. Zwraca true, gdy zapytano.
export async function offerVoucherAfterBooking(bookingId: string | null, need: VoucherNeed, onDone?: () => void): Promise<boolean> {
  if (!bookingId || getMode() !== 'live') return false;
  await loadMyVouchers(true).catch(() => {});
  const v = bestVoucher(need);
  if (!v) return false;
  askPayWithVoucher(bookingId, v, onDone);
  return true;
}

export const bookingNeed = (b: MyBooking): VoucherNeed => ({
  serviceId: b.serviceId, variantId: b.variantId, seats: b.kind === 'masaz' ? 1 : b.seats ?? 1, day: b.start ? b.start.slice(0, 10) : null,
  therapistId: b.therapistId ?? null,
});
