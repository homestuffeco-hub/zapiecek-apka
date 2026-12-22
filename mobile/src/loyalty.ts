// Program lojalnościowy „Dukaty” (migracja 0021): portfel klienta, płacenie dukatami, karta wizyt, polecenia, urodziny;
// właściciel: rozliczenie wizyty (kwota + sposób płatności), utarg, zasady programu, kampanie, portfel klienta z korektą.
// Reguły i uprawnienia pilnuje baza. Tryb przykładowy — wszystko w pamięci telefonu. Bez .tsx (testy w Node).
import { useSyncExternalStore } from 'react';
import { getConfig, textOf } from './app-config';
import { ApiError, call, getMode } from './backend';
import { plural } from './plural';

type Raw = Record<string, unknown>;
export type PayMethod = 'cash' | 'card' | 'blik' | 'transfer' | 'other';
export type VisitKind = 'masaz' | 'sauna' | 'wydarzenie';
export type LoyaltySettings = {
  enabled: boolean; earnPerZloty: number; valuePer100: number; minRedeem: number; maxRedeemPercent: number; validMonths: number;
  stampsEnabled: boolean; stampsVisits: number; stampKinds: VisitKind[]; rewardTitle: string; rewardValue: number; rewardValidMonths: number;
  welcomeEnabled: boolean; welcomePoints: number; birthdayEnabled: boolean; birthdayPoints: number;
  referralEnabled: boolean; referralPoints: number; referralFriendPoints: number;
};
export type LoyaltyRules = Omit<LoyaltySettings, 'stampsVisits' | 'rewardValidMonths'> & { cardSize: number; multiplierNow: number };
export type Campaign = {
  id: string | null; title: string; description: string | null; startsOn: string; endsOn: string; multiplier: number;
  weekdays: number[] | null; hourFrom: number | null; hourTo: number | null; stampsVisits: number | null; active: boolean;
  status?: 'now' | 'upcoming' | 'past' | 'off';
};
export type WalletEntry = {
  id: number; kind: string; points: number; at: string; note: string | null; multiplier: number | null; expiresOn: string | null; undone: boolean; remaining?: number;
  wallet?: string | null; // 0026: u którego masażysty (null = Zapiecek)
};
// Portfel u masażysty (0026): osobne dukaty i karta wizyt, jego zasady.
export type TherapistWallet = {
  id: string; name: string; color: string | null; photo: string | null; rules: LoyaltyRules; balance: number; value: number;
  card: { count: number; size: number };
};
export type Referral = { code: string; referred: boolean; canClaim: boolean; friends: number; rewarded: number };
export type Wallet = {
  loggedIn: boolean; rules: LoyaltyRules; campaigns: Campaign[]; balance: number; value: number;
  expiring: { points: number; date: string } | null; card: { count: number; size: number; rewards: number };
  history: WalletEntry[]; referral: Referral | null; birthDate: string | null;
  therapists: TherapistWallet[];
};
export type LoyaltyStats = {
  outstanding: number; outstandingValue: number; members: number; earnedMonth: number; redeemedMonth: number; expiredMonth: number;
  rewardsMonth: number; openCards: number;
};
export type TherapistProgram = { id: string; name: string; color: string | null; enabled: boolean; earnPerZloty: number; valuePer100: number; cardSize: number; outstanding: number };
export type AdminLoyalty = { settings: LoyaltySettings; cardSizeToday: number; multiplierNow: number; stats: LoyaltyStats; campaigns: Campaign[]; therapists: TherapistProgram[] };
// Program dukatów masażysty (0026) — to, co ustawia sam masażysta.
export type TherapistSettings = Pick<LoyaltySettings, 'enabled' | 'earnPerZloty' | 'valuePer100' | 'minRedeem' | 'maxRedeemPercent' | 'validMonths'
  | 'stampsEnabled' | 'stampsVisits' | 'rewardTitle' | 'rewardValue' | 'rewardValidMonths'>;
export type TherapistLoyalty = { therapistId: string; name: string; settings: TherapistSettings; cardSizeToday: number; stats: Omit<LoyaltyStats, 'expiredMonth'> };
export type ClientWallet = {
  id: string; name: string; email: string | null; phone: string | null; birthDate: string | null; balance: number; value: number;
  card: { count: number; size: number }; referredBy: string | null; friends: number; visits: number; spent: number; history: WalletEntry[];
  therapists: { id: string; name: string; balance: number; card: { count: number; size: number } }[];
};
export type SettleResult = {
  points: number; multiplier: number; stamp: boolean; rewards: number; card: { count: number; size: number } | null; balance: number | null; client: boolean;
  wallet?: string | null; // u którego masażysty trafiły dukaty
};
export type Revenue = {
  from: string; to: string; total: number; count: number; byMethod: Record<PayMethod, number>; byKind: Record<VisitKind | 'inne', number>;
  vouchersSold: number; passesSold: number; dukatyRedeemed: number; unsettled: number;
  therapists?: { id: string; name: string; color: string | null; total: number; count: number }[] | null; // 0026: utarg każdego masażysty
  // owner only: parts of vouchersSold / passesSold sold by therapists (0082) and the sauna part of their massage + sauna vouchers (0084)
  vouchersSoldTherapists?: number; passesSoldTherapists?: number; vouchersSaunaFromTherapists?: number;
};
// Wizyta do rozliczenia (plan dnia, lista gości) — to, co baza dopisuje w 0021.
export type Settlement = {
  clientId: string | null; due: number | null; voucher: { number: number; kind: string; amount: number | null } | null;
  dukaty: { points: number; value: number } | null; settled: { amount: number; method: PayMethod | null; at: string } | null;
  clientHidden?: boolean; // masażysta nie widzi, czy gość ma konto (0026)
};

export const METHOD_LABEL: Record<PayMethod, string> = { cash: 'Gotówka', card: 'Karta', blik: 'BLIK', transfer: 'Przelew', other: 'Inaczej' };
export const METHODS: PayMethod[] = ['cash', 'card', 'blik', 'transfer', 'other'];
export const KIND_LABEL: Record<VisitKind, string> = { masaz: 'masaże', sauna: 'sauna', wydarzenie: 'wydarzenia' };
export const ENTRY_LABEL: Record<string, string> = {
  visit: 'Wizyta', purchase: 'Zakup', welcome: 'Prezent na powitanie', birthday: 'Prezent urodzinowy', referral: 'Polecenie znajomego',
  referral_friend: 'Prezent z polecenia', manual: 'Od Zapiecka', refund: 'Zwrot', redeem: 'Zapłata dukatami', expire: 'Minęła ważność',
  reversal: 'Korekta',
};
export const WEEKDAYS = ['pon.', 'wt.', 'śr.', 'czw.', 'pt.', 'sob.', 'niedz.']; // 1 = poniedziałek (jak isodow w bazie)

export const DEFAULT_SETTINGS: LoyaltySettings = {
  enabled: true, earnPerZloty: 1, valuePer100: 10, minRedeem: 100, maxRedeemPercent: 50, validMonths: 12,
  stampsEnabled: true, stampsVisits: 7, stampKinds: ['masaz', 'sauna'], rewardTitle: 'Wizyta gratis', rewardValue: 100, rewardValidMonths: 3,
  welcomeEnabled: true, welcomePoints: 50, birthdayEnabled: true, birthdayPoints: 100,
  referralEnabled: true, referralPoints: 100, referralFriendPoints: 100,
};

// ---------- czyste funkcje (testy: tests/loyalty.test.mjs) ----------
// „1 dukat”, „2 dukaty”, „5 dukatów”, „1 200 dukatów” — nazwę punktów właściciel może zmienić (Panel → Teksty aplikacji, 0071)
export const dukaty = (n: number) => {
  const cfg = getConfig();
  return `${fmtInt(n)} ${plural(Math.abs(n), textOf(cfg, 'dukaty.one'), textOf(cfg, 'dukaty.few'), textOf(cfg, 'dukaty.many'))}`;
};
const fmtInt = (n: number) => String(Math.trunc(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
// Ile złotych są warte dukaty (100 dukatów = valuePer100 zł).
export const dukatValue = (points: number, valuePer100: number) => Math.round(points * valuePer100) / 100;
export const zl = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(2).replace('.', ',')} zł`;
// „×2”, „×1,5”
export const mult = (m: number) => `×${String(m).replace('.', ',')}`;

// Ile dukatów można wydać na wizytę: od minRedeem, najwyżej maxRedeemPercent ceny i nie więcej niż zostało do zapłaty.
export function redeemLimits(rules: Pick<LoyaltySettings, 'minRedeem' | 'maxRedeemPercent' | 'valuePer100'>, price: number | null, due: number | null, balance: number) {
  const min = rules.minRedeem;
  if (price == null || price <= 0 || due == null || due <= 0) return { min, max: 0, canPay: false, suggested: 0 };
  const capZl = Math.min(due, Math.round(price * rules.maxRedeemPercent) / 100);
  const max = Math.floor((capZl * 100) / rules.valuePer100 + 1e-9);
  const suggested = Math.min(balance, max);
  return { min, max, canPay: balance >= min && max >= min, suggested };
}

// Kampania jednym zdaniem: „×2 dukaty · karta 5 wizyt · pon., wt. · 10–17 · do 31.08”
export function campaignText(c: Pick<Campaign, 'multiplier' | 'stampsVisits' | 'weekdays' | 'hourFrom' | 'hourTo' | 'startsOn' | 'endsOn'>, today = isoToday()) {
  const parts: string[] = [];
  if (c.multiplier > 1) parts.push(`${mult(c.multiplier)} dukatów`);
  if (c.stampsVisits) parts.push(`karta ${c.stampsVisits} ${plural(c.stampsVisits, 'wizyty', 'wizyt', 'wizyt')}`);
  if (c.weekdays?.length && c.weekdays.length < 7) parts.push(c.weekdays.map((d) => WEEKDAYS[d - 1]).join(', '));
  if (c.hourFrom != null && c.hourTo != null) parts.push(`${c.hourFrom}–${c.hourTo}`);
  parts.push(c.startsOn > today ? `od ${dm(c.startsOn)} do ${dm(c.endsOn)}` : `do ${dm(c.endsOn)}`);
  return parts.join(' · ');
}
const dm = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`;
export const isoToday = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const plDate = (iso: string | null | undefined) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '');
export const addDays = (iso: string, n: number) => {
  const [y, m, d] = iso.split('-').map(Number);
  return isoToday(new Date(y, m - 1, d + n));
};

// „12.05.1990”, „12-05-1990”, „1990-05-12” → „1990-05-12”; null, gdy to nie jest prawdziwa data.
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

// Ile opłaconych wizyt do nagrody.
export const visitsLeft = (card: { count: number; size: number }) => Math.max(0, card.size - card.count);

// Tekst do udostępnienia znajomym (WhatsApp, SMS, Messenger).
export function referralShareText(code: string, friendPoints: number, valuePer100: number) {
  return `Polecam Saunę Zapiecek w Studziankach 🔥 Pobierz aplikację Zapiecek, załóż konto i wpisz mój kod ${code}`
    + (friendPoints > 0 ? ` — po pierwszej wizycie dostaniesz ${dukaty(friendPoints)} (${zl(dukatValue(friendPoints, valuePer100))}) na kolejną.` : '.');
}

// ---------- odczyt z bazy ----------
const num = (v: unknown, d = 0) => (v == null || v === '' ? d : Number(v));
const str = (v: unknown) => (v == null || v === '' ? null : String(v));
const bool = (v: unknown, d: boolean) => (v == null ? d : v === true || v === 'true');
export function parseSettings(r: Raw | null | undefined): LoyaltySettings {
  const s = r ?? {};
  const kinds = Array.isArray(s.stampKinds) ? (s.stampKinds as string[]).filter((k): k is VisitKind => k in KIND_LABEL) : DEFAULT_SETTINGS.stampKinds;
  return {
    enabled: bool(s.enabled, true), earnPerZloty: num(s.earnPerZloty, 1), valuePer100: num(s.valuePer100, 10), minRedeem: num(s.minRedeem, 100),
    maxRedeemPercent: num(s.maxRedeemPercent, 50), validMonths: num(s.validMonths, 12),
    stampsEnabled: bool(s.stampsEnabled, true), stampsVisits: num(s.stampsVisits ?? s.cardSize, 7), stampKinds: kinds,
    rewardTitle: String(s.rewardTitle ?? 'Wizyta gratis'), rewardValue: num(s.rewardValue, 100), rewardValidMonths: num(s.rewardValidMonths, 3),
    welcomeEnabled: bool(s.welcomeEnabled, true), welcomePoints: num(s.welcomePoints, 50),
    birthdayEnabled: bool(s.birthdayEnabled, true), birthdayPoints: num(s.birthdayPoints, 100),
    referralEnabled: bool(s.referralEnabled, true), referralPoints: num(s.referralPoints, 100), referralFriendPoints: num(s.referralFriendPoints, 100),
  };
}
const parseRules = (r: Raw | null | undefined): LoyaltyRules => {
  const s = parseSettings(r);
  return { ...s, cardSize: num(r?.cardSize, s.stampsVisits), multiplierNow: num(r?.multiplierNow, 1) };
};
export const parseCampaign = (c: Raw): Campaign => ({
  id: str(c.id), title: String(c.title ?? ''), description: str(c.description), startsOn: String(c.startsOn ?? ''), endsOn: String(c.endsOn ?? ''),
  multiplier: num(c.multiplier, 1), weekdays: Array.isArray(c.weekdays) ? (c.weekdays as unknown[]).map(Number) : null,
  hourFrom: c.hourFrom == null ? null : Number(c.hourFrom), hourTo: c.hourTo == null ? null : Number(c.hourTo),
  stampsVisits: c.stampsVisits == null ? null : Number(c.stampsVisits), active: c.active !== false,
  status: (str(c.status) as Campaign['status']) ?? (c.now === true ? 'now' : c.now === false ? 'upcoming' : undefined),
});
const parseEntry = (e: Raw): WalletEntry => ({
  id: num(e.id), kind: String(e.kind ?? ''), points: num(e.points), at: String(e.at ?? ''), note: str(e.note),
  multiplier: e.multiplier == null ? null : Number(e.multiplier), expiresOn: str(e.expiresOn), undone: !!e.undone,
  remaining: e.remaining == null ? undefined : Number(e.remaining), wallet: str(e.wallet),
});
const parseTherapistWallet = (t: Raw): TherapistWallet => {
  const c = (t.card as Raw) ?? {};
  const rules = parseRules(t.rules as Raw);
  return { id: String(t.id), name: String(t.name ?? ''), color: str(t.color), photo: str(t.photo), rules, balance: num(t.balance), value: num(t.value),
    card: { count: num(c.count), size: num(c.size, rules.cardSize) } };
};
// Portfel, z którego płaci się za wizytę: masaż → portfel masażysty, reszta → Zapiecek (jak w bazie, 0026).
export function walletFor(w: Wallet | null, therapistId?: string | null): { rules: LoyaltyRules; balance: number; value: number; name: string | null } | null {
  if (!w) return null;
  if (!therapistId) return { rules: w.rules, balance: w.balance, value: w.value, name: null };
  const t = w.therapists.find((x) => x.id === therapistId);
  return t ? { rules: t.rules, balance: t.balance, value: t.value, name: t.name } : null;
}
export function parseWallet(r: Raw | null | undefined): Wallet {
  const w = r ?? {};
  const card = (w.card as Raw) ?? {};
  const exp = w.expiring as Raw | null;
  const ref = w.referral as Raw | null;
  const rules = parseRules(w.rules as Raw);
  return {
    loggedIn: !!w.loggedIn, rules, campaigns: ((w.campaigns as Raw[]) ?? []).map(parseCampaign),
    balance: num(w.balance), value: num(w.value),
    expiring: exp && num(exp.points) > 0 ? { points: num(exp.points), date: String(exp.date) } : null,
    card: { count: num(card.count), size: num(card.size, rules.cardSize), rewards: num(card.rewards) },
    history: ((w.history as Raw[]) ?? []).map(parseEntry),
    referral: ref ? { code: String(ref.code ?? ''), referred: !!ref.referred, canClaim: !!ref.canClaim, friends: num(ref.friends), rewarded: num(ref.rewarded) } : null,
    birthDate: str(w.birthDate),
    therapists: ((w.therapists as Raw[]) ?? []).map(parseTherapistWallet),
  };
}
export function parseSettlement(m: Raw): Settlement {
  const v = m.voucher as Raw | null;
  const d = m.dukaty as Raw | null;
  const s = m.settled as Raw | null;
  return {
    clientId: str(m.clientId), due: m.due == null ? null : Number(m.due),
    voucher: v ? { number: num(v.number), kind: String(v.kind ?? 'amount'), amount: v.amount == null ? null : Number(v.amount) } : null,
    dukaty: d ? { points: num(d.points), value: num(d.value) } : null,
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
    dukaty: s.dukaty ? `${dukaty(s.dukaty.points)}: −${zl(s.dukaty.value)}` : '',
    sa: s.settled ? String(s.settled.amount) : '', sm: s.settled?.method ?? '', client: s.clientHidden ? '?' : s.clientId ? '1' : '',
  };
}
// Jedna linijka w planie dnia / na liście gości.
export function settleSummary(s: Settlement, pass: boolean) {
  if (s.settled) return `✓ Rozliczona: ${zl(s.settled.amount)}${s.settled.method ? ` · ${METHOD_LABEL[s.settled.method]}` : ''}`;
  const extra = [pass ? 'karnet' : null, s.voucher ? 'bon' : null, s.dukaty ? `${dukaty(s.dukaty.points)}` : null].filter(Boolean).join(', ');
  return `${s.due == null ? 'Cena nieustalona' : `Do zapłaty: ${zl(s.due)}`}${extra ? ` (${extra})` : ''}`;
}

// ---------- stan portfela klienta ----------
type State = { wallet: Wallet | null };
let state: State = { wallet: null };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useWallet = () => useSyncExternalStore(subscribe, () => state.wallet, () => state.wallet);
export const getWallet = () => state.wallet;
export function clearWallet() { set({ wallet: null }); }
const isDemo = () => getMode() === 'demo';

export async function loadWallet(_loggedIn = true): Promise<Wallet> {
  const w = isDemo() ? demoWallet() : parseWallet(await call<Raw>('app_my_wallet'));
  set({ wallet: w });
  return w;
}

export async function payWithDukaty(bookingId: string, points?: number | null): Promise<{ points: number; value: number; toPay: number | null; balance: number }> {
  if (getMode() === 'preview') throw new ApiError('W podglądzie płacenie dukatami jest wyłączone — klient płaci w aplikacji po zalogowaniu.');
  if (isDemo()) {
    const p = points ?? Math.min(demo.balance(), 300);
    if (p < demo.settings.minRedeem) throw new ApiError(`Najmniej ${dukaty(demo.settings.minRedeem)}.`);
    if (p > demo.balance()) throw new ApiError(`Masz tylko ${dukaty(demo.balance())}.`);
    demo.add('redeem', -p, 'Zapłata za wizytę');
    await loadWallet();
    return { points: p, value: dukatValue(p, demo.settings.valuePer100), toPay: null, balance: demo.balance() };
  }
  const r = await call<Raw>('pay_booking_with_dukaty', { p_booking: bookingId, p_points: points ?? null });
  await loadWallet().catch(() => {});
  return { points: num(r?.points), value: num(r?.value), toPay: r?.toPay == null ? null : Number(r.toPay), balance: num(r?.balance) };
}

export async function unpayDukaty(bookingId: string) {
  if (getMode() !== 'live') throw new ApiError('Płacenie dukatami działa w aplikacji po zalogowaniu.');
  await call('unpay_booking_dukaty', { p_booking: bookingId });
  await loadWallet().catch(() => {});
}

export async function claimReferral(code: string): Promise<{ ok: boolean; error?: string; friendPoints?: number }> {
  if (!code.trim()) return { ok: false, error: 'Wpisz kod od znajomego.' };
  if (getMode() === 'preview') throw new ApiError('W podglądzie kody polecające są wyłączone — klient wpisuje kod w aplikacji.');
  if (isDemo()) {
    if (demo.referred) return { ok: false, error: 'Masz już wpisany kod polecający.' };
    demo.referred = true;
    await loadWallet();
    return { ok: true, friendPoints: demo.settings.referralFriendPoints };
  }
  const r = await call<Raw>('claim_referral', { p_code: code });
  await loadWallet().catch(() => {});
  return { ok: !!r?.ok, error: str(r?.error) ?? undefined, friendPoints: r?.friendPoints == null ? undefined : Number(r.friendPoints) };
}

export async function setBirthDate(text: string) {
  const iso = parseDate(text);
  if (!iso) throw new ApiError('Wpisz datę urodzenia, np. 12.05.1990.');
  if (getMode() === 'preview') throw new ApiError('W podglądzie data urodzin jest wyłączona — klient wpisuje ją w aplikacji.');
  if (isDemo()) { demo.birthDate = iso; await loadWallet(); return; }
  await call('set_my_birth_date', { p_date: iso });
  await loadWallet().catch(() => {});
}

// ---------- właściciel ----------
export async function settleBooking(bookingId: string, amount: number, method: PayMethod | null): Promise<SettleResult> {
  if (!Number.isFinite(amount) || amount < 0) throw new ApiError('Wpisz kwotę, którą klient zapłacił na miejscu (0 lub więcej).');
  if (amount > 0 && !method) throw new ApiError('Zaznacz, jak klient zapłacił.');
  if (isDemo()) {
    const pts = Math.floor(amount * demo.settings.earnPerZloty * demo.multiplierNow());
    demo.settled.set(bookingId, { amount, method: amount > 0 ? method : null, at: new Date().toISOString() });
    return { points: pts, multiplier: demo.multiplierNow(), stamp: amount > 0, rewards: 0, card: { count: 3, size: demo.cardSize() }, balance: 340 + pts, client: true };
  }
  const r = await call<Raw>('admin_settle_booking', { p_booking: bookingId, p_amount: amount, p_method: amount > 0 ? method : null });
  const c = r?.card as Raw | null;
  return {
    points: num(r?.points), multiplier: num(r?.multiplier, 1), stamp: !!r?.stamp, rewards: num(r?.rewards),
    card: c ? { count: num(c.count), size: num(c.size) } : null, balance: r?.balance == null ? null : Number(r.balance), client: !!r?.client,
    wallet: str(r?.wallet),
  };
}

export async function unsettleBooking(bookingId: string): Promise<string | null> {
  if (isDemo()) { demo.settled.delete(bookingId); return null; }
  const r = await call<Raw>('admin_unsettle_booking', { p_booking: bookingId });
  return str(r?.warning);
}

export function demoSettlement(bookingId: string, due: number | null): Settlement {
  const s = demo.settled.get(bookingId);
  return { clientId: 'demo-client', due, voucher: null, dukaty: null, settled: s ?? null };
}

export async function loadRevenue(from: string, to: string): Promise<Revenue> {
  if (isDemo()) {
    const total = [...demo.settled.values()].reduce((a, s) => a + s.amount, 0) + 1240;
    return { from, to, total, count: 9 + demo.settled.size, byMethod: { cash: 520, card: 480 + total - 1240, blik: 240, transfer: 0, other: 0 },
      byKind: { masaz: 850 + total - 1240, sauna: 390, wydarzenie: 0, inne: 0 }, vouchersSold: 300, passesSold: 0, dukatyRedeemed: 30, unsettled: 2 };
  }
  const r = await call<Raw>('admin_revenue', { p_from: from, p_to: to });
  const m = (r?.byMethod as Raw) ?? {};
  const k = (r?.byKind as Raw) ?? {};
  return {
    from, to, total: num(r?.total), count: num(r?.count),
    byMethod: { cash: num(m.cash), card: num(m.card), blik: num(m.blik), transfer: num(m.transfer), other: num(m.other) },
    byKind: { masaz: num(k.masaz), sauna: num(k.sauna), wydarzenie: num(k.wydarzenie), inne: num(k.inne) },
    vouchersSold: num(r?.vouchersSold), passesSold: num(r?.passesSold), dukatyRedeemed: num(r?.dukatyRedeemed), unsettled: num(r?.unsettled),
    therapists: Array.isArray(r?.therapists) ? (r!.therapists as Raw[]).map((t) => ({ id: String(t.id), name: String(t.name ?? ''), color: str(t.color),
      total: num(t.total), count: num(t.count) })) : null,
    vouchersSoldTherapists: num(r?.vouchersSoldTherapists), passesSoldTherapists: num(r?.passesSoldTherapists),
    vouchersSaunaFromTherapists: num(r?.vouchersSaunaFromTherapists),
  };
}

export async function loadAdminLoyalty(): Promise<AdminLoyalty> {
  if (isDemo()) {
    return { settings: { ...demo.settings }, cardSizeToday: demo.cardSize(), multiplierNow: demo.multiplierNow(),
      stats: { outstanding: 18_450, outstandingValue: dukatValue(18_450, demo.settings.valuePer100), members: 64, earnedMonth: 6_120, redeemedMonth: 2_300,
        expiredMonth: 0, rewardsMonth: 3, openCards: 41 },
      campaigns: demo.campaigns.map((c) => ({ ...c, status: campaignStatus(c) })),
      therapists: [{ id: 't-ania', name: 'Ania', color: '#B5712E', enabled: demo.ania.enabled, earnPerZloty: demo.ania.earnPerZloty, valuePer100: demo.ania.valuePer100,
        cardSize: demo.ania.stampsVisits, outstanding: 2_340 }] };
  }
  const r = await call<Raw>('admin_loyalty');
  const s = (r?.stats as Raw) ?? {};
  return {
    settings: parseSettings(r?.settings as Raw), cardSizeToday: num(r?.cardSizeToday, 7), multiplierNow: num(r?.multiplierNow, 1),
    stats: { outstanding: num(s.outstanding), outstandingValue: num(s.outstandingValue), members: num(s.members), earnedMonth: num(s.earnedMonth),
      redeemedMonth: num(s.redeemedMonth), expiredMonth: num(s.expiredMonth), rewardsMonth: num(s.rewardsMonth), openCards: num(s.openCards) },
    campaigns: ((r?.campaigns as Raw[]) ?? []).map(parseCampaign),
    therapists: ((r?.therapists as Raw[]) ?? []).map((t) => ({ id: String(t.id), name: String(t.name ?? ''), color: str(t.color), enabled: t.enabled !== false,
      earnPerZloty: num(t.earnPerZloty, 1), valuePer100: num(t.valuePer100, 10), cardSize: num(t.cardSize, 7), outstanding: num(t.outstanding) })),
  };
}

// ---------- masażysta (0026): jego program dukatów i utarg ----------
const parseTherapistLoyalty = (r: Raw | null | undefined): TherapistLoyalty => {
  const st = parseSettings(r?.settings as Raw);
  const x = (r?.stats as Raw) ?? {};
  return {
    therapistId: String(r?.therapistId ?? ''), name: String(r?.name ?? ''), cardSizeToday: num(r?.cardSizeToday, st.stampsVisits),
    settings: { enabled: st.enabled, earnPerZloty: st.earnPerZloty, valuePer100: st.valuePer100, minRedeem: st.minRedeem, maxRedeemPercent: st.maxRedeemPercent,
      validMonths: st.validMonths, stampsEnabled: st.stampsEnabled, stampsVisits: st.stampsVisits, rewardTitle: st.rewardTitle, rewardValue: st.rewardValue,
      rewardValidMonths: st.rewardValidMonths },
    stats: { outstanding: num(x.outstanding), outstandingValue: num(x.outstandingValue), members: num(x.members), earnedMonth: num(x.earnedMonth),
      redeemedMonth: num(x.redeemedMonth), rewardsMonth: num(x.rewardsMonth), openCards: num(x.openCards) },
  };
};
export async function loadTherapistLoyalty(id?: string): Promise<TherapistLoyalty> {
  if (isDemo()) return { therapistId: id ?? 't-ania', name: 'Ania', settings: { ...demo.ania }, cardSizeToday: demo.ania.stampsVisits,
    stats: { outstanding: 2_340, outstandingValue: dukatValue(2_340, demo.ania.valuePer100), members: 18, earnedMonth: 1_870, redeemedMonth: 400, rewardsMonth: 1, openCards: 12 } };
  return parseTherapistLoyalty(await call<Raw>('therapist_loyalty', { p_id: id ?? null }));
}
export async function saveTherapistLoyalty(s: TherapistSettings, id?: string): Promise<TherapistLoyalty> {
  if (!s.rewardTitle.trim()) throw new ApiError('Wpisz nazwę nagrody (np. „Masaż gratis”).');
  if (isDemo()) { demo.ania = { ...s, rewardTitle: s.rewardTitle.trim() }; return loadTherapistLoyalty(id); }
  return parseTherapistLoyalty(await call<Raw>('therapist_save_loyalty', { p: { ...s, ...(id ? { id } : {}) } }));
}
export async function loadTherapistRevenue(from: string, to: string): Promise<Revenue> {
  if (isDemo()) return { from, to, total: 1_190, count: 7, byMethod: { cash: 510, card: 680, blik: 0, transfer: 0, other: 0 },
    byKind: { masaz: 1_190, sauna: 0, wydarzenie: 0, inne: 0 }, vouchersSold: 150, passesSold: 0, dukatyRedeemed: 40, unsettled: 1, therapists: null };
  const r = await call<Raw>('therapist_revenue', { p_from: from, p_to: to });
  const m = (r?.byMethod as Raw) ?? {};
  return {
    from, to, total: num(r?.total), count: num(r?.count),
    byMethod: { cash: num(m.cash), card: num(m.card), blik: num(m.blik), transfer: num(m.transfer), other: num(m.other) },
    byKind: { masaz: num(r?.total), sauna: 0, wydarzenie: 0, inne: 0 }, vouchersSold: num(r?.vouchersSold), passesSold: num(r?.passesSold),
    dukatyRedeemed: num(r?.dukatyRedeemed), unsettled: num(r?.unsettled), therapists: null,
  };
}

export function campaignStatus(c: Campaign, today = isoToday()): NonNullable<Campaign['status']> {
  if (!c.active) return 'off';
  if (c.endsOn < today) return 'past';
  if (c.startsOn > today) return 'upcoming';
  return 'now';
}
export const STATUS_LABEL: Record<NonNullable<Campaign['status']>, string> = { now: 'Trwa', upcoming: 'Zaplanowana', past: 'Zakończona', off: 'Wyłączona' };

export async function saveLoyaltySettings(s: LoyaltySettings): Promise<LoyaltySettings> {
  if (!s.rewardTitle.trim()) throw new ApiError('Wpisz nazwę nagrody (np. „Wizyta gratis”).');
  if (s.stampsEnabled && !s.stampKinds.length) throw new ApiError('Karta wizyt: zaznacz, co się liczy (masaże, sauna, wydarzenia).');
  if (isDemo()) { demo.settings = { ...s, rewardTitle: s.rewardTitle.trim() }; await loadWallet().catch(() => {}); return { ...demo.settings }; }
  return parseSettings(await call<Raw>('admin_save_loyalty_settings', { p: s }));
}

// Sprawdzenie kampanii przed zapisem (te same reguły co w bazie) — błąd po ludzku albo null.
export function campaignError(c: Campaign): string | null {
  if (!c.title.trim()) return 'Wpisz nazwę kampanii (np. „Lato w Zapiecku”).';
  if (c.title.trim().length > 60) return 'Nazwa kampanii: najwyżej 60 znaków.';
  if (!c.startsOn || !c.endsOn) return 'Wybierz, od kiedy do kiedy trwa kampania.';
  if (c.endsOn < c.startsOn) return 'Koniec kampanii nie może być przed początkiem.';
  if (c.multiplier <= 1 && !c.stampsVisits) return 'Kampania musi coś zmieniać: więcej dukatów albo krótszą kartę wizyt.';
  if ((c.hourFrom == null) !== (c.hourTo == null) || (c.hourFrom != null && c.hourTo != null && c.hourFrom >= c.hourTo)) return 'Godziny: od–do, np. 10–17.';
  return null;
}

export async function saveCampaign(c: Campaign): Promise<string> {
  const err = campaignError(c);
  if (err) throw new ApiError(err);
  const p = { id: c.id, title: c.title.trim(), description: c.description?.trim() || null, startsOn: c.startsOn, endsOn: c.endsOn, multiplier: c.multiplier,
    weekdays: c.weekdays?.length ? c.weekdays : null, hourFrom: c.hourFrom, hourTo: c.hourTo, stampsVisits: c.stampsVisits, active: c.active };
  if (isDemo()) {
    const id = c.id ?? `demo-c${Date.now()}`;
    demo.campaigns = [...demo.campaigns.filter((x) => x.id !== id), { ...c, ...p, id }];
    await loadWallet().catch(() => {});
    return id;
  }
  const id = String(await call<string>('admin_save_campaign', { p }));
  await loadWallet().catch(() => {});
  return id;
}

export async function deleteCampaign(id: string) {
  if (isDemo()) { demo.campaigns = demo.campaigns.filter((c) => c.id !== id); return; }
  await call('admin_delete_campaign', { p_id: id });
}

export async function loadClientWallet(id: string): Promise<ClientWallet> {
  if (isDemo()) {
    const w = demoWallet();
    return { id, name: 'Ala Nowak (przykład)', email: 'ala@example.com', phone: '600 700 800', birthDate: w.birthDate, balance: w.balance, value: w.value,
      card: { count: w.card.count, size: w.card.size }, referredBy: null, friends: 1, visits: 6, spent: 1_020, history: w.history,
      therapists: w.therapists.map((t) => ({ id: t.id, name: t.name, balance: t.balance, card: t.card })) };
  }
  const r = await call<Raw>('admin_client_wallet', { p_client: id });
  return parseClientWallet(r);
}
const parseClientWallet = (r: Raw | null | undefined): ClientWallet => {
  const c = (r?.card as Raw) ?? {};
  return {
    id: String(r?.id ?? ''), name: String(r?.name ?? 'Klient'), email: str(r?.email), phone: str(r?.phone), birthDate: str(r?.birthDate),
    balance: num(r?.balance), value: num(r?.value), card: { count: num(c.count), size: num(c.size, 7) }, referredBy: str(r?.referredBy),
    friends: num(r?.friends), visits: num(r?.visits), spent: num(r?.spent), history: ((r?.history as Raw[]) ?? []).map(parseEntry),
    therapists: ((r?.therapists as Raw[]) ?? []).map((t) => { const c = (t.card as Raw) ?? {};
      return { id: String(t.id), name: String(t.name ?? ''), balance: num(t.balance), card: { count: num(c.count), size: num(c.size, 7) } }; }),
  };
};

export async function adjustDukaty(clientId: string, points: number, note: string): Promise<ClientWallet> {
  if (!Number.isInteger(points) || points === 0) throw new ApiError('Podaj liczbę dukatów (np. 50 albo −50).');
  if (note.trim().length < 3) throw new ApiError('Wpisz powód (np. „przeprosiny za spóźnienie”).');
  if (isDemo()) { demo.add('manual', points, note.trim()); return loadClientWallet(clientId); }
  return parseClientWallet(await call<Raw>('admin_adjust_dukaty', { p_client: clientId, p_points: points, p_note: note.trim() }));
}

export async function adjustStamps(clientId: string, delta: 1 | -1, note?: string): Promise<ClientWallet> {
  if (isDemo()) { demo.stamps = Math.max(0, Math.min(demo.cardSize(), demo.stamps + delta)); return loadClientWallet(clientId); }
  return parseClientWallet(await call<Raw>('admin_adjust_stamps', { p_client: clientId, p_delta: delta, p_note: note ?? null }));
}

// ---------- tryb przykładowy ----------
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
const demo = {
  settings: { ...DEFAULT_SETTINGS },
  ania: { enabled: true, earnPerZloty: 1, valuePer100: 10, minRedeem: 100, maxRedeemPercent: 50, validMonths: 12, stampsEnabled: true, stampsVisits: 7,
    rewardTitle: 'Wizyta gratis', rewardValue: 100, rewardValidMonths: 3 } as TherapistSettings,
  entries: [
    { id: 1, kind: 'welcome', points: 50, at: daysAgo(40), note: 'Prezent na powitanie', multiplier: null, expiresOn: addDays(isoToday(), 325), undone: false },
    { id: 2, kind: 'visit', points: 170, at: daysAgo(30), note: 'Masaż relaksacyjny', multiplier: null, expiresOn: addDays(isoToday(), 335), undone: false },
    { id: 3, kind: 'visit', points: 120, at: daysAgo(9), note: 'Wieczór w saunie', multiplier: 2, expiresOn: addDays(isoToday(), 356), undone: false },
  ] as WalletEntry[],
  stamps: 3,
  referred: false,
  birthDate: null as string | null,
  campaigns: [
    { id: 'demo-c1', title: 'Lato w Zapiecku', description: 'Wieczory w saunie i masaże w tygodniu — podwójne dukaty.', startsOn: addDays(isoToday(), -5),
      endsOn: addDays(isoToday(), 40), multiplier: 2, weekdays: [1, 2, 3, 4], hourFrom: null, hourTo: null, stampsVisits: null, active: true },
  ] as Campaign[],
  settled: new Map<string, { amount: number; method: PayMethod | null; at: string }>(),
  balance() { return this.entries.filter((e) => !e.undone).reduce((a, e) => a + e.points, 0); },
  add(kind: string, points: number, note: string) {
    this.entries.unshift({ id: Date.now(), kind, points, at: new Date().toISOString(), note, multiplier: null,
      expiresOn: points > 0 ? addDays(isoToday(), this.settings.validMonths * 30) : null, undone: false });
  },
  active() { const t = isoToday(); return this.campaigns.filter((c) => c.active && c.startsOn <= t && c.endsOn >= t); },
  multiplierNow() {
    const dow = ((new Date().getDay() + 6) % 7) + 1;
    return Math.max(1, ...this.active().filter((c) => !c.weekdays || c.weekdays.includes(dow)).map((c) => c.multiplier));
  },
  cardSize() { return Math.min(this.settings.stampsVisits, ...this.active().map((c) => c.stampsVisits ?? 99)); },
};

function demoWallet(): Wallet {
  const s = demo.settings;
  const bal = demo.balance();
  return {
    loggedIn: true, rules: { ...s, cardSize: demo.cardSize(), multiplierNow: demo.multiplierNow() },
    campaigns: demo.campaigns.filter((c) => c.active && c.endsOn >= isoToday()).map((c) => ({ ...c, status: campaignStatus(c) })),
    balance: bal, value: dukatValue(bal, s.valuePer100), expiring: null, card: { count: Math.min(demo.stamps, demo.cardSize()), size: demo.cardSize(), rewards: 0 },
    history: demo.entries.slice(0, 60), referral: { code: 'ZAP4K7Q2', referred: demo.referred, canClaim: !demo.referred, friends: 1, rewarded: 1 },
    birthDate: demo.birthDate,
    therapists: [{ id: 't-ania', name: 'Ania', color: '#B5712E', photo: null,
      rules: { ...s, ...demo.ania, stampKinds: ['masaz'], welcomeEnabled: false, birthdayEnabled: false, referralEnabled: false, cardSize: demo.ania.stampsVisits, multiplierNow: 1 },
      balance: 170, value: dukatValue(170, demo.ania.valuePer100), card: { count: 1, size: demo.ania.stampsVisits } }],
  };
}
