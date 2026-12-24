// Bony podarunkowe: sklep dla klienta, „Moje bony”, panel właściciela (sprzedaż, płatność, realizacja).
// Baza: migracja 0015 (reguły, kody, uprawnienia sprawdza baza). Tryb przykładowy — wszystko w pamięci telefonu.
import { useSyncExternalStore } from 'react';
import { ApiError, call, getMode, refreshed } from './backend';
import { getCatalog, isBookable, offersVariant, therapistDoes } from './catalog';
import { moneyForDb, moneyFromText } from './number-text';
import { demoShopPay, demoWaiting, NO_ONLINE, parsePayment, parseProviders, registerDemoItem, type PayChoice, type Payment } from './payments';
import { plural } from './plural';
import type { Raw } from './sauna';
import { formatDateTime, isoDate } from './slots';
import { seedVoucherOffers } from './voucher-seed';

export type VoucherKind = 'amount' | 'service';
export type VoucherState = 'pending' | 'active' | 'expired' | 'used' | 'cancelled';
export type PaidWith = 'cash' | 'card' | 'blik' | 'transfer' | 'other';
export type VoucherOffer = {
  id: string; kind: VoucherKind; title: string; description: string; price: number; serviceId: string | null; variantId: string | null;
  people: number; validMonths: number; ownValidity: boolean; visible: boolean; service: string | null; minutes: number | null;
  // a therapist's voucher (0082), to be used only with this person; null = Zapiecek
  therapistId: string | null; therapist: string | null; therapistColor: string | null;
  // 0084: a massage + sauna entry on the same day; the split of the price is known only to the owner and the therapist
  evening: boolean; massagePart?: number | null; saunaPart?: number | null;
  timeOff?: boolean; // 0090: ten czas masażu jest wyłączony, więc sklep bonu nie pokazuje
};
/** Podpis przy ofercie bonu i karnetu, której klient nie widzi, bo jej czas masażu jest wyłączony. */
export const TIME_OFF = 'Klienci tego nie widzą: ten czas masażu jest wyłączony. Wejdź w edycję i wybierz inny czas.';
export type ShopSettings = {
  onlineOrders: boolean; customAmount: boolean; minAmount: number; maxAmount: number; validMonths: number; transfer: boolean; terms: string;
  payOnline: string[]; payHours: number | null; // 0087: operatorzy płatności online i ile godzin czeka zamówienie „Zapłać teraz”
};
export type VoucherSettings = Omit<ShopSettings, 'transfer' | 'payOnline' | 'payHours'> & { transferName: string | null; transferAccount: string | null };
export type Transfer = { name: string; account: string; title: string; amount: number };
// Od 0090 dla właściciela i masażysty: bookingId = bonem opłacono rezerwację (brak = wykorzystany w recepcji), bookingCancelled = ta wizyta
// jest odwołana, a bon nie wrócił, requestId = numer nadany przez telefon
export type Redemption = { id: number; amount: number | null; note: string | null; at: string; undone: boolean; bookingId?: string | null; requestId?: string | null; bookingCancelled?: boolean };
export type Voucher = {
  id: string; number: number; kind: VoucherKind; title: string; description: string | null; value: number; balance: number | null;
  people: number; serviceId: string | null; variantId: string | null; state: VoucherState; code: string | null; validUntil: string | null; validMonths: number;
  recipientName: string | null; fromName: string | null; message: string | null;
  payChoice: PayChoice | null; paidWith: PaidWith | null; paidAt: string | null; createdAt: string;
  cancelReason: string | null; source: 'app' | 'admin' | 'reward';
  buyerName: string | null; buyerPhone: string | null; buyerEmail: string | null; buyerAccount: boolean; holderName: string | null; note: string | null;
  codeHidden?: boolean; // 0094: recepcja widzi tylko końcówkę kodu bonu, którego nie sprzedała
  redemptions: Redemption[]; mine: 'bought' | 'received' | 'both' | null; transfer: Transfer | null;
  payment: Payment | null; // płatność online w toku (operator czeka np. na bank)
  therapistId: string | null; therapist: string | null;
  evening: boolean; eveningBookingId: string | null; massagePart?: number | null; saunaPart?: number | null; // 0084, see VoucherOffer
  // 0090, tylko dla właściciela i masażysty: ile najwyżej oddać (null = starsza baza nie wie), przyszłe wizyty opłacone tym bonem, wpłata online
  refundAmount?: number | null; futureVisits?: number; paidOnline?: boolean;
  earlyUntil?: string | null; earlyAt?: string | null; // 0092, tak samo jak w karnecie (passes.ts)
  cancelledVisit?: { id: string; title: string; start: string | null } | null; // tylko w odpowiedzi na cofnięcie: odwołane razem z nim wejście na saunę
};
export type VoucherOverview = {
  pending: number; active: number; activeValue: number; expiringSoon: number; soldMonth: number; soldMonthValue: number; redeemedMonthValue: number;
};
export type OrderForm = { offerId: string | null; amount: string; recipientName: string; fromName: string; message: string; payChoice: PayChoice };
export type SaleForm = {
  offerId: string | null; kind: VoucherKind; title: string; value: string; recipientName: string; fromName: string; message: string;
  buyerName: string; buyerPhone: string; note: string; paid: boolean; paidWith: PaidWith; validMonths: number | null;
  serviceId?: string | null; variantId?: string | null; // a service voucher sold by a therapist without an offer
};
export type OfferDraft = {
  id?: string | null; kind: VoucherKind; title: string; description: string; price: string; serviceId: string | null; variantId: string | null;
  people: number; validMonths: number | null; visible: boolean;
  providerId?: string | null; // owner only: whose voucher (null = Zapiecek, missing = keep the current one)
  evening?: boolean; massagePart?: number | null; saunaPart?: number | null; // owner only (0084); missing = keep, null parts = the default split
};
export type VoucherFilter = 'all' | VoucherState;

export const STATE_LABEL: Record<VoucherState, string> = {
  pending: 'Czeka na płatność', active: 'Aktywny', expired: 'Wygasł', used: 'Wykorzystany', cancelled: 'Anulowany',
};
export const PAID_WITH: Record<PaidWith, string> = { cash: 'Gotówka', card: 'Karta', blik: 'BLIK', transfer: 'Przelew', other: 'Inaczej' };
export const FILTERS: { key: VoucherFilter; label: string }[] = [
  { key: 'pending', label: 'Do opłacenia' }, { key: 'active', label: 'Aktywne' }, { key: 'expired', label: 'Wygasłe' },
  { key: 'used', label: 'Wykorzystane' }, { key: 'cancelled', label: 'Anulowane' }, { key: 'all', label: 'Wszystkie' },
];
// „u: Ania” next to a therapist's voucher; null = Zapiecek.
export const voucherAt = (v: { therapist: string | null }) => (v.therapist ? `u: ${v.therapist}` : null);
// The same as a separate line under the title; null when the title already ends with it (np. „Masaż bez opłaty u: Ania”).
export const voucherAtLine = (v: { title: string; therapist: string | null }) => { const at = voucherAt(v); return at && !v.title.trim().endsWith(at) ? at : null; };
// ---------- massage + sauna voucher (0084) ----------
const cents = (n: number) => Math.round(n * 100);
// The default split of the price (the same rule as in the database): sauna = entry price × people, never more than the whole price.
export function packageSplitDefault(price: number, saunaPrice: number | null, people: number): { massage: number; sauna: number } {
  const sauna = Math.min(cents(price), cents((saunaPrice ?? 0) * people));
  return { massage: (cents(price) - sauna) / 100, sauna: sauna / 100 };
}
export const packageSplitProblem = (price: number, massage: number, sauna: number): string | null =>
  (massage >= 0 && sauna >= 0 && cents(massage) + cents(sauna) === cents(price) ? null : 'Za masaż i za saunę muszą razem dać cenę bonu.');
// What the voucher covers, for the client; null for every other voucher.
/** Na co jest bon, jednym zdaniem przed zakupem; null = bon na wpisaną kwotę. */
export const voucherFor = (o: VoucherOffer | null) => (o?.kind === 'service'
  ? `Na co: ${o.service ?? o.title}${o.minutes ? `, ${o.minutes} min` : ''}, ${o.people} ${plural(o.people, 'osoba', 'osoby', 'osób')}, jedna wizyta`
  : o?.therapistId ? 'Na masaże u tej osoby, także w kilku częściach' : 'Na masaże, wydarzenia i promocje, także w kilku częściach');
export const packageLine = (v: { evening: boolean; people: number }) =>
  (v.evening ? `masaż + wejście na saunę tego samego dnia (dla ${v.people} ${v.people === 1 ? 'osoby' : 'osób'})` : null);

// Redeeming at the desk uses up the whole voucher but books no evening (only paying in the app does); only the owner edits the guest list.
export const deskEveningHint = (v: { evening: boolean }, owner: boolean) =>
  (v.evening ? `Ten bon obejmuje też wejście na saunę tego samego dnia. Tutaj wieczór nie zapisze się sam: ${owner ? 'dopisz klienta do listy gości' : 'poproś właściciela, żeby dopisał klienta do listy gości'}.` : null);

/** Po odwołaniu części pakietu: co z drugą. */
export const packageDone = (byClient: boolean, owner: boolean) => (byClient ? 'Odwołane są obie części pakietu.'
  : `Druga część pakietu została. ${owner ? 'W planie dnia jest' : 'Właściciel dostał'} zadanie, żeby zapytać o nią klienta.`);
// Two bookings made from one voucher: a package without a promotion.
export const VOUCHER_PACKAGE = 'To pakiet z bonu: masaż + wejście na saunę';
// We cancel one half of a package: what happens to the other half (0095). promotion is null for a voucher package (booking_package_info).
// The reception (0096) neither sets prices nor sees tasks, so the rest goes to the owner.
export type PackageOther = { promotion: string | null; other: string; start: string };
export const packageCancelText = (p: PackageOther, owner: boolean) =>
  `${p.promotion ? `To część promocji „${p.promotion}”` : VOUCHER_PACKAGE}. Druga część: ${p.other}, ${formatDateTime(new Date(p.start))}.\n\n`
  + `My odwołujemy: druga część zostaje. ${owner ? 'Zapytaj klienta, czy ją zostawia, i ustal cenę. Zadanie o tym będzie w planie dnia.'
    : 'Właściciel dostanie zadanie, żeby zapytać o nią klienta i ustalić cenę.'}\n\nKlient zrezygnował: odwołają się obie części.`;

// „Wykorzystaj” on a therapist's voucher → parameters of /masaz: the person and the massage from the voucher
// (an amount voucher: the first massage this person does, so that the screen does not open on somebody else's).
export function massageParams(v: { therapistId: string | null; serviceId: string | null }): { t?: string; s?: string } {
  const { therapists, services } = getCatalog();
  const t = therapists.find((x) => x.id === v.therapistId);
  const s = v.serviceId ?? (t && services.find((x) => isBookable(x) && therapistDoes(t, x.id) && x.variants.some((o) => offersVariant(t, o)))?.id);
  return { ...(v.therapistId ? { t: v.therapistId } : {}), ...(s ? { s } : {}) };
}
export const PREVIEW_NO_ORDER = 'W podglądzie zamawianie bonów jest wyłączone — klient zamawia w aplikacji po zalogowaniu. Ty sprzedajesz bony w Panelu → Bony.';

// „120 zł”, „120,50 zł”
export const money = (n: number | null | undefined) =>
  n == null ? '' : `${Number.isInteger(Number(n)) ? Number(n) : Number(n).toFixed(2).replace('.', ',')} zł`;
// „2027-05-30” → „30.05.2027”
export const plDate = (iso: string | null | undefined) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '');
export const addMonths = (iso: string, n: number) => {
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(y, m - 1 + n, 1);
  const last = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
  return isoDate(new Date(t.getFullYear(), t.getMonth(), Math.min(d, last)));
};
// Niewykorzystana część zapłaconego bonu w złotych (tak samo liczy baza, item_refund_info w 0090).
export const voucherWorthLeft = (v: { paidAt: string | null; source: string; kind: VoucherKind; balance: number | null; value: number; redemptions: Redemption[] }) =>
  (!v.paidAt || v.source === 'reward' ? 0 : v.kind === 'amount' ? Math.min(v.balance ?? 0, v.value) : v.redemptions.some((r) => !r.undone) ? 0 : v.value);
// Co zostało na bonie — krótko, do list.
export const voucherWorth = (v: Voucher) =>
  v.kind === 'amount' ? (v.state === 'active' || v.state === 'expired' ? `zostało ${money(v.balance)}` : money(v.value)) : money(v.value);
/** Linijka dla właściciela przy bonie i karnecie (0092); null = klient nie musiał potwierdzać albo jeszcze tego nie zrobił. */
export const earlyLine = (v: { earlyAt?: string | null }) =>
  (v.earlyAt ? `Klient potwierdził ${plDate(isoDate(new Date(v.earlyAt)))}, że chce skorzystać przed końcem 14 dni na zwrot.` : null);
// Tekst do wysłania obdarowanemu (WhatsApp, SMS, Messenger).
export function shareText(v: Voucher) {
  return [
    `🎁 Bon podarunkowy do Sauny Zapiecek: ${v.title}${v.kind === 'amount' && v.balance != null && v.balance !== v.value ? ` (zostało ${money(v.balance)})` : ''}`,
    v.recipientName ? `Dla: ${v.recipientName}` : null,
    v.fromName ? `Od: ${v.fromName}` : null,
    v.message ? `„${v.message}”` : null,
    v.evening ? `W cenie: ${packageLine(v)}` : null,
    v.code ? `Kod: ${v.code}` : null,
    v.validUntil ? `Ważny do: ${plDate(v.validUntil)}` : null,
    v.therapist ? `Do wykorzystania przy masażu u: ${v.therapist}` : null,
    'Termin zarezerwujesz w aplikacji Zapiecek albo telefonicznie. Sauna Zapiecek, ul. Podgórna 11, Studzianki.',
  ].filter(Boolean).join('\n');
}

// ---------- stan ----------
type State = {
  offers: VoucherOffer[]; shop: ShopSettings | null; mine: Voucher[]; mineLoaded: boolean;
  adminOffers: VoucherOffer[]; settings: VoucherSettings | null; list: Voucher[]; overview: VoucherOverview | null;
};
const empty: State = { offers: [], shop: null, mine: [], mineLoaded: false, adminOffers: [], settings: null, list: [], overview: null };
let state: State = empty;
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useVouchers = () => useSyncExternalStore(subscribe, () => state, () => state);
export const getVoucherState = () => state;
let asked = 0, shown = 0; // spóźniona odpowiedź nie cofa nowszej listy ani nie pokazuje bonów osoby, która się wylogowała
export function clearMyVouchers() { shown = ++asked; set({ mine: [], mineLoaded: false }); }
let person = 0; // spóźniona odpowiedź poprzedniej osoby nie wraca na listy Panelu
/** Listy Panelu (nazwiska, telefony, kody) znikają przy zmianie osoby i uprawnień recepcji (session.ts). */
export function clearAdminVouchers() { person++; set({ adminOffers: [], settings: null, list: [], overview: null }); }
const isDemo = () => getMode() === 'demo';

// ---------- odczyt z bazy ----------
const num = (v: unknown) => (v == null ? null : Number(v));
const str = (v: unknown) => (v == null || v === '' ? null : String(v));
export const parseOffer = (r: Raw): VoucherOffer => ({
  id: String(r.id), kind: r.kind === 'service' ? 'service' : 'amount', title: String(r.title ?? ''), description: String(r.description ?? ''),
  price: Number(r.price ?? 0), serviceId: str(r.serviceId), variantId: str(r.variantId), people: Number(r.people ?? 1),
  validMonths: Number(r.validMonths ?? 6), ownValidity: !!r.ownValidity, visible: r.visible !== false, service: str(r.service), minutes: num(r.minutes),
  therapistId: str(r.therapistId), therapist: str(r.therapist), therapistColor: str(r.therapistColor),
  evening: r.evening === true, massagePart: num(r.massagePart), saunaPart: num(r.saunaPart),
  ...(r.timeOff === true ? { timeOff: true } : {}),
});
export const parseVoucher = (r: Raw): Voucher => {
  const t = r.transfer as Raw | undefined, gone = r.cancelledVisit as Raw | null | undefined;
  return {
    id: String(r.id), number: Number(r.number ?? 0), kind: r.kind === 'service' ? 'service' : 'amount', title: String(r.title ?? ''),
    description: str(r.description), value: Number(r.value ?? 0), balance: num(r.balance), people: Number(r.people ?? 1),
    serviceId: str(r.serviceId), variantId: str(r.variantId),
    state: (r.state as VoucherState) ?? 'pending', code: str(r.code), codeHidden: r.codeHidden === true, validUntil: str(r.validUntil), validMonths: Number(r.validMonths ?? 6),
    recipientName: str(r.recipientName), fromName: str(r.fromName), message: str(r.message),
    payChoice: (str(r.payChoice) as Voucher['payChoice']) ?? null, paidWith: (str(r.paidWith) as PaidWith | null) ?? null, paidAt: str(r.paidAt),
    createdAt: String(r.createdAt ?? ''), cancelReason: str(r.cancelReason), source: r.source === 'app' || r.source === 'reward' ? r.source : 'admin',
    buyerName: str(r.buyerName), buyerPhone: str(r.buyerPhone), buyerEmail: str(r.buyerEmail), buyerAccount: !!r.buyerAccount,
    holderName: str(r.holderName), note: str(r.note),
    redemptions: ((r.redemptions as Raw[]) ?? []).map((x) => ({ id: Number(x.id), amount: num(x.amount), note: str(x.note), at: String(x.at ?? ''), undone: !!x.undone, bookingId: str(x.bookingId), requestId: str(x.requestId), bookingCancelled: x.bookingCancelled === true })),
    mine: (str(r.mine) as Voucher['mine']) ?? null,
    transfer: t ? { name: String(t.name ?? ''), account: String(t.account ?? ''), title: String(t.title ?? ''), amount: Number(t.amount ?? 0) } : null,
    payment: parsePayment(r.payment as Raw | undefined),
    therapistId: str(r.therapistId), therapist: str(r.therapist),
    evening: r.evening === true, eveningBookingId: str(r.eveningBookingId), massagePart: num(r.massagePart), saunaPart: num(r.saunaPart),
    refundAmount: num(r.refundAmount), futureVisits: Number(r.futureVisits ?? 0), paidOnline: r.paidOnline === true,
    earlyUntil: str(r.earlyUntil), earlyAt: str(r.earlyAt),
    cancelledVisit: gone ? { id: String(gone.id), title: String(gone.title ?? ''), start: str(gone.start) } : null,
  };
};
// therapist_find_voucher answers {ok: true, voucher} or {ok: false, error}: the database counts misses, so a miss is not an exception there.
export const parseFound = (r: Raw | null | undefined): Voucher => {
  if (!r?.ok || !r.voucher) throw new ApiError(String(r?.error ?? 'Nie ma takiego bonu u Ciebie.'));
  return parseVoucher(r.voucher as Raw);
};
const parseShop = (r: Raw): ShopSettings => ({
  onlineOrders: r.onlineOrders !== false, customAmount: r.customAmount !== false, minAmount: Number(r.minAmount ?? 50), maxAmount: Number(r.maxAmount ?? 2000),
  validMonths: Number(r.validMonths ?? 6), transfer: !!r.transfer, terms: String(r.terms ?? ''),
  payOnline: parseProviders(r.payOnline), payHours: num(r.payHours),
});
const parseSettings = (r: Raw): VoucherSettings => ({
  onlineOrders: r.onlineOrders !== false, customAmount: r.customAmount !== false, minAmount: Number(r.minAmount ?? 50), maxAmount: Number(r.maxAmount ?? 2000),
  validMonths: Number(r.validMonths ?? 6), terms: String(r.terms ?? ''), transferName: str(r.transferName), transferAccount: str(r.transferAccount),
});

// ---------- klient ----------
export async function loadShop() {
  if (isDemo()) { set({ offers: demoOffers().filter((o) => o.visible).map((o) => ({ ...o, massagePart: null, saunaPart: null })), shop: demoShop() }); return; }
  const r = await call<Raw>('app_voucher_shop');
  set({ offers: ((r?.offers as Raw[]) ?? []).map(parseOffer), shop: parseShop((r?.settings as Raw) ?? {}) });
}

export async function loadMyVouchers(loggedIn: boolean) {
  if (isDemo()) { set({ mine: demoVouchers().filter((v) => v.mine).map((v) => withState(v)), mineLoaded: true }); return; }
  const n = ++asked;
  const mine = getMode() === 'live' && loggedIn ? ((await call<Raw[]>('app_my_vouchers')) ?? []).map(parseVoucher) : [];
  if (n < shown) return;
  shown = n;
  set({ mine, mineLoaded: true });
}

// requestId (też niżej, przy sprzedaży i użyciu bonu): numer zapisu z telefonu, src/request-id.ts
const numbered = (requestId?: string) => (requestId ? { requestId } : {});
export async function orderVoucher(f: OrderForm, requestId?: string): Promise<Voucher> {
  const mode = getMode();
  if (mode === 'preview') throw new ApiError(PREVIEW_NO_ORDER);
  if (mode === 'demo') {
    const v = demoOrder(f);
    await loadMyVouchers(true);
    return v;
  }
  const r = await call<Raw>('order_voucher', { p: {
    offerId: f.offerId, amount: f.offerId ? null : moneyForDb(f.amount), recipientName: f.recipientName, fromName: f.fromName, message: f.message, payChoice: f.payChoice,
    ...numbered(requestId),
  } });
  // zamówienie już jest: gdy odświeżenie listy się nie uda, dopisujemy je sami (inaczej klient zamówiłby drugi raz)
  const v = parseVoucher(r);
  await loadMyVouchers(true).catch(() => set({ mine: [v, ...state.mine] }));
  return v;
}

export async function cancelMyOrder(id: string) {
  if (getMode() === 'preview') throw new ApiError(PREVIEW_NO_ORDER);
  if (isDemo()) {
    const v = demoVouchers().find((x) => x.id === id && x.mine && x.status === 'pending');
    if (!v) throw new ApiError('Tego zamówienia nie można już anulować.');
    Object.assign(v, { status: 'cancelled', cancelReason: 'Anulowane przez klienta' });
  } else {
    await call('cancel_my_voucher_order', { p_id: id });
    set({ mine: state.mine.map((v) => (v.id === id ? { ...v, state: 'cancelled' } : v)) });
  }
  await refreshed(loadMyVouchers(true));
}

// Dodanie otrzymanego bonu do konta (kod z kartki albo z wiadomości).
export async function claimVoucher(code: string): Promise<Voucher> {
  if (getMode() === 'preview') throw new ApiError('W podglądzie dodawanie bonów do konta jest wyłączone — klient robi to w aplikacji po zalogowaniu.');
  if (isDemo()) {
    const v = demoFind(code);
    if (!v || v.status === 'pending') throw new ApiError('Nie znaleźliśmy bonu o tym kodzie. Sprawdź, czy kod jest przepisany dokładnie, np. ZAP-K7M2-9QX4.');
    if (v.status === 'cancelled') throw new ApiError('Ten bon jest anulowany. Masz pytania? Zadzwoń do nas.');
    v.mine = v.mine === 'bought' ? 'both' : 'received';
    await loadMyVouchers(true);
    return withState(v);
  }
  const r = await call<Raw>('claim_voucher', { p_code: code });
  if (!r?.ok) throw new ApiError(String(r?.error ?? 'Nie udało się dodać bonu.'));
  const v = parseVoucher(r.voucher as Raw);
  set({ mine: [v, ...state.mine.filter((x) => x.id !== v.id)] });
  await refreshed(loadMyVouchers(true));
  return v;
}

const salePayload = (f: SaleForm, requestId?: string) => ({
  offerId: f.offerId, kind: f.kind, title: f.title, value: f.offerId ? null : moneyForDb(f.value), recipientName: f.recipientName, fromName: f.fromName,
  message: f.message, buyerName: f.buyerName, buyerPhone: f.buyerPhone, note: f.note, paid: f.paid, paidWith: f.paid ? f.paidWith : null,
  validMonths: f.validMonths, ...numbered(requestId),
});

// ---------- właściciel ----------
/** Pozycja `id` o jedno miejsce w górę albo w dół (bony i karnety w ofercie). */
export function movedBy<T extends { id: string }>(list: T[], id: string, dir: -1 | 1): T[] {
  const l = [...list], i = l.findIndex((x) => x.id === id), j = i + dir;
  if (i >= 0 && j >= 0 && j < l.length) [l[i], l[j]] = [l[j], l[i]];
  return l;
}
// Oferta z formularza w tym samym kształcie, w jakim oddaje ją baza (ekran nie czeka na świeżą listę).
function offerFrom(d: OfferDraft, id: string): VoucherOffer {
  const old = state.adminOffers.find((o) => o.id === id), { services, therapists } = getCatalog();
  const s = services.find((x) => x.id === d.serviceId), t = d.providerId === undefined ? null : therapists.find((x) => x.id === d.providerId);
  const given = Object.fromEntries(Object.entries(d).filter(([, v]) => v !== undefined)); // brak klucza = zostaje, co było
  return parseOffer({
    ...old, timeOff: old?.timeOff && old.variantId === d.variantId, ...given, id, title: d.title.trim(), description: d.description.trim(), price: moneyFromText(d.price), validMonths: d.validMonths ?? state.settings?.validMonths, ownValidity: d.validMonths != null,
    service: s?.name ?? (old?.serviceId === d.serviceId ? old?.service : null), minutes: s?.variants.find((v) => v.id === d.variantId)?.minutes ?? null,
    ...(d.providerId === undefined ? {} : { therapistId: d.providerId, therapist: t?.name, therapistColor: t?.color }),
  });
}
const refreshOffers = () => refreshed(voucherAdmin.offers(), loadShop());
export const voucherAdmin = {
  async offers() {
    if (isDemo()) { set({ adminOffers: [...demoOffers()], settings: demoSettings() }); return; }
    const who = person;
    const r = await call<Raw>('admin_voucher_offers');
    if (who !== person) return;
    set({ adminOffers: ((r?.offers as Raw[]) ?? []).map(parseOffer), settings: parseSettings((r?.settings as Raw) ?? {}) });
  },
  async saveOffer(d: OfferDraft): Promise<string> {
    let id: string;
    if (isDemo()) id = demoSaveOffer(d);
    else {
      id = await call<string>('admin_save_voucher_offer', { p: { ...d, validMonths: d.validMonths, price: moneyForDb(d.price) } });
      const o = offerFrom(d, id);
      set({ adminOffers: state.adminOffers.some((x) => x.id === id) ? state.adminOffers.map((x) => (x.id === id ? o : x)) : [...state.adminOffers, o] });
    }
    await refreshOffers();
    return id;
  },
  async setOfferVisible(id: string, visible: boolean) {
    if (isDemo()) { const o = demoOffers().find((x) => x.id === id); if (o) o.visible = visible; }
    else {
      await call('admin_set_voucher_offer_visible', { p_id: id, p_visible: visible });
      set({ adminOffers: state.adminOffers.map((o) => (o.id === id ? { ...o, visible } : o)) });
    }
    await refreshOffers();
  },
  async moveOffer(id: string, dir: -1 | 1) {
    if (isDemo()) {
      const list = demoOffers();
      const i = list.findIndex((x) => x.id === id), j = i + dir;
      if (i >= 0 && j >= 0 && j < list.length) [list[i], list[j]] = [list[j], list[i]];
    } else {
      await call('admin_move_voucher_offer', { p_id: id, p_dir: dir });
      set({ adminOffers: movedBy(state.adminOffers, id, dir) });
    }
    await refreshOffers();
  },
  async deleteOffer(id: string): Promise<'deleted' | 'archived'> {
    let r: 'deleted' | 'archived';
    if (isDemo()) {
      const list = demoOffers();
      const i = list.findIndex((x) => x.id === id);
      r = demoVouchers().some((v) => v.offerId === id) ? 'archived' : 'deleted';
      if (i >= 0) list.splice(i, 1);
    } else {
      r = await call<'deleted' | 'archived'>('admin_delete_voucher_offer', { p_id: id });
      set({ adminOffers: state.adminOffers.filter((o) => o.id !== id) });
    }
    await refreshOffers();
    return r;
  },
  async saveSettings(p: Partial<VoucherSettings>) {
    if (isDemo()) Object.assign(demoSettings(), demoValidateSettings(p));
    else {
      await call('admin_save_voucher_settings', { p });
      if (state.settings) set({ settings: { ...state.settings, ...p } });
    }
    await refreshOffers();
  },
  async sell(f: SaleForm, requestId?: string): Promise<Voucher> {
    const p = salePayload(f, requestId);
    if (isDemo()) return own(demoSell(p));
    return parseVoucher(await call<Raw>('admin_sell_voucher', { p }));
  },
  async list(filter: VoucherFilter, search: string) {
    if (isDemo()) {
      const q = search.trim().toLowerCase(), key = search.toUpperCase().replace(/[^A-Z0-9]/g, '');
      const list = demoVouchers().map(own).filter((v) => (filter === 'all' || v.state === filter) && (!q
        || (key.length >= 4 && (v.code ?? '').replace(/[^A-Z0-9]/g, '').includes(key)) || String(v.number) === q
        || [v.recipientName, v.buyerName, v.fromName].some((x) => (x ?? '').toLowerCase().includes(q))));
      set({ list: list.sort((a, b) => b.createdAt.localeCompare(a.createdAt)) });
      return;
    }
    const who = person;
    const r = await call<Raw[]>('admin_vouchers', { p_filter: filter, p_search: search.trim() || null });
    if (who !== person) return;
    set({ list: (r ?? []).map(parseVoucher) });
  },
  async get(id: string): Promise<Voucher> {
    if (isDemo()) { const v = demoVouchers().find((x) => x.id === id); if (!v) throw new ApiError('Nie ma takiego bonu.'); return own(v); }
    return parseVoucher(await call<Raw>('admin_voucher', { p_id: id }));
  },
  async find(code: string): Promise<Voucher | null> {
    if (isDemo()) { const v = demoFind(code); return v ? own(v) : null; }
    const r = await call<Raw | null>('admin_find_voucher', { p_code: code });
    return r ? parseVoucher(r) : null;
  },
  async overview() {
    if (isDemo()) { set({ overview: demoOverview() }); return; }
    const who = person;
    const r = await call<Raw>('admin_voucher_overview');
    if (who !== person) return;
    set({ overview: {
      pending: Number(r?.pending ?? 0), active: Number(r?.active ?? 0), activeValue: Number(r?.activeValue ?? 0), expiringSoon: Number(r?.expiringSoon ?? 0),
      soldMonth: Number(r?.soldMonth ?? 0), soldMonthValue: Number(r?.soldMonthValue ?? 0), redeemedMonthValue: Number(r?.redeemedMonthValue ?? 0),
    } });
  },
  async markPaid(id: string, paidWith: PaidWith): Promise<Voucher> {
    if (isDemo()) return own(demoMarkPaid(id, paidWith));
    return parseVoucher(await call<Raw>('admin_mark_voucher_paid', { p_id: id, p_with: paidWith }));
  },
  async redeem(id: string, amount: number | null, note: string, requestId?: string): Promise<Voucher> {
    if (isDemo()) return own(demoRedeem(id, amount, note));
    return parseVoucher(await call<Raw>('admin_redeem_voucher', { p_id: id, p_amount: amount, p_note: note.trim() || null, ...(requestId ? { p_request: requestId } : {}) }));
  },
  async undo(redemptionId: number): Promise<Voucher> {
    if (isDemo()) return own(demoUndo(redemptionId));
    return parseVoucher(await call<Raw>('admin_undo_voucher_redemption', { p_id: redemptionId }));
  },
  async extend(id: string, validUntil: string): Promise<Voucher> {
    if (isDemo()) {
      const v = demoVouchers().find((x) => x.id === id);
      if (!v || v.status !== 'active') throw new ApiError('Ważność można zmienić tylko opłaconemu, niewykorzystanemu bonowi.');
      if (validUntil < isoDate(new Date())) throw new ApiError('Ta data już minęła.');
      v.validUntil = validUntil;
      return own(v);
    }
    return parseVoucher(await call<Raw>('admin_extend_voucher', { p_id: id, p_valid_until: validUntil }));
  },
  async cancel(id: string, reason: string): Promise<Voucher> {
    if (isDemo()) {
      const v = demoVouchers().find((x) => x.id === id);
      if (!v || (v.status !== 'pending' && v.status !== 'active')) throw new ApiError('Tego bonu nie da się anulować (jest wykorzystany albo już anulowany).');
      Object.assign(v, { status: 'cancelled', cancelReason: reason.trim() || null });
      return own(v);
    }
    return parseVoucher(await call<Raw>('admin_cancel_voucher', { p_id: id, p_reason: reason.trim() || null }));
  },
  async update(id: string, patch: Partial<Pick<Voucher, 'recipientName' | 'fromName' | 'message' | 'buyerName' | 'buyerPhone' | 'note'>>): Promise<Voucher> {
    if (isDemo()) {
      const v = demoVouchers().find((x) => x.id === id);
      if (!v) throw new ApiError('Nie ma takiego bonu.');
      for (const [k, val] of Object.entries(patch)) (v as unknown as Record<string, unknown>)[k] = typeof val === 'string' ? val.trim() || null : val;
      return own(v);
    }
    return parseVoucher(await call<Raw>('admin_update_voucher', { p_id: id, p: patch }));
  },
};

// ---------- masażysta (0082): his own vouchers; the owner passes the therapist's id ----------
export type TherapistVoucherSettings = Pick<ShopSettings, 'validMonths' | 'customAmount' | 'minAmount' | 'maxAmount'>;
export type TherapistVoucherLists = { pending: Voucher[]; active: Voucher[]; used: Voucher[]; rewards: Voucher[] };
const DEMO_THERAPIST = 't-ania';
const target = (id?: string) => (id ? { id } : {});

export const therapistVouchers = {
  async offers(id?: string): Promise<{ offers: VoucherOffer[]; settings: TherapistVoucherSettings }> {
    if (isDemo()) {
      const { validMonths, customAmount, minAmount, maxAmount } = demoSettings();
      return { offers: demoOffers().filter((o) => o.therapistId === (id ?? DEMO_THERAPIST)).map((o) => ({ ...o })), settings: { validMonths, customAmount, minAmount, maxAmount } };
    }
    const r = await call<Raw>('therapist_voucher_offers', { p: target(id) });
    const { validMonths, customAmount, minAmount, maxAmount } = parseShop((r?.settings as Raw) ?? {});
    return { offers: ((r?.offers as Raw[]) ?? []).map(parseOffer), settings: { validMonths, customAmount, minAmount, maxAmount } };
  },
  async saveOffer(id: string | undefined, d: OfferDraft): Promise<string> {
    // the person comes from `id` or from the signed-in account; the sauna entry and the split belong to the owner (Panel → Bony)
    const { providerId: _provider, evening: _evening, massagePart: _massage, saunaPart: _sauna, ...offer } = d;
    const saved = isDemo() ? demoSaveOffer(offer, id ?? DEMO_THERAPIST) : await call<string>('therapist_save_voucher_offer', { p: { ...target(id), offer } });
    await refreshed(loadShop());
    return saved;
  },
  async offerAction(id: string | undefined, offerId: string, action: 'show' | 'hide' | 'delete'): Promise<'shown' | 'hidden' | 'archived' | 'deleted'> {
    let r: 'shown' | 'hidden' | 'archived' | 'deleted';
    if (isDemo()) {
      const list = demoOffers(), i = list.findIndex((o) => o.id === offerId && o.therapistId === (id ?? DEMO_THERAPIST));
      if (i < 0) throw new ApiError(NOT_MY_OFFER);
      if (action === 'delete') {
        r = demoVouchers().some((v) => v.offerId === offerId) ? 'archived' : 'deleted';
        list.splice(i, 1);
      } else {
        list[i].visible = action === 'show';
        r = action === 'show' ? 'shown' : 'hidden';
      }
    } else {
      r = await call('therapist_voucher_offer_action', { p: { ...target(id), offerId, action } });
    }
    await refreshed(loadShop());
    return r;
  },
  async list(id?: string): Promise<TherapistVoucherLists> {
    if (isDemo()) {
      const all = demoVouchers().filter((v) => v.therapistId === (id ?? DEMO_THERAPIST)).map(own);
      return {
        pending: all.filter((v) => v.state === 'pending'), active: all.filter((v) => v.state === 'active' && v.source !== 'reward'),
        used: all.filter((v) => v.state === 'used' || v.state === 'expired').slice(0, 50), rewards: all.filter((v) => v.state === 'active' && v.source === 'reward'),
      };
    }
    const r = await call<Raw>('therapist_vouchers', { p: target(id) });
    const rows = (k: string) => ((r?.[k] as Raw[]) ?? []).map(parseVoucher);
    return { pending: rows('pending'), active: rows('active'), used: rows('used'), rewards: rows('rewards') };
  },
  async sell(id: string | undefined, f: SaleForm, requestId?: string): Promise<Voucher> {
    const service = !f.offerId && f.kind === 'service';
    const sale = { ...salePayload(f, requestId), serviceId: service ? f.serviceId ?? null : null, variantId: service ? f.variantId ?? null : null };
    if (isDemo()) return own(demoSell(sale, id ?? DEMO_THERAPIST));
    return parseVoucher(await call<Raw>('therapist_sell_voucher', { p: { ...target(id), sale } }));
  },
  async markPaid(id: string | undefined, voucherId: string, paidWith: PaidWith): Promise<Voucher> {
    if (isDemo()) { demoMine(id, voucherId); return own(demoMarkPaid(voucherId, paidWith)); }
    return parseVoucher(await call<Raw>('therapist_mark_voucher_paid', { p: { ...target(id), voucherId, with: paidWith } }));
  },
  // Only this therapist's vouchers; anything else is an error without details.
  async find(id: string | undefined, code: string): Promise<Voucher> {
    if (isDemo()) {
      const v = demoFind(code);
      if (!v || v.therapistId !== (id ?? DEMO_THERAPIST)) throw new ApiError('Nie ma takiego bonu u Ciebie.');
      return own(v);
    }
    return parseFound(await call<Raw>('therapist_find_voucher',{ p: { ...target(id), code } }));
  },
  async redeem(id: string | undefined, voucherId: string, amount: number | null = null, note = '', requestId?: string): Promise<Voucher> {
    if (isDemo()) {
      const v = demoOwned(id, voucherId);
      // only the owner (who passes the id) can extend a voucher
      if (!id && v.status === 'active' && v.validUntil && v.validUntil < today()) throw new ApiError(`Bon był ważny do ${plDate(v.validUntil)} — ważność może przedłużyć właściciel.`);
      return own(demoRedeem(voucherId, amount, note));
    }
    return parseVoucher(await call<Raw>('therapist_redeem_voucher', { p: { ...target(id), voucherId, amount, note: note.trim() || null, ...numbered(requestId) } }));
  },
  async undo(id: string | undefined, redemptionId: number): Promise<Voucher> {
    if (isDemo()) {
      const v = demoVouchers().find((x) => x.redemptions.some((r) => r.id === redemptionId));
      if (v) demoOwned(id, v.id);
      return own(demoUndo(redemptionId));
    }
    return parseVoucher(await call<Raw>('therapist_undo_voucher_redemption', { p: { ...target(id), redemptionId } }));
  },
  async cancel(id: string | undefined, voucherId: string, reason: string): Promise<Voucher> {
    if (isDemo()) {
      const v = demoMine(id, voucherId);
      if (v.status !== 'pending') throw new ApiError('Anulować można tylko nieopłacone zamówienie — opłacony bon anuluje właściciel.');
      Object.assign(v, { status: 'cancelled', cancelReason: reason.trim() || null });
      return own(v);
    }
    return parseVoucher(await call<Raw>('therapist_cancel_voucher', { p: { ...target(id), voucherId, reason: reason.trim() || null } }));
  },
};

// ---------- tryb przykładowy ----------
const NOT_MY_OFFER = 'Nie ma takiego bonu w Twojej ofercie.';
// The voucher must belong to this therapist (the same messages as in the database).
function demoOwned(id: string | undefined, voucherId: string): DemoVoucher {
  const v = demoVouchers().find((x) => x.id === voucherId);
  if (!v) throw new ApiError('Nie ma takiego bonu.');
  if (!v.therapistId) throw new ApiError('To bon Zapiecka — wykorzystasz go w recepcji.');
  if (v.therapistId !== (id ?? DEMO_THERAPIST)) throw new ApiError(`Ten bon jest do wykorzystania u: ${v.therapist ?? 'innej osoby'}.`);
  return v;
}
// Orders and codes: another person's voucher looks the same as a missing one.
function demoMine(id: string | undefined, voucherId: string): DemoVoucher {
  const v = demoVouchers().find((x) => x.id === voucherId && x.therapistId === (id ?? DEMO_THERAPIST));
  if (!v) throw new ApiError('Nie ma takiego bonu u Ciebie.');
  return v;
}
const demoTherapist = (id: string) => {
  const t = getCatalog().therapists.find((x) => x.id === id);
  if (!t) throw new ApiError('Nie ma takiego masażysty.');
  return t;
};
// A therapist's service voucher: only a massage and a length this person offers.
function demoCheckService(providerId: string, serviceId: string | null | undefined, variantId: string | null | undefined) {
  if (!serviceId) throw new ApiError('Wybierz masaż, na który jest bon.');
  const t = demoTherapist(providerId), svc = getCatalog().services.find((x) => x.id === serviceId);
  if (!t.active) throw new ApiError('Ta osoba ma teraz wyłączony profil. Włącz go, żeby zapisać lub sprzedać bon na jej masaż.');
  if (!svc || !therapistDoes(t, svc.id)) throw new ApiError('Ten masażysta nie robi tego masażu.');
  if (!variantId) return;
  const variant = svc.variants.find((x) => x.id === variantId);
  if (!variant) throw new ApiError('Wybrany czas nie pasuje do usługi.');
  if (!offersVariant(t, variant)) throw new ApiError('Ten masażysta nie oferuje tego czasu.');
}
type DemoVoucher = Omit<Voucher, 'state'> & { status: 'pending' | 'active' | 'used' | 'cancelled'; offerId: string | null };
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const demoCode = () => {
  let s = '';
  for (let i = 0; i < 8; i++) s += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  return `ZAP-${s.slice(0, 4)}-${s.slice(4)}`;
};
const today = () => isoDate(new Date());
// Jak w bazie: kod nieopłaconego bonu widzi tylko właściciel (owner = widok panelu).
function withState(v: DemoVoucher, owner = false): Voucher {
  const state: VoucherState = v.status === 'active' && v.validUntil && v.validUntil < today() ? 'expired' : v.status;
  const { status, offerId: _o, ...rest } = v;
  return { ...rest, state, payment: status === 'pending' && !owner ? demoWaiting(v.id) : null, code: status === 'pending' && !owner ? null : v.code, ...(owner ? { refundAmount: voucherWorthLeft(v), futureVisits: 0, paidOnline: false } : { massagePart: null, saunaPart: null }) };
}
const own = (v: DemoVoucher) => withState(v, true);

let demoOfferList: VoucherOffer[] | null = null;
function demoOffers(): VoucherOffer[] {
  if (!demoOfferList) {
    demoOfferList = seedVoucherOffers.map((o) => ({
      id: o.key, kind: o.kind, title: o.title, description: o.description, price: o.price, serviceId: o.serviceKey, variantId: o.variantKey,
      people: o.people, validMonths: 6, ownValidity: false, visible: true, service: o.serviceKey ? 'Masaż' : null,
      minutes: o.variantKey ? Number(o.variantKey.split('-').pop()) : null, therapistId: null, therapist: null, therapistColor: null, evening: false,
    }));
    // Ania's offers start hidden: the example shop shows only Zapiecek's vouchers until she turns hers on
    const ania = { therapistId: DEMO_THERAPIST, therapist: 'Ania', therapistColor: '#B5712E', people: 1, validMonths: 6, ownValidity: false, visible: false, evening: false };
    demoOfferList.push(
      { ...ania, id: 'vo-ania-relaks', kind: 'service', title: 'Masaż relaksacyjny u Ani', description: 'Godzina masażu relaksacyjnego.', price: 170,
        serviceId: 's-relaks', variantId: 'v-relaks-60', service: 'Masaż relaksacyjny', minutes: 60 },
      { ...ania, id: 'vo-ania-150', kind: 'amount', title: 'Bon 150 zł u Ani', description: 'Na dowolny masaż u Ani.', price: 150,
        serviceId: null, variantId: null, service: null, minutes: null },
    );
  }
  return demoOfferList;
}
let demoSettingsObj: VoucherSettings | null = null;
function demoSettings(): VoucherSettings {
  if (!demoSettingsObj) {
    demoSettingsObj = { onlineOrders: true, customAmount: true, minAmount: 50, maxAmount: 2000, validMonths: 6,
      terms: 'Bon można wykorzystać na masaże, wydarzenia i promocje w Saunie Zapiecek. Termin wizyty ustal wcześniej w aplikacji albo telefonicznie. '
        + 'Bon na kwotę można wykorzystywać w częściach aż do końca ważności. Bon na usługę obejmuje wskazaną usługę bez dopłat. Zwroty opisują zasady bonów i karnetów na naszej stronie.',
      transferName: 'Sauna Zapiecek', transferAccount: 'PL61 1090 1014 0000 0712 1981 2874' };
  }
  return demoSettingsObj;
}
const demoShop = (): ShopSettings => {
  const s = demoSettings();
  return { onlineOrders: s.onlineOrders, customAmount: s.customAmount, minAmount: s.minAmount, maxAmount: s.maxAmount, validMonths: s.validMonths,
    transfer: !!s.transferAccount, terms: s.terms, ...demoShopPay() };
};
function demoValidateSettings(p: Partial<VoucherSettings>): Partial<VoucherSettings> {
  if (p.validMonths != null && (p.validMonths < 1 || p.validMonths > 36)) throw new ApiError('Ważność bonu: od 1 do 36 miesięcy.');
  const min = p.minAmount ?? demoSettings().minAmount, max = p.maxAmount ?? demoSettings().maxAmount;
  if (min < 10 || max > 10000 || min > max) throw new ApiError('Kwoty: od 10 do 10 000 zł, najmniejsza nie większa od największej.');
  const out = { ...p };
  if (p.transferAccount !== undefined) {
    const acc = (p.transferAccount ?? '').toUpperCase().replace(/[\s-]/g, '');
    if (!acc) out.transferAccount = null;
    else {
      const full = /^\d{26}$/.test(acc) ? `PL${acc}` : acc;
      if (!/^PL\d{26}$/.test(full)) throw new ApiError('Numer konta: 26 cyfr (polski rachunek bankowy).');
      out.transferAccount = `PL${full.slice(2, 4)} ${full.slice(4).replace(/(\d{4})(?=\d)/g, '$1 ')}`;
    }
  }
  if (p.terms !== undefined && !p.terms.trim()) delete out.terms;
  return out;
}
let demoSeq = 1001;
let demoRed = 1;
let demoList: DemoVoucher[] | null = null;
function demoBase(o: Partial<DemoVoucher>): DemoVoucher {
  return {
    id: `v-${(demoSeq).toString(36)}-${Math.random().toString(36).slice(2, 6)}`, number: demoSeq++, kind: 'amount', title: 'Bon', description: null,
    value: 0, balance: null, people: 1, serviceId: null, variantId: null, status: 'pending', code: demoCode(), validUntil: null, validMonths: demoSettings().validMonths,
    recipientName: null, fromName: null, message: null, payChoice: null, paidWith: null, paidAt: null, createdAt: new Date().toISOString(),
    cancelReason: null, source: 'admin', buyerName: null, buyerPhone: null, buyerEmail: null, buyerAccount: false, holderName: null, note: null,
    redemptions: [], mine: null, transfer: null, payment: null, offerId: null, therapistId: null, therapist: null,
    evening: false, eveningBookingId: null, massagePart: null, saunaPart: null, ...o,
  };
}
// A sold voucher keeps the package of its offer from the moment of the sale.
const demoPackage = (o: VoucherOffer) => ({ evening: o.evening, massagePart: o.massagePart ?? null, saunaPart: o.saunaPart ?? null });
function demoVouchers(): DemoVoucher[] {
  if (!demoList) {
    const t = today();
    demoList = [
      demoBase({ kind: 'amount', title: 'Bon 200 zł', value: 200, balance: 80, status: 'active', paidWith: 'cash', paidAt: new Date().toISOString(),
        validUntil: addMonths(t, 5), recipientName: 'Ty', fromName: 'Kasia', message: 'Odpocznij sobie!', mine: 'received', offerId: 'vo-200',
        redemptions: [{ id: demoRed++, amount: 120, note: 'Masaż relaksacyjny 60 min', at: new Date().toISOString(), undone: false }] }),
      demoBase({ kind: 'service', title: 'Masaż relaksacyjny 60 min', value: 170, status: 'pending', payChoice: 'transfer', source: 'app',
        recipientName: 'Mama', fromName: 'Ja', mine: 'bought', buyerName: 'Ty (przykład)', buyerAccount: true, offerId: 'vo-relaks' }),
      demoBase({ kind: 'service', title: 'Rytuał Zapiecek', value: 280, status: 'active', paidWith: 'card', paidAt: new Date().toISOString(),
        validUntil: addMonths(t, 6), recipientName: 'Ewa', fromName: 'Marek', buyerName: 'Marek Nowak', buyerPhone: '600 300 400', offerId: 'vo-rytual' }),
      demoBase({ id: 'v-ania-pending', kind: 'service', title: 'Masaż relaksacyjny u Ani', value: 170, serviceId: 's-relaks', variantId: 'v-relaks-60', payChoice: 'onsite',
        source: 'app', buyerName: 'Ola Kowalska', buyerPhone: '600 500 600', buyerAccount: true, offerId: 'vo-ania-relaks', therapistId: DEMO_THERAPIST, therapist: 'Ania' }),
      demoBase({ id: 'v-ania-active', kind: 'amount', title: 'Bon 150 zł u Ani', value: 150, balance: 150, status: 'active', paidWith: 'cash', paidAt: new Date().toISOString(),
        validUntil: addMonths(t, 6), recipientName: 'Ty', fromName: 'Magda', mine: 'received', offerId: 'vo-ania-150', therapistId: DEMO_THERAPIST, therapist: 'Ania' }),
      demoBase({ id: 'v-ania-reward', kind: 'amount', title: 'Masaż bez opłaty u: Ania', value: 170, balance: 170, status: 'active', paidWith: 'other', paidAt: new Date().toISOString(),
        validUntil: addMonths(t, 3), source: 'reward', holderName: 'Ewa Lis', therapistId: DEMO_THERAPIST, therapist: 'Ania' }),
    ];
  }
  for (const v of demoList) {
    if (v.status === 'pending' && v.payChoice === 'transfer' && v.mine) {
      const s = demoSettings();
      v.transfer = s.transferAccount ? { name: s.transferName ?? '', account: s.transferAccount, title: `Bon nr ${v.number}`, amount: v.value } : null;
    } else {
      v.transfer = null;
    }
  }
  return demoList;
}
const demoFind = (code: string) => {
  const k = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (k.length < 8) return null;
  return demoVouchers().find((v) => {
    const c = (v.code ?? '').replace(/[^A-Z0-9]/g, '');
    return c === k || (k.length === 8 && c.endsWith(k));
  }) ?? null;
};
const text = (v: string, max: number, label: string) => {
  const t = v.trim();
  if (t.length > max) throw new ApiError(`${label}: najwyżej ${max} znaków.`);
  return t || null;
};
function demoOrder(f: OrderForm): Voucher {
  const s = demoSettings();
  if (f.payChoice === 'transfer' && !s.transferAccount && !demoOffers().find((x) => x.id === f.offerId)?.therapistId) throw new ApiError('Płatność przelewem jest chwilowo niedostępna — zapłać na miejscu.');
  if (f.payChoice === 'online' && !demoShopPay().payOnline.length) throw new ApiError(NO_ONLINE);
  if (demoVouchers().filter((v) => v.mine && v.status === 'pending').length >= 5) {
    throw new ApiError('Masz już 5 zamówień czekających na płatność. Opłać je albo anuluj, zanim zamówisz kolejne.');
  }
  const names = { recipientName: text(f.recipientName, 60, 'Dla kogo'), fromName: text(f.fromName, 60, 'Od kogo'), message: text(f.message, 200, 'Życzenia') };
  let v: DemoVoucher;
  if (f.offerId) {
    const o = demoOffers().find((x) => x.id === f.offerId && x.visible);
    if (!o) throw new ApiError('Tego bonu nie ma już w ofercie.');
    if (o.therapistId && f.payChoice !== 'onsite') throw new ApiError('Bon u masażysty opłacisz na miejscu.');
    v = demoBase({ kind: o.kind, title: o.title, description: o.description, value: o.price, balance: o.kind === 'amount' ? o.price : null,
      people: o.people, offerId: o.id, validMonths: o.validMonths, serviceId: o.serviceId, variantId: o.variantId,
      therapistId: o.therapistId, therapist: o.therapist, ...demoPackage(o), ...names });
  } else {
    const a = moneyFromText(f.amount) ?? NaN;
    if (!Number.isFinite(a)) throw new ApiError('Wpisz kwotę bonu.');
    if (!Number.isInteger(a)) throw new ApiError('Kwota bonu w pełnych złotych.');
    if (a < s.minAmount || a > s.maxAmount) throw new ApiError(`Kwota bonu: od ${s.minAmount} do ${s.maxAmount} zł.`);
    v = demoBase({ kind: 'amount', title: `Bon ${a} zł`, value: a, balance: a, ...names });
  }
  Object.assign(v, { source: 'app', payChoice: f.payChoice, mine: 'bought', buyerName: 'Ty (przykład)', buyerAccount: true });
  demoVouchers().unshift(v);
  return withState(demoVouchers().find((x) => x.id === v.id)!);
}
function demoSell(p: { offerId: string | null; kind: VoucherKind; title: string; value: string | null; recipientName: string; fromName: string; message: string;
  buyerName: string; buyerPhone: string; note: string; paid: boolean; paidWith: PaidWith | null; validMonths: number | null;
  serviceId?: string | null; variantId?: string | null }, providerId: string | null = null): DemoVoucher {
  let base: Partial<DemoVoucher>;
  if (p.offerId) {
    const o = demoOffers().find((x) => x.id === p.offerId);
    if (!o) throw new ApiError(providerId ? NOT_MY_OFFER : 'Nie ma takiego bonu w ofercie.');
    if (providerId && o.therapistId !== providerId) throw new ApiError(NOT_MY_OFFER);
    base = { kind: o.kind, title: o.title, description: o.description, value: o.price, balance: o.kind === 'amount' ? o.price : null, people: o.people,
      offerId: o.id, validMonths: p.validMonths ?? o.validMonths, serviceId: o.serviceId, variantId: o.variantId, therapistId: o.therapistId, therapist: o.therapist, ...demoPackage(o) };
  } else {
    const a = moneyFromText(p.value ?? '') ?? NaN;
    if (!Number.isFinite(a) || a <= 0) throw new ApiError(p.kind === 'amount' ? 'Podaj kwotę bonu.' : 'Podaj cenę bonu.');
    const title = p.title.trim() || (p.kind === 'amount' ? `Bon ${money(a)}` : '');
    if (!title) throw new ApiError('Wpisz, na co jest bon (np. „Masaż dla dwojga”).');
    if (providerId && p.kind === 'service') demoCheckService(providerId, p.serviceId, p.variantId);
    base = { kind: p.kind, title, value: a, balance: p.kind === 'amount' ? a : null, validMonths: p.validMonths ?? demoSettings().validMonths,
      ...(providerId ? { therapistId: providerId, therapist: demoTherapist(providerId).name, serviceId: p.serviceId ?? null, variantId: p.variantId ?? null } : {}) };
  }
  if (p.paid && !p.paidWith) throw new ApiError('Zaznacz, jak klient zapłacił.');
  const v = demoBase({ ...base, recipientName: text(p.recipientName, 60, 'Dla kogo'), fromName: text(p.fromName, 60, 'Od kogo'),
    message: text(p.message, 200, 'Życzenia'), buyerName: text(p.buyerName, 80, 'Kupujący'), buyerPhone: text(p.buyerPhone, 30, 'Telefon'),
    note: text(p.note, 500, 'Notatka'), status: p.paid ? 'active' : 'pending', paidWith: p.paid ? p.paidWith : null,
    paidAt: p.paid ? new Date().toISOString() : null });
  if (p.paid) v.validUntil = addMonths(today(), v.validMonths);
  demoVouchers().unshift(v);
  return v;
}
function demoMarkPaid(id: string, paidWith: PaidWith): DemoVoucher {
  const v = demoVouchers().find((x) => x.id === id);
  if (!v || v.status !== 'pending') throw new ApiError('Ten bon nie czeka na płatność.');
  Object.assign(v, { status: 'active', paidWith, paidAt: new Date().toISOString(), validUntil: addMonths(today(), v.validMonths) });
  return v;
}
registerDemoItem('voucher', (id) => {
  const v = demoVouchers().find((x) => x.id === id);
  return v ? { label: `Bon podarunkowy nr ${v.number}`, amount: v.value, status: v.status, therapist: !!v.therapistId, 
    markPaid: (w) => { demoMarkPaid(id, w); }, payOnsite: () => { v.payChoice = 'onsite'; } } : null;
});
function demoRedeem(id: string, amount: number | null, note: string): DemoVoucher {
  const v = demoVouchers().find((x) => x.id === id);
  if (!v) throw new ApiError('Nie ma takiego bonu.');
  if (v.status === 'pending') throw new ApiError('Bon nie jest jeszcze opłacony.');
  if (v.status === 'used') throw new ApiError('Ten bon został już wykorzystany.');
  if (v.status === 'cancelled') throw new ApiError('Ten bon jest anulowany.');
  if (v.validUntil && v.validUntil < today()) throw new ApiError(`Bon był ważny do ${plDate(v.validUntil)} — jeśli chcesz go uznać, najpierw przedłuż ważność.`);
  if (v.kind === 'service') {
    if (amount != null) throw new ApiError('Bon na usługę wykorzystuje się w całości.');
    v.redemptions.push({ id: demoRed++, amount: null, note: note.trim() || null, at: new Date().toISOString(), undone: false });
    v.status = 'used';
  } else {
    const a = Math.round((amount ?? v.balance ?? 0) * 100) / 100;
    if (a <= 0) throw new ApiError('Podaj kwotę większą od zera.');
    if (a > (v.balance ?? 0)) throw new ApiError(`Na bonie zostało tylko ${money(v.balance)}.`);
    v.redemptions.push({ id: demoRed++, amount: a, note: note.trim() || null, at: new Date().toISOString(), undone: false });
    v.balance = Math.round(((v.balance ?? 0) - a) * 100) / 100;
    if (v.balance === 0) v.status = 'used';
  }
  return v;
}
function demoUndo(redemptionId: number): DemoVoucher {
  const v = demoVouchers().find((x) => x.redemptions.some((r) => r.id === redemptionId && !r.undone));
  if (!v) throw new ApiError('Nie ma czego cofać.');
  if (v.status === 'cancelled') throw new ApiError('Ten bon jest anulowany.');
  const r = v.redemptions.find((x) => x.id === redemptionId)!;
  r.undone = true;
  if (v.kind === 'amount') v.balance = Math.round(((v.balance ?? 0) + (r.amount ?? 0)) * 100) / 100;
  v.status = 'active';
  return v;
}
// as = the therapist saving their own offer; without it the owner saves and may move the offer with providerId.
function demoSaveOffer(d: OfferDraft, as?: string): string {
  const title = d.title.trim();
  if (!title) throw new ApiError('Wpisz nazwę bonu.');
  if (title.length > 60) throw new ApiError('Nazwa może mieć najwyżej 60 znaków.');
  const price = moneyFromText(d.price) ?? NaN;
  if (!Number.isFinite(price) || price <= 0) throw new ApiError(d.kind === 'amount' ? 'Podaj kwotę bonu.' : 'Podaj cenę bonu.');
  const list = demoOffers();
  const o = d.id ? list.find((x) => x.id === d.id) : null;
  if (as && d.id && o?.therapistId !== as) throw new ApiError(NOT_MY_OFFER);
  const providerId = as ?? (d.providerId === undefined ? o?.therapistId ?? null : d.providerId);
  if (providerId && d.kind === 'service') demoCheckService(providerId, d.serviceId, d.variantId);
  const t = providerId ? demoTherapist(providerId) : null;
  const svc = d.kind === 'service' ? getCatalog().services.find((x) => x.id === d.serviceId) : null;
  if (as && o?.evening && price !== o.price) throw new ApiError('Cenę bonu z sauną ustala właściciel.');
  if (as && o?.evening && d.people !== o.people) throw new ApiError('Podział kwoty na masaż i saunę ustala właściciel.'); // more people = more sauna entries
  const evening = d.evening ?? o?.evening ?? false;
  if (evening && !svc) throw new ApiError('Bon z sauną musi być bonem na masaż.'); // the catalog holds massages only
  let split: { massage: number; sauna: number } | null = null;
  if (evening) {
    if (d.massagePart != null || d.saunaPart != null) {
      const problem = packageSplitProblem(price, d.massagePart ?? NaN, d.saunaPart ?? NaN);
      if (problem) throw new ApiError(problem);
      split = { massage: d.massagePart!, sauna: d.saunaPart! };
    } else if (d.massagePart === undefined && d.saunaPart === undefined && o?.evening && o.price === price && o.massagePart != null && o.saunaPart != null) split = { massage: o.massagePart, sauna: o.saunaPart };
    else split = packageSplitDefault(price, null, d.people); // the screen sends the split as soon as it knows the sauna price; the example does not know it here
  }
  const patch = { kind: d.kind, title, description: d.description.trim(), price, serviceId: d.kind === 'service' ? d.serviceId : null,
    variantId: d.kind === 'service' ? d.variantId : null, people: d.kind === 'service' ? d.people : 1,
    validMonths: d.validMonths ?? demoSettings().validMonths, ownValidity: d.validMonths != null, visible: d.visible,
    service: svc?.name ?? null, minutes: svc?.variants.find((x) => x.id === d.variantId)?.minutes ?? null,
    therapistId: t?.id ?? null, therapist: t?.name ?? null, therapistColor: t?.color ?? null,
    evening, massagePart: split?.massage ?? null, saunaPart: split?.sauna ?? null };
  if (o) { Object.assign(o, patch); return o.id; }
  const id = `vo-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  list.push({ id, ...patch });
  return id;
}
function demoOverview(): VoucherOverview {
  const all = demoVouchers().map(own);
  const active = all.filter((v) => v.state === 'active');
  const month = today().slice(0, 7);
  return {
    pending: all.filter((v) => v.state === 'pending' && v.payChoice !== 'online').length, active: active.length,
    activeValue: active.reduce((s, v) => s + (v.kind === 'amount' ? v.balance ?? 0 : v.value), 0),
    expiringSoon: active.filter((v) => v.validUntil && v.validUntil <= addMonths(today(), 1)).length,
    soldMonth: all.filter((v) => v.paidAt?.slice(0, 7) === month && v.state !== 'cancelled').length,
    soldMonthValue: all.filter((v) => v.paidAt?.slice(0, 7) === month && v.state !== 'cancelled').reduce((s, v) => s + v.value, 0),
    redeemedMonthValue: all.flatMap((v) => v.redemptions.filter((r) => !r.undone && r.at.slice(0, 7) === month).map((r) => r.amount ?? v.value)).reduce((s, x) => s + x, 0),
  };
}

// ---------- „Zapłać bonem” (ekran: src/voucher-pay.ts) ----------
export type VoucherNeed = { serviceId: string | null | undefined; variantId?: string | null; seats: number; day: string | null;
  therapistId?: string | null }; // whose visit it is: a therapist's voucher works only with that person

// Czy bon pasuje do wizyty (to samo sprawdza baza).
export function voucherFits(v: Voucher, need: VoucherNeed) {
  if (v.state !== 'active' || !v.validUntil) return false;
  if (need.day && v.validUntil < need.day) return false;
  if (v.therapistId && v.therapistId !== (need.therapistId ?? null)) return false;
  if (v.kind === 'amount') return (v.balance ?? 0) > 0;
  return !!v.serviceId && v.serviceId === need.serviceId && (!v.variantId || v.variantId === need.variantId) && need.seats <= v.people;
}

// Najpierw bon na usługę, potem ten, który najwcześniej traci ważność.
export function bestVoucher(need: VoucherNeed, mine = state.mine): Voucher | null {
  const fit = mine.filter((v) => voucherFits(v, need));
  fit.sort((a, b) => (a.kind === b.kind ? (a.validUntil ?? '').localeCompare(b.validUntil ?? '') : a.kind === 'service' ? -1 : 1));
  return fit[0] ?? null;
}

