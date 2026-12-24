// Logika funkcji serwerowej `calendar-sync` (bez zależności od Deno — testy w Node: supabase/tests/calendar-sync.test.mjs).
//
// Baza (calendar_tick, co minutę) wysyła POST z nagłówkiem x-sync-secret i treścią:
//   { ops: [{op: 'upsert'|'delete', calendarId, eventId, event?, hash?, kind, ref}],
//     pulls: [{targetId, calendarId, from, to}] }
// Funkcja loguje się kontem usługi Google (klucz JSON w sekrecie GOOGLE_SA_KEY), wykonuje operacje w Google Calendar
// i odpowiada: { serviceEmail, results: [...ops + ok, code, error], pulls: [{targetId, from, to, ok, code, error, busy}] }.
// Odpowiedź odbiera baza (calendar_process_responses) — funkcja sama nie ma dostępu do bazy.

/** saKey — klucz JSON konta usługi Google; checkSecret — pyta bazę, czy nagłówek x-sync-secret jest prawdziwy
 *  (sekret zna tylko baza — Vault 'calendar_sync_secret'; funkcja go nie przechowuje). */
export type Env = { saKey?: string | null; checkSecret: (secret: string) => Promise<boolean> };
type Fetch = typeof fetch;

type ServiceAccount = { client_email: string; private_key: string; token_uri?: string };
type Op = { op: 'upsert' | 'delete'; calendarId: string; eventId: string; event?: Record<string, unknown>; hash?: string; kind: string; ref: string };
type Pull = { targetId: string; calendarId: string; from: string; to: string };

const API = 'https://www.googleapis.com/calendar/v3';
const SCOPE = 'https://www.googleapis.com/auth/calendar';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function b64url(data: ArrayBuffer | Uint8Array | string): string {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function pemToDer(pem: string): ArrayBuffer {
  const body = pem.replace(/\\n/g, '\n').replace(/-----BEGIN [^-]+-----/, '').replace(/-----END [^-]+-----/, '').replace(/\s+/g, '');
  const raw = atob(body);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out.buffer;
}

/** Odczyt sekretu GOOGLE_SA_KEY. Wybacza typowe skutki wklejania: cudzysłowy dookoła, zgubione lub dodane
 *  końce linii, JSON zapisany jako tekst, base64 całego pliku. Gdy się nie da — opis problemu BEZ treści klucza. */
export function readServiceAccount(raw: string | null | undefined): { sa?: ServiceAccount; problem?: string } {
  if (raw == null || raw.trim() === '') return { problem: 'missing' };
  let s = raw.trim().replace(/^\uFEFF/, '');
  if (s.length > 1 && (s[0] === "'" || s[0] === '`') && s[s.length - 1] === s[0]) s = s.slice(1, -1).trim();
  const candidates = [s, s.replace(/[\r\n]+/g, ' ')];
  if (!s.startsWith('{') && !s.startsWith('"')) {
    try { candidates.push(atob(s.replace(/\s+/g, ''))); } catch { /* nie base64 */ }
  }
  let sawObject = false;
  for (const c of candidates) {
    try {
      let v = JSON.parse(c);
      if (typeof v === 'string') v = JSON.parse(v);
      if (v && typeof v === 'object') {
        sawObject = true;
        if (typeof v.client_email === 'string' && typeof v.private_key === 'string' && v.private_key.includes('PRIVATE KEY')) {
          return { sa: { client_email: v.client_email, private_key: v.private_key, token_uri: v.token_uri } };
        }
      }
    } catch { /* następny wariant */ }
  }
  return {
    problem: sawObject
      ? 'Klucz Google (GOOGLE_SA_KEY) nie ma pól client_email i private_key — to nie jest klucz konta usługi.'
      : `Klucz Google (GOOGLE_SA_KEY) jest nieczytelny (${s.length} znaków, zaczyna się od „${s.slice(0, 1)}”) — wklej całą zawartość pliku JSON jeszcze raz.`,
  };
}

/** Podpisany JWT konta usługi (RS256). Eksportowane dla testów. */
export async function signJwt(sa: ServiceAccount, nowSec: number): Promise<string> {
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(JSON.stringify({
    iss: sa.client_email, scope: SCOPE, aud: sa.token_uri ?? 'https://oauth2.googleapis.com/token', iat: nowSec, exp: nowSec + 3600,
  }));
  const key = await crypto.subtle.importKey('pkcs8', pemToDer(sa.private_key), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${header}.${claims}`));
  return `${header}.${claims}.${b64url(sig)}`;
}

async function accessToken(sa: ServiceAccount, f: Fetch): Promise<string> {
  const assertion = await signJwt(sa, Math.floor(Date.now() / 1000));
  const res = await f(sa.token_uri ?? 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }).toString(),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) throw new Error(`Google odrzucił klucz konta usługi (${res.status}): ${data.error_description ?? data.error ?? ''}`);
  return data.access_token as string;
}

/** Zrozumiały opis błędu Google dla właściciela/masażysty. */
export function explain(code: number, body: unknown): string {
  const msg = (body as { error?: { message?: string } })?.error?.message ?? '';
  if (code === 404) return 'Brak dostępu do kalendarza — udostępnij go adresowi robota (uprawnienie „Wprowadzanie zmian i wyświetlanie szczegółów wydarzeń”).';
  if (code === 403) return 'Robot nie ma prawa zapisu — przy udostępnianiu wybierz „Wprowadzanie zmian i wyświetlanie szczegółów wydarzeń”.' + (msg ? ` (${msg})` : '');
  if (code === 401) return 'Google nie przyjął logowania robota — sprawdź klucz konta usługi.';
  return `Błąd Google ${code}${msg ? `: ${msg}` : ''}`;
}

const enc = encodeURIComponent;

async function call(f: Fetch, token: string, method: string, url: string, body?: unknown) {
  const res = await f(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  return { status: res.status, data };
}

async function runOp(f: Fetch, token: string, op: Op) {
  const base = `${API}/calendars/${enc(op.calendarId)}/events`;
  if (op.op === 'delete') {
    const r = await call(f, token, 'DELETE', `${base}/${enc(op.eventId)}`);
    const ok = r.status === 200 || r.status === 204 || r.status === 404 || r.status === 410;
    return { ...op, ok, code: r.status, error: ok ? null : explain(r.status, r.data) };
  }
  // Najpierw aktualizacja (także przywraca wcześniej usunięte), gdy brak — wstawienie z naszym identyfikatorem.
  let r = await call(f, token, 'PUT', `${base}/${enc(op.eventId)}`, op.event);
  if (r.status === 404) {
    r = await call(f, token, 'POST', base, { ...op.event, id: op.eventId });
    if (r.status === 409) r = await call(f, token, 'PUT', `${base}/${enc(op.eventId)}`, op.event);
  }
  const ok = r.status === 200;
  return { op: op.op, calendarId: op.calendarId, eventId: op.eventId, hash: op.hash, kind: op.kind, ref: op.ref,
           ok, code: r.status, error: ok ? null : explain(r.status, r.data) };
}

type GEvent = {
  status?: string; transparency?: string;
  start?: { dateTime?: string; date?: string }; end?: { dateTime?: string; date?: string };
  extendedProperties?: { private?: Record<string, string> };
};

/** Zajęte terminy z listy wydarzeń: bez wolnych („Dostępny”), odwołanych i naszych własnych wpisów. */
export function busyFrom(items: GEvent[]) {
  const out: ({ start: string; end: string } | { startDate: string; endDate: string })[] = [];
  for (const e of items) {
    if (e.status === 'cancelled' || e.transparency === 'transparent') continue;
    if (e.extendedProperties?.private?.zapiecek) continue;
    if (e.start?.dateTime && e.end?.dateTime) out.push({ start: e.start.dateTime, end: e.end.dateTime });
    else if (e.start?.date && e.end?.date) out.push({ startDate: e.start.date, endDate: e.end.date });
  }
  return out;
}

async function runPull(f: Fetch, token: string, p: Pull) {
  const items: GEvent[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < 10; page++) {
    const q = new URLSearchParams({
      timeMin: new Date(p.from).toISOString(), timeMax: new Date(p.to).toISOString(),
      singleEvents: 'true', maxResults: '2500', showDeleted: 'false',
      fields: 'items(status,transparency,start,end,extendedProperties),nextPageToken',
    });
    if (pageToken) q.set('pageToken', pageToken);
    const r = await call(f, token, 'GET', `${API}/calendars/${enc(p.calendarId)}/events?${q}`);
    if (r.status !== 200) return { ...p, ok: false, code: r.status, error: explain(r.status, r.data), busy: [] };
    const d = r.data as { items?: GEvent[]; nextPageToken?: string };
    items.push(...(d.items ?? []));
    pageToken = d.nextPageToken;
    if (!pageToken) break;
  }
  return { targetId: p.targetId, from: p.from, to: p.to, ok: true, code: 200, error: null, busy: busyFrom(items) };
}

async function mapLimit<T, R>(list: T[], limit: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(list.length);
  let next = 0;
  const worker = async () => {
    while (next < list.length) {
      const i = next++;
      out[i] = await fn(list[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, list.length) }, worker));
  return out;
}

export async function handle(req: Request, env: Env, f: Fetch = fetch): Promise<Response> {
  if (req.method !== 'POST') return json(405, { error: 'method' });
  const given = req.headers.get('x-sync-secret') ?? '';
  if (given.length < 32 || !(await env.checkSecret(given).catch(() => false))) return json(401, { error: 'unauthorized' });
  const key = readServiceAccount(env.saKey);
  if (!key.sa) {
    return key.problem === 'missing' ? json(500, { error: 'not-configured' }) : json(500, { error: key.problem, code: 'bad-key' });
  }
  const sa = key.sa;
  let body: { ops?: Op[]; pulls?: Pull[] };
  try { body = await req.json(); } catch { return json(400, { error: 'bad-json' }); }
  const ops = (body.ops ?? []).slice(0, 60);
  const pulls = (body.pulls ?? []).slice(0, 20);
  let token: string;
  try { token = await accessToken(sa, f); } catch (e) {
    return json(502, { error: (e as Error).message, serviceEmail: sa.client_email });
  }
  const results = await mapLimit(ops, 4, (op) => runOp(f, token, op).catch((e) =>
    ({ ...op, event: undefined, ok: false, code: 0, error: `Błąd połączenia z Google: ${(e as Error).message}` })));
  const pullResults = await mapLimit(pulls, 3, (p) => runPull(f, token, p).catch((e) =>
    ({ ...p, ok: false, code: 0, error: `Błąd połączenia z Google: ${(e as Error).message}`, busy: [] })));
  return json(200, {
    serviceEmail: sa.client_email,
    results: results.map((r) => { const { event: _e, ...rest } = r as Op & { ok: boolean }; return rest; }),
    pulls: pullResults,
  });
}
