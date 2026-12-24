// Rozliczenie wizyty na miejscu (kwota i sposób płatności) i utarg: właściciel, recepcja, masażysta (migracje 0021, 0026, 0094).
// Do tego kwoty i daty wspólne dla Panelu. Reguł i uprawnień pilnuje baza. Tryb przykładowy: wszystko w pamięci telefonu. Bez .tsx (testy w Node).
import { ApiError, call, getMode } from './backend';

type Raw = Record<string, unknown>;
export type PayMethod = 'cash' | 'card' | 'blik' | 'transfer' | 'other';
export type VisitKind = 'masaz' | 'sauna' | 'wydarzenie';
export type Revenue = {
  from: string; to: string; total: number; count: number; byMethod: Record<PayMethod, number>; byKind: Record<VisitKind | 'inne', number>;
  vouchersSold: number; passesSold: number; unsettled: number;
  therapists?: { id: string; name: string; color: string | null; total: number; count: number }[] | null; // 0026: utarg każdego masażysty
};
// Wizyta do rozliczenia (plan dnia, lista gości): to, co baza dopisuje w 0021.
export type Settlement = {
  clientId: string | null; due: number | null; voucher: { number: number; kind: string; amount: number | null } | null;
  settled: { amount: number; method: PayMethod | null; at: string } | null;
};

export const METHOD_LABEL: Record<PayMethod, string> = { cash: 'Gotówka', card: 'Karta', blik: 'BLIK', transfer: 'Przelew', other: 'Inaczej' };
export const METHODS: PayMethod[] = ['cash', 'card', 'blik', 'transfer', 'other'];

// ---------- czyste funkcje (testy: tests/settlement.test.mjs) ----------
export const zl = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(2).replace('.', ',')} zł`;
export const isoToday = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const plDate = (iso: string | null | undefined) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '');
export const addDays = (iso: string, n: number) => {
  const [y, m, d] = iso.split('-').map(Number);
  return isoToday(new Date(y, m - 1, d + n));
};

// „12.05.2027”, „12-05-2027”, „2027-05-12” → „2027-05-12”; null, gdy to nie jest prawdziwa data.
export function parseDate(text: string): string | null {
  const t = text.trim();
  let y: number, m: number, d: number;
  let r = /^(\d{1,2})[.\-/ ](\d{1,2})[.\-/ ](\d{4})$/.exec(t);
  if (r) { d = +r[1]; m = +r[2]; y = +r[3]; } else {
    r = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
    if (!r) return null;
    y = +r[1]; m = +r[2]; d = +r[3];
  }
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return isoToday(dt);
}

// ---------- odczyt z bazy ----------
const num = (v: unknown, d = 0) => (v == null || v === '' ? d : Number(v));
const str = (v: unknown) => (v == null || v === '' ? null : String(v));
export function parseSettlement(m: Raw): Settlement {
  const v = m.voucher as Raw | null;
  const s = m.settled as Raw | null;
  return {
    clientId: str(m.clientId), due: m.due == null ? null : Number(m.due),
    voucher: v ? { number: num(v.number), kind: String(v.kind ?? 'amount'), amount: v.amount == null ? null : Number(v.amount) } : null,
    settled: s && typeof s === 'object' ? { amount: num(s.amount), method: (str(s.method) as PayMethod | null) ?? null, at: String(s.at ?? '') } : null,
  };
}

// Parametry ekranu „Rozlicz wizytę” (app/admin/rozlicz.tsx).
export function settleParams(a: { bookingId: string; name: string; what: string; price: number | null; pass: boolean; s: Settlement }) {
  const { s } = a;
  return {
    b: a.bookingId, name: a.name, what: a.what, price: a.price == null ? '' : String(a.price), due: s.due == null ? '' : String(s.due),
    pass: a.pass ? '1' : '',
    voucher: s.voucher ? `Bon nr ${s.voucher.number}${s.voucher.amount != null ? `: −${zl(s.voucher.amount)}` : ' (na usługę)'}` : '',
    sa: s.settled ? String(s.settled.amount) : '', sm: s.settled?.method ?? '',
  };
}
// Jedna linijka w planie dnia / na liście gości.
export function settleSummary(s: Settlement, pass: boolean) {
  if (s.settled) return `✓ Rozliczona: ${zl(s.settled.amount)}${s.settled.method ? ` · ${METHOD_LABEL[s.settled.method]}` : ''}`;
  const extra = [pass ? 'karnet' : null, s.voucher ? 'bon' : null].filter(Boolean).join(', ');
  return `${s.due == null ? 'Cena nieustalona' : `Do zapłaty: ${zl(s.due)}`}${extra ? ` (${extra})` : ''}`;
}

// ---------- zapis i utarg ----------
const isDemo = () => getMode() === 'demo';
const demoSettled = new Map<string, { amount: number; method: PayMethod | null; at: string }>();

export async function settleBooking(bookingId: string, amount: number, method: PayMethod | null): Promise<void> {
  if (!Number.isFinite(amount) || amount < 0) throw new ApiError('Wpisz kwotę, którą klient zapłacił na miejscu (0 lub więcej).');
  if (amount > 0 && !method) throw new ApiError('Zaznacz, jak klient zapłacił.');
  if (isDemo()) { demoSettled.set(bookingId, { amount, method: amount > 0 ? method : null, at: new Date().toISOString() }); return; }
  await call('admin_settle_booking', { p_booking: bookingId, p_amount: amount, p_method: amount > 0 ? method : null });
}

export async function unsettleBooking(bookingId: string): Promise<string | null> {
  if (isDemo()) { demoSettled.delete(bookingId); return null; }
  const r = await call<Raw>('admin_unsettle_booking', { p_booking: bookingId });
  return str(r?.warning);
}

export function demoSettlement(bookingId: string, due: number | null): Settlement {
  return { clientId: 'demo-client', due, voucher: null, settled: demoSettled.get(bookingId) ?? null };
}

/** „Mój utarg” masażysty; utarg całego obiektu jest w Raportach (src/reports.ts). */
export async function loadTherapistRevenue(from: string, to: string): Promise<Revenue> {
  if (isDemo()) return { from, to, total: 1_190, count: 7, byMethod: { cash: 510, card: 680, blik: 0, transfer: 0, other: 0 },
    byKind: { masaz: 1_190, sauna: 0, wydarzenie: 0, inne: 0 }, vouchersSold: 150, passesSold: 0, unsettled: 1, therapists: null };
  const r = await call<Raw>('therapist_revenue', { p_from: from, p_to: to });
  const m = (r?.byMethod as Raw) ?? {};
  return {
    from, to, total: num(r?.total), count: num(r?.count),
    byMethod: { cash: num(m.cash), card: num(m.card), blik: num(m.blik), transfer: num(m.transfer), other: num(m.other) },
    byKind: { masaz: num(r?.total), sauna: 0, wydarzenie: 0, inne: 0 }, vouchersSold: num(r?.vouchersSold), passesSold: num(r?.passesSold),
    unsettled: num(r?.unsettled), therapists: null,
  };
}
