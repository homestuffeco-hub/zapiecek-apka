// Logika funkcji serwerowej `calendar-sync` (bez zależności od Deno — testy w Node: supabase/tests/calendar-sync.test.mjs).
//
// Baza (calendar_tick, co minutę) wysyła POST z nagłówkiem x-sync-secret i treścią:
//   { ops: [{op: 'upsert'|'delete', calendarId, eventId, event?, hash?, kind, ref}],
//     pulls: [{targetId, calendarId, from, to}] }
// Funkcja loguje się kontem usługi Google (klucz JSON w sekrecie GOOGLE_SA_KEY), wykonuje operacje w Google Calendar
// i odpowiada: { serviceEmail, results: [...ops + ok, code, error], pulls: [{targetId, from, to, ok, code, error, busy}] }.
// Odpowiedź odbiera baza (calendar_process_responses) — funkcja sama nie ma dostępu do bazy.
//
// Co baza robi z odpowiedzią (0032), a od czego zależy ten plik:
//   • każde zadanie z paczki musi mieć wynik — zadanie bez wyniku baza uznaje za wykonane;
//   • stan kalendarza widoczny dla właściciela ustawia każdy wynik po kolei, po calendarId (przy odczycie po targetId),
//     więc „spróbujemy później” wraca BEZ tego adresu: zadanie zostaje w kolejce, a stan się nie zmienia.

/** saKey — klucz JSON konta usługi Google; checkSecret — pyta bazę, czy nagłówek x-sync-secret jest prawdziwy
 *  (sekret zna tylko baza — Vault 'calendar_sync_secret'; funkcja go nie przechowuje). */
export type Env = { saKey?: string | null; checkSecret: (secret: string) => Promise<boolean> };
type Fetch = typeof fetch;
/** Zegar i czas na całe wywołanie — podmieniane w testach. */
export type Clock = { now?: () => number; sleep?: (ms: number) => Promise<void>; budgetMs?: number };

type ServiceAccount = { client_email: string; private_key: string; token_uri?: string };
type Op = { op: 'upsert' | 'delete'; calendarId: string; eventId: string; event?: Record<string, unknown>; hash?: string; kind: string; ref: string };
type Pull = { targetId: string; calendarId: string; from: string; to: string };
type Result = Omit<Op, 'event' | 'calendarId'> & { calendarId?: string; ok: boolean; code: number; error: string | null };
type Google = { f: Fetch; token: string; left: () => number; sleep: (ms: number) => Promise<void>; gap: number };

const API = 'https://www.googleapis.com/calendar/v3';
const SCOPE = 'https://www.googleapis.com/auth/calendar';

// Google hamuje szybkie serie zapisów do jednego kalendarza i każe ponawiać z rosnącym odstępem
// (developers.google.com/workspace/calendar/api/guides/errors oraz …/guides/quota, sprawdzone 24.12.2026).
const MAX_OPS = 60;
const CALENDARS_AT_ONCE = 2; // w jednym kalendarzu zawsze po kolei
const GAP_MS = 200;          // przerwa między zapisami do jednego kalendarza
const SLOW_GAP_MS = 1_000;   // … gdy Google już raz przyhamował
const RETRIES = 3;           // po 1, 2 i 4 s, do tego do 1 s losowo
const BUDGET_MS = 40_000;    // całe wywołanie; baza czeka na odpowiedź 60 s (calendar_tick)
const CALL_MS = 15_000;      // jedno zapytanie do Google
const MIN_LEFT_MS = 3_000;   // gdy zostało mniej, nie zaczynamy następnego wpisu

const LATER = { ok: false, code: 0, error: 'Duża paczka zmian — resztę wyślemy za chwilę.' };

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

/** Czy Google odmówił z powodu limitu, a nie braku uprawnień. „short” — chwilowy (403 i 429 znaczą to samo),
 *  „long” — limit użycia kalendarza, który nie mija po kilku sekundach. Inne 403, także z domeną usageLimits
 *  (np. wyłączone API), to nie limit. */
export function limitOf(code: number, body: unknown): 'short' | 'long' | null {
  if (code !== 403 && code !== 429) return null;
  const err = (body as { error?: { message?: string; errors?: { reason?: string }[] } } | null)?.error;
  const reasons = Array.isArray(err?.errors) ? err.errors.map((x) => x?.reason) : [];
  const msg = String(err?.message ?? '');
  if (reasons.includes('quotaExceeded') || /calendar usage limits exceeded/i.test(msg)) return 'long';
  if (code === 429 || reasons.includes('rateLimitExceeded') || reasons.includes('userRateLimitExceeded') || /rate limit exceeded/i.test(msg)) return 'short';
  return null;
}

/** Zrozumiały opis błędu Google dla właściciela/masażysty. */
export function explain(code: number, body: unknown): string {
  const msg = (body as { error?: { message?: string } })?.error?.message ?? '';
  const limit = limitOf(code, body);
  if (limit === 'short') return 'Google chwilowo przyjmuje mniej zmian. Ponowimy sami, nic nie trzeba robić.';
  if (limit === 'long') return 'Google wstrzymał na jakiś czas zmiany w kalendarzu (limit użycia). Ponowimy sami, nic nie trzeba robić.';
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

/** Zapytanie z ponowieniami, gdy Google chwilowo hamuje. Odrzucone zapytanie nic nie zapisało, więc można je powtórzyć. */
async function ask(g: Google, method: string, url: string, body?: unknown) {
  for (let n = 0; ; n++) {
    const r = await call(g.f, g.token, method, url, body);
    if (limitOf(r.status, r.data) !== 'short') return r;
    g.gap = SLOW_GAP_MS;
    const wait = Math.round(2 ** n * 1000 + Math.random() * 1000);
    if (n >= RETRIES || g.left() < wait + MIN_LEFT_MS) return r;
    await g.sleep(wait);
  }
}

async function runOp(g: Google, op: Op) {
  const base = `${API}/calendars/${enc(op.calendarId)}/events`;
  if (op.op === 'delete') {
    const r = await ask(g, 'DELETE', `${base}/${enc(op.eventId)}`);
    return { ...r, ok: r.status === 200 || r.status === 204 || r.status === 404 || r.status === 410 };
  }
  // Najpierw aktualizacja (także przywraca wcześniej usunięte), gdy brak — wstawienie z naszym identyfikatorem.
  let r = await ask(g, 'PUT', `${base}/${enc(op.eventId)}`, op.event);
  if (r.status === 404) {
    r = await ask(g, 'POST', base, { ...op.event, id: op.eventId });
    if (r.status === 409) r = await ask(g, 'PUT', `${base}/${enc(op.eventId)}`, op.event);
  }
  return { ...r, ok: r.status === 200 };
}

const later = ({ event: _event, calendarId: _calendarId, ...op }: Op, why = LATER): Result => ({ ...op, ...why });

/** Zmiany w jednym kalendarzu, po kolei. Gdy limit nie ustępuje albo kończy się czas, reszta wraca jako „później”. */
async function runCalendar(google: Google, ops: Op[]): Promise<Result[]> {
  const g = { ...google };
  const out: Result[] = [];
  let stopped: typeof LATER | null = null;
  for (const op of ops) {
    if (!stopped && out.length) await g.sleep(g.gap);
    if (!stopped && g.left() < MIN_LEFT_MS) stopped = LATER;
    if (stopped) { out.push(later(op, stopped)); continue; }
    try {
      const r = await runOp(g, op);
      const error = r.ok ? null : explain(r.status, r.data);
      const limit = r.ok ? null : limitOf(r.status, r.data);
      if (limit) stopped = { ok: false, code: 429, error: error ?? '' };
      out.push(limit === 'short' ? later(op, stopped!)
        : { ...later(op), calendarId: op.calendarId, ok: r.ok, code: limit ? 429 : r.status, error });
    } catch (e) {
      if (g.left() < MIN_LEFT_MS) { stopped = LATER; out.push(later(op)); continue; }
      out.push({ ...later(op), calendarId: op.calendarId, error: `Błąd połączenia z Google: ${(e as Error).message}` });
    }
  }
  return out;
}

/** Baza zostawia stan z ostatniego wyniku, więc udane zapisy idą na koniec: jeden zły wpis nie znaczy, że kalendarz nie
 *  działa. „Już usunięte” (404, 410) idzie na początek, bo niczego nie mówi o dostępie. */
const order = (r: Result) => (!r.ok ? 1 : r.code === 404 || r.code === 410 ? 0 : 2);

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

// Prawa robota, z którymi Google pozwala tylko czytać (accessRole w odpowiedzi events.list, sprawdzone 24.12.2026).
const READ_ONLY = ['reader', 'freeBusyReader'];

/** Zajęte godziny masażysty. Do jego kalendarza zawsze też zapisujemy wizyty, więc przy samym prawie do odczytu po udanym
 *  wyniku idzie drugi, „brak prawa zapisu”: baza zapisze zajęte godziny, a jako stan zostawi ten ostatni. */
async function runPull(google: Google, p: Pull) {
  const g = { ...google };
  const items: GEvent[] = [];
  let pageToken: string | undefined;
  let role = '';
  for (let page = 0; page < 10; page++) {
    const q = new URLSearchParams({
      timeMin: new Date(p.from).toISOString(), timeMax: new Date(p.to).toISOString(),
      singleEvents: 'true', maxResults: '2500', showDeleted: 'false',
      fields: 'accessRole,items(status,transparency,start,end,extendedProperties),nextPageToken',
    });
    if (pageToken) q.set('pageToken', pageToken);
    const r = await ask(g, 'GET', `${API}/calendars/${enc(p.calendarId)}/events?${q}`);
    if (r.status !== 200) {
      const limit = limitOf(r.status, r.data);
      return [{ ...p, targetId: limit === 'short' ? undefined : p.targetId, ok: false, code: limit ? 429 : r.status, error: explain(r.status, r.data), busy: [] }];
    }
    const d = r.data as { accessRole?: string; items?: GEvent[]; nextPageToken?: string };
    role = d.accessRole ?? role;
    items.push(...(d.items ?? []));
    pageToken = d.nextPageToken;
    if (!pageToken) break;
  }
  const read = { targetId: p.targetId, from: p.from, to: p.to, ok: true, code: 200, error: null, busy: busyFrom(items) };
  return READ_ONLY.includes(role) ? [read, { ...read, ok: false, code: 403, error: explain(403, null), busy: [] }] : [read];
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

export async function handle(req: Request, env: Env, f: Fetch = fetch, clock: Clock = {}): Promise<Response> {
  const now = clock.now ?? Date.now;
  const until = now() + (clock.budgetMs ?? BUDGET_MS);
  const left = () => until - now();
  const timed: Fetch = (url, init) => f(url, { ...init, signal: AbortSignal.timeout(Math.max(1, Math.ceil(Math.min(CALL_MS, left())))) });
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
  const ops = body.ops ?? [];
  const pulls = (body.pulls ?? []).slice(0, 20);
  let token: string;
  try { token = await accessToken(sa, timed); } catch (e) {
    return json(502, { error: (e as Error).message, serviceEmail: sa.client_email });
  }
  const google: Google = { f: timed, token, left, sleep: clock.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))), gap: GAP_MS };
  // Najpierw zajęte godziny masażystów (blokują rezerwacje, a to jedno zapytanie na kalendarz), potem zapisy.
  const pullResults = await mapLimit(pulls, 3, (p) => runPull(google, p).catch((e) =>
    [{ ...p, targetId: left() < MIN_LEFT_MS ? undefined : p.targetId, ok: false, code: 0, error: `Błąd połączenia z Google: ${(e as Error).message}`, busy: [] }]));
  const byCalendar = new Map<string, Op[]>();
  for (const op of ops.slice(0, MAX_OPS)) byCalendar.set(op.calendarId, [...(byCalendar.get(op.calendarId) ?? []), op]);
  const done = await mapLimit([...byCalendar.values()], CALENDARS_AT_ONCE, (list) => runCalendar(google, list));
  const results = [...done.flat(), ...ops.slice(MAX_OPS).map((op) => later(op))].sort((a, b) => order(a) - order(b));
  return json(200, {
    serviceEmail: sa.client_email,
    results,
    pulls: pullResults.flat(),
  });
}
