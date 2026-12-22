// Therapist's clients (0074, "edycja na maxa" M6): who came for a massage, who is a regular and the therapist's private notes
// ("woli mocniejszy masaż pleców"). The therapist works on their own list; the owner passes a therapist `id` and sees notes
// only when that therapist shares them. Three modes like the rest of the app: live / preview call the database
// (therapist_clients, therapist_client_note, therapist_save_client_prefs), demo keeps one page in memory.
// Pure helpers are tested in tests/clients.test.mjs.
import { ApiError, call, getMode } from './backend';
import { norm } from './panel-layout';
import { plural } from './plural';
import { fmtPlDate } from './time-off';

export type TherapistClient = {
  clientId: string; name: string; phone: string | null; visits: number;
  lastVisit: string | null; nextVisit: string | null; regular: boolean;
  note: string | null; noteUpdatedAt: string | null;
};
export type ClientPrefs = { regularFrom: number; shareNotes: boolean };
export type ClientsPage = { clients: TherapistClient[]; settings: ClientPrefs; canSeeNotes: boolean; canEditShare: boolean; total: number };
export type ClientsFilter = 'all' | 'regular';
export type NoteResult = { clientId: string; note: string | null; updatedAt: string | null };

export const NOTE_MAX = 2000;
export const REGULAR_MIN = 1;
export const REGULAR_MAX = 100;
// Used only when an older database answers without settings.
const DEFAULT_PREFS: ClientPrefs = { regularFrom: 5, shareNotes: false };

// ===== Pure helpers =====

/** Regular client: at least `from` visits (a threshold below 1 or unreadable counts as 1). */
export function isRegular(visits: number, from: number): boolean {
  const threshold = Number.isFinite(from) ? Math.max(REGULAR_MIN, from) : REGULAR_MIN;
  return visits >= threshold;
}

/** ISO day ("2026-12-10") or timestamp → "10.12.2026" in the phone's time zone; unreadable → null. */
export function plDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(iso);
  return Number.isNaN(d.getTime()) ? null : fmtPlDate(d);
}

/** "6 wizyt · ostatnia 10.12.2026 · następna 31.12.2026"; a part without a date is left out. */
export function visitsLine(c: Pick<TherapistClient, 'visits' | 'lastVisit' | 'nextVisit'>): string {
  const parts = [`${c.visits} ${plural(c.visits, 'wizyta', 'wizyty', 'wizyt')}`];
  const last = plDate(c.lastVisit), next = plDate(c.nextVisit);
  if (last) parts.push(`ostatnia ${last}`);
  if (next) parts.push(`następna ${next}`);
  return parts.join(' · ');
}

const digits = (s: string) => s.replace(/\D/g, '');

/** Search by name (case and Polish letters do not matter) or by phone digits (spaces ignored); `only` = 'regular' keeps regulars. */
export function filterClients<T extends Pick<TherapistClient, 'name' | 'phone' | 'regular'>>(list: readonly T[], q: string, only: ClientsFilter = 'all'): T[] {
  const nq = norm(q), dq = digits(q);
  return list.filter((c) => {
    if (only === 'regular' && !c.regular) return false;
    if (!nq) return true;
    if (norm(c.name).includes(nq)) return true;
    return dq.length >= 2 && !!c.phone && digits(c.phone).includes(dq);
  });
}

/** Short preview for the list: one line, at most `max` characters, cut at a word with an ellipsis. */
export function notePreview(note: string, max = 90): string {
  const one = note.replace(/\s+/g, ' ').trim();
  if (one.length <= max) return one;
  const cut = one.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** Settings check before saving (the database checks the same): message in Polish or null. */
export function prefsProblem(p: { regularFrom?: number | null }): string | null {
  const n = p.regularFrom;
  if (n == null) return null;
  if (!Number.isInteger(n) || n < REGULAR_MIN || n > REGULAR_MAX) return `Stały klient od: wpisz liczbę wizyt od ${REGULAR_MIN} do ${REGULAR_MAX}.`;
  return null;
}

// ===== Reading database answers (missing keys never crash the screen) =====
type Row = Partial<Record<keyof TherapistClient, unknown>>;
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
const num = (v: unknown, fallback = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});

function toClient(r: Row): TherapistClient {
  return {
    clientId: String(r.clientId ?? ''), name: str(r.name) ?? 'Klient', phone: str(r.phone), visits: num(r.visits),
    lastVisit: str(r.lastVisit), nextVisit: str(r.nextVisit), regular: r.regular === true, note: str(r.note), noteUpdatedAt: str(r.noteUpdatedAt),
  };
}
function toPrefs(raw: unknown): ClientPrefs {
  const s = obj(raw);
  return { regularFrom: num(s.regularFrom, DEFAULT_PREFS.regularFrom), shareNotes: typeof s.shareNotes === 'boolean' ? s.shareNotes : DEFAULT_PREFS.shareNotes };
}
function toPage(raw: unknown, ownerView: boolean): ClientsPage {
  const p = obj(raw);
  const clients = Array.isArray(p.clients) ? (p.clients as Row[]).map(toClient) : [];
  return {
    clients, settings: toPrefs(p.settings),
    canSeeNotes: typeof p.canSeeNotes === 'boolean' ? p.canSeeNotes : !ownerView,
    canEditShare: typeof p.canEditShare === 'boolean' ? p.canEditShare : !ownerView,
    total: num(p.total, clients.length),
  };
}

// ===== API: therapist = own list (no id), owner = `id` of a therapist =====
const withId = (id?: string) => (id ? { id } : {});

export async function loadTherapistClients(p: { id?: string; q?: string; only?: ClientsFilter } = {}): Promise<ClientsPage> {
  if (getMode() === 'demo') return demoPage(p);
  const q = p.q?.trim();
  const args = { ...withId(p.id), ...(q ? { q } : {}), ...(p.only === 'regular' ? { only: 'regular' } : {}) };
  return toPage(await call('therapist_clients', { p: args }), !!p.id);
}

/** Empty note deletes. The database repeats the checks and decides who may write (owner only when the therapist shares notes). */
export async function saveClientNote(p: { id?: string; clientId: string; note: string }): Promise<NoteResult> {
  const note = p.note.trim();
  if (note.length > NOTE_MAX) throw new ApiError(`Notatka może mieć najwyżej ${NOTE_MAX} znaków.`);
  if (getMode() === 'demo') return demoSaveNote({ ...p, note });
  const r = await call<{ clientId?: unknown; note?: unknown; updatedAt?: unknown } | null>('therapist_client_note', { p: { ...withId(p.id), clientId: p.clientId, note } });
  return { clientId: str(r?.clientId) ?? p.clientId, note: str(r?.note), updatedAt: str(r?.updatedAt) };
}

/** Only the given keys change. The owner may move the "regular" threshold, but sharing notes is the therapist's decision. */
export async function saveClientPrefs(p: { id?: string; regularFrom?: number; shareNotes?: boolean }): Promise<ClientPrefs> {
  const problem = prefsProblem(p);
  if (problem) throw new ApiError(problem);
  if (getMode() === 'demo') return demoSavePrefs(p);
  const args = { ...withId(p.id), ...(p.regularFrom !== undefined ? { regularFrom: p.regularFrom } : {}), ...(p.shareNotes !== undefined ? { shareNotes: p.shareNotes } : {}) };
  return toPrefs(await call('therapist_save_client_prefs', { p: args }));
}

// ===== Demo: one page in memory until the app closes; `id` = the owner looks at a therapist (same rules as the database) =====
const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();
const ahead = (days: number) => new Date(Date.now() + days * DAY).toISOString();
let demoPrefs: ClientPrefs = { regularFrom: 5, shareNotes: true };
let demoClients: TherapistClient[] = [
  { clientId: 'c-ala', name: 'Ala Kowalska', phone: '+48 600 100 200', visits: 6, lastVisit: ago(12), nextVisit: ahead(9), regular: true, note: 'Woli mocniejszy masaż pleców.', noteUpdatedAt: ago(12) },
  { clientId: 'c-ola', name: 'Ola Nowak', phone: '+48 600 300 400', visits: 2, lastVisit: ago(40), nextVisit: null, regular: false, note: null, noteUpdatedAt: null },
  { clientId: 'c-jan', name: 'Jan Wiśniewski', phone: null, visits: 1, lastVisit: ago(3), nextVisit: null, regular: false, note: null, noteUpdatedAt: null },
];

function demoPage(p: { id?: string; q?: string; only?: ClientsFilter }): ClientsPage {
  const ownerView = !!p.id;
  const canSeeNotes = ownerView ? demoPrefs.shareNotes : true;
  const clients = filterClients(demoClients, p.q ?? '', p.only ?? 'all').map((c) => (canSeeNotes ? { ...c } : { ...c, note: null, noteUpdatedAt: null }));
  return { clients, settings: { ...demoPrefs }, canSeeNotes, canEditShare: !ownerView, total: demoClients.length };
}
function demoSaveNote(p: { id?: string; clientId: string; note: string }): NoteResult {
  if (p.id && !demoPrefs.shareNotes) throw new ApiError('Masażysta nie udostępnia notatek właścicielowi.');
  if (!demoClients.some((c) => c.clientId === p.clientId)) throw new ApiError('Ta osoba nie miała wizyty u tego masażysty.');
  const note = p.note || null;
  const updatedAt = note ? new Date().toISOString() : null;
  demoClients = demoClients.map((c) => (c.clientId === p.clientId ? { ...c, note, noteUpdatedAt: updatedAt } : c));
  return { clientId: p.clientId, note, updatedAt };
}
function demoSavePrefs(p: { id?: string; regularFrom?: number; shareNotes?: boolean }): ClientPrefs {
  if (p.id && p.shareNotes !== undefined) throw new ApiError('Tylko masażysta decyduje, czy pokazać notatki właścicielowi.');
  demoPrefs = { regularFrom: p.regularFrom ?? demoPrefs.regularFrom, shareNotes: p.shareNotes ?? demoPrefs.shareNotes };
  demoClients = demoClients.map((c) => ({ ...c, regular: isRegular(c.visits, demoPrefs.regularFrom) }));
  return { ...demoPrefs };
}
