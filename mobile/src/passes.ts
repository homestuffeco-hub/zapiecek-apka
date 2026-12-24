// Karnety: sklep i „Moje karnety” (klient), płatność karnetem przy rezerwacji, panel właściciela (sprzedaż, wejścia).
// Baza: migracja 0017 (reguły i uprawnienia sprawdza baza). Tryb przykładowy — wszystko w pamięci telefonu.
import { useSyncExternalStore } from 'react';
import { ApiError, call, getMode, refreshed } from './backend';
import { getCatalog } from './catalog';
import { moneyForDb, moneyFromText } from './number-text';
import { demoShopPay, demoWaiting, NO_ONLINE, parsePayment, parseProviders, registerDemoItem, type PayChoice, type Payment } from './payments';
import type { Raw } from './sauna';
import { plural } from './plural';
import { addMonths, movedBy, PAID_WITH, type PaidWith } from './shop';
import { isoDate } from './slots';
import { seedPassOffers } from './pass-seed';

export type PassKind = 'sauna' | 'massage' | 'event';
export type PassState = 'pending' | 'active' | 'expired' | 'used' | 'cancelled';
export type PassOffer = {
  id: string; title: string; description: string; serviceId: string; variantId: string | null; kind: PassKind; service: string | null;
  minutes: number | null; entries: number; price: number; single: number | null; validMonths: number; visible: boolean;
  // karnet u masażysty (0027) — do wykorzystania tylko u tej osoby; null = Zapiecek
  therapistId: string | null; therapist: string | null; therapistColor: string | null;
  timeOff?: boolean; // 0090: ten czas masażu jest wyłączony, więc sklep karnetu nie pokazuje
};
// requestId, bookingCancelled (0090, tylko właściciel): numer nadany przez telefon; wizyta z tym wejściem jest odwołana, a wejście nie wróciło
export type PassUse = { id: number; entries: number; at: string; undone: boolean; bookingId: string | null; note: string | null; visit: string | null; requestId?: string | null; bookingCancelled?: boolean };
export type Pass = {
  id: string; number: number; title: string; description: string | null; serviceId: string; variantId: string | null; kind: PassKind;
  service: string | null; minutes: number | null; entries: number; left: number; price: number; state: PassState;
  validUntil: string | null; validMonths: number; payChoice: PayChoice | null; paidWith: PaidWith | null; paidAt: string | null;
  createdAt: string; cancelReason: string | null; source: 'app' | 'admin';
  holderName: string | null; holderPhone: string | null; holderEmail: string | null; account: boolean; note: string | null;
  uses: PassUse[]; transfer: { name: string; account: string; title: string; amount: number } | null;
  payment: Payment | null; // płatność online w toku (operator czeka np. na bank)
  therapistId: string | null; therapist: string | null;
  // 0090, tylko dla właściciela: ile najwyżej oddać (null = starsza baza nie wie), przyszłe wizyty opłacone tym karnetem, wpłata online
  refundAmount?: number | null; futureVisits?: number; paidOnline?: boolean;
  // 0092, 14 dni na zwrot (src/early-use.ts): do kiedy pytać klienta o potwierdzenie; dla właściciela, kiedy klient potwierdził
  earlyUntil?: string | null; earlyAt?: string | null;
};
export type PassOverview = { pending: number; active: number; entriesLeft: number; expiringSoon: number; soldMonth: number; soldMonthValue: number; usedMonth: number };
export type PassOfferDraft = {
  id?: string | null; title: string; description: string; serviceId: string | null; variantId: string | null; entries: number; price: string;
  validMonths: number; visible: boolean; providerId?: string | null;
};
export type PassSale = { offerId: string | null; clientId: string | null; holderName: string; holderPhone: string; note: string; paid: boolean; paidWith: PaidWith };
export type ClientHit = { id: string; name: string; email: string | null; phone: string | null };
export type PassFilter = 'all' | PassState;
/** Jak klient zamawia i płaci: wyłączone zamawianie = sprzedaż tylko na miejscu, bez numeru konta = bez przelewu. */
export type PassSettings = { onlineOrders: boolean; transferName: string | null; transferAccount: string | null };

export const PASS_STATE: Record<PassState, string> = {
  pending: 'Czeka na płatność', active: 'Aktywny', expired: 'Wygasł', used: 'Wykorzystany', cancelled: 'Anulowany',
};
export const PASS_FILTERS: { key: PassFilter; label: string }[] = [
  { key: 'active', label: 'Aktywne' }, { key: 'pending', label: 'Do opłacenia' }, { key: 'expired', label: 'Wygasłe' },
  { key: 'used', label: 'Wykorzystane' }, { key: 'cancelled', label: 'Anulowane' }, { key: 'all', label: 'Wszystkie' },
];
export const PREVIEW_NO_PASS = 'W podglądzie kupowanie karnetów jest wyłączone — klient kupuje w aplikacji po zalogowaniu. Ty sprzedajesz karnety w Panelu → Karnety.';
export { PAID_WITH };

const wejsc = (n: number) => (n === 1 ? 'wejście' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'wejścia' : 'wejść');
export const entriesText = (n: number) => `${n} ${wejsc(n)}`;
// „zostało 1 wejście”, „zostały 3 wejścia”, „zostało 5 wejść”
export const leftText = (n: number) => `${plural(n, 'zostało', 'zostały', 'zostało')} ${entriesText(n)}`;
// „zostanie 1 wejście”, „zostaną 3 wejścia”
export const willRemainText = (n: number) => `${plural(n, 'zostanie', 'zostaną', 'zostanie')} ${entriesText(n)}`;
// Wartość niewykorzystanych wejść opłaconego karnetu w złotych (tak samo liczy baza, item_refund_info w 0090).
export const passWorthLeft = (p: { paidAt: string | null; price: number; left: number; entries: number }) =>
  (p.paidAt && p.entries ? Math.round((p.price * p.left / p.entries) * 100) / 100 : 0);
// „Oszczędzasz 85 zł” — gdy znamy cenę pojedynczej wizyty.
export const saving = (o: { entries: number; price: number; single: number | null }) =>
  o.single != null && o.single * o.entries > o.price ? Math.round(o.single * o.entries - o.price) : 0;

// ---------- nazwa karnetu w ofercie ----------
type Titled = { title: string; entries: number };
/** Nazwa nadana samoczynnie: „Karnet 5 × Masaż relaksacyjny 60 min”. `what` = na co jest karnet; '' = jeszcze nie wybrano. */
export const autoPassTitle = (entries: number, what: string) => (what ? `Karnet ${entries} × ${what}`.slice(0, 60) : '');
const ownTitle = (d: Titled, what: string) => d.title.trim() !== '' && d.title !== autoPassTitle(d.entries, what);
/** Zmiana usługi, czasu albo liczby wejść zmienia też nazwę, dopóki nikt nie wpisał własnej. */
export const withPassTitle = <T extends Titled>(was: T, next: T, what: (d: T) => string): T =>
  (ownTitle(was, what(was)) ? next : { ...next, title: autoPassTitle(next.entries, what(next)) });
/** Pytanie przed zapisem, gdy własna nazwa mówi o czym innym niż karnet: została po poprzedniej usłudze (`saved` = karnet sprzed zmian),
 *  mówi o masażu przy karnecie na saunę (albo odwrotnie), o innym czasie albo innej liczbie wejść. null = nie ma o co pytać. */
export function passTitleQuestion(d: Titled & { serviceId: string | null }, what: string, o: { kind: PassKind; minutes: number | null }, saved: { title: string; serviceId: string } | null): string | null {
  if (!d.serviceId || !ownTitle(d, what)) return null;
  const t = d.title.trim(), massage = /masa[żz]/i.test(t), sauna = /saun/i.test(t);
  const minutes = /(\d+)\s*min/i.exec(t)?.[1], entries = /(\d+)\s*(?:×|x|mas|wiecz|wej|seans)/i.exec(t)?.[1];
  const wrong = (saved != null && saved.title === t && saved.serviceId !== d.serviceId) || (o.kind === 'massage' ? sauna && !massage : massage && !sauna)
    || (minutes != null && Number(minutes) !== o.minutes) || (entries != null && Number(entries) !== d.entries);
  return wrong ? `Nazwa: „${t}”, a karnet jest na: ${what || 'inną usługę'}, ${entriesText(d.entries)}. Zapisać?` : null;
}

// Czy karnet pasuje do rezerwacji (usługa, czas masażu, ważny w dniu wizyty, dość wejść,
// karnet u masażysty — tylko u tej osoby).
export type PassNeed = { serviceId: string; variantId?: string | null; entries: number; day: string; therapistId?: string | null };
export function passFits(p: Pass, need: PassNeed) {
  return p.state === 'active' && p.serviceId === need.serviceId && (!p.variantId || p.variantId === (need.variantId ?? null))
    && p.left >= need.entries && (!p.validUntil || p.validUntil >= need.day)
    && (!p.therapistId || p.therapistId === (need.therapistId ?? null));
}
// „u: Ania” — dopisek przy karnecie masażysty.
export const atTherapist = (p: { therapist: string | null }) => (p.therapist ? `u: ${p.therapist}` : null);

// ---------- stan ----------
type State = { offers: PassOffer[]; shopLoaded: boolean; orderable: boolean; transfer: boolean; payOnline: string[]; payHours: number | null; mine: Pass[]; mineLoaded: boolean;
  adminOffers: PassOffer[]; settings: PassSettings | null; list: Pass[]; overview: PassOverview | null };
let state: State = { offers: [], shopLoaded: false, orderable: true, transfer: false, payOnline: [], payHours: null, mine: [], mineLoaded: false, adminOffers: [], settings: null, list: [], overview: null };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const usePasses = () => useSyncExternalStore(subscribe, () => state, () => state);
export const getPassState = () => state;
let asked = 0, shown = 0; // spóźniona odpowiedź nie cofa nowszej listy ani nie pokazuje karnetów osoby, która się wylogowała
export function clearMyPasses() { shown = ++asked; set({ mine: [], mineLoaded: false }); }
let person = 0; // spóźniona odpowiedź poprzedniej osoby nie wraca na listy Panelu
/** Listy Panelu (nazwiska, telefony) znikają przy zmianie osoby i uprawnień recepcji (session.ts). */
export function clearAdminPasses() { person++; set({ adminOffers: [], settings: null, list: [], overview: null }); }
const isDemo = () => getMode() === 'demo';

const num = (v: unknown) => (v == null ? null : Number(v));
const str = (v: unknown) => (v == null || v === '' ? null : String(v));
const kindOf = (v: unknown): PassKind => (v === 'sauna' || v === 'event' ? v : 'massage');
export const parsePassOffer = (r: Raw): PassOffer => ({
  id: String(r.id), title: String(r.title ?? ''), description: String(r.description ?? ''), serviceId: String(r.serviceId ?? ''),
  variantId: str(r.variantId), kind: kindOf(r.kind), service: str(r.service), minutes: num(r.minutes), entries: Number(r.entries ?? 0),
  price: Number(r.price ?? 0), single: num(r.single), validMonths: Number(r.validMonths ?? 3), visible: r.visible !== false,
  therapistId: str(r.therapistId), therapist: str(r.therapist), therapistColor: str(r.therapistColor),
  ...(r.timeOff === true ? { timeOff: true } : {}),
});
export const parsePass = (r: Raw): Pass => {
  const t = r.transfer as Raw | undefined;
  return {
    id: String(r.id), number: Number(r.number ?? 0), title: String(r.title ?? ''), description: str(r.description), serviceId: String(r.serviceId ?? ''),
    variantId: str(r.variantId), kind: kindOf(r.kind), service: str(r.service), minutes: num(r.minutes), entries: Number(r.entries ?? 0),
    left: Number(r.left ?? 0), price: Number(r.price ?? 0), state: (r.state as PassState) ?? 'pending', validUntil: str(r.validUntil),
    validMonths: Number(r.validMonths ?? 3), payChoice: (str(r.payChoice) as Pass['payChoice']) ?? null, paidWith: (str(r.paidWith) as PaidWith | null) ?? null,
    paidAt: str(r.paidAt), createdAt: String(r.createdAt ?? ''), cancelReason: str(r.cancelReason), source: r.source === 'app' ? 'app' : 'admin',
    holderName: str(r.holderName), holderPhone: str(r.holderPhone), holderEmail: str(r.holderEmail), account: !!r.account, note: str(r.note),
    uses: ((r.uses as Raw[]) ?? []).map((u) => ({ id: Number(u.id), entries: Number(u.entries ?? 1), at: String(u.at ?? ''), undone: !!u.undone,
      bookingId: str(u.bookingId), note: str(u.note), visit: str(u.visit), requestId: str(u.requestId), bookingCancelled: u.bookingCancelled === true })),
    transfer: t ? { name: String(t.name ?? ''), account: String(t.account ?? ''), title: String(t.title ?? ''), amount: Number(t.amount ?? 0) } : null,
    payment: parsePayment(r.payment as Raw | undefined),
    therapistId: str(r.therapistId), therapist: str(r.therapist),
    refundAmount: num(r.refundAmount), futureVisits: Number(r.futureVisits ?? 0), paidOnline: r.paidOnline === true,
    earlyUntil: str(r.earlyUntil), earlyAt: str(r.earlyAt),
  };
};

const parseSettings = (r: Raw | null | undefined): PassSettings => ({ onlineOrders: r?.onlineOrders !== false, transferName: str(r?.transferName), transferAccount: str(r?.transferAccount) });

// ---------- klient ----------
export async function loadPassShop() {
  if (isDemo()) { set({ offers: demoOffers().filter((o) => o.visible), shopLoaded: true, orderable: demoSettings.onlineOrders, transfer: !!demoSettings.transferAccount, ...demoShopPay() }); return; }
  const r = await call<Raw>('app_pass_shop');
  const s = (r?.settings as Raw) ?? {};
  set({ offers: ((r?.offers as Raw[]) ?? []).map(parsePassOffer), shopLoaded: true, orderable: s.onlineOrders !== false, transfer: !!s.transfer,
    payOnline: parseProviders(s.payOnline), payHours: num(s.payHours) });
}

export async function loadMyPasses(loggedIn: boolean) {
  if (isDemo()) { set({ mine: demoPasses().map(withState), mineLoaded: true }); return; }
  const n = ++asked;
  const mine = getMode() === 'live' && loggedIn ? ((await call<Raw[]>('app_my_passes')) ?? []).map(parsePass) : [];
  if (n < shown) return;
  shown = n;
  set({ mine, mineLoaded: true });
}

/** Klient potwierdził wizytę przed końcem 14 dni: gdy rezerwacja się nie uda, drugi raz już nie pytamy. */
export const passConfirmed = (id: string) => set({ mine: state.mine.map((p) => (p.id === id ? { ...p, earlyUntil: null } : p)) });

// requestId (też niżej, przy sprzedaży i odbiciu wejścia): numer zapisu z telefonu, src/request-id.ts
export async function orderPass(offerId: string, payChoice: PayChoice, requestId?: string): Promise<Pass> {
  const mode = getMode();
  if (mode === 'preview') throw new ApiError(PREVIEW_NO_PASS);
  if (mode === 'demo') {
    const o = demoOffers().find((x) => x.id === offerId && x.visible);
    if (!o) throw new ApiError('Tego karnetu nie ma już w ofercie.');
    if (payChoice !== 'onsite' && o.therapistId) throw new ApiError('Karnet u masażysty opłacisz na miejscu.');
    if (payChoice === 'online' && !demoShopPay().payOnline.length) throw new ApiError(NO_ONLINE);
    if (demoPasses().filter((p) => p.status === 'pending').length >= 3) throw new ApiError('Masz już 3 karnety czekające na płatność. Opłać je albo anuluj, zanim zamówisz kolejny.');
    const p = demoBase({ ...fromOffer(o), status: 'pending', payChoice, source: 'app' });
    demoPasses().unshift(p);
    await loadMyPasses(true);
    return withState(p);
  }
  // zamówienie już jest: gdy odświeżenie listy się nie uda, dopisujemy je sami (inaczej klient zamówiłby drugi raz)
  const p = parsePass(await call<Raw>('order_pass', { p: { offerId, payChoice, ...(requestId ? { requestId } : {}) } }));
  await loadMyPasses(true).catch(() => set({ mine: [p, ...state.mine] }));
  return p;
}

export async function cancelMyPassOrder(id: string) {
  if (getMode() === 'preview') throw new ApiError(PREVIEW_NO_PASS);
  if (isDemo()) {
    const p = demoPasses().find((x) => x.id === id && x.status === 'pending');
    if (!p) throw new ApiError('Tego zamówienia nie można już anulować.');
    Object.assign(p, { status: 'cancelled', cancelReason: 'Anulowane przez klienta' });
  } else {
    await call('cancel_my_pass_order', { p_id: id });
    set({ mine: state.mine.map((p) => (p.id === id ? { ...p, state: 'cancelled' } : p)) });
  }
  await refreshed(loadMyPasses(true));
}

// W trybie przykładowym rezerwacja „zużywa” wejścia lokalnie (w bazie robi to book_* z p_pass).
export function demoSpendPass(id: string, entries: number) {
  if (!isDemo()) return;
  const p = demoPasses().find((x) => x.id === id);
  if (!p) return;
  p.uses.push({ id: demoUse++, entries, at: new Date().toISOString(), undone: false, bookingId: 'demo', note: null, visit: null });
  if (left(p) <= 0) p.status = 'used';
  set({ mine: demoPasses().map(withState) });
}

// ---------- właściciel ----------
// Oferta z formularza w tym samym kształcie, w jakim oddaje ją baza (ekran nie czeka na świeżą listę).
function offerFrom(d: PassOfferDraft, id: string): PassOffer {
  const old = state.adminOffers.find((o) => o.id === id), same = old?.serviceId === d.serviceId ? old : undefined, { services, therapists } = getCatalog();
  const s = services.find((x) => x.id === d.serviceId), t = d.providerId === undefined ? null : therapists.find((x) => x.id === d.providerId);
  return parsePassOffer({
    ...old, ...d, id, title: d.title.trim(), description: d.description.trim(), price: moneyFromText(d.price),
    timeOff: old?.timeOff && old.variantId === d.variantId,
    kind: s ? 'massage' : same?.kind ?? 'sauna', service: s?.name ?? same?.service, minutes: s?.variants.find((v) => v.id === d.variantId)?.minutes ?? null,
    single: same?.variantId === d.variantId ? same.single : null,
    ...(d.providerId === undefined ? {} : { therapistId: d.providerId, therapist: t?.name, therapistColor: t?.color }),
  });
}
const refreshOffers = () => refreshed(passAdmin.offers(), loadPassShop());
export const passAdmin = {
  // Baza trzyma te ustawienia od początku pod dawną nazwą (0015), a sklep z karnetami czyta je stamtąd (app_pass_shop).
  async settings() {
    if (isDemo()) { set({ settings: { ...demoSettings } }); return; }
    const who = person;
    const r = await call<Raw>('admin_voucher_offers');
    if (who === person) set({ settings: parseSettings(r?.settings as Raw) });
  },
  /** Tylko podane pola; reszta w bazie zostaje, nawet gdy ktoś zmienił ją w międzyczasie. */
  async saveSettings(p: Partial<PassSettings>) {
    if (isDemo()) Object.assign(demoSettings, p, p.transferAccount === undefined ? {} : { transferAccount: demoAccount(p.transferAccount) });
    else {
      await call('admin_save_voucher_settings', { p });
      if (state.settings) set({ settings: { ...state.settings, ...p } });
    }
    await refreshed(passAdmin.settings(), loadPassShop());
  },
  async offers() {
    if (isDemo()) { set({ adminOffers: [...demoOffers()] }); return; }
    const who = person;
    const r = await call<Raw[]>('admin_pass_offers');
    if (who === person) set({ adminOffers: (r ?? []).map(parsePassOffer) });
  },
  async saveOffer(d: PassOfferDraft): Promise<string> {
    let id: string;
    if (isDemo()) id = demoSaveOffer(d);
    else {
      id = await call<string>('admin_save_pass_offer', { p: { ...d, price: moneyForDb(d.price) } });
      const o = offerFrom(d, id);
      set({ adminOffers: state.adminOffers.some((x) => x.id === id) ? state.adminOffers.map((x) => (x.id === id ? o : x)) : [...state.adminOffers, o] });
    }
    await refreshOffers();
    return id;
  },
  async setOfferVisible(id: string, visible: boolean) {
    if (isDemo()) { const o = demoOffers().find((x) => x.id === id); if (o) o.visible = visible; }
    else {
      await call('admin_set_pass_offer_visible', { p_id: id, p_visible: visible });
      set({ adminOffers: state.adminOffers.map((o) => (o.id === id ? { ...o, visible } : o)) });
    }
    await refreshOffers();
  },
  async moveOffer(id: string, dir: -1 | 1) {
    if (isDemo()) {
      const l = demoOffers(), i = l.findIndex((x) => x.id === id), j = i + dir;
      if (i >= 0 && j >= 0 && j < l.length) [l[i], l[j]] = [l[j], l[i]];
    } else {
      await call('admin_move_pass_offer', { p_id: id, p_dir: dir });
      set({ adminOffers: movedBy(state.adminOffers, id, dir) });
    }
    await refreshOffers();
  },
  async deleteOffer(id: string): Promise<'deleted' | 'archived'> {
    let r: 'deleted' | 'archived';
    if (isDemo()) {
      const l = demoOffers(), i = l.findIndex((x) => x.id === id);
      r = demoPasses().some((p) => p.offerId === id) ? 'archived' : 'deleted';
      if (i >= 0) l.splice(i, 1);
    } else {
      r = await call<'deleted' | 'archived'>('admin_delete_pass_offer', { p_id: id });
      set({ adminOffers: state.adminOffers.filter((o) => o.id !== id) });
    }
    await refreshOffers();
    return r;
  },
  async findClients(q: string): Promise<ClientHit[]> {
    if (isDemo()) {
      const t = q.trim().toLowerCase();
      return t.length < 2 ? [] : [{ id: 'demo-client', name: 'Ala Nowak (przykład)', email: 'ala@example.com', phone: '600 700 800' }].filter((c) => c.name.toLowerCase().includes(t) || c.email.includes(t));
    }
    const r = await call<Raw[]>('admin_find_clients', { p_query: q });
    return (r ?? []).map((c) => ({ id: String(c.id), name: String(c.name ?? ''), email: str(c.email), phone: str(c.phone) }));
  },
  async sell(s: PassSale, requestId?: string): Promise<Pass> {
    const p = { offerId: s.offerId, clientId: s.clientId, holderName: s.holderName, holderPhone: s.holderPhone, note: s.note, paid: s.paid, paidWith: s.paid ? s.paidWith : null };
    if (isDemo()) return withState(demoSell(p));
    return parsePass(await call<Raw>('admin_sell_pass', { p: { ...p, ...(requestId ? { requestId } : {}) } }));
  },
  async list(filter: PassFilter, search: string) {
    if (isDemo()) {
      const q = search.trim().toLowerCase();
      set({ list: demoPasses().map(withState).filter((p) => (filter === 'all' || p.state === filter)
        && (!q || String(p.number) === q || (p.holderName ?? '').toLowerCase().includes(q) || (p.holderPhone ?? '').replace(/\D/g, '').includes(q.replace(/\D/g, '') || '#'))) });
      return;
    }
    const who = person;
    const r = await call<Raw[]>('admin_passes', { p_filter: filter, p_search: search.trim() || null });
    if (who === person) set({ list: (r ?? []).map(parsePass) });
  },
  async get(id: string): Promise<Pass> {
    if (isDemo()) { const p = demoPasses().find((x) => x.id === id); if (!p) throw new ApiError('Nie ma takiego karnetu.'); return withState(p); }
    return parsePass(await call<Raw>('admin_pass', { p_id: id }));
  },
  async overview() {
    if (isDemo()) {
      const all = demoPasses().map(withState), month = isoDate(new Date()).slice(0, 7);
      set({ overview: { pending: all.filter((p) => p.state === 'pending' && p.payChoice !== 'online').length, active: all.filter((p) => p.state === 'active').length,
        entriesLeft: all.filter((p) => p.state === 'active').reduce((s, p) => s + p.left, 0), expiringSoon: 0,
        soldMonth: all.filter((p) => p.paidAt?.slice(0, 7) === month && p.state !== 'cancelled').length,
        soldMonthValue: all.filter((p) => p.paidAt?.slice(0, 7) === month && p.state !== 'cancelled').reduce((s, p) => s + p.price, 0),
        usedMonth: all.flatMap((p) => p.uses).filter((u) => !u.undone && u.at.slice(0, 7) === month).reduce((s, u) => s + u.entries, 0) } });
      return;
    }
    const who = person;
    const r = await call<Raw>('admin_pass_overview');
    if (who !== person) return;
    set({ overview: { pending: Number(r?.pending ?? 0), active: Number(r?.active ?? 0), entriesLeft: Number(r?.entriesLeft ?? 0),
      expiringSoon: Number(r?.expiringSoon ?? 0), soldMonth: Number(r?.soldMonth ?? 0), soldMonthValue: Number(r?.soldMonthValue ?? 0), usedMonth: Number(r?.usedMonth ?? 0) } });
  },
  async markPaid(id: string, paidWith: PaidWith): Promise<Pass> {
    if (isDemo()) {
      const p = demoPasses().find((x) => x.id === id);
      if (!p || p.status !== 'pending') throw new ApiError('Ten karnet nie czeka na płatność.');
      Object.assign(p, { status: 'active', paidWith, paidAt: new Date().toISOString(), validUntil: addMonths(isoDate(new Date()), p.validMonths) });
      return withState(p);
    }
    return parsePass(await call<Raw>('admin_mark_pass_paid', { p_id: id, p_with: paidWith }));
  },
  async use(id: string, entries: number, note: string, requestId?: string): Promise<Pass> {
    if (isDemo()) {
      const p = demoPasses().find((x) => x.id === id);
      if (!p) throw new ApiError('Nie ma takiego karnetu.');
      if (p.status !== 'active') throw new ApiError(p.status === 'used' ? 'Na karnecie nie ma już wejść.' : 'Karnet nie jest aktywny.');
      if (left(p) < entries) throw new ApiError(`Na karnecie ${leftText(left(p))}.`);
      p.uses.push({ id: demoUse++, entries, at: new Date().toISOString(), undone: false, bookingId: null, note: note.trim() || null, visit: null });
      if (left(p) === 0) p.status = 'used';
      return withState(p);
    }
    return parsePass(await call<Raw>('admin_use_pass', { p_id: id, p_entries: entries, p_note: note.trim() || null, ...(requestId ? { p_request: requestId } : {}) }));
  },
  async undo(useId: number): Promise<Pass> {
    if (isDemo()) {
      const p = demoPasses().find((x) => x.uses.some((u) => u.id === useId && !u.undone));
      if (!p) throw new ApiError('Nie ma czego cofać.');
      p.uses.find((u) => u.id === useId)!.undone = true;
      p.status = 'active';
      return withState(p);
    }
    return parsePass(await call<Raw>('admin_undo_pass_use', { p_id: useId }));
  },
  async extend(id: string, validUntil: string): Promise<Pass> {
    if (isDemo()) {
      const p = demoPasses().find((x) => x.id === id);
      if (!p || p.status !== 'active') throw new ApiError('Ważność można zmienić tylko opłaconemu karnetowi z wejściami.');
      p.validUntil = validUntil;
      return withState(p);
    }
    return parsePass(await call<Raw>('admin_extend_pass', { p_id: id, p_valid_until: validUntil }));
  },
  async cancel(id: string, reason: string): Promise<Pass> {
    if (isDemo()) {
      const p = demoPasses().find((x) => x.id === id);
      if (!p || (p.status !== 'pending' && p.status !== 'active')) throw new ApiError('Tego karnetu nie da się anulować.');
      Object.assign(p, { status: 'cancelled', cancelReason: reason.trim() || null });
      return withState(p);
    }
    return parsePass(await call<Raw>('admin_cancel_pass', { p_id: id, p_reason: reason.trim() || null }));
  },
  async update(id: string, patch: { holderName?: string; holderPhone?: string; note?: string }): Promise<Pass> {
    if (isDemo()) {
      const p = demoPasses().find((x) => x.id === id);
      if (!p) throw new ApiError('Nie ma takiego karnetu.');
      for (const [k, v] of Object.entries(patch)) (p as unknown as Record<string, unknown>)[k] = (v ?? '').trim() || null;
      return withState(p);
    }
    return parsePass(await call<Raw>('admin_update_pass', { p_id: id, p: patch }));
  },
};

// ---------- masażysta (0027): swoje karnety ----------
export type TherapistPasses = { offers: PassOffer[]; pending: Pass[]; active: Pass[] };
export const DEMO_THERAPIST = 't-ania';
export async function loadTherapistPasses(): Promise<TherapistPasses> {
  if (isDemo()) {
    const mineDemo = (p: { therapistId: string | null }) => p.therapistId === DEMO_THERAPIST;
    const all = demoPasses().filter(mineDemo).map(withState);
    return { offers: demoOffers().filter(mineDemo), pending: all.filter((p) => p.state === 'pending'), active: all.filter((p) => p.state === 'active') };
  }
  const r = await call<Raw>('therapist_passes');
  return { offers: ((r?.offers as Raw[]) ?? []).map(parsePassOffer), pending: ((r?.pending as Raw[]) ?? []).map(parsePass),
    active: ((r?.active as Raw[]) ?? []).map(parsePass) };
}
export async function saveTherapistPassOffer(d: PassOfferDraft): Promise<string> {
  const id = isDemo() ? demoSaveOffer({ ...d, providerId: DEMO_THERAPIST }) : await call<string>('therapist_save_pass_offer', { p: { ...d, price: moneyForDb(d.price) } });
  await refreshed(loadPassShop());
  return id;
}
export async function therapistPassOfferAction(id: string, action: 'show' | 'hide' | 'delete'): Promise<string> {
  let r: string;
  if (isDemo()) {
    const l = demoOffers(), i = l.findIndex((x) => x.id === id && x.therapistId === DEMO_THERAPIST);
    if (i < 0) throw new ApiError('Nie ma takiego karnetu w Twojej ofercie.');
    if (action === 'delete') { r = demoPasses().some((p) => p.offerId === id) ? 'archived' : 'deleted'; l.splice(i, 1); }
    else { l[i].visible = action === 'show'; r = action; }
  } else {
    r = await call<string>('therapist_pass_offer_action', { p_id: id, p_action: action });
  }
  await refreshed(loadPassShop());
  return r;
}
export async function therapistMarkPassPaid(id: string, paidWith: PaidWith): Promise<Pass> {
  if (isDemo()) {
    const p = demoPasses().find((x) => x.id === id && x.therapistId === DEMO_THERAPIST);
    if (!p || p.status !== 'pending') throw new ApiError('Ten karnet nie czeka na płatność.');
    Object.assign(p, { status: 'active', paidWith, paidAt: new Date().toISOString(), validUntil: addMonths(isoDate(new Date()), p.validMonths) });
    return withState(p);
  }
  return parsePass(await call<Raw>('therapist_mark_pass_paid', { p_id: id, p_with: paidWith }));
}

// ---------- tryb przykładowy ----------
const demoSettings: PassSettings = { onlineOrders: true, transferName: 'Sauna Zapiecek', transferAccount: 'PL61 1090 1014 0000 0712 1981 2874' };
/** Numer konta tak, jak zapisuje go baza: „PL61 1090 …”; pusty = null. */
function demoAccount(text: string | null): string | null {
  const acc = (text ?? '').toUpperCase().replace(/[\s-]/g, '');
  if (!acc) return null;
  const full = /^\d{26}$/.test(acc) ? `PL${acc}` : acc;
  if (!/^PL\d{26}$/.test(full)) throw new ApiError('Numer konta: 26 cyfr (polski rachunek bankowy).');
  return `PL${full.slice(2, 4)} ${full.slice(4).replace(/(\d{4})(?=\d)/g, '$1 ')}`;
}
type DemoPass = Omit<Pass, 'state' | 'left'> & { status: 'pending' | 'active' | 'used' | 'cancelled'; offerId: string | null };
let demoSeq = 501;
let demoUse = 1;
const left = (p: DemoPass) => p.entries - p.uses.filter((u) => !u.undone).reduce((s, u) => s + u.entries, 0);
function withState(p: DemoPass): Pass {
  const { status, offerId: _o, ...rest } = p;
  const state: PassState = status === 'active' && p.validUntil && p.validUntil < isoDate(new Date()) ? 'expired' : status;
  return { ...rest, state, left: left(p), payment: status === 'pending' ? demoWaiting(p.id) : null,
    refundAmount: passWorthLeft({ ...p, left: left(p) }), futureVisits: 0, paidOnline: false };
}
let demoOfferList: PassOffer[] | null = null;
function demoOffers(): PassOffer[] {
  if (!demoOfferList) {
    demoOfferList = [
      { id: 'po-sauna-5', title: 'Karnet 5 wieczorów w saunie', description: 'Pięć wieczorów w cenie czterech. Płacisz nim przy rezerwacji — także za osobę towarzyszącą.',
        serviceId: 'demo-sauna', variantId: null, kind: 'sauna', service: 'Wieczór w saunie', minutes: null, entries: 5, price: 316, single: 79, validMonths: 3, visible: true,
        therapistId: null, therapist: null, therapistColor: null },
      ...seedPassOffers.map((o) => ({ id: o.key, title: o.title, description: o.description, serviceId: o.serviceKey, variantId: o.variantKey, kind: 'massage' as const,
        service: 'Masaż relaksacyjny', minutes: 60, entries: o.entries, price: o.price, single: 170, validMonths: o.validMonths, visible: true,
        therapistId: null, therapist: null, therapistColor: null })),
    ];
  }
  return demoOfferList;
}
const fromOffer = (o: PassOffer): Partial<DemoPass> => ({ title: o.title, description: o.description, serviceId: o.serviceId, variantId: o.variantId,
  kind: o.kind, service: o.service, minutes: o.minutes, entries: o.entries, price: o.price, validMonths: o.validMonths, offerId: o.id,
  therapistId: o.therapistId, therapist: o.therapist });
function demoBase(o: Partial<DemoPass>): DemoPass {
  return {
    id: `p-${(demoSeq).toString(36)}-${Math.random().toString(36).slice(2, 6)}`, number: demoSeq++, title: 'Karnet', description: null, serviceId: 'demo-sauna',
    variantId: null, kind: 'sauna', service: null, minutes: null, entries: 5, price: 0, status: 'pending', validUntil: null, validMonths: 3,
    payChoice: null, paidWith: null, paidAt: null, createdAt: new Date().toISOString(), cancelReason: null, source: 'admin',
    holderName: 'Ty (przykład)', holderPhone: null, holderEmail: null, account: true, note: null, uses: [], transfer: null, payment: null, offerId: null,
    therapistId: null, therapist: null, ...o,
  };
}
let demoList: DemoPass[] | null = null;
function demoPasses(): DemoPass[] {
  if (!demoList) {
    const o = demoOffers()[0];
    demoList = [demoBase({ ...fromOffer(o), status: 'active', paidWith: 'cash', paidAt: new Date().toISOString(), validUntil: addMonths(isoDate(new Date()), 3),
      uses: [{ id: demoUse++, entries: 2, at: new Date().toISOString(), undone: false, bookingId: null, note: 'Wieczór dla 2 osób', visit: null }] })];
  }
  for (const p of demoList) {
    p.transfer = p.status === 'pending' && p.payChoice === 'transfer' && demoSettings.transferAccount
      ? { name: demoSettings.transferName ?? '', account: demoSettings.transferAccount, title: `Karnet nr ${p.number}`, amount: p.price } : null;
  }
  return demoList;
}
registerDemoItem('pass', (id) => {
  const p = demoPasses().find((x) => x.id === id);
  return p ? { label: `Karnet nr ${p.number}`, amount: p.price, status: p.status, therapist: !!p.therapistId, markPaid: (w) => {
    Object.assign(p, { status: 'active', paidWith: w, paidAt: new Date().toISOString(), validUntil: addMonths(isoDate(new Date()), p.validMonths) });
  }, payOnsite: () => { p.payChoice = 'onsite'; } } : null;
});
function demoSell(p: { offerId: string | null; clientId: string | null; holderName: string; holderPhone: string; note: string; paid: boolean; paidWith: PaidWith | null }): DemoPass {
  const o = demoOffers().find((x) => x.id === p.offerId);
  if (!o) throw new ApiError('Wybierz karnet z oferty.');
  if (!p.clientId && !p.holderName.trim()) throw new ApiError('Wybierz klienta z aplikacji albo wpisz imię i nazwisko — karnet jest imienny.');
  if (p.paid && !p.paidWith) throw new ApiError('Zaznacz, jak klient zapłacił.');
  const x = demoBase({ ...fromOffer(o), holderName: p.holderName.trim() || 'Ala Nowak (przykład)', holderPhone: p.holderPhone.trim() || null, note: p.note.trim() || null,
    account: !!p.clientId, status: p.paid ? 'active' : 'pending', paidWith: p.paid ? p.paidWith : null, paidAt: p.paid ? new Date().toISOString() : null,
    validUntil: p.paid ? addMonths(isoDate(new Date()), o.validMonths) : null });
  demoPasses().unshift(x);
  return x;
}
function demoSaveOffer(d: PassOfferDraft): string {
  const title = d.title.trim();
  if (!title) throw new ApiError('Wpisz nazwę karnetu.');
  if (!d.serviceId) throw new ApiError('Wybierz, na co jest karnet (sauna, masaż albo wydarzenie).');
  if (d.entries < 2 || d.entries > 50) throw new ApiError('Liczba wejść: od 2 do 50.');
  const price = moneyFromText(d.price) ?? NaN;
  if (!Number.isFinite(price) || price <= 0) throw new ApiError('Podaj cenę karnetu.');
  const l = demoOffers();
  const o = d.id ? l.find((x) => x.id === d.id) : null;
  const t = d.providerId ? getCatalog().therapists.find((x) => x.id === d.providerId) ?? null : null;
  if (d.providerId && d.serviceId === 'demo-sauna') throw new ApiError('Karnet u masażysty może być tylko na masaż.');
  const patch = { title, description: d.description.trim(), serviceId: d.serviceId, variantId: d.variantId, entries: d.entries, price, validMonths: d.validMonths,
    visible: d.visible, therapistId: t?.id ?? null, therapist: t?.name ?? null, therapistColor: t?.color ?? null };
  if (o) { Object.assign(o, patch); return o.id; }
  const id = `po-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const svc = getCatalog().services.find((x) => x.id === d.serviceId);
  l.push({ id, kind: d.serviceId === 'demo-sauna' ? 'sauna' : 'massage', service: svc?.name ?? null,
    minutes: svc?.variants.find((v) => v.id === d.variantId)?.minutes ?? null, single: null, ...patch });
  return id;
}
