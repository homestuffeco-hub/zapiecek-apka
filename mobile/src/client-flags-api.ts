// Owner's client base (0078): database calls, demo mode and sharing the CSV file. Pure helpers and types: client-flags.ts.
// live / preview call admin_clients, admin_client_flags, admin_save_client_flags, admin_save_client_settings,
// admin_mark_no_show and admin_export_clients; demo keeps six made-up clients in memory with the same rules.
import { Platform } from 'react-native';
import { ApiError, call, getMode } from './backend';
import { forgetFile } from './shared-files';
import {
  addLabel, clientFlagsProblem, clientSettingsProblem, DEFAULT_BLOCKED_MESSAGE, filterClientsLocal, isVip,
  type BookingStatus, type ClientBooking, type ClientFlags, type ClientFlagsPatch, type ClientRow, type ClientSettings,
  type ClientsPage, type ClientsQuery, type ExportRow, type NoShowResult,
} from './client-flags';

// ===== Reading database answers (missing keys never crash the screen) =====
type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {});
const rows = (v: unknown): Raw[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
const num = (v: unknown): number => numOrNull(v) ?? 0;
const numOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

const toSettings = (raw: unknown): ClientSettings => {
  const s = obj(raw);
  return { noShowLimit: numOrNull(s.noShowLimit), blockedMessage: str(s.blockedMessage) ?? DEFAULT_BLOCKED_MESSAGE };
};
const toRow = (r: Raw): ClientRow => ({
  id: String(r.id ?? ''), name: str(r.name) ?? 'Klient', phone: str(r.phone), email: str(r.email), createdAt: str(r.createdAt),
  visits: num(r.visits), lastVisit: str(r.lastVisit), nextVisit: str(r.nextVisit), noShows: num(r.noShows),
  labels: strings(r.labels), blocked: r.blocked === true, notePreview: str(r.notePreview) ?? '',
});
const toBooking = (r: Raw): ClientBooking => ({
  id: String(r.id ?? ''), kind: str(r.kind) ?? 'inne', title: str(r.title) ?? 'Wizyta', start: str(r.start),
  status: (str(r.status) ?? 'confirmed') as BookingStatus, settled: r.settled === true, price: numOrNull(r.price),
  lateCancel: r.lateCancel === true,
});
const toFlags = (raw: unknown, clientId: string): ClientFlags => {
  const f = obj(raw);
  return {
    clientId: str(f.clientId) ?? clientId, note: str(f.note) ?? '', labels: strings(f.labels), blocked: f.blocked === true,
    blockReason: str(f.blockReason) ?? '', blockedAt: str(f.blockedAt), blockedAuto: f.blockedAuto === true, noShows: num(f.noShows),
    noShowResetAt: str(f.noShowResetAt), lateCancels: num(f.lateCancels), bookings: rows(f.bookings).map(toBooking), settings: toSettings(f.settings),
  };
};
const toExport = (r: Raw): ExportRow => ({
  name: str(r.name) ?? 'Klient', phone: str(r.phone), email: str(r.email), createdAt: str(r.createdAt), visits: num(r.visits),
  lastVisit: str(r.lastVisit), noShows: num(r.noShows), labels: strings(r.labels), blocked: r.blocked === true,
  marketing: r.marketing === true, note: str(r.note) ?? '',
});

// ===== API =====
function queryArgs(p: ClientsQuery): Raw {
  const q = p.q?.trim();
  return { ...(q ? { q } : {}), ...(p.filter && p.filter !== 'all' ? { filter: p.filter } : {}) };
}

export async function loadClients(p: ClientsQuery = {}): Promise<ClientsPage> {
  if (getMode() === 'demo') return demoPage(p);
  const r = obj(await call('admin_clients', { p: queryArgs(p) }));
  const clients = rows(r.clients).map(toRow);
  return {
    clients, total: numOrNull(r.total) ?? clients.length, settings: toSettings(r.settings),
    labels: rows(r.labels).map((l) => ({ label: str(l.label) ?? '', count: num(l.count) })).filter((l) => l.label),
  };
}

export async function loadClientFlags(id: string): Promise<ClientFlags> {
  if (getMode() === 'demo') return demoFlags(demoClient(id));
  return toFlags(await call('admin_client_flags', { p_client: id }), id);
}

/** Only the given keys change. Unblocking also restarts the no-show counter. */
export async function saveClientFlags(p: ClientFlagsPatch): Promise<ClientFlags> {
  const problem = clientFlagsProblem(p);
  if (problem) throw new ApiError(problem);
  if (getMode() === 'demo') return demoSaveFlags(p);
  const args: Raw = { clientId: p.clientId };
  if (p.note !== undefined) args.note = p.note.trim();
  if (p.labels !== undefined) args.labels = p.labels;
  if (p.blocked !== undefined) args.blocked = p.blocked;
  if (p.blockReason !== undefined) args.blockReason = p.blockReason.trim();
  return toFlags(await call('admin_save_client_flags', { p: args }), p.clientId);
}

/** Only the given keys change; noShowLimit null switches automatic blocking off, an empty message restores the default. */
export async function saveClientSettings(p: Partial<ClientSettings>): Promise<ClientSettings> {
  const problem = clientSettingsProblem(p);
  if (problem) throw new ApiError(problem);
  const args: Partial<ClientSettings> = {};
  if (p.noShowLimit !== undefined) args.noShowLimit = p.noShowLimit;
  if (p.blockedMessage !== undefined) args.blockedMessage = p.blockedMessage.trim();
  if (getMode() === 'demo') {
    demoSettings = { ...demoSettings, ...args };
    if (!demoSettings.blockedMessage) demoSettings.blockedMessage = DEFAULT_BLOCKED_MESSAGE;
    return { ...demoSettings };
  }
  return toSettings(await call('admin_save_client_settings', { p: args }));
}

/** Marks (or takes back) a no-show. Passes, vouchers and dukaty are not returned; reaching the limit blocks the client. */
export async function markNoShow(bookingId: string, on = true): Promise<NoShowResult> {
  if (getMode() === 'demo') return demoMarkNoShow(bookingId, on);
  const r = obj(await call('admin_mark_no_show', { p_booking: bookingId, p_on: on }));
  return { status: (str(r.status) ?? (on ? 'no_show' : 'confirmed')) as BookingStatus, blocked: r.blocked === true, noShows: num(r.noShows) };
}

/** Everybody matching the query, without the 500-row cap of the list. */
export async function exportClients(p: ClientsQuery = {}): Promise<ExportRow[]> {
  if (getMode() === 'demo') {
    return demoMatching(p).map((c) => {
      const { name, phone, email, createdAt, visits, lastVisit, noShows, labels, blocked } = demoRow(c);
      return { name, phone, email, createdAt, visits, lastVisit, noShows, labels, blocked, marketing: c.marketing, note: c.note };
    });
  }
  return rows(obj(await call('admin_export_clients', { p: queryArgs(p) })).rows).map(toExport);
}

/** Web: downloads the file. Phone: writes it to the cache folder and opens the system share sheet. */
export async function shareCsv(text: string, fileName: string): Promise<void> {
  if (Platform.OS === 'web') {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000); // the browser may still be reading the file
    return;
  }
  // Native modules are required here, not imported, so unit tests can load this file in plain Node.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Sharing = require('expo-sharing') as typeof import('expo-sharing');
  if (!(await Sharing.isAvailableAsync())) throw new ApiError('Na tym urządzeniu nie da się udostępnić pliku.');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { File, Paths } = require('expo-file-system') as typeof import('expo-file-system');
  const f = new File(Paths.cache, fileName);
  if (!f.exists) f.create();
  try {
    await f.write(text);
    await Sharing.shareAsync(f.uri, { mimeType: 'text/csv', UTI: 'public.comma-separated-values-text', dialogTitle: 'Lista klientów' });
  } finally { forgetFile(f); } // dane klientów nie zostają w telefonie
}

// ===== Demo: clients in memory until the app closes; every number is counted from the bookings, like in the database =====
type DemoClient = {
  id: string; name: string; phone: string | null; email: string | null; createdAt: string; marketing: boolean;
  note: string; labels: string[]; blocked: boolean; blockReason: string; blockedAt: string | null; blockedAuto: boolean;
  noShowResetAt: string | null; bookings: ClientBooking[];
};
const DAY = 86_400_000;
const inDays = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const booking = (id: string, days: number, title: string, price: number, status: BookingStatus = 'confirmed', settled = false, kind = 'masaz'): ClientBooking =>
  ({ id, kind, title, start: inDays(days), status, settled, price, lateCancel: false });
const person = (p: Partial<DemoClient> & Pick<DemoClient, 'id' | 'name' | 'createdAt' | 'bookings'>): DemoClient => ({
  phone: null, email: null, marketing: true, note: '', labels: [], blocked: false, blockReason: '', blockedAt: null, blockedAuto: false,
  noShowResetAt: null, ...p,
});

let demoSettings: ClientSettings = { noShowLimit: 3, blockedMessage: DEFAULT_BLOCKED_MESSAGE };
let demoClients: DemoClient[] = [
  person({ id: 'k-ala', name: 'Ala Kowalska', phone: '+48 600 100 200', email: 'ala@example.com', createdAt: inDays(-300), labels: ['VIP', 'Masaż pleców'],
    note: 'Woli popołudnia i mocniejszy masaż pleców.', bookings: [booking('kb-ala-1', 9, 'Masaż relaksacyjny', 170), booking('kb-ala-2', -2, 'Masaż relaksacyjny', 170),
      booking('kb-ala-3', -30, 'Masaż relaksacyjny', 170, 'no_show'), booking('kb-ala-4', -60, 'Masaż głęboki', 200, 'completed', true)] }),
  person({ id: 'k-darek', name: 'Dariusz Łoś', phone: '+48 600 300 400', email: 'darek@example.com', createdAt: inDays(-200),
    note: 'Dwa razy nie odebrał telefonu przed wizytą.', bookings: [booking('kb-darek-1', -1, 'Masaż sportowy', 180), booking('kb-darek-2', -20, 'Masaż sportowy', 180, 'no_show'),
      booking('kb-darek-3', -50, 'Noc saunowa', 90, 'no_show', false, 'wydarzenie'), booking('kb-darek-4', -90, 'Masaż sportowy', 180, 'completed', true)] }),
  person({ id: 'k-ewa', name: 'Ewa Zielińska', phone: '+48 600 500 600', createdAt: inDays(-400), marketing: false, labels: ['Trudny kontakt'],
    blocked: true, blockReason: 'Trzy razy odwołała w ostatniej chwili.', blockedAt: inDays(-10),
    bookings: [{ ...booking('kb-ewa-1', -12, 'Masaż relaksacyjny', 170, 'cancelled'), lateCancel: true }, booking('kb-ewa-2', -120, 'Masaż relaksacyjny', 170, 'completed', true)] }),
  person({ id: 'k-jan', name: 'Jan Wiśniewski', email: 'jan@example.com', createdAt: inDays(-6), bookings: [booking('kb-jan-1', 4, 'Masaż gorącymi kamieniami', 220)] }),
  person({ id: 'k-ola', name: 'Ola Nowak', phone: '+48 600 700 800', email: 'ola@example.com', createdAt: inDays(-150), labels: ['Sauna'],
    bookings: [booking('kb-ola-1', -15, 'Noc saunowa', 90, 'completed', true, 'wydarzenie')] }),
  person({ id: 'k-piotr', name: 'Piotr Żuk', phone: '+48 600 900 100', createdAt: inDays(-365), bookings: [booking('kb-piotr-1', -140, 'Masaż klasyczny', 150, 'completed', true)] }),
];

const time = (iso: string | null) => (iso ? +new Date(iso) : NaN);
const isPast = (b: ClientBooking) => time(b.start) <= Date.now();
function demoNoShows(c: DemoClient): number {
  const from = c.noShowResetAt ? time(c.noShowResetAt) : -Infinity;
  return c.bookings.filter((b) => b.status === 'no_show' && time(b.start) > from).length;
}
function demoRow(c: DemoClient): ClientRow {
  const byDate = [...c.bookings].sort((a, b) => time(a.start) - time(b.start));
  const visits = byDate.filter((b) => b.settled || ((b.status === 'confirmed' || b.status === 'completed') && isPast(b)));
  const next = byDate.find((b) => (b.status === 'confirmed' || b.status === 'pending') && !isPast(b));
  return {
    id: c.id, name: c.name, phone: c.phone, email: c.email, createdAt: c.createdAt, visits: visits.length,
    lastVisit: visits[visits.length - 1]?.start ?? null, nextVisit: next?.start ?? null, noShows: demoNoShows(c),
    labels: [...c.labels], blocked: c.blocked, notePreview: c.note.slice(0, 80),
  };
}
function demoMatching(p: ClientsQuery): DemoClient[] {
  const f = p.filter ?? 'all';
  const fits = (c: DemoClient): boolean => {
    const r = demoRow(c);
    if (f === 'all') return true;
    if (f === 'vip') return isVip(r.labels);
    if (f === 'blocked') return r.blocked;
    if (f === 'noshow') return r.noShows > 0;
    if (f === 'new') return time(r.createdAt) >= Date.now() - 30 * DAY;
    if (f === 'inactive') return !r.lastVisit || time(r.lastVisit) < Date.now() - 90 * DAY;
    if (f.startsWith('label:')) return r.labels.some((l) => l.toLowerCase() === f.slice(6).trim().toLowerCase());
    throw new ApiError('Nieznany filtr.');
  };
  return filterClientsLocal(demoClients, p.q ?? '').filter(fits).sort((a, b) => a.name.localeCompare(b.name, 'pl'));
}
function demoPage(p: ClientsQuery): ClientsPage {
  const clients = demoMatching(p).map(demoRow);
  const counts = new Map<string, number>();
  for (const l of demoClients.flatMap((c) => c.labels)) counts.set(l, (counts.get(l) ?? 0) + 1);
  const labels = [...counts].map(([label, count]) => ({ label, count })).sort((a, b) => a.label.localeCompare(b.label, 'pl'));
  return { clients, total: clients.length, labels, settings: { ...demoSettings } };
}
function demoClient(id: string): DemoClient {
  // 'demo-client' is the example client of passes and the loyalty program
  const c = demoClients.find((x) => x.id === (id === 'demo-client' ? 'k-ala' : id));
  if (!c) throw new ApiError('Nie ma takiego klienta.');
  return c;
}
function demoFlags(c: DemoClient): ClientFlags {
  return {
    clientId: c.id, note: c.note, labels: [...c.labels], blocked: c.blocked, blockReason: c.blockReason, blockedAt: c.blockedAt,
    blockedAuto: c.blockedAuto, noShows: demoNoShows(c), noShowResetAt: c.noShowResetAt, settings: { ...demoSettings },
    lateCancels: c.bookings.filter((b) => b.lateCancel).length,
    bookings: [...c.bookings].sort((a, b) => time(b.start) - time(a.start)).slice(0, 30).map((b) => ({ ...b })),
  };
}
function demoUpdate(c: DemoClient, patch: Partial<DemoClient>): DemoClient {
  const next = { ...c, ...patch };
  demoClients = demoClients.map((x) => (x.id === c.id ? next : x));
  return next;
}
function demoSaveFlags(p: ClientFlagsPatch): ClientFlags {
  const patch: Partial<DemoClient> = {};
  if (p.note !== undefined) patch.note = p.note.trim();
  if (p.labels !== undefined) patch.labels = p.labels.reduce<string[]>((out, l) => addLabel(out, l).list, []); // repeats dropped
  if (p.blockReason !== undefined) patch.blockReason = p.blockReason.trim();
  const now = new Date().toISOString();
  if (p.blocked === true) Object.assign(patch, { blocked: true, blockedAuto: false, blockedAt: now });
  if (p.blocked === false) Object.assign(patch, { blocked: false, blockedAuto: false, blockedAt: null, noShowResetAt: now });
  return demoFlags(demoUpdate(demoClient(p.clientId), patch));
}
function demoMarkNoShow(bookingId: string, on: boolean): NoShowResult {
  const c = demoClients.find((x) => x.bookings.some((b) => b.id === bookingId));
  const b = c?.bookings.find((x) => x.id === bookingId);
  if (!c || !b) throw new ApiError('W trybie przykładowym nieobecność zaznaczysz tylko w karcie klienta.');
  if (on) {
    if (b.status !== 'pending' && b.status !== 'confirmed') throw new ApiError('Tę rezerwację można oznaczyć tylko, gdy jest aktywna.');
    if (!isPast(b)) throw new ApiError('Nieobecność można zaznaczyć dopiero po godzinie wizyty.');
    if (b.settled) throw new ApiError('Ta wizyta jest już rozliczona.');
  } else if (b.status !== 'no_show') throw new ApiError('Ta rezerwacja nie jest oznaczona jako nieobecność.');
  const status: BookingStatus = on ? 'no_show' : 'confirmed';
  let next = demoUpdate(c, { bookings: c.bookings.map((x) => (x.id === bookingId ? { ...x, status } : x)) });
  const noShows = demoNoShows(next);
  // Taking a no-show back never unblocks: the owner decides on the client's card. A block set by the owner stays the owner's.
  if (on && !next.blocked && demoSettings.noShowLimit !== null && noShows >= demoSettings.noShowLimit) {
    next = demoUpdate(next, { blocked: true, blockedAuto: true, blockedAt: new Date().toISOString(), blockReason: '' });
  }
  return { status, blocked: next.blocked, noShows };
}
