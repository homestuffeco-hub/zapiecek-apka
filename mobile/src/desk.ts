// Reception / manager (0094): what this person may do, the owner's list of people with this role, clients and events for the desk.
// The database decides about everything (assert_desk, desk_view); the app only hides what would be refused anyway.
// live / preview call admin_desk, admin_invite_desk, admin_save_desk, admin_revoke_desk, admin_cancel_desk_invite, desk_client, desk_events;
// demo keeps people and invitations in memory with the same rules. Test: tests/desk.test.mjs.
import { ApiError, call, getMode, type Me, type Mode } from './backend';
import { cleanEmail, EMAIL_RE, SAVED_NOT_RELOADED } from './owners';
import { plural } from './plural';

/** The three switches next to every person, set by the owner. */
export type DeskRights = { phones: boolean; undo: boolean; reports: boolean };
export type DeskRight = keyof DeskRights;
export const NO_RIGHTS: DeskRights = { phones: false, undo: false, reports: false };

type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {});
const rows = (v: unknown): Raw[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
const num = (v: unknown): number | null => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));

/** Only a clear `true` switches something on: a missing or odd value means "no". */
const rightsOf = (r: Raw): DeskRights => ({ phones: r.phones === true, undo: r.undo === true, reports: r.reports === true });

/** The role of the signed-in person. A database without 0094 sends no key, the owner has everything anyway: both null. */
export function deskFor(mode: Mode, me: Me | null): DeskRights | null {
  if (mode !== 'live' || !me || me.role === 'admin' || !me.desk || typeof me.desk !== 'object') return null;
  return rightsOf(me.desk as Raw);
}

/** May this person use a part of the desk? The owner always; the role by its switch. */
export const deskMay = (s: { isOwner: boolean; desk: DeskRights | null }, what: DeskRight): boolean => s.isOwner || !!s.desk?.[what];

export const RIGHTS: { key: DeskRight; label: string; hint: string }[] = [
  { key: 'phones', label: 'Widzi telefony klientów', hint: 'Także adresy e-mail. Bez tego baza ich nie poda, nawet w notatkach.' },
  { key: 'undo', label: 'Może cofać rozliczenia', hint: 'Także użycie bonu i wejścia z karnetu.' },
  { key: 'reports', label: 'Widzi raporty', hint: 'Utarg, sprzedaż i zarobki.' },
];

// ===== The owner's list =====
export type DeskPerson = DeskRights & {
  id: string; name: string | null; email: string | null; createdAt: string | null; lastSeen: string | null;
  /** Name on the therapist list when this person also gives massages. */
  therapist: string | null;
};
export type DeskInvite = DeskRights & { email: string; createdAt: string | null; state: 'waiting' | 'blocked' };
export type DeskData = { people: DeskPerson[]; invites: DeskInvite[] };

export const personName = (p: Pick<DeskPerson, 'name' | 'email'>): string => p.name?.trim() || p.email || 'Osoba bez imienia';

/** „widzi telefony, raporty” — what is on, for confirmations and screen readers. */
export function rightsText(r: DeskRights): string {
  const on = [r.phones ? 'widzi telefony' : null, r.undo ? 'może cofać rozliczenia' : null, r.reports ? 'widzi raporty' : null].filter(Boolean);
  return on.length ? on.join(', ') : 'bez dodatkowych uprawnień';
}

export const inviteText = (state: DeskInvite['state']): string => (state === 'blocked'
  ? 'Konto z tym adresem założono bez Google, więc rola nie zadziała. Zaproś inny adres Google.'
  : 'Czeka na pierwsze logowanie przez Google tym adresem.');

/** Message after a saved invitation. */
export function invitedNotice(sent: string, r: { result: 'added' | 'invited'; data: DeskData }): { title: string; message: string } {
  if (r.result === 'added') return { title: 'Gotowe', message: `${sent} ma już dostęp. Zobaczy zakładkę „Panel”, gdy otworzy aplikację od nowa.` };
  if (r.data.invites.find((i) => i.email === sent)?.state === 'blocked') return { title: 'Zaproszenie zapisane', message: inviteText('blocked') };
  return { title: 'Zaproszenie zapisane', message: 'Ta osoba dostanie dostęp po pierwszym logowaniu przez Google tym adresem. Aplikacja nie wysyła e-maila, więc daj jej znać.' };
}

export function parseDesk(raw: unknown): DeskData {
  const r = obj(raw);
  return {
    people: rows(r.people).map((p) => ({
      ...rightsOf(p), id: String(p.id ?? ''), name: str(p.name), email: str(p.email), createdAt: str(p.createdAt), lastSeen: str(p.lastSeen), therapist: str(p.therapist),
    })).filter((p) => p.id),
    invites: rows(r.invites).map((i) => ({
      ...rightsOf(i), email: str(i.email) ?? '', createdAt: str(i.createdAt), state: i.state === 'blocked' ? 'blocked' as const : 'waiting' as const,
    })).filter((i) => i.email),
  };
}

const isDemo = () => getMode() === 'demo';
function validEmail(email: string): string {
  const e = cleanEmail(email);
  if (!EMAIL_RE.test(e) || e.length > 254) throw new ApiError('Sprawdź adres e-mail.');
  return e;
}

export async function loadDesk(): Promise<DeskData> {
  return isDemo() ? demoCopy() : parseDesk(await call('admin_desk'));
}

/** 'added' = the account already exists and has the role now; 'invited' = waits for the first Google sign-in. */
export async function inviteDesk(email: string, rights: DeskRights): Promise<{ result: 'added' | 'invited'; data: DeskData }> {
  const e = validEmail(email);
  if (isDemo()) {
    if (demo.people.some((p) => p.email === e)) throw new ApiError('Ta osoba ma już tę rolę. Jej uprawnienia zmienisz na liście.');
    demo = { ...demo, invites: [...demo.invites.filter((i) => i.email !== e), { ...rights, email: e, createdAt: new Date().toISOString(), state: 'waiting' }] };
    return { result: 'invited', data: demoCopy() };
  }
  const result = (await call<string>('admin_invite_desk', { p_email: e, p: { ...rights } })) === 'added' ? 'added' as const : 'invited' as const;
  try {
    return { result, data: await loadDesk() };
  } catch {
    throw new ApiError('Zaproszenie jest zapisane, ale nie udało się odświeżyć listy.', SAVED_NOT_RELOADED);
  }
}

/** One switch of a person (`id`) or of a waiting invitation (`email`); the others stay as they are. */
export async function saveDeskRight(who: { id: string } | { email: string }, right: DeskRight, on: boolean): Promise<DeskData> {
  if (!isDemo()) return parseDesk(await call('admin_save_desk', { p: { ...who, [right]: on } }));
  const change = <T extends DeskRights>(list: T[], mine: (x: T) => boolean) => {
    if (!list.some(mine)) throw new ApiError('Tej osoby nie ma już na liście. Odśwież ekran.');
    return list.map((x) => (mine(x) ? { ...x, [right]: on } : x));
  };
  demo = 'id' in who ? { ...demo, people: change(demo.people, (p) => p.id === who.id) } : { ...demo, invites: change(demo.invites, (i) => i.email === who.email) };
  return demoCopy();
}

export async function revokeDesk(id: string): Promise<DeskData> {
  if (!isDemo()) return parseDesk(await call('admin_revoke_desk', { p_user: id }));
  if (!demo.people.some((p) => p.id === id)) throw new ApiError('Tej osoby nie ma już na liście. Odśwież ekran.');
  demo = { ...demo, people: demo.people.filter((p) => p.id !== id) };
  return demoCopy();
}

export async function cancelDeskInvite(email: string): Promise<DeskData> {
  const e = validEmail(email);
  if (!isDemo()) return parseDesk(await call('admin_cancel_desk_invite', { p_email: e }));
  if (!demo.invites.some((i) => i.email === e)) throw new ApiError('Tego zaproszenia już nie ma. Odśwież ekran.');
  demo = { ...demo, invites: demo.invites.filter((i) => i.email !== e) };
  return demoCopy();
}

// ===== A client at the desk: who it is, visits, passes and vouchers that can be used =====
export type DeskVisit = { id: string; kind: string; title: string; start: Date | null; status: string; settled: boolean; therapist: string | null; seats: number | null };
export type DeskPass = { id: string; number: number; title: string; entries: number; left: number; validUntil: string | null; pending: boolean };
export type DeskVoucher = { id: string; number: number; title: string; balance: number | null; validUntil: string | null; pending: boolean };
export type DeskClient = { id: string; name: string; phone: string | null; email: string | null; visits: DeskVisit[]; passes: DeskPass[]; vouchers: DeskVoucher[] };

export function parseClient(raw: unknown): DeskClient {
  const r = obj(raw);
  return {
    id: String(r.id ?? ''), name: str(r.name) ?? 'Klient', phone: str(r.phone), email: str(r.email),
    visits: rows(r.visits).map((v) => ({
      id: String(v.id ?? ''), kind: String(v.kind ?? ''), title: str(v.title) ?? 'Wizyta', start: str(v.start) ? new Date(String(v.start)) : null,
      status: String(v.status ?? ''), settled: v.settled === true, therapist: str(v.therapist), seats: num(v.seats),
    })),
    passes: rows(r.passes).map((p) => ({ id: String(p.id ?? ''), number: num(p.number) ?? 0, title: str(p.title) ?? 'Karnet', entries: num(p.entries) ?? 0,
      left: num(p.left) ?? 0, validUntil: str(p.validUntil), pending: p.status === 'pending' })),
    vouchers: rows(r.vouchers).map((v) => ({ id: String(v.id ?? ''), number: num(v.number) ?? 0, title: str(v.title) ?? 'Bon',
      balance: v.kind === 'amount' ? num(v.balance) : null, validUntil: str(v.validUntil), pending: v.status === 'pending' })),
  };
}

/** One word next to a visit: what happened to it. */
export function visitState(v: Pick<DeskVisit, 'status' | 'settled' | 'start'>, now = new Date()): string {
  if (v.status === 'cancelled') return 'odwołana';
  if (v.status === 'no_show') return 'nieobecność';
  if (v.settled) return 'rozliczona';
  if (v.status === 'pending') return 'czeka na potwierdzenie';
  return v.start && v.start <= now ? 'nierozliczona' : 'umówiona';
}

export async function loadDeskClient(id: string): Promise<DeskClient> {
  if (!isDemo()) return parseClient(await call('desk_client', { p_client: id }));
  const at = (days: number, h: number) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(h, 0, 0, 0); return d.toISOString(); };
  return parseClient({ id, name: 'Ala Nowak (przykład)', phone: '600 700 800', email: 'ala@example.com',
    visits: [{ id: 'dv1', kind: 'masaz', title: 'Masaż relaksacyjny, 60 min', start: at(2, 15), status: 'confirmed', settled: false, therapist: 'Ania' },
      { id: 'dv2', kind: 'wydarzenie', title: 'Wieczór saunowy', start: at(-9, 18), status: 'confirmed', settled: true, seats: 2 }],
    passes: [{ id: 'dp1', number: 12, title: 'Karnet na masaż', entries: 5, left: 3, status: 'active' }], vouchers: [] });
}

// ===== Events for the list of guests =====
export type DeskEvent = { id: string; title: string; type: string; start: Date; end: Date; taken: number; capacity: number; waiting: number };
export const parseEvents = (raw: unknown): DeskEvent[] => rows(raw).filter((e) => str(e.id) && str(e.start) && str(e.end)).map((e) => ({
  id: String(e.id), title: str(e.title) ?? 'Wydarzenie', type: str(e.type) ?? '', start: new Date(String(e.start)), end: new Date(String(e.end)),
  taken: num(e.taken) ?? 0, capacity: num(e.capacity) ?? 0, waiting: num(e.waiting) ?? 0,
}));
/** live / preview; in demo the screen takes events from src/sauna.ts, the same as everywhere. */
export const loadDeskEvents = async (): Promise<DeskEvent[]> => parseEvents(await call('desk_events'));
export const seatsText = (e: Pick<DeskEvent, 'taken' | 'capacity' | 'waiting'>): string =>
  `${e.taken} z ${e.capacity} ${plural(e.capacity, 'miejsca', 'miejsc', 'miejsc')}${e.waiting ? ` · czeka ${e.waiting}` : ''}`;

// ===== Demo: in memory until the app closes =====
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
let demo: DeskData = {
  people: [{ id: 'd-kasia', name: 'Kasia Lis', email: 'kasia@example.com', phones: true, undo: false, reports: false, createdAt: daysAgo(20), lastSeen: daysAgo(1), therapist: null }],
  invites: [{ email: 'tomek@example.com', phones: false, undo: false, reports: false, createdAt: daysAgo(2), state: 'waiting' }],
};
const demoCopy = (): DeskData => ({ people: demo.people.map((p) => ({ ...p })), invites: demo.invites.map((i) => ({ ...i })) });
