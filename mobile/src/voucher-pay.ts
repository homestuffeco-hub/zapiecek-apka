// „Zapłać bonem” — po rezerwacji i w „Moich wizytach”. Baza: pay_booking_with_voucher / unpay_booking_voucher (migracja 0020).
import { getAvailability } from './availability';
import { ApiError, call, getMode, refreshed, sureWrite } from './backend';
import { lateVisit, offerDukatyAfterBooking, payFailed } from './dukaty-pay';
import { confirmEarlyUse, EARLY_TEXT, needsEarly } from './early-use';
import { lateText, otherPart, returnText } from './massage-rules';
import { getSessionState, refreshBookings, type MyBooking } from './session';
import { freshVisit } from './sure-booking';
import { confirmAsk, notify } from './ui';
import { bestVoucher, loadMyVouchers, money, plDate, type Voucher, type VoucherNeed } from './vouchers';

export { bestVoucher, voucherFits, type VoucherNeed } from './vouchers';

const worth = (v: Voucher) => (v.kind === 'amount' ? `zostało ${money(v.balance)}` : 'na tę usługę');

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
        await payFailed(e, bookingId, 'voucher', 'Nie udało się zapłacić bonem');
        loadMyVouchers(true).catch(() => {}); // po odmowie saldo na przycisku mogło być nieaktualne
      }
      onDone?.();
    }, onDone);
}

// Po udanej rezerwacji: jeśli klient ma pasujący bon — zapytaj; jeśli nie — zaproponuj dukaty. Zwraca true, gdy zapytano.
export async function offerVoucherAfterBooking(bookingId: string | null, need: VoucherNeed, onDone?: () => void): Promise<boolean> {
  if (!bookingId || getMode() !== 'live') return false;
  await loadMyVouchers(true).catch(() => {});
  const v = bestVoucher(need);
  // bez pasującego bonu — może dukaty z portfela
  if (!v) return offerDukatyAfterBooking(bookingId, onDone);
  askPayWithVoucher(bookingId, v, onDone);
  return true;
}

export const bookingNeed = (b: MyBooking): VoucherNeed => ({
  serviceId: b.serviceId, variantId: b.variantId, seats: b.kind === 'masaz' ? 1 : b.seats ?? 1, day: b.start ? b.start.slice(0, 10) : null,
  therapistId: b.therapistId ?? null,
});
