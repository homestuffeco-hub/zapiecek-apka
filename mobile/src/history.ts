// Who changed what (0094): bookings, settlements, vouchers, passes and rentals. Only the owner reads it (admin_change_log).
// The log keeps no names, phones or notes of clients, only what was done. Test: tests/desk.test.mjs.
import { ApiError, call, getMode } from './backend';
import { METHOD_LABEL, plDate, zl, type PayMethod } from './settlement';
import { entriesText } from './passes';
import { formatDateTime, formatTime } from './slots';

export type HistoryKind = 'booking' | 'voucher' | 'pass' | 'rental';
export type HistoryRole = 'owner' | 'desk' | 'therapist' | 'client' | 'system';
export type HistoryEntry = {
  id: number; at: string; role: HistoryRole; kind: HistoryKind; itemId: string; action: string; detail: Record<string, unknown>;
  who: string | null; title: string | null; start: string | null;
};
export const HISTORY_PAGE = 50;

const ROLE: Record<HistoryRole, string> = { owner: 'właściciel', desk: 'recepcja', therapist: 'masażysta', client: 'klient', system: 'automat' };
const KIND: Record<HistoryKind, string> = { booking: 'Rezerwacja', voucher: 'Bon', pass: 'Karnet', rental: 'Wynajem' };
const FIELD: Record<string, string> = { name: 'imię', note: 'notatka', clientNote: 'uwagi klienta', phone: 'telefon', text: 'treść bonu', buyer: 'dane klienta', people: 'liczba osób', packages: 'co jest wynajęte' };

type Raw = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
const oneOf = <T extends string>(v: unknown, map: Record<T, string>, other: T): T => (typeof v === 'string' && v in map ? (v as T) : other);

export const parseHistory = (raw: unknown): HistoryEntry[] => (Array.isArray(raw) ? (raw as Raw[]) : []).map((r) => ({
  id: Number(r.id), at: String(r.at ?? ''), role: oneOf(r.role, ROLE, 'system'), kind: oneOf(r.kind, KIND, 'booking'), itemId: String(r.itemId ?? ''),
  action: String(r.action ?? ''), detail: r.detail && typeof r.detail === 'object' ? (r.detail as Raw) : {}, who: str(r.who), title: str(r.title), start: str(r.start),
}));

/** „Kasia Lis (recepcja)”; without a name (a client, a deleted account, the database itself) only the role. */
export const whoText = (e: Pick<HistoryEntry, 'who' | 'role'>): string => (e.who ? `${e.who} (${ROLE[e.role]})` : ROLE[e.role]);

const when = (v: unknown) => { const d = new Date(String(v)); return Number.isNaN(+d) ? null : formatDateTime(d); };
/** Wynajem ma też koniec (fromEnd, toEnd): inaczej dłuższy termin wyglądałby jak brak zmiany. */
const span = (from: unknown, to: unknown) => {
  const a = when(from), b = to ? when(to) : null;
  if (!a || !b) return a;
  const end = new Date(String(to));
  return end.toDateString() === new Date(String(from)).toDateString() ? `${a}–${formatTime(end)}` : `${a} – ${b}`;
};
const money = (v: unknown) => (v == null || !Number.isFinite(Number(v)) ? null : zl(Number(v)));
const change = (from: unknown, to: unknown) => (from && to ? `${from} → ${to}` : to ? String(to) : null);
const join = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(' · ');
const priceChange = (d: Raw) => ('priceFrom' in d || 'priceTo' in d ? `cena: ${money(d.priceFrom) ?? 'brak'} → ${money(d.priceTo) ?? 'brak'}` : null);
const paid = (d: Raw) => join(money(d.amount), str(d.with) ? METHOD_LABEL[d.with as PayMethod]?.toLowerCase() ?? String(d.with) : null);
const withDetail = (what: string, detail: string | null) => (detail ? `${what}: ${detail}` : what);

/** What was done, in one line. An action unknown to this version of the app still shows something. */
export function changeText(e: Pick<HistoryEntry, 'action' | 'detail' | 'kind'>): string {
  const d = e.detail, item = e.kind === 'voucher' || e.kind === 'pass';
  switch (e.action) {
    case 'created':
      return item ? withDetail(d.unpaid ? (e.kind === 'pass' ? 'Nowy karnet, do opłacenia' : 'Nowy bon, do opłacenia') : 'Sprzedaż', paid(d) || null) : e.kind === 'rental' ? 'Nowe zapytanie albo wynajem' : 'Nowa rezerwacja';
    case 'cancelled': return item ? 'Anulowanie' : 'Odwołanie';
    case 'no_show': return 'Zaznaczona nieobecność';
    case 'restored': return 'Przywrócona rezerwacja';
    case 'settled': return withDetail('Rozliczenie', paid(d) || null);
    case 'unsettled': return withDetail('Cofnięte rozliczenie', paid(d) || null);
    case 'paid': return withDetail('Opłacenie', paid(d) || null);
    case 'edited': return withDetail('Poprawka', (Array.isArray(d.fields) ? d.fields : []).map((f) => FIELD[String(f)] ?? String(f)).join(', ') || null);
    case 'moved': return withDetail('Zmiana', join(change(span(d.from, d.fromEnd), span(d.to, d.toEnd)), change(d.therapistFrom, d.therapistTo), change(d.roomFrom, d.roomTo), priceChange(d)) || null);
    case 'service': return withDetail('Inny masaż', join(change(d.serviceFrom, d.serviceTo), priceChange(d)) || null);
    case 'price': return withDetail('Zmiana', priceChange(d));
    case 'seats': return withDetail('Liczba osób', `${d.seatsFrom ?? '?'} → ${d.seatsTo ?? '?'}`);
    case 'extended': return withDetail('Zmiana ważności', d.dayTo ? `do ${plDate(String(d.dayTo))}` : null);
    case 'used': return withDetail('Użycie', d.entries != null ? entriesText(Number(d.entries)) : money(d.amount));
    case 'undone': return withDetail('Cofnięte użycie', d.entries != null ? entriesText(Number(d.entries)) : money(d.amount));
    case 'accepted': return 'Przyjęcie, termin zablokowany';
    case 'rejected': return 'Odmowa';
    case 'offer_sent': return 'Oznaczone: oferta wysłana';
    default: return 'Zmiana stanu';
  }
}

/** The line that says which booking, voucher… it was; a deleted one has no title. */
export function itemText(e: Pick<HistoryEntry, 'kind' | 'title' | 'start'>): string {
  const start = e.start ? when(e.start) : null;
  return join(e.title ?? KIND[e.kind], start ? `termin ${start}` : null);
}

/** `item` = one booking, voucher, pass or rental; `actor` = one person; neither = the latest changes made by the staff. */
export async function loadHistory(p: { item?: { kind: HistoryKind; id: string }; actor?: string | null; before?: number | null }): Promise<HistoryEntry[]> {
  if (getMode() === 'demo') return demoHistory(p);
  const r = await call('admin_change_log', { p: { limit: HISTORY_PAGE, ...(p.item ?? {}), ...(p.actor ? { actor: p.actor } : {}), ...(p.before ? { before: p.before } : {}) } });
  if (!Array.isArray(r)) throw new ApiError('Nie udało się wczytać historii.');
  return parseHistory(r);
}

function demoHistory(p: { item?: { kind: HistoryKind; id: string }; before?: number | null }): HistoryEntry[] {
  if (p.before) return [];
  const ago = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
  const all = parseHistory([
    { id: 3, at: ago(1), role: 'desk', who: 'Kasia Lis', kind: 'booking', itemId: 'd1', action: 'settled', detail: { amount: 170, with: 'card' }, title: 'Przykładowy klient · Masaż' },
    { id: 2, at: ago(3), role: 'desk', who: 'Kasia Lis', kind: 'voucher', itemId: 'd2', action: 'created', detail: { amount: 250, with: 'cash' }, title: 'Bon nr 14 · Bon 250 zł' },
    { id: 1, at: ago(26), role: 'owner', who: 'Paweł', kind: 'booking', itemId: 'd1', action: 'moved', detail: { from: ago(-20), to: ago(-22) }, title: 'Przykładowy klient · Masaż' },
  ]);
  return p.item ? all.filter((e) => e.kind === p.item!.kind).slice(0, 1) : all;
}
