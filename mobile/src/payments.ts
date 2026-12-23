// Płatności online za bony i karnety (migracja 0087, funkcja serwerowa `payments`).
// Telefon nigdy sam nie uznaje niczego za opłacone: otwiera stronę operatora, a po powrocie pyta serwer.
// Ten plik nie importuje vouchers.ts ani passes.ts (to one importują jego); tryb przykładowy sięga do nich przez registerDemoItem.
import * as WebBrowser from 'expo-web-browser';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { ApiError, call, callFunction, getMode, type Mode } from './backend';
import { DOCS_VERSION } from './config';
import { plural } from './plural';
import type { Raw } from './sauna';

export type PayKind = 'voucher' | 'pass';
export type PayMethod = 'blik' | 'gpay' | 'card' | 'any';
export type PayChoice = 'onsite' | 'transfer' | 'online'; // zapisane przy zamówieniu
export type PayWay = PayMethod | 'onsite' | 'transfer';   // to, co wybiera klient
export type Payment = {
  id: string; kind: PayKind; itemId: string | null; provider: string; method: PayMethod; amount: number | null;
  status: 'new' | 'started' | 'paid' | 'cancelled' | 'failed';
  problem: boolean;  // pieniądze przyszły, ale zamówienia nie dało się opłacić — wyjaśnia właściciel
  waiting: boolean;  // operator już pracuje nad płatnością (np. BLIK czeka na potwierdzenie w banku)
  createdAt: string;
};

export const PROVIDERS: Record<string, string> = { payu: 'PayU', p24: 'Przelewy24' };
export const providerName = (id: string) => PROVIDERS[id] ?? 'operatora płatności';
export const METHODS: { key: PayMethod; label: string; hint: string }[] = [
  { key: 'blik', label: 'BLIK', hint: 'kod z aplikacji banku' },
  { key: 'gpay', label: 'Google Pay', hint: 'karta z Portfela Google' },
  { key: 'card', label: 'Karta', hint: 'płatnicza lub kredytowa' },
  { key: 'any', label: 'Inny sposób', hint: 'np. szybki przelew z banku' },
];
export const methodLabel = (m: string) => METHODS.find((x) => x.key === m)?.label ?? 'Inny sposób';
export const isOnline = (w: PayWay): w is PayMethod => w !== 'onsite' && w !== 'transfer';

const num = (v: unknown) => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));
const str = (v: unknown) => (v == null || v === '' ? null : String(v));
const kindOf = (v: unknown): PayKind => (v === 'pass' ? 'pass' : 'voucher');
const methodOf = (v: unknown): PayMethod => METHODS.find((x) => x.key === v)?.key ?? 'any';
const STATUSES = ['new', 'started', 'paid', 'cancelled', 'failed'] as const;
// Nieznane słowo z nowszej bazy = dalej pytamy; nigdy „opłacone”.
const statusOf = (v: unknown): Payment['status'] => STATUSES.find((x) => x === v) ?? 'started';

export function parsePayment(r: Raw | null | undefined): Payment | null {
  if (!r || !str(r.id)) return null;
  return {
    id: String(r.id), kind: kindOf(r.kind), itemId: str(r.itemId), provider: String(r.provider ?? ''), method: methodOf(r.method), amount: num(r.amount),
    status: statusOf(r.status), problem: r.problem === true, waiting: r.waiting === true, createdAt: String(r.createdAt ?? ''),
  };
}
/** Operatorzy, których klient może użyć: stara baza nie podaje nic, nieznanych nie pokazujemy. */
export const parseProviders = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x in PROVIDERS) : []);

/** Sposób płatności: wybór klienta, a gdy go nie ma albo już nie działa — BLIK, bez płatności online „na miejscu”. */
export function payWay(chosen: PayWay | null, can: { online: string[]; transfer: boolean; onsiteOnly?: boolean }): PayWay {
  if (can.onsiteOnly) return 'onsite';
  const works = chosen && (chosen === 'onsite' || (chosen === 'transfer' ? can.transfer : can.online.length > 0));
  return works ? chosen : can.online.length ? 'blik' : 'onsite';
}

export type PayPhase = 'checking' | 'unfinished' | 'bank' | 'paid' | 'problem' | 'refused';
/** Co pokazać na ekranie płatności; `checks` = ile razy pytaliśmy serwer od powrotu klienta. */
export function payPhase(p: Payment, checks: number): PayPhase {
  if (p.status === 'paid') return p.problem ? 'problem' : 'paid';
  if (p.status === 'cancelled' || p.status === 'failed') return 'refused';
  if (p.waiting) return 'bank';
  return checks < 3 ? 'checking' : 'unfinished';
}
/** Za ile zapytać znowu po n-tym pytaniu: pół minuty często, potem kilka minut rzadziej, potem już tylko na przycisk. */
export const nextCheck = (n: number): number | null => (n < 12 ? 2500 : n < 36 ? 10_000 : null);

export function payUntil(createdAt: string, hours: number | null | undefined): Date | null {
  const t = Date.parse(createdAt);
  return hours && Number.isFinite(t) ? new Date(t + hours * 3_600_000) : null;
}
export const hoursText = (n: number) => `${n} ${plural(n, 'godzinę', 'godziny', 'godzin')}`;

// ---------- strona operatora ----------
// Adres trzymamy tylko w pamięci, nigdy w parametrach ekranu: link saunazapiecek:// może otworzyć każda strona,
// więc obcy link mógłby podstawić klientowi fałszywą stronę płatności.
// once = strona raz opuszczona już się nie otworzy (Przelewy24): potem tylko nowa próba, bez przycisku „Otwórz stronę płatności”.
const pages = new Map<string, { url: string; opened: boolean; once: boolean }>();
export function keepPage(id: string, url: unknown, provider = 'payu') {
  if (typeof url === 'string' && /^https:\/\/\S+$/.test(url)) pages.set(id, { url, opened: false, once: provider === 'p24' });
}
export const hasPage = (id: string) => pages.has(id);
export function dropPage(id: string) { pages.delete(id); }
/** true tylko za pierwszym razem: strona otwiera się sama raz, potem na przycisk (ekran może powstać drugi raz po powrocie z linku). */
export function firstOpen(id: string): boolean {
  const p = pages.get(id);
  if (!p || p.opened) return false;
  p.opened = true;
  return true;
}

const RETURN_LINK = 'saunazapiecek://platnosc';
/** Otwiera stronę operatora i kończy się, gdy klient wróci do aplikacji. Wynik zawsze sprawdza serwer, nie adres powrotu. */
export async function openPage(id: string): Promise<void> {
  const p = pages.get(id);
  if (!p) return;
  p.opened = true;
  try {
    if (Platform.OS === 'web') await WebBrowser.openBrowserAsync(p.url);
    else await WebBrowser.openAuthSessionAsync(p.url, RETURN_LINK);
  } catch (e) {
    console.warn('Strona płatności:', (e as Error)?.message);
    throw new ApiError('Nie udało się otworzyć strony płatności. Dotknij „Otwórz stronę płatności” albo wybierz inny sposób.');
  }
  if (p.once) pages.delete(id);
}

// ---------- klient ----------
const NO_PREVIEW = 'W podglądzie płacenie jest wyłączone. Klient płaci w aplikacji po zalogowaniu.';
const NO_TERMS = 'Zaznacz zgodę na regulamin i spróbuj jeszcze raz.';
const NO_ANSWER = 'Serwer odpowiedział w nieoczekiwany sposób. Spróbuj ponownie za chwilę.';

// Zamówienia, przy których klient zaznaczył zgodę na regulamin (do zamknięcia aplikacji): przy ponownej próbie nie pytamy drugi raz.
const accepted = new Set<string>();
export const acceptTerms = (itemId: string) => { accepted.add(itemId); };
export const termsAccepted = (itemId: string) => accepted.has(itemId);

/** Rozpoczyna płatność. Wynik „paid” od razu = poprzednia próba właśnie się udała. */
export async function beginPayment(kind: PayKind, itemId: string, provider: string, method: PayMethod): Promise<Payment> {
  if (getMode() === 'preview') throw new ApiError(NO_PREVIEW);
  if (!accepted.has(itemId)) throw new ApiError(NO_TERMS);
  if (getMode() === 'demo') return demoStart(kind, itemId, provider, method);
  const r = await callFunction<Raw>('payments/start', { kind, id: itemId, provider, method, terms: DOCS_VERSION });
  const p = parsePayment(r?.payment as Raw);
  if (!p) throw new ApiError(NO_ANSWER);
  keepPage(p.id, r?.url, p.provider);
  return p;
}

/** „Zapłacę jednak na miejscu”: zamówienie nie anuluje się samo, a właściciel dostaje o nim znać. */
export async function payOnsite(kind: PayKind, itemId: string): Promise<void> {
  if (getMode() === 'preview') throw new ApiError(NO_PREVIEW);
  if (getMode() === 'demo') {
    const i = demoItems[kind]?.(itemId);
    if (!i || i.status !== 'pending') throw new ApiError('To zamówienie nie czeka już na zapłatę.');
    if (demoWaiting(itemId)) throw new ApiError('Płatność jest w toku. Poczekaj na wynik, zanim zmienisz sposób zapłaty.');
    i.payOnsite();
    return;
  }
  await call('order_pay_onsite', { p: { kind, id: itemId } });
}

/** Stan płatności prosto od operatora (serwer pyta go za nas). */
export async function checkPayment(id: string): Promise<Payment> {
  if (getMode() === 'preview') throw new ApiError(NO_PREVIEW);
  const p = getMode() === 'demo' ? demoCheck(id) : parsePayment((await callFunction<Raw>('payments/check', { id }))?.payment as Raw);
  if (!p) throw new ApiError(NO_ANSWER);
  if (p.status !== 'started' && p.status !== 'new') dropPage(p.id);
  return p;
}

// ---------- właściciel: Panel → Płatności online ----------
export type PayMode = 'off' | 'test' | 'on';
/** Operatorzy, których właściciel może włączyć; każdy ma swój przełącznik i swoje konto. */
export const OPERATORS = ['payu', 'p24'] as const;
export type OperatorId = (typeof OPERATORS)[number];
export type PaySettings = Record<OperatorId, PayMode> & { expireHours: number };
export type RefundStatus = 'requested' | 'pending' | 'done' | 'failed';
export type AdminPayment = {
  id: string; kind: PayKind; itemId: string | null; label: string; provider: string; client: string | null; clientPhone: string | null; amount: number;
  method: PayMethod; status: Payment['status']; opStatus: string | null; sandbox: boolean; externalId: string | null; error: string | null;
  problem: string | null; resolvedAt: string | null; resolvedNote: string | null;
  refundStatus: RefundStatus | null; refundAmount: number | null; refundError: string | null; refundAt: string | null; refundStuck: boolean;
  createdAt: string; paidAt: string | null; itemStatus: string | null; // itemStatus = stan bonu albo karnetu
  balance: number | null; entries: number | null; left: number | null; // niewykorzystane: złote (bon na kwotę, karnet) i wejścia
  receipt: 'sent' | 'waiting' | 'failed' | null; receiptError: string | null; // e-mail z potwierdzeniem zakupu
};
export type MailState = 'ok' | 'none' | 'rejected' | 'down';
/** ready = klucze działają; rejected = operator ich nie przyjmuje; down = nie odpowiada, więc nie wiemy. */
export type OperatorState = { ready: boolean; sandbox: boolean; rejected: boolean; down: boolean };
export type ServerState = Record<OperatorId, OperatorState> & { mail: MailState };
type Admin = { settings: PaySettings; review: AdminPayment[]; recent: AdminPayment[] };

const refundOf = (v: unknown) => (['requested', 'pending', 'done', 'failed'] as const).find((x) => x === v) ?? null;
export const parseAdminPayment = (r: Raw): AdminPayment => ({
  id: String(r.id), kind: kindOf(r.kind), itemId: str(r.itemId), label: String(r.label ?? ''), provider: String(r.provider ?? ''),
  client: str(r.client), clientPhone: str(r.clientPhone), amount: num(r.amount) ?? 0, method: methodOf(r.method), status: statusOf(r.status),
  opStatus: str(r.opStatus), sandbox: r.sandbox === true, externalId: str(r.externalId), error: str(r.error), problem: str(r.problem),
  resolvedAt: str(r.resolvedAt), resolvedNote: str(r.resolvedNote), refundStatus: refundOf(r.refundStatus), refundAmount: num(r.refundAmount),
  refundError: str(r.refundError), refundAt: str(r.refundAt), refundStuck: r.refundStuck === true, createdAt: String(r.createdAt ?? ''), paidAt: str(r.paidAt),
  itemStatus: str(r.itemStatus), balance: num(r.balance), entries: num(r.entries), left: num(r.left),
  receipt: (['sent', 'waiting', 'failed'] as const).find((x) => x === r.receipt) ?? null, receiptError: str(r.receiptError),
});
const operatorOf = (v: unknown): OperatorState => {
  const p = v as Raw | null | undefined;
  return { ready: p?.ready === true, sandbox: p?.sandbox === true, rejected: p?.rejected === true, down: p?.down === true };
};
export const parseServer = (r: Raw | null | undefined): ServerState => ({
  payu: operatorOf(r?.payu), p24: operatorOf(r?.p24), mail: (['ok', 'rejected', 'down'] as const).find((x) => x === r?.mail) ?? 'none',
});
const modeOf = (v: unknown): PayMode => (v === 'on' || v === 'test' ? v : 'off');
export const parseSettings = (r: Raw | null | undefined): PaySettings => ({ payu: modeOf(r?.payu), p24: modeOf(r?.p24), expireHours: num(r?.expireHours) ?? 48 });

const zl = (n: number) => `${n.toLocaleString('pl-PL', Number.isInteger(n) ? undefined : { minimumFractionDigits: 2 })} zł`;
const thing = (x: { kind: PayKind }) => (x.kind === 'pass' ? 'karnet' : 'bon');
/** Dlaczego wpłata czeka na decyzję właściciela. */
export function problemText(x: AdminPayment): string {
  if ((x.problem === 'activation' || x.problem === 'amount') && (x.itemStatus === 'active' || x.itemStatus === 'used')) {
    return `Ten ${thing(x)} jest już opłacony i ważny. Jeśli opłaciła go ta wpłata, wybierz „Załatwione inaczej”. Oddaj pieniądze tylko wtedy, gdy klient zapłacił drugi raz.`;
  }
  switch (x.problem) {
    case 'double': return 'Klient zapłacił, ale to zamówienie było już opłacone. Zwykle oddaje się tę wpłatę.';
    case 'cancelled': return `Wpłata przyszła po anulowaniu zamówienia. Oddaj pieniądze albo sprzedaj klientowi ${thing(x)} jeszcze raz.`;
    case 'missing': return 'Nie ma już zamówienia, za które przyszła wpłata. Oddaj pieniądze albo skontaktuj się z klientem.';
    case 'amount': return `Przyszła inna kwota niż w zamówieniu. Sprawdź ją w panelu ${providerName(x.provider)}.`;
    case 'activation': return `Pieniądze są, ale ${thing(x)} się nie uruchomił. Oznacz go jako opłacony albo oddaj pieniądze.`;
    case 'item_cancelled': return `Ten ${thing(x)} anulowano po zapłaceniu online. Zdecyduj, czy oddać pieniądze.`;
    default: return 'Ta wpłata wymaga sprawdzenia. Skontaktuj się z klientem.';
  }
}
/** Stan wpłaty jednym zdaniem (listy w Panelu). */
export function paymentState(x: AdminPayment): { text: string; tone: 'ok' | 'bad' | 'wait' } {
  const back = zl(x.refundAmount ?? x.amount);
  if (x.refundStatus === 'done') return { text: `Zwrócono ${back}`, tone: 'wait' };
  if (x.refundStatus === 'requested' || x.refundStatus === 'pending') return { text: `Zwrot ${back} w trakcie`, tone: 'wait' };
  if (x.problem && !x.resolvedAt) return { text: 'Do wyjaśnienia', tone: 'bad' };
  if (x.status === 'paid') return { text: x.resolvedAt ? 'Zapłacone · wyjaśnione' : 'Zapłacone', tone: 'ok' };
  if (x.status === 'started') return { text: 'Klient jeszcze nie dokończył płatności', tone: 'wait' };
  return { text: 'Nieudana', tone: 'bad' };
}
/** Czy klient dostał e-mail z potwierdzeniem zakupu; null = nie ma czego wysyłać. `again` = można wysłać jeszcze raz. */
export function receiptState(x: AdminPayment): { text: string; bad: boolean; again: boolean } | null {
  if (x.receipt === 'sent') return { text: 'Potwierdzenie zakupu wysłane e-mailem', bad: false, again: true };
  if (x.receipt === 'waiting') {
    return { text: x.receiptError ? `Potwierdzenie zakupu jeszcze nie wyszło: ${x.receiptError} Spróbujemy ponownie.` : 'Potwierdzenie zakupu wyślemy e-mailem za kilka minut', bad: false, again: false };
  }
  if (x.receipt === 'failed') return { text: `Potwierdzenie zakupu nie wyszło: ${x.receiptError ?? 'nie wiemy dlaczego.'} Wyślij je klientowi ze swojej poczty.`, bad: true, again: true };
  return null;
}
/** Jak klient chciał zapłacić za zamówienie (listy bonów i karnetów w Panelu). */
export const choiceText = (c: PayChoice | null | undefined) => (c === 'transfer' ? 'przelew' : c === 'online' ? 'płatność online' : 'płatność na miejscu');
/** Dlaczego nie można jeszcze włączyć danego trybu; null = można. Klient nie może dostać przycisku, który nie zadziała. */
export function modeBlock(id: OperatorId, mode: PayMode, op: OperatorState | null, app: Mode = 'live'): string | null {
  const name = providerName(id);
  if (mode === 'off' || app === 'demo') return null;
  if (app === 'preview') return `Płatności online włączysz w aplikacji na telefonie. Podgląd nie może sprawdzić konta ${name}.`;
  if (!op || op.down) return `Nie wiemy, czy ${name} działa. Sprawdź połączenie i spróbuj ponownie.`;
  if (op.rejected) return `${keysRejected(id)} Najpierw trzeba to poprawić.`;
  if (!op.ready) return `Konto ${name} nie jest jeszcze podłączone.`;
  if (mode === 'on' && op.sandbox) return `Podłączone jest środowisko testowe ${name}, w którym płaci się na niby. Dla klientów potrzebne są klucze prawdziwego konta.`;
  return null;
}
/** Przelewy24 odpowiada tak samo na zły klucz i na serwer, którego adresu nie wpisano w ich panelu. */
export const keysRejected = (id: OperatorId) => `${providerName(id)} nie przyjmuje kluczy wpisanych na serwerze.${id === 'p24' ? ' Powodem może być też puste pole „Adres IP” w panelu Przelewy24.' : ''}`;
/** Proponowana kwota zwrotu: po anulowaniu to, czego klient jeszcze nie wykorzystał; null = wykorzystał wszystko, kwotę wpisuje właściciel. */
export const refundHint = (x: AdminPayment) => (x.problem !== 'item_cancelled' || x.balance == null ? x.amount : x.balance > 0 ? Math.min(x.balance, x.amount) : null);
/** Ile klient już wykorzystał z anulowanego bonu albo karnetu; null = nic (albo nie ma to znaczenia). */
export function usedText(x: AdminPayment): string | null {
  if (x.problem !== 'item_cancelled' || x.balance == null || x.balance >= x.amount) return null;
  if (x.balance <= 0) return `Klient wykorzystał ten ${thing(x)} w całości.`;
  if (x.kind === 'voucher' || x.entries == null || x.left == null) return `Na bonie zostało ${zl(x.balance)}.`;
  return `Wykorzystano ${x.entries - x.left} z ${x.entries} wejść. Pozostałe są warte ${zl(x.balance)}.`;
}
export function parseRefund(text: string, max: number): { amount: number; error?: undefined } | { amount?: undefined; error: string } {
  const t = text.trim().replace(',', '.');
  const n = Number(t);
  if (!/^\d+(\.\d{1,2})?$/.test(t) || n <= 0 || n > max) return { error: `Wpisz kwotę od 0,01 do ${String(max).replace('.', ',')} zł.` };
  return { amount: n };
}

type State = { waiting: number | null; admin: Admin | null };
let state: State = { waiting: null, admin: null };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const usePayments = () => useSyncExternalStore(subscribe, () => state, () => state);
export const getPayments = () => state;

/** Po udanym zapisie: świeża lista. Gdy akurat nie ma sieci, pokazujemy chociaż naszą zmianę, bo błąd odświeżenia to nie błąd zapisu. */
async function refresh(change: (a: Admin) => Admin) {
  try { await paymentAdmin.load(); } catch { if (state.admin) { const a = change(state.admin); set({ admin: a, waiting: a.review.length }); } }
}

export const paymentAdmin = {
  async load() {
    const r = getMode() === 'demo' ? demoAdmin() : await (async () => {
      const x = await call<Raw>('admin_payments');
      const rows = (k: string) => ((x?.[k] as Raw[]) ?? []).map(parseAdminPayment);
      return { settings: parseSettings(x?.settings as Raw), review: rows('review'), recent: rows('recent') };
    })();
    set({ admin: r, waiting: r.review.length });
  },
  /** Ile wpłat czeka na wyjaśnienie (kafelek w Panelu). */
  async waiting(): Promise<number> {
    const n = getMode() === 'demo' ? demoAdmin().review.length : Number(await call<number>('admin_payments_waiting')) || 0;
    set({ waiting: n });
    return n;
  },
  /** Wpłaty online za jeden bon albo karnet. */
  async forItem(itemId: string): Promise<AdminPayment[]> {
    if (getMode() === 'demo') return demoPays().filter((x) => x.itemId === itemId && (x.status === 'started' || x.status === 'paid')).map((x) => ({ ...x }));
    // baza sprzed 0087 nie zna tej funkcji: wpłat online po prostu nie ma
    const r = await call<Raw>('admin_payments', { p: { itemId } }).catch((e) => { if ((e as ApiError).code === 'PGRST202') return null; throw e; });
    return ((r?.items as Raw[]) ?? []).map(parseAdminPayment);
  },
  /** Potwierdzenie zakupu jeszcze raz; serwer wyśle je w ciągu kilku minut. */
  async resendReceipt(id: string) {
    if (getMode() === 'preview') throw new ApiError('W podglądzie wysyłanie jest wyłączone. Zrób to w aplikacji.');
    if (getMode() === 'demo') Object.assign(demoFind(id), { receipt: 'waiting', receiptError: null });
    else await call('admin_resend_receipt', { p_id: id });
  },
  async saveSettings(p: Partial<PaySettings>) {
    if (getMode() === 'demo') {
      if (p.expireHours != null && (!Number.isInteger(p.expireHours) || p.expireHours < 1 || p.expireHours > 720)) throw new ApiError('Czas na zapłatę: od 1 do 720 godzin (30 dni).');
      Object.assign(demoSettings, p);
    } else await call('admin_save_payment_settings', { p });
    await refresh((a) => ({ ...a, settings: { ...a.settings, ...p } }));
  },
  async resolve(id: string, note: string) {
    if (getMode() === 'demo') Object.assign(demoFind(id), { resolvedAt: new Date().toISOString(), resolvedNote: note.trim() || null });
    else await call('admin_resolve_payment', { p_id: id, p_note: note.trim() || null });
    await refresh((a) => ({ ...a, review: a.review.filter((x) => x.id !== id) }));
  },
  /** Zwrot przez operatora. `later` = operator chwilowo nie odpowiada, serwer ponowi sam. */
  async refund(id: string, amount: number): Promise<{ status: RefundStatus; later: boolean }> {
    if (getMode() === 'preview') throw new ApiError('W podglądzie zwroty są wyłączone. Zrób zwrot w aplikacji.');
    let out: { status: RefundStatus; later: boolean };
    if (getMode() === 'demo') {
      const x = demoFind(id), now = new Date().toISOString();
      if (amount <= 0 || amount > x.amount) throw new ApiError(`Zwrot: od 0,01 zł do ${x.amount} zł.`);
      Object.assign(x, { refundStatus: 'done', refundAmount: amount, refundAt: now, resolvedAt: now, resolvedNote: 'Zwrot pieniędzy' });
      out = { status: 'done', later: false };
    } else {
      const r = await callFunction<Raw>('payments/refund', { id, amount });
      out = { status: refundOf((r?.refund as Raw)?.status) ?? 'requested', later: r?.later === true };
    }
    await refresh((a) => ({ ...a, review: a.review.map((x) => (x.id === id ? { ...x, refundStatus: out.status, refundAmount: amount } : x)) }));
    return out;
  },
  /** Czy klucze operatorów są wpisane na serwerze i działają oraz czy działa poczta. */
  async server(): Promise<ServerState> {
    const example = { ready: getMode() === 'demo', sandbox: getMode() === 'demo' };
    return parseServer(getMode() === 'live' ? await callFunction<Raw>('payments/status', {}) : { payu: example, p24: example, mail: 'ok' });
  },
};

// ---------- tryb przykładowy ----------
type DemoItem = { label: string; amount: number; status: string; therapist: boolean; markPaid: (paidWith: 'blik' | 'card' | 'other') => void; payOnsite: () => void };
const demoItems: Partial<Record<PayKind, (id: string) => DemoItem | null>> = {};
export function registerDemoItem(kind: PayKind, find: (id: string) => DemoItem | null) { demoItems[kind] = find; }

const demoSettings: PaySettings = { payu: 'on', p24: 'off', expireHours: 48 };
export const demoShopPay = () => ({ payOnline: OPERATORS.filter((id) => demoSettings[id] !== 'off') as string[], payHours: demoSettings.expireHours });
export const NO_ONLINE = 'Płatność online jest chwilowo niedostępna — zapłać na miejscu.';

let demoSeq = 1;
const demoChecks = new Map<string, number>();
const demoPay = (o: Partial<AdminPayment>): AdminPayment => ({
  ...parseAdminPayment({ id: `demo-pay-${demoSeq++}`, provider: 'payu', status: 'paid', sandbox: true, client: 'Ty (przykład)', createdAt: new Date().toISOString() }), ...o,
});
let demoList: AdminPayment[] | null = null;
function demoPays(): AdminPayment[] {
  if (!demoList) {
    const ago = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
    demoList = [
      demoPay({ label: 'Bon podarunkowy nr 1042', amount: 200, method: 'blik', client: 'Ola Kowalska', clientPhone: '600 500 600', problem: 'double', createdAt: ago(5), paidAt: ago(5) }),
      demoPay({ kind: 'pass', label: 'Karnet nr 533', amount: 316, method: 'card', client: 'Marek Nowak', clientPhone: '600 300 400', problem: 'cancelled', createdAt: ago(20), paidAt: ago(20) }),
      demoPay({ label: 'Bon podarunkowy nr 1039', amount: 170, method: 'gpay', client: 'Ewa Lis', createdAt: ago(30), paidAt: ago(30), receipt: 'sent' }),
      demoPay({ kind: 'pass', label: 'Karnet nr 528', amount: 765, method: 'blik', client: 'Ala Nowak', createdAt: ago(75), paidAt: ago(75) }),
    ];
  }
  // jak wyzwalacz w bazie: opłacony online i potem anulowany bon albo karnet trafia do wyjaśnienia
  for (const x of demoList) if (x.status === 'paid' && !x.problem && !x.refundStatus && x.itemId && demoItems[x.kind]?.(x.itemId)?.status === 'cancelled') x.problem = 'item_cancelled';
  return demoList;
}
function demoFind(id: string): AdminPayment {
  const x = demoPays().find((p) => p.id === id);
  if (!x) throw new ApiError('Nie ma takiej płatności.');
  return x;
}
function demoAdmin(): Admin {
  const shown = demoPays().filter((x) => x.status === 'started' || x.status === 'paid').map((x) => ({ ...x }));
  const open = (x: AdminPayment) => !!x.problem && !x.resolvedAt;
  return { settings: { ...demoSettings }, review: shown.filter(open), recent: shown.filter((x) => !open(x)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)) };
}
const demoPublic = (x: AdminPayment): Payment => ({
  id: x.id, kind: x.kind, itemId: x.itemId, provider: x.provider, method: x.method, amount: x.amount, status: x.status,
  problem: !!x.problem && x.problem !== 'item_cancelled', waiting: x.status === 'started' && (demoChecks.get(x.id) ?? 0) > 0, createdAt: x.createdAt,
});
function demoStart(kind: PayKind, itemId: string, provider: string, method: PayMethod): Payment {
  if (!demoShopPay().payOnline.includes(provider)) throw new ApiError(NO_ONLINE);
  const i = demoItems[kind]?.(itemId);
  if (!i) throw new ApiError('Nie ma takiego zamówienia.');
  if (i.therapist) throw new ApiError('To zamówienie opłacisz na miejscu u masażysty.');
  if (i.status === 'cancelled') throw new ApiError('To zamówienie jest anulowane. Złóż nowe.');
  if (i.status !== 'pending') throw new ApiError('To zamówienie jest już opłacone.');
  for (const old of demoPays()) if (old.itemId === itemId && old.status === 'started') old.status = 'cancelled';
  const x = demoPay({ kind, itemId, provider, method, label: i.label, amount: i.amount, status: 'started' });
  demoPays().unshift(x);
  return demoPublic(x);
}
/** Przykład nie ma strony operatora: po kilku pytaniach bank „potwierdza” sam. */
function demoCheck(id: string): Payment {
  const x = demoFind(id), n = (demoChecks.get(id) ?? 0) + 1;
  demoChecks.set(id, n);
  const i = x.itemId ? demoItems[x.kind]?.(x.itemId) : null;
  if (x.status === 'started' && n >= 3 && i) {
    if (i.status === 'pending') i.markPaid(x.method === 'blik' ? 'blik' : x.method === 'any' ? 'other' : 'card');
    else x.problem = i.status === 'cancelled' ? 'cancelled' : 'double';
    Object.assign(x, { status: 'paid', paidAt: new Date().toISOString(), receipt: x.problem ? null : 'waiting' });
  }
  return demoPublic(x);
}
/** Płatność w toku przy bonie albo karnecie (w bazie: klucz `payment`). */
export function demoWaiting(itemId: string): Payment | null {
  const x = demoPays().find((p) => p.itemId === itemId && p.status === 'started' && (demoChecks.get(p.id) ?? 0) > 0);
  return x ? demoPublic(x) : null;
}
