// Bony podarunkowe: sklep dla klienta, „Moje bony”, panel właściciela (sprzedaż, płatność, realizacja).
// Baza: migracja 0015 (reguły, kody, uprawnienia sprawdza baza). Tryb przykładowy — wszystko w pamięci telefonu.
import { useSyncExternalStore } from 'react';
import { ApiError, call, getMode } from './backend';
import type { Raw } from './sauna';
import { isoDate } from './slots';
import { seedVoucherOffers } from './voucher-seed';

export type VoucherKind = 'amount' | 'service';
export type VoucherState = 'pending' | 'active' | 'expired' | 'used' | 'cancelled';
export type PaidWith = 'cash' | 'card' | 'blik' | 'transfer' | 'other';
export type VoucherOffer = {
  id: string; kind: VoucherKind; title: string; description: string; price: number; serviceId: string | null; variantId: string | null;
  people: number; validMonths: number; ownValidity: boolean; visible: boolean; service: string | null; minutes: number | null;
};
export type ShopSettings = {
  onlineOrders: boolean; customAmount: boolean; minAmount: number; maxAmount: number; validMonths: number; transfer: boolean; terms: string;
};
export type VoucherSettings = Omit<ShopSettings, 'transfer'> & { transferName: string | null; transferAccount: string | null };
export type Transfer = { name: string; account: string; title: string; amount: number };
export type Redemption = { id: number; amount: number | null; note: string | null; at: string; undone: boolean };
export type Voucher = {
  id: string; number: number; kind: VoucherKind; title: string; description: string | null; value: number; balance: number | null;
  people: number; serviceId: string | null; variantId: string | null; state: VoucherState; code: string | null; validUntil: string | null; validMonths: number;
  recipientName: string | null; fromName: string | null; message: string | null;
  payChoice: 'onsite' | 'transfer' | null; paidWith: PaidWith | null; paidAt: string | null; createdAt: string;
  cancelReason: string | null; source: 'app' | 'admin';
  buyerName: string | null; buyerPhone: string | null; buyerEmail: string | null; buyerAccount: boolean; holderName: string | null; note: string | null;
  redemptions: Redemption[]; mine: 'bought' | 'received' | 'both' | null; transfer: Transfer | null;
};
export type VoucherOverview = {
  pending: number; active: number; activeValue: number; expiringSoon: number; soldMonth: number; soldMonthValue: number; redeemedMonthValue: number;
};
export type OrderForm = { offerId: string | null; amount: string; recipientName: string; fromName: string; message: string; payChoice: 'onsite' | 'transfer' };
export type SaleForm = {
  offerId: string | null; kind: VoucherKind; title: string; value: string; recipientName: string; fromName: string; message: string;
  buyerName: string; buyerPhone: string; note: string; paid: boolean; paidWith: PaidWith; validMonths: number | null;
};
export type OfferDraft = {
  id?: string | null; kind: VoucherKind; title: string; description: string; price: string; serviceId: string | null; variantId: string | null;
  people: number; validMonths: number | null; visible: boolean;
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
// Co zostało na bonie — krótko, do list.
export const voucherWorth = (v: Voucher) =>
  v.kind === 'amount' ? (v.state === 'active' || v.state === 'expired' ? `zostało ${money(v.balance)}` : money(v.value)) : money(v.value);
// Tekst do wysłania obdarowanemu (WhatsApp, SMS, Messenger).
export function shareText(v: Voucher) {
  return [
    `🎁 Bon podarunkowy do Sauny Zapiecek: ${v.title}${v.kind === 'amount' && v.balance != null && v.balance !== v.value ? ` (zostało ${money(v.balance)})` : ''}`,
    v.recipientName ? `Dla: ${v.recipientName}` : null,
    v.fromName ? `Od: ${v.fromName}` : null,
    v.message ? `„${v.message}”` : null,
    v.code ? `Kod: ${v.code}` : null,
    v.validUntil ? `Ważny do: ${plDate(v.validUntil)}` : null,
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
export function clearMyVouchers() { set({ mine: [], mineLoaded: false }); }
const isDemo = () => getMode() === 'demo';

// ---------- odczyt z bazy ----------
const num = (v: unknown) => (v == null ? null : Number(v));
const str = (v: unknown) => (v == null || v === '' ? null : String(v));
export const parseOffer = (r: Raw): VoucherOffer => ({
  id: String(r.id), kind: r.kind === 'service' ? 'service' : 'amount', title: String(r.title ?? ''), description: String(r.description ?? ''),
  price: Number(r.price ?? 0), serviceId: str(r.serviceId), variantId: str(r.variantId), people: Number(r.people ?? 1),
  validMonths: Number(r.validMonths ?? 6), ownValidity: !!r.ownValidity, visible: r.visible !== false, service: str(r.service), minutes: num(r.minutes),
});
export const parseVoucher = (r: Raw): Voucher => {
  const t = r.transfer as Raw | undefined;
  return {
    id: String(r.id), number: Number(r.number ?? 0), kind: r.kind === 'service' ? 'service' : 'amount', title: String(r.title ?? ''),
    description: str(r.description), value: Number(r.value ?? 0), balance: num(r.balance), people: Number(r.people ?? 1),
    serviceId: str(r.serviceId), variantId: str(r.variantId),
    state: (r.state as VoucherState) ?? 'pending', code: str(r.code), validUntil: str(r.validUntil), validMonths: Number(r.validMonths ?? 6),
    recipientName: str(r.recipientName), fromName: str(r.fromName), message: str(r.message),
    payChoice: (str(r.payChoice) as Voucher['payChoice']) ?? null, paidWith: (str(r.paidWith) as PaidWith | null) ?? null, paidAt: str(r.paidAt),
    createdAt: String(r.createdAt ?? ''), cancelReason: str(r.cancelReason), source: r.source === 'app' ? 'app' : 'admin',
    buyerName: str(r.buyerName), buyerPhone: str(r.buyerPhone), buyerEmail: str(r.buyerEmail), buyerAccount: !!r.buyerAccount,
    holderName: str(r.holderName), note: str(r.note),
    redemptions: ((r.redemptions as Raw[]) ?? []).map((x) => ({ id: Number(x.id), amount: num(x.amount), note: str(x.note), at: String(x.at ?? ''), undone: !!x.undone })),
    mine: (str(r.mine) as Voucher['mine']) ?? null,
    transfer: t ? { name: String(t.name ?? ''), account: String(t.account ?? ''), title: String(t.title ?? ''), amount: Number(t.amount ?? 0) } : null,
  };
};
const parseShop = (r: Raw): ShopSettings => ({
  onlineOrders: r.onlineOrders !== false, customAmount: r.customAmount !== false, minAmount: Number(r.minAmount ?? 50), maxAmount: Number(r.maxAmount ?? 2000),
  validMonths: Number(r.validMonths ?? 6), transfer: !!r.transfer, terms: String(r.terms ?? ''),
});
const parseSettings = (r: Raw): VoucherSettings => ({
  ...parseShop(r), transferName: str(r.transferName), transferAccount: str(r.transferAccount),
});

// ---------- klient ----------
export async function loadShop() {
  if (isDemo()) { set({ offers: demoOffers().filter((o) => o.visible), shop: demoShop() }); return; }
  const r = await call<Raw>('app_voucher_shop');
  set({ offers: ((r?.offers as Raw[]) ?? []).map(parseOffer), shop: parseShop((r?.settings as Raw) ?? {}) });
}

export async function loadMyVouchers(loggedIn: boolean) {
  if (isDemo()) { set({ mine: demoVouchers().filter((v) => v.mine).map((v) => withState(v)), mineLoaded: true }); return; }
  if (getMode() !== 'live' || !loggedIn) { set({ mine: [], mineLoaded: true }); return; }
  const r = await call<Raw[]>('app_my_vouchers');
  set({ mine: (r ?? []).map(parseVoucher), mineLoaded: true });
}

export async function orderVoucher(f: OrderForm): Promise<Voucher> {
  const mode = getMode();
  if (mode === 'preview') throw new ApiError(PREVIEW_NO_ORDER);
  if (mode === 'demo') {
    const v = demoOrder(f);
    await loadMyVouchers(true);
    return v;
  }
  const r = await call<Raw>('order_voucher', { p: {
    offerId: f.offerId, amount: f.offerId ? null : f.amount, recipientName: f.recipientName, fromName: f.fromName, message: f.message, payChoice: f.payChoice,
  } });
  await loadMyVouchers(true);
  return parseVoucher(r);
}

export async function cancelMyOrder(id: string) {
  if (getMode() === 'preview') throw new ApiError(PREVIEW_NO_ORDER);
  if (isDemo()) {
    const v = demoVouchers().find((x) => x.id === id && x.mine && x.status === 'pending');
    if (!v) throw new ApiError('Tego zamówienia nie można już anulować.');
    Object.assign(v, { status: 'cancelled', cancelReason: 'Anulowane przez klienta' });
  } else {
    await call('cancel_my_voucher_order', { p_id: id });
  }
  await loadMyVouchers(true);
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
  await loadMyVouchers(true);
  return parseVoucher(r.voucher as Raw);
}

// ---------- właściciel ----------
export const voucherAdmin = {
  async offers() {
    if (isDemo()) { set({ adminOffers: [...demoOffers()], settings: demoSettings() }); return; }
    const r = await call<Raw>('admin_voucher_offers');
    set({ adminOffers: ((r?.offers as Raw[]) ?? []).map(parseOffer), settings: parseSettings((r?.settings as Raw) ?? {}) });
  },
  async saveOffer(d: OfferDraft): Promise<string> {
    let id: string;
    if (isDemo()) id = demoSaveOffer(d);
    else id = await call<string>('admin_save_voucher_offer', { p: { ...d, validMonths: d.validMonths, price: d.price } });
    await Promise.all([voucherAdmin.offers(), loadShop()]);
    return id;
  },
  async setOfferVisible(id: string, visible: boolean) {
    if (isDemo()) { const o = demoOffers().find((x) => x.id === id); if (o) o.visible = visible; }
    else await call('admin_set_voucher_offer_visible', { p_id: id, p_visible: visible });
    await Promise.all([voucherAdmin.offers(), loadShop()]);
  },
  async moveOffer(id: string, dir: -1 | 1) {
    if (isDemo()) {
      const list = demoOffers();
      const i = list.findIndex((x) => x.id === id), j = i + dir;
      if (i >= 0 && j >= 0 && j < list.length) [list[i], list[j]] = [list[j], list[i]];
    } else {
      await call('admin_move_voucher_offer', { p_id: id, p_dir: dir });
    }
    await Promise.all([voucherAdmin.offers(), loadShop()]);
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
    }
    await Promise.all([voucherAdmin.offers(), loadShop()]);
    return r;
  },
  async saveSettings(p: Partial<VoucherSettings>) {
    if (isDemo()) Object.assign(demoSettings(), demoValidateSettings(p));
    else await call('admin_save_voucher_settings', { p });
    await Promise.all([voucherAdmin.offers(), loadShop()]);
  },
  async sell(f: SaleForm): Promise<Voucher> {
    const p = {
      offerId: f.offerId, kind: f.kind, title: f.title, value: f.offerId ? null : f.value, recipientName: f.recipientName, fromName: f.fromName,
      message: f.message, buyerName: f.buyerName, buyerPhone: f.buyerPhone, note: f.note, paid: f.paid, paidWith: f.paid ? f.paidWith : null,
      validMonths: f.validMonths,
    };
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
    const r = await call<Raw[]>('admin_vouchers', { p_filter: filter, p_search: search.trim() || null });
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
    const r = await call<Raw>('admin_voucher_overview');
    set({ overview: {
      pending: Number(r?.pending ?? 0), active: Number(r?.active ?? 0), activeValue: Number(r?.activeValue ?? 0), expiringSoon: Number(r?.expiringSoon ?? 0),
      soldMonth: Number(r?.soldMonth ?? 0), soldMonthValue: Number(r?.soldMonthValue ?? 0), redeemedMonthValue: Number(r?.redeemedMonthValue ?? 0),
    } });
  },
  async markPaid(id: string, paidWith: PaidWith): Promise<Voucher> {
    if (isDemo()) return own(demoMarkPaid(id, paidWith));
    return parseVoucher(await call<Raw>('admin_mark_voucher_paid', { p_id: id, p_with: paidWith }));
  },
  async redeem(id: string, amount: number | null, note: string): Promise<Voucher> {
    if (isDemo()) return own(demoRedeem(id, amount, note));
    return parseVoucher(await call<Raw>('admin_redeem_voucher', { p_id: id, p_amount: amount, p_note: note.trim() || null }));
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

// ---------- tryb przykładowy ----------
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
  return { ...rest, state, code: status === 'pending' && !owner ? null : v.code };
}
const own = (v: DemoVoucher) => withState(v, true);

let demoOfferList: VoucherOffer[] | null = null;
function demoOffers(): VoucherOffer[] {
  if (!demoOfferList) {
    demoOfferList = seedVoucherOffers.map((o) => ({
      id: o.key, kind: o.kind, title: o.title, description: o.description, price: o.price, serviceId: o.serviceKey, variantId: o.variantKey,
      people: o.people, validMonths: 6, ownValidity: false, visible: true, service: o.serviceKey ? 'Masaż' : null,
      minutes: o.variantKey ? Number(o.variantKey.split('-').pop()) : null,
    }));
  }
  return demoOfferList;
}
let demoSettingsObj: VoucherSettings | null = null;
function demoSettings(): VoucherSettings {
  if (!demoSettingsObj) {
    demoSettingsObj = { onlineOrders: true, customAmount: true, minAmount: 50, maxAmount: 2000, validMonths: 6,
      terms: 'Bon można wykorzystać na masaże, wieczory w saunie i wydarzenia w Saunie Zapiecek. Termin wizyty ustal wcześniej w aplikacji albo telefonicznie. '
        + 'Bon na kwotę można wykorzystywać w częściach aż do końca ważności. Bon na usługę obejmuje wskazaną usługę bez dopłat. Bonu nie można wymienić na gotówkę.',
      transferName: 'Sauna Zapiecek', transferAccount: 'PL61 1090 1014 0000 0712 1981 2874' };
  }
  return demoSettingsObj;
}
const demoShop = (): ShopSettings => {
  const s = demoSettings();
  return { onlineOrders: s.onlineOrders, customAmount: s.customAmount, minAmount: s.minAmount, maxAmount: s.maxAmount, validMonths: s.validMonths,
    transfer: !!s.transferAccount, terms: s.terms };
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
    redemptions: [], mine: null, transfer: null, offerId: null, ...o,
  };
}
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
  if (f.payChoice === 'transfer' && !s.transferAccount) throw new ApiError('Płatność przelewem jest chwilowo niedostępna — zapłać na miejscu.');
  if (demoVouchers().filter((v) => v.mine && v.status === 'pending').length >= 5) {
    throw new ApiError('Masz już 5 zamówień czekających na płatność. Opłać je albo anuluj, zanim zamówisz kolejne.');
  }
  const names = { recipientName: text(f.recipientName, 60, 'Dla kogo'), fromName: text(f.fromName, 60, 'Od kogo'), message: text(f.message, 200, 'Życzenia') };
  let v: DemoVoucher;
  if (f.offerId) {
    const o = demoOffers().find((x) => x.id === f.offerId && x.visible);
    if (!o) throw new ApiError('Tego bonu nie ma już w ofercie.');
    v = demoBase({ kind: o.kind, title: o.title, description: o.description, value: o.price, balance: o.kind === 'amount' ? o.price : null,
      people: o.people, offerId: o.id, validMonths: o.validMonths, ...names });
  } else {
    const a = Number(f.amount.replace(',', '.'));
    if (!f.amount.trim() || !Number.isFinite(a)) throw new ApiError('Wpisz kwotę bonu.');
    if (!Number.isInteger(a)) throw new ApiError('Kwota bonu w pełnych złotych.');
    if (a < s.minAmount || a > s.maxAmount) throw new ApiError(`Kwota bonu: od ${s.minAmount} do ${s.maxAmount} zł.`);
    v = demoBase({ kind: 'amount', title: `Bon ${a} zł`, value: a, balance: a, ...names });
  }
  Object.assign(v, { source: 'app', payChoice: f.payChoice, mine: 'bought', buyerName: 'Ty (przykład)', buyerAccount: true });
  demoVouchers().unshift(v);
  return withState(demoVouchers().find((x) => x.id === v.id)!);
}
function demoSell(p: { offerId: string | null; kind: VoucherKind; title: string; value: string | null; recipientName: string; fromName: string; message: string;
  buyerName: string; buyerPhone: string; note: string; paid: boolean; paidWith: PaidWith | null; validMonths: number | null }): DemoVoucher {
  let base: Partial<DemoVoucher>;
  if (p.offerId) {
    const o = demoOffers().find((x) => x.id === p.offerId);
    if (!o) throw new ApiError('Nie ma takiego bonu w ofercie.');
    base = { kind: o.kind, title: o.title, description: o.description, value: o.price, balance: o.kind === 'amount' ? o.price : null, people: o.people,
      offerId: o.id, validMonths: p.validMonths ?? o.validMonths };
  } else {
    const a = Number((p.value ?? '').replace(',', '.'));
    if (!Number.isFinite(a) || a <= 0) throw new ApiError(p.kind === 'amount' ? 'Podaj kwotę bonu.' : 'Podaj cenę bonu.');
    const title = p.title.trim() || (p.kind === 'amount' ? `Bon ${money(a)}` : '');
    if (!title) throw new ApiError('Wpisz, na co jest bon (np. „Masaż dla dwojga”).');
    base = { kind: p.kind, title, value: a, balance: p.kind === 'amount' ? a : null, validMonths: p.validMonths ?? demoSettings().validMonths };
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
function demoSaveOffer(d: OfferDraft): string {
  const title = d.title.trim();
  if (!title) throw new ApiError('Wpisz nazwę bonu.');
  if (title.length > 60) throw new ApiError('Nazwa może mieć najwyżej 60 znaków.');
  const price = Number(d.price.replace(',', '.'));
  if (!d.price.trim() || !Number.isFinite(price) || price <= 0) throw new ApiError(d.kind === 'amount' ? 'Podaj kwotę bonu.' : 'Podaj cenę bonu.');
  const list = demoOffers();
  const o = d.id ? list.find((x) => x.id === d.id) : null;
  const patch = { kind: d.kind, title, description: d.description.trim(), price, serviceId: d.kind === 'service' ? d.serviceId : null,
    variantId: d.kind === 'service' ? d.variantId : null, people: d.kind === 'service' ? d.people : 1,
    validMonths: d.validMonths ?? demoSettings().validMonths, ownValidity: d.validMonths != null, visible: d.visible };
  if (o) { Object.assign(o, patch); return o.id; }
  const id = `vo-${Date.now().toString(36)}`;
  list.push({ id, service: null, minutes: null, ...patch });
  return id;
}
function demoOverview(): VoucherOverview {
  const all = demoVouchers().map(own);
  const active = all.filter((v) => v.state === 'active');
  const month = today().slice(0, 7);
  return {
    pending: all.filter((v) => v.state === 'pending').length, active: active.length,
    activeValue: active.reduce((s, v) => s + (v.kind === 'amount' ? v.balance ?? 0 : v.value), 0),
    expiringSoon: active.filter((v) => v.validUntil && v.validUntil <= addMonths(today(), 1)).length,
    soldMonth: all.filter((v) => v.paidAt?.slice(0, 7) === month && v.state !== 'cancelled').length,
    soldMonthValue: all.filter((v) => v.paidAt?.slice(0, 7) === month && v.state !== 'cancelled').reduce((s, v) => s + v.value, 0),
    redeemedMonthValue: all.flatMap((v) => v.redemptions.filter((r) => !r.undone && r.at.slice(0, 7) === month).map((r) => r.amount ?? v.value)).reduce((s, x) => s + x, 0),
  };
}

// ---------- „Zapłać bonem” (ekran: src/voucher-pay.ts) ----------
export type VoucherNeed = { serviceId: string | null | undefined; variantId?: string | null; seats: number; day: string | null };

// Czy bon pasuje do wizyty (to samo sprawdza baza).
export function voucherFits(v: Voucher, need: VoucherNeed) {
  if (v.state !== 'active' || !v.validUntil) return false;
  if (need.day && v.validUntil < need.day) return false;
  if (v.kind === 'amount') return (v.balance ?? 0) > 0;
  return !!v.serviceId && v.serviceId === need.serviceId && (!v.variantId || v.variantId === need.variantId) && need.seats <= v.people;
}

// Najpierw bon na usługę, potem ten, który najwcześniej traci ważność.
export function bestVoucher(need: VoucherNeed, mine = state.mine): Voucher | null {
  const fit = mine.filter((v) => voucherFits(v, need));
  fit.sort((a, b) => (a.kind === b.kind ? (a.validUntil ?? '').localeCompare(b.validUntil ?? '') : a.kind === 'service' ? -1 : 1));
  return fit[0] ?? null;
}

