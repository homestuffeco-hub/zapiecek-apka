// „Zapłać bonem” — po rezerwacji i w „Moich wizytach”. Baza: pay_booking_with_voucher / unpay_booking_voucher (migracja 0020).
import { ApiError, call, getMode } from './backend';
import { offerDukatyAfterBooking } from './dukaty-pay';
import { refreshBookings, type MyBooking } from './session';
import { confirmAsk, notify } from './ui';
import { bestVoucher, loadMyVouchers, money, plDate, type Voucher, type VoucherNeed } from './vouchers';

export { bestVoucher, voucherFits, type VoucherNeed } from './vouchers';

const worth = (v: Voucher) => (v.kind === 'amount' ? `zostało ${money(v.balance)}` : 'na tę usługę');

// evening = the sauna evening booked together with the massage (a massage + sauna voucher, 0084)
export async function payWithVoucher(bookingId: string, voucherId: string): Promise<{ paid: number | null; toPay: number; evening: string | null }> {
  if (getMode() !== 'live') throw new ApiError('Płatność bonem działa w aplikacji po zalogowaniu.');
  const r = await call<{ paid: number | null; toPay: number; evening?: string | null }>('pay_booking_with_voucher', { p_booking: bookingId, p_voucher: voucherId });
  await Promise.all([refreshBookings(), loadMyVouchers(true).catch(() => {})]);
  return { paid: r?.paid == null ? null : Number(r.paid), toPay: Number(r?.toPay ?? 0), evening: r?.evening ?? null };
}

export async function unpayVoucher(bookingId: string) {
  if (getMode() !== 'live') throw new ApiError('Płatność bonem działa w aplikacji po zalogowaniu.');
  await call('unpay_booking_voucher', { p_booking: bookingId });
  await Promise.all([refreshBookings(), loadMyVouchers(true).catch(() => {})]);
}

// Pytanie „Zapłacić bonem?” z wynikiem w komunikacie.
export function askPayWithVoucher(bookingId: string, v: Voucher, onDone?: () => void) {
  confirmAsk('Zapłacić bonem?', `${v.title} (nr ${v.number}) — ${worth(v)}, ważny do ${plDate(v.validUntil)}.${v.evening ? ' Wejście na saunę tego samego dnia jest w cenie.' : ''} Odwołasz wizytę — bon wróci.`,
    'Zapłać bonem', async () => {
      try {
        const r = await payWithVoucher(bookingId, v.id);
        notify('Opłacone bonem 🎁', r.toPay > 0 ? `Z bonu: ${money(r.paid)}. Resztę (${money(r.toPay)}) zapłacisz na miejscu.`
          : `Na miejscu nic nie płacisz.${r.evening ? ' Wieczór w saunie tego dnia też jest zapisany.' : ''}`);
      } catch (e) {
        notify('Nie udało się zapłacić bonem', `${(e as Error).message} Rezerwacja jest zapisana — zapłacisz na miejscu.`);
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
