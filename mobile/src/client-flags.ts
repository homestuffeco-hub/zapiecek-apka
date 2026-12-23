// Owner's client base (0078, "edycja na maxa", partia 9): private note, labels (VIP…), no-shows, blocking and the CSV export.
// Pure part without react-native: types, search, labels, texts and the CSV itself. Database calls and sharing the file
// live in client-flags-api.ts. The database enforces the same limits. Tested in tests/client-flags.test.mjs.
import { norm } from './panel-layout';
import { plural } from './plural';
import { fmtPlDate } from './time-off';

export type ClientSettings = {
  noShowLimit: number | null; // null = never block automatically
  blockedMessage: string; // what a blocked client sees when booking
};
export type ClientRow = {
  id: string; name: string; phone: string | null; email: string | null; createdAt: string | null;
  visits: number; lastVisit: string | null; nextVisit: string | null; noShows: number;
  labels: string[]; blocked: boolean; notePreview: string;
};
export type LabelCount = { label: string; count: number };
export type ClientFilter = 'all' | 'vip' | 'blocked' | 'noshow' | 'new' | 'inactive' | `label:${string}`;
export type ClientsQuery = { q?: string; filter?: ClientFilter };
export type ClientsPage = { clients: ClientRow[]; total: number; labels: LabelCount[]; settings: ClientSettings };

export type BookingStatus = 'pending' | 'confirmed' | 'cancelled' | 'no_show' | 'completed';
export type ClientBooking = {
  id: string; kind: string; // 'masaz' | 'sauna' | 'wydarzenie' | 'inne' (booking_kind in the database)
  title: string; start: string | null; status: BookingStatus; settled: boolean; price: number | null;
  lateCancel: boolean; // 0088: odwołana później, niż pozwalają zasady; starsza baza nie wie = false
};
export type ClientFlags = {
  clientId: string; note: string; labels: string[]; blocked: boolean;
  blockReason: string; // private, never shown to the client
  blockedAt: string | null; blockedAuto: boolean; noShows: number; noShowResetAt: string | null;
  lateCancels: number; // 0088: ile razy w ostatniej chwili (pakiet = raz); sama nie blokuje klienta
  bookings: ClientBooking[]; settings: ClientSettings;
};
/** A missing key means "no change". */
export type ClientFlagsPatch = { clientId: string; note?: string; labels?: string[]; blocked?: boolean; blockReason?: string };
export type NoShowResult = { status: BookingStatus; blocked: boolean; noShows: number };
export type ExportRow = {
  name: string; phone: string | null; email: string | null; createdAt: string | null; visits: number; lastVisit: string | null;
  noShows: number; labels: string[]; blocked: boolean; marketing: boolean; note: string;
};

export const CLIENT_NOTE_MAX = 2000;
export const BLOCK_REASON_MAX = 200;
export const BLOCKED_MESSAGE_MAX = 300;
export const LABEL_MIN_LENGTH = 2;
export const LABEL_MAX_LENGTH = 30;
export const MAX_LABELS = 15;
export const NO_SHOW_LIMIT_MIN = 1;
export const NO_SHOW_LIMIT_MAX = 20;
export const DEFAULT_BLOCKED_MESSAGE = 'Nie możemy teraz przyjąć Twojej rezerwacji online. Zadzwoń do nas, chętnie pomożemy.';

// ===== Search and texts =====
const digits = (s: string) => s.replace(/\D/g, '');

/** Digits of a query that looks like a phone number, without the +48 prefix; anything else (or under 3 digits) = null. As in client_rows(). */
function phoneQuery(q: string): string | null {
  const v = q.trim();
  if (!/^[0-9 +()-]+$/.test(v)) return null;
  const d = digits(v).replace(/^48(?=[0-9]{9}$)/, '');
  return d.length >= 3 ? d : null;
}

/**
 * The same rules as client_rows() in the database, only Polish letters do not matter here: name, e-mail or phone as written,
 * or phone digits (with or without spaces and +48). Empty query = everybody.
 */
export function filterClientsLocal<T extends Pick<ClientRow, 'name' | 'phone' | 'email'>>(list: readonly T[], q: string): T[] {
  const nq = norm(q), dq = phoneQuery(q);
  if (!nq) return [...list];
  return list.filter((c) => [c.name, c.email, c.phone].some((v) => !!v && norm(v).includes(nq))
    || (dq !== null && !!c.phone && digits(c.phone).includes(dq)));
}

/** "1 nieobecność", "2 nieobecności", "5 nieobecności". */
export const noShowLine = (n: number) => `${n} ${plural(n, 'nieobecność', 'nieobecności', 'nieobecności')}`;

/** „1 odwołanie w ostatniej chwili”, „2 odwołania…”, „5 odwołań…”. */
export const lateCancelLine = (n: number) => `${n} ${plural(n, 'odwołanie', 'odwołania', 'odwołań')} w ostatniej chwili`;

/** ISO day or timestamp → "10.12.2026"; empty or unreadable → null. (Same as in clients.ts, which pulls in react-native.) */
export function plDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(iso);
  return Number.isNaN(d.getTime()) ? null : fmtPlDate(d);
}

// ===== Labels =====
export const isVip = (labels: readonly string[]) => labels.some((l) => l.trim().toLowerCase() === 'vip');

/** As client_labels() in the database: trimmed, every run of whitespace made one space. */
export const cleanLabel = (label: string) => label.replace(/\s+/g, ' ').trim();

/** Same wording as the database. */
export function labelProblem(label: string): string | null {
  const n = cleanLabel(label).length;
  return n < LABEL_MIN_LENGTH || n > LABEL_MAX_LENGTH ? `Etykieta: od ${LABEL_MIN_LENGTH} do ${LABEL_MAX_LENGTH} znaków.` : null;
}

/** Trims, collapses spaces, no repeats (case-insensitive). On a problem the list comes back unchanged with the message. */
export function addLabel(list: readonly string[], label: string): { list: string[]; problem: string | null } {
  const v = cleanLabel(label);
  const problem = labelProblem(v)
    ?? (list.some((x) => x.trim().toLowerCase() === v.toLowerCase()) ? 'Ta etykieta już jest na liście.' : null)
    ?? (list.length >= MAX_LABELS ? `Najwyżej ${MAX_LABELS} etykiet.` : null);
  return problem ? { list: [...list], problem } : { list: [...list, v], problem: null };
}

// ===== Checks before saving (the database repeats them) =====
export function clientSettingsProblem(s: Partial<ClientSettings>): string | null {
  const n = s.noShowLimit;
  if (n != null && (!Number.isInteger(n) || n < NO_SHOW_LIMIT_MIN || n > NO_SHOW_LIMIT_MAX)) {
    return `Liczba nieobecności: wpisz liczbę od ${NO_SHOW_LIMIT_MIN} do ${NO_SHOW_LIMIT_MAX}.`;
  }
  if ((s.blockedMessage ?? '').trim().length > BLOCKED_MESSAGE_MAX) return `Komunikat dla klienta: najwyżej ${BLOCKED_MESSAGE_MAX} znaków.`;
  return null;
}

export function clientFlagsProblem(p: Omit<ClientFlagsPatch, 'clientId'>): string | null {
  if ((p.note ?? '').trim().length > CLIENT_NOTE_MAX) return `Notatka może mieć najwyżej ${CLIENT_NOTE_MAX} znaków.`;
  if ((p.blockReason ?? '').trim().length > BLOCK_REASON_MAX) return `Powód blokady może mieć najwyżej ${BLOCK_REASON_MAX} znaków.`;
  for (const l of p.labels ?? []) { const problem = labelProblem(l); if (problem) return problem; }
  if ((p.labels?.length ?? 0) > MAX_LABELS) return `Najwyżej ${MAX_LABELS} etykiet.`;
  return null;
}

// ===== CSV for Excel / Google Sheets =====
const CSV_HEADER = ['Imię i nazwisko', 'Telefon', 'E-mail', 'Konto od', 'Wizyty', 'Ostatnia wizyta', 'Nieobecności', 'Etykiety', 'Zablokowany', 'Zgoda marketingowa', 'Notatka'];

// A spreadsheet runs a cell starting with = + - @ (or a tab) as a formula, and names come from clients: the leading
// apostrophe makes it plain text. Phones (+48…) get it too, so they keep the plus sign.
function csvCell(v: string | number | null): string {
  const s = v == null ? '' : String(v);
  return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
}
const yesNo = (v: boolean) => (v ? 'tak' : 'nie');

/** UTF-8 with BOM (Excel shows Polish letters), ';' separator (Polish Excel), CRLF after every row. */
export function csvForClients(rows: readonly ExportRow[]): string {
  const lines = rows.map((r) => [r.name, r.phone, r.email, plDate(r.createdAt), r.visits, plDate(r.lastVisit), r.noShows,
    r.labels.join(', '), yesNo(r.blocked), yesNo(r.marketing), r.note]);
  return `\uFEFF${[CSV_HEADER, ...lines].map((l) => `${l.map(csvCell).join(';')}\r\n`).join('')}`;
}

/** "klienci-zapiecek-2026-12-22.csv" */
export function exportFileName(today: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `klienci-zapiecek-${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}.csv`;
}
