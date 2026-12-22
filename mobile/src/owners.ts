// Co-owners of the venue (0079): who has the owner's panel, pending invitations, taking access back.
// live / preview call admin_owners, admin_invite_owner (0030), admin_cancel_owner_invite and admin_revoke_owner;
// demo keeps two owners and two invitations in memory with the same rules. Test: tests/owners.test.mjs.
import { ApiError, call, getMode } from './backend';

/** Same pattern as the check on owner_invites.email in the database. */
export const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export type Owner = {
  id: string; name: string | null; email: string | null; createdAt: string | null; lastSeen: string | null; isMe: boolean;
  /** Name on the therapist list when this owner also gives massages. */
  therapist: string | null;
};
export type InviteState = 'waiting' | 'blocked';
export type OwnerInvite = { email: string; createdAt: string | null; state: InviteState };
export type OwnersData = { me: string | null; owners: Owner[]; invites: OwnerInvite[] };
export type InviteResult = 'promoted' | 'invited';

/** Error code: the invitation was saved, only reading the list afterwards failed. */
export const SAVED_NOT_RELOADED = 'saved_not_reloaded';

export const cleanEmail = (email: string) => email.trim().toLowerCase();

export function ownerName(o: Pick<Owner, 'name' | 'email'>): string {
  return o.name?.trim() || o.email || 'Właściciel';
}

/** 'blocked': a later Google login is linked to the same account (0063), so only another address or a new account helps. */
export function inviteStateText(state: InviteState): string {
  return state === 'blocked'
    ? 'To konto założono e-mailem i hasłem, więc nie może zostać właścicielem. Zaproś inny adres Google albo poproś tę osobę, żeby usunęła konto (Konto → Usuń konto) i weszła od nowa przez Google.'
    : 'Czeka na pierwsze logowanie przez Google albo Facebooka tym adresem.';
}

/**
 * Message after a saved invitation. The database answers 'invited' also for somebody who is an owner already;
 * admin_owners leaves an invitation out only when its address belongs to an owner, so a missing row means the same.
 */
export function inviteNotice(sent: string, r: { result: InviteResult; data: OwnersData }): { title: string; message: string } {
  const invite = r.data.invites.find((i) => i.email === sent);
  if (r.result === 'promoted' || !invite) return { title: 'Gotowe', message: `${sent} jest już właścicielem.` };
  if (invite.state === 'blocked') return { title: 'Zaproszenie zapisane', message: inviteStateText('blocked') };
  return {
    title: 'Zaproszenie zapisane',
    message: 'Ta osoba zostanie właścicielem po pierwszym logowaniu przez Google albo Facebooka tym adresem. Aplikacja nie wysyła e-maila — daj jej znać sam.',
  };
}

// Polish calendar day without Intl (same on every phone): EU summer time is UTC+2, from the last Sunday of March to the last
// Sunday of October, 01:00 UTC. Same technique as warsawOffsetMin in closures.ts.
const lastSundayUtc = (year: number, month: number) => {
  const lastDay = new Date(Date.UTC(year, month + 1, 0));
  return Date.UTC(year, month, lastDay.getUTCDate() - lastDay.getUTCDay(), 1);
};
export function lastSeenText(iso: string | null): string {
  const ms = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(ms)) return 'jeszcze się nie logował(a)';
  const year = new Date(ms).getUTCFullYear();
  const summer = ms >= lastSundayUtc(year, 2) && ms < lastSundayUtc(year, 9);
  const d = new Date(ms + (summer ? 2 : 1) * 3_600_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `ostatnio: ${pad(d.getUTCDate())}.${pad(d.getUTCMonth() + 1)}.${d.getUTCFullYear()}`;
}

/** Why access cannot be taken back; same rules, order and texts as admin_revoke_owner. null = allowed. */
export function revokeProblem(data: OwnersData, id: string): string | null {
  if (!data.owners.some((o) => o.id === id)) return 'Ta osoba nie jest właścicielem.';
  if (data.me === id) return 'Nie możesz odebrać dostępu sobie.';
  if (data.owners.length <= 1) return 'Musi zostać przynajmniej jeden właściciel.';
  return null;
}

// ===== Reading database answers (missing keys never crash the screen) =====
type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {});
const rows = (v: unknown): Raw[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

export function parseOwners(raw: unknown): OwnersData {
  const r = obj(raw);
  return {
    me: str(r.me),
    owners: rows(r.owners).map((o) => ({
      id: String(o.id ?? ''), name: str(o.name), email: str(o.email), createdAt: str(o.createdAt),
      lastSeen: str(o.lastSeen), isMe: o.isMe === true, therapist: str(o.therapist),
    })),
    invites: rows(r.invites).map((i) => ({
      email: str(i.email) ?? '', createdAt: str(i.createdAt), state: i.state === 'blocked' ? 'blocked' as const : 'waiting' as const,
    })).filter((i) => i.email),
  };
}

// ===== API =====
export async function loadOwners(): Promise<OwnersData> {
  if (getMode() === 'demo') return demoCopy();
  return parseOwners(await call('admin_owners'));
}

/** 'promoted' — the account already exists and is an owner now; 'invited' — waits for the first Google / Facebook sign-in. */
export async function inviteOwner(email: string): Promise<{ result: InviteResult; data: OwnersData }> {
  const e = validEmail(email);
  if (getMode() === 'demo') return { result: demoInvite(e), data: demoCopy() };
  const result: InviteResult = (await call<string>('admin_invite_owner', { p_email: e })) === 'promoted' ? 'promoted' : 'invited';
  try {
    return { result, data: await loadOwners() };
  } catch {
    throw new ApiError('Zaproszenie jest zapisane, ale nie udało się odświeżyć listy.', SAVED_NOT_RELOADED);
  }
}

export async function cancelInvite(email: string): Promise<OwnersData> {
  const e = validEmail(email);
  if (getMode() === 'demo') {
    if (demo.owners.some((o) => o.email === e)) throw new ApiError('Ta osoba jest już właścicielem — użyj „Odbierz dostęp”.');
    demo = { ...demo, invites: demo.invites.filter((i) => i.email !== e) };
    return demoCopy();
  }
  return parseOwners(await call('admin_cancel_owner_invite', { p_email: e }));
}

/** The person keeps the account, bookings and schedule; only the owner's panel goes away. */
export async function revokeOwner(id: string): Promise<OwnersData> {
  if (getMode() === 'demo') {
    const problem = revokeProblem(demo, id);
    if (problem) throw new ApiError(problem);
    demo = { ...demo, owners: demo.owners.filter((o) => o.id !== id) };
    return demoCopy();
  }
  return parseOwners(await call('admin_revoke_owner', { p_user: id }));
}

function validEmail(email: string): string {
  const e = cleanEmail(email);
  if (!EMAIL_RE.test(e)) throw new ApiError('Sprawdź adres e-mail.');
  return e;
}

// ===== Demo: in memory until the app closes =====
const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
let demo: OwnersData = {
  me: 'o-pawel',
  owners: [
    { id: 'o-pawel', name: 'Paweł', email: 'pawel@example.com', createdAt: hoursAgo(24 * 200), lastSeen: hoursAgo(0), isMe: true, therapist: null },
    { id: 'o-ania', name: 'Ania Zielińska', email: 'ania@example.com', createdAt: hoursAgo(24 * 90), lastSeen: hoursAgo(26), isMe: false, therapist: 'Ania' },
  ],
  invites: [
    { email: 'marek@example.com', createdAt: hoursAgo(24 * 3), state: 'waiting' },
    { email: 'ola@example.com', createdAt: hoursAgo(24 * 8), state: 'blocked' },
  ],
};
const demoCopy = (): OwnersData => ({ me: demo.me, owners: demo.owners.map((o) => ({ ...o })), invites: demo.invites.map((i) => ({ ...i })) });
function demoInvite(email: string): InviteResult {
  // like the database: nobody new is promoted and the list does not show the invitation
  if (demo.owners.some((o) => o.email === email)) return 'invited';
  if (!demo.invites.some((i) => i.email === email)) {
    demo = { ...demo, invites: [...demo.invites, { email, createdAt: new Date().toISOString(), state: 'waiting' }] };
  }
  return 'invited';
}
