// Jedno wejście do bazy dla całej aplikacji. Trzy tryby:
//  * live    — prawdziwa aplikacja (telefon / strona): Supabase przez supabase-js, logowanie, RLS,
//  * preview — podgląd na claude.ai: przeglądarka nie może łączyć się z Supabase (blokada w ramce),
//              więc te same funkcje bazy woła connector Supabase właściciela (SQL, jako właściciel bazy),
//  * demo    — brak połączenia: dane przykładowe w pamięci.
// Ekrany nie wiedzą, który tryb działa: wołają call('nazwa_funkcji', argumenty).
import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';
import { PREVIEW_CONNECTOR, SUPABASE_KEY, SUPABASE_PROJECT_REF, SUPABASE_URL } from './config';

export type Mode = 'live' | 'preview' | 'demo';
export type Role = 'client' | 'staff' | 'external_therapist' | 'sauna_master' | 'admin';
export type Me = {
  id: string; email: string | null; fullName: string | null; role: Role; therapistId: string | null;
  // 0030: telefon (konto z WhatsAppa), data założenia konta, sposoby logowania (email, google, facebook, phone)
  phone?: string | null; createdAt?: string | null; methods?: string[];
  // 0094: rola Recepcja / Menedżer z przełącznikami od właściciela (src/desk.ts); brak klucza = stara baza, null = bez roli
  desk?: { phones?: boolean; undo?: boolean; reports?: boolean } | null;
};

type McpLike = {
  callTool: (server: string, tool: string, input?: unknown, options?: unknown) => Promise<{ payload?: unknown; content?: { type: string; text?: string }[] }>;
};

let mode: Mode = 'demo';
let client: SupabaseClient | null = null;
let mcp: McpLike | null = null;
let ready: Promise<Mode> | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
export const onBackendChange = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const getMode = () => mode;
// klient Supabase (tylko tryb live) — do wysyłania zdjęć w Storage (src/media.ts)
export const getSupabase = () => client;

const authFetch = async (url: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  if (init?.signal || !String(url).includes('/auth/v1/')) return fetch(url, init);
  const stop = new AbortController(), t = setTimeout(() => stop.abort(), 15_000);
  try {
    return await fetch(url, { ...init, signal: stop.signal });
  } catch (e) {
    throw stop.signal.aborted ? new TypeError('Network request failed') : e; // każdy telefon nazywa przerwane zapytanie inaczej
  } finally {
    clearTimeout(t);
  }
};

// ---------- start ----------
export function initBackend(): Promise<Mode> {
  if (ready) return ready;
  ready = (async () => {
    const g = globalThis as { __ZAPIECEK_MODE__?: Mode; claude?: { use?: (n: string) => Promise<unknown> } };
    if (g.__ZAPIECEK_MODE__ === 'demo') { mode = 'demo'; return mode; }
    if (g.claude?.use) {
      // Podgląd w ramce claude.ai: połączenia z Supabase są tu zablokowane — idziemy przez connector.
      const m = (await g.claude.use('mcp').catch(() => null)) as McpLike | null;
      if (m) { mcp = m; mode = 'preview'; } else { mode = 'demo'; }
      return mode;
    }
    client = createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: {
        storage: Platform.OS === 'web' ? undefined : AsyncStorage,
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: Platform.OS === 'web',
        // PKCE: po logowaniu Google/Facebook wraca jednorazowy kod (nie tokeny w adresie) — bezpieczniej na telefonie
        flowType: 'pkce',
      },
      // Odpowiedź bazy, która nie wraca, kończy się po 30 s jak brak sieci; bez tego przycisk stałby na „Rezerwuję…” bez końca.
      // Dotyczy tylko funkcji bazy: wysyłanie zdjęć (Storage) może trwać dłużej.
      db: { timeout: 30_000 },
      // Samo logowanie nie ma własnego limitu: wygasłe odświeżałoby się bez końca, a z nim każde zapytanie.
      global: { fetch: authFetch },
    });
    // INITIAL_SESSION znaczy tylko „sprawdziłem zapisane logowanie”; start aplikacji i tak wczytuje wszystko sam (session.ts)
    client.auth.onAuthStateChange((event) => { if (event !== 'INITIAL_SESSION') emit(); });
    mode = 'live';
    return mode;
  })();
  return ready;
}

// Telefon: logowanie odświeża się tylko, gdy aplikacja jest na ekranie (zalecenie Supabase dla React Native;
// na stronie supabase-js robi to sam).
export function setAutoRefresh(on: boolean) {
  if (!client || Platform.OS === 'web') return;
  if (on) client.auth.startAutoRefresh(); else client.auth.stopAutoRefresh();
}

// Gdy podgląd nie może użyć connectora (np. ogląda go ktoś bez dostępu) — przejdź na dane przykładowe.
export function fallBackToDemo(reason: string) {
  if (mode === 'demo') return;
  console.warn('Tryb przykładowy:', reason);
  mode = 'demo';
  emit();
}

// ---------- wywołanie funkcji bazy ----------
export class ApiError extends Error {
  code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
  }
}

const FN_NAME = /^[a-z_][a-z0-9_]*$/;
/** Limit z createClient kończy się, gdy zacznie przychodzić odpowiedź. Urwana w połowie trzymałaby przycisk bez końca, więc całość ma minutę. */
const CALL_LIMIT = 60_000;
function withinLimit<T>(work: PromiseLike<T>): Promise<T> {
  let t: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, no) => { t = setTimeout(() => no(new ApiError(NO_NETWORK, 'network')), CALL_LIMIT); });
  return Promise.race([work, late]).finally(() => clearTimeout(t));
}

export async function call<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  await initBackend();
  if (!FN_NAME.test(fn)) throw new ApiError('Nieprawidłowa nazwa funkcji');
  if (mode === 'live' && client) {
    const { data, error } = await withinLimit(client.rpc(fn, args));
    if (error) throw apiError(error.message, error.code);
    return data as T;
  }
  if (mode === 'preview' && mcp) {
    const query = `select public.${fn}(${Object.entries(args).map(([k, v]) => {
      if (!FN_NAME.test(k)) throw new ApiError('Nieprawidłowy argument');
      return `${k} => ${sqlLiteral(v)}`;
    }).join(', ')}) as r`;
    let res;
    try {
      res = await mcp.callTool(PREVIEW_CONNECTOR, 'execute_sql', { project_id: SUPABASE_PROJECT_REF, query }, { cache: false });
    } catch (e) {
      const err = e as { code?: string; message?: string };
      if (err.code && ['server_not_connected', 'not_in_manifest', 'needs_reauth', 'blocked_by_policy', 'not_granted',
        'capability_disabled', 'selection_required', 'consent_required'].includes(err.code)) {
        fallBackToDemo(err.code);
        throw new ApiError('Podgląd bez dostępu do bazy — pokazuję dane przykładowe.', err.code);
      }
      throw apiError(err.message ?? String(e), err.code);
    }
    const rows = parseSqlRows(res);
    return (rows[0]?.r ?? null) as T;
  }
  throw new ApiError('Brak połączenia z bazą', 'demo');
}

// ---------- wywołanie funkcji serwerowej (Edge Function), np. callFunction('payments/start', {…}) ----------
const NO_FUNCTION = 'Płatności online są chwilowo niedostępne. Spróbuj ponownie za chwilę.';
export async function callFunction<T = unknown>(path: string, body: Record<string, unknown>): Promise<T> {
  await initBackend();
  if (mode !== 'live' || !client) throw new ApiError('To działa w aplikacji, nie w podglądzie.', mode);
  // supabase-js dołącza logowanie klienta; bez limitu czasu przycisk „Chwileczkę…” mógłby czekać bez końca
  const { data, error } = await client.functions.invoke(path, { body, timeout: 45_000 });
  if (error) throw await functionError(error);
  return data as T;
}

/** Zdanie dla człowieka z odpowiedzi serwera ({error: '…'}); kody i strony błędów zamieniamy na ogólny komunikat. */
export async function functionError(error: unknown): Promise<ApiError> {
  const ctx = (error as { context?: { status?: number; json?: () => Promise<unknown> } } | null)?.context;
  if (typeof ctx?.json !== 'function') return new ApiError(NO_NETWORK, 'network');
  const said = ((await ctx.json().catch(() => null)) as { error?: unknown } | null)?.error;
  return new ApiError(typeof said === 'string' && /\S\s+\S/.test(said) ? said : NO_FUNCTION, String(ctx.status ?? ''));
}

// Bezpieczny zapis wartości jako literał SQL (podgląd). standard_conforming_strings = on (domyślnie w Supabase).
export function sqlLiteral(v: unknown): string {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) throw new ApiError('Nieprawidłowa liczba');
    return String(v);
  }
  if (v instanceof Date) return `'${v.toISOString()}'::timestamptz`;
  if (typeof v === 'string') return `'${v.replace(/\u0000/g, '').replace(/'/g, "''")}'`;
  return `'${JSON.stringify(v).replace(/\u0000/g, '').replace(/'/g, "''")}'::jsonb`;
}

// Wynik execute_sql z connectora: tekst z tablicą JSON wierszy między znacznikami <untrusted-data-…>.
export function parseSqlRows(res: unknown): Record<string, unknown>[] {
  const r = res as { payload?: unknown; content?: { type: string; text?: string }[] } | undefined;
  let text: unknown = r?.payload ?? r?.content?.find((b) => b.type === 'text')?.text ?? res;
  if (text && typeof text === 'object' && 'result' in (text as object)) text = (text as { result: unknown }).result;
  if (Array.isArray(text)) return text as Record<string, unknown>[];
  if (typeof text !== 'string') return [];
  const m = text.match(/<untrusted-data-[^>]*>\s*([\s\S]*?)\s*<\/untrusted-data-[^>]*>/);
  const body = m ? m[1] : text.slice(text.indexOf('['), text.lastIndexOf(']') + 1);
  try {
    const rows = JSON.parse(body);
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

// ---------- komunikaty błędów ----------
const NO_NETWORK = 'Brak połączenia z internetem. Spróbuj ponownie.';
const UNKNOWN_ERROR = 'Coś poszło nie tak. Spróbuj ponownie.';
// Przeglądarka, dawny fetch React Native, fetch z Expo („fetch failed: java.net…”), odpowiedź zerwana w połowie (samo „java.io…”), za długie
// czekanie. „JWT” = logowanie wygasło, bo telefon nie zdążył go odświeżyć; pomaga to samo: spróbować ponownie.
// Bez samego „timeout”: baza pisze tak o zbyt długim zapytaniu („statement timeout”), a to nie jest brak internetu.
const NETWORK_RE = /failed to fetch|fetch failed|load failed|network ?error|network request failed|request timed out|(abort|timeout)error|java\.(net|io)\.|javax\.net\.ssl|\bjwt\b/i;
const POLISH_RE = /[ąćęłńóśźż]/i;

/** Błąd z bazy albo z sieci jako zdanie po polsku. Nasze komunikaty (P0001, kody Z…, 42501) zostają bez zmian, techniczne po angielsku nie trafiają na ekran. */
export function apiError(msg: string, code?: string): ApiError {
  // „Failed to run sql query: ERROR:  P0001: Wpisz nazwę…\nCONTEXT: …” — także gdy całość jest zapisana w JSON (\n jako tekst)
  const m = msg.match(/ERROR:\s+(?:([0-9A-Z]{5}):\s+)?(.+?)(?:\\n|\n|"|$)/);
  const text = (m ? m[2] : msg).trim();
  const c = m?.[1] ?? code;
  try {
    const j = JSON.parse(text);
    if (j?.error?.message) return apiError(String(j.error.message), c);
  } catch {}
  if (/permission denied|row-level security/i.test(text)) return new ApiError('Brak uprawnień do tej operacji.', c);
  if (c === 'P0001' || c === '42501' || c?.startsWith('Z')) return new ApiError(text, c);
  if (NETWORK_RE.test(text)) return new ApiError(NO_NETWORK, 'network');
  // zdanie bez kodu bazy, ale już po polsku (np. odmowa wysyłki SMS-a z kodem)
  if (POLISH_RE.test(text) && !/^(\d|PGRST)/.test(c ?? '')) return new ApiError(text, c);
  return new ApiError(UNKNOWN_ERROR, c);
}
export const cleanMessage = (msg: string): string => apiError(msg).message;

// Zapis już się udał, trzeba tylko wczytać świeże dane. Kłopot z siecią w tej chwili nie może wyglądać jak nieudany zapis
// (klient zarezerwowałby albo zamówił drugi raz), więc refreshed() nigdy nie zgłasza błędu. Kolejność w plikach z danymi:
// zapis → zmiana naniesiona na to, co jest na ekranie → refreshed(odczyt). Gdy odczyt padnie, session.ts pokazuje
// „Brak połączenia” ze „Spróbuj ponownie” i przy najbliższej okazji wczytuje wszystko od nowa.
let onStale: (message: string) => void = () => {};
export const setOnStale = (f: (message: string) => void) => { onStale = f; };
export async function refreshed(...reads: (Promise<unknown> | null)[]): Promise<void> {
  const failed = (await Promise.allSettled(reads)).find((r) => r.status === 'rejected');
  if (failed) onStale((failed.reason as Error).message);
}

// Zapis wysłany, a odpowiedź zginęła w sieci: baza mogła go przyjąć, więc „Nie udało się” byłoby zgadywaniem.
// `saved` czyta wtedy stan z bazy: oddaje wynik jak po udanym zapisie albo null, gdy zapisu nie ma (zostaje błąd sieci).
// Gdy odczyt też się nie uda albo nie ma czego odczytać (saved = null, gość bez konta, w trakcie zalogował się ktoś inny),
// błąd ma kod 'unsure' i treść `unsure`.
// Nowa rezerwacja ma swoją wersję: sureBooking w sure-booking.ts.
export async function sureWrite<T>(send: () => Promise<T>, saved: (() => Promise<T | null>) | null, unsure: string): Promise<T> {
  const who = await savedUserId(); // wygasłe logowanie bez sieci: zwykły „brak połączenia”, bo nic jeszcze nie poszło
  try {
    return await send();
  } catch (e) {
    if ((e as ApiError).code !== 'network') throw e;
    let found: T | null;
    try {
      if (!saved || (mode === 'live' && !who)) throw e;
      found = await saved();
      if (await savedUserId() !== who) throw e;
    } catch { throw new ApiError(unsure, 'unsure'); }
    if (found === null) throw e;
    return found;
  }
}

// ---------- logowanie (tylko tryb live) ----------
export async function getSession(): Promise<Session | null> {
  await initBackend();
  if (mode !== 'live' || !client) return null;
  const { data } = await client.auth.getSession();
  return data.session;
}

/** Czyje logowanie jest zapisane w telefonie; null = nikogo. Błąd (code 'network') = logowanie jest, ale wygasło i bez sieci nie dało się go odświeżyć. */
export async function savedUserId(): Promise<string | null> {
  await initBackend();
  if (mode !== 'live' || !client) return null;
  const { data, error } = await client.auth.getSession();
  // supabase-js oddaje wtedy pustą sesję, tak samo jak po wylogowaniu, choć zapisane logowanie nadal czeka na sieć
  if (!data.session && error?.name === 'AuthRetryableFetchError') throw new ApiError(NO_NETWORK, 'network');
  return data.session?.user.id ?? null;
}

export async function signIn(email: string, password: string) {
  await initBackend();
  if (!client) throw new ApiError('Logowanie działa w aplikacji, nie w podglądzie.');
  const { error } = await client.auth.signInWithPassword({ email: email.trim(), password });
  if (error) {
    if (/Email not confirmed/i.test(error.message)) throw new ApiError('To konto czeka na potwierdzenie adresu. Wejdź przez Google.');
    if (/Invalid login credentials/i.test(error.message)) throw new ApiError('Zły e-mail albo hasło.');
    throw apiError(error.message);
  }
  emit();
}

// Nowe konto e-mailem z hasłem — od razu aktywne, bez maila (0031: konto zakłada baza, register_with_password),
// potem zwykłe logowanie hasłem. Gdyby baza nie umiała (nieoczekiwany błąd), próbujemy zwykłej rejestracji Supabase.
export async function signUp(email: string, password: string, fullName: string, consents?: Record<string, boolean>, referralCode?: string) {
  await initBackend();
  if (!client) throw new ApiError('Zakładanie konta działa w aplikacji, nie w podglądzie.');
  if (password.length < 8) throw new ApiError('Hasło musi mieć co najmniej 8 znaków.');
  let created: string | null;
  try {
    created = await call<string>('register_with_password', { p: { email: email.trim(), password, name: fullName.trim(), consents: consents ?? {},
      ref: referralCode?.trim() || null } });
  } catch (e) {
    const err = e as ApiError;
    if (err.code === 'P0001') throw err; // nasze komunikaty (zajęty adres, za krótkie hasło, limit)
    const { data, error } = await client.auth.signUp({
      email: email.trim(), password, options: { data: { full_name: fullName.trim(), consents: consents ?? {}, ...(referralCode?.trim() ? { ref: referralCode.trim() } : {}) } },
    });
    if (error) {
      if (/already registered/i.test(error.message)) throw new ApiError('Konto z tym adresem już istnieje — zaloguj się.');
      throw authError(error);
    }
    emit();
    return { needsConfirmation: !data.session };
  }
  if (created === 'exists') throw new ApiError('Konto z tym adresem już istnieje — zaloguj się.'); // 0064: odpowiedź, nie błąd
  await signIn(email, password);
  return { needsConfirmation: false };
}

// ---------- logowanie bez hasła: Google, Facebook, kod z e-maila; „Nie pamiętam hasła” ----------
export type OAuthProvider = 'google' | 'facebook';
const PROVIDER_NAME: Record<OAuthProvider, string> = { google: 'Google', facebook: 'Facebooka' };
const LOGIN_FAILED = 'Nie udało się zalogować. Spróbuj ponownie.';
const NO_EMAIL_RE = /user email from external provider|email.*not.*provided/i;
const NO_EMAIL = 'Twoje konto na Facebooku nie ma adresu e-mail. Zaloguj się przez Google albo e-mailem.';
// Sposoby logowania na ekranie (te same dla klientów, masażystów i właściciela).
export type LoginMethod = 'facebook' | 'google' | 'phone' | 'email';

// Które logowania są włączone w Supabase Auth (publiczne ustawienia projektu). null = nie wiadomo (brak sieci).
let providersCache: Promise<Partial<Record<OAuthProvider | 'email' | 'phone', boolean>>> | null = null;
export function authProviders(): Promise<Partial<Record<OAuthProvider | 'email' | 'phone', boolean>>> {
  if (providersCache) return providersCache;
  providersCache = (async () => {
    await initBackend();
    if (mode !== 'live') return {};
    try {
      const r = await fetch(`${SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: SUPABASE_KEY } });
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as { external?: Record<string, boolean> };
      const on: Partial<Record<OAuthProvider | 'email' | 'phone', boolean>> =
        { google: !!j.external?.google, facebook: !!j.external?.facebook, email: j.external?.email !== false, phone: !!j.external?.phone };
      // Drogi czasowo ukryte przez Zapiecek (locations.settings->'login'->'hidden', migracja 0036) — bez nowej wersji aplikacji.
      try {
        const { data } = await client!.rpc('app_login_options');
        const hidden = (data as { hidden?: unknown } | null)?.hidden;
        if (Array.isArray(hidden)) for (const m of hidden as unknown[]) if (m === 'google' || m === 'facebook' || m === 'phone') on[m] = false;
      } catch { /* brak funkcji / sieci — pokazujemy to, co włączone w Supabase */ }
      return on;
    } catch {
      providersCache = null; // spróbuj ponownie następnym razem
      return {};
    }
  })();
  return providersCache;
}

// Adres powrotu do aplikacji po logowaniu w przeglądarce (musi być na liście „Redirect URLs” w Supabase Auth).
export function authRedirectUrl(): string {
  if (Platform.OS === 'web' && typeof window !== 'undefined') return window.location.origin + '/';
  return Linking.createURL('auth-callback'); // saunazapiecek://auth-callback
}

function authError(e: { message?: string } | null | undefined, provider?: OAuthProvider): ApiError {
  const msg = e?.message || LOGIN_FAILED;
  if (NETWORK_RE.test(msg)) return new ApiError(NO_NETWORK, 'network');
  if (/provider is not enabled|Unsupported provider/i.test(msg))
    return new ApiError(provider ? `Logowanie przez ${PROVIDER_NAME[provider]} jeszcze nie jest włączone. Zaloguj się e-mailem.` : 'Ta metoda logowania jeszcze nie jest włączona.');
  if (/expired|invalid|Token has expired/i.test(msg)) return new ApiError('Kod jest nieprawidłowy albo wygasł. Wyślij nowy.');
  if (/rate limit|security purposes|only request this after/i.test(msg)) return new ApiError('Za dużo prób. Odczekaj minutę i spróbuj ponownie.');
  if (NO_EMAIL_RE.test(msg)) return new ApiError(NO_EMAIL);
  if (/Signups not allowed/i.test(msg)) return new ApiError('Nie ma konta z tym adresem. Załóż konto.');
  if (/should be different/i.test(msg)) return new ApiError('Nowe hasło musi być inne niż dotychczasowe.');
  if (/sending (confirmation|recovery|magic link)? ?e?mail|Error sending|smtp/i.test(msg))
    return new ApiError('Wysyłanie maili jeszcze nie działa. Wejdź inną drogą z listy (np. Google).');
  if (/phone provider|Unsupported phone|sms provider/i.test(msg)) return new ApiError('Logowanie numerem telefonu jeszcze nie jest włączone.');
  if (/invalid phone|phone number/i.test(msg)) return new ApiError('Sprawdź numer telefonu.');
  if (/Password should be at least/i.test(msg)) return new ApiError('Hasło musi mieć co najmniej 8 znaków.');
  return apiError(msg);
}

// Co wolno wziąć z adresu powrotu: kod PKCE (działa tylko w telefonie, który zaczął logowanie) albo błąd.
// Gotowych tokenów (#access_token=…) NIE przyjmujemy: link saunazapiecek:// może otworzyć każda strona i aplikacja,
// więc obcy link logowałby klienta na cudze konto.
export function readAuthReturn(url: string): { code: string | null; error: string | null } {
  const q = url.includes('?') ? url.slice(url.indexOf('?') + 1).split('#')[0] : '';
  const h = url.includes('#') ? url.slice(url.indexOf('#') + 1) : '';
  const params = new URLSearchParams(q);
  new URLSearchParams(h).forEach((v, k) => params.set(k, v));
  return { code: params.get('code'), error: params.get('error_description') || params.get('error') };
}

// Kod logowania działa tylko raz, a po powrocie kończą je naraz okno logowania i ekran auth-callback.
// Oba miejsca dostają wynik tej samej wymiany — inaczej drugie pokazywało błąd mimo udanego logowania.
const codeExchanges = new Map<string, Promise<boolean>>();
export function oncePerCode(code: string, exchange: () => Promise<boolean>): Promise<boolean> {
  const running = codeExchanges.get(code);
  if (running) return running;
  const p = exchange().catch((e) => {
    codeExchanges.delete(code); // np. brak sieci — można spróbować ponownie
    throw e;
  });
  codeExchanges.set(code, p);
  return p;
}

// Adres, z którego ekran auth-callback kończy logowanie. Najpierw parametry tego wejścia: Linking.useURL oddaje link,
// od którego aplikacja wystartowała, więc po nieudanej próbie pokazywał stary błąd przy każdym kolejnym logowaniu.
export function authReturnUrl(params: Record<string, unknown>, launchUrl: string | null): string | null {
  const own = Object.entries(params).filter((e): e is [string, string] => typeof e[1] === 'string');
  if (own.some(([k]) => k === 'code' || k === 'error' || k === 'error_description'))
    return `saunazapiecek://auth-callback?${new URLSearchParams(own)}`;
  return launchUrl;
}

// Link saunazapiecek:// może otworzyć każda strona, więc tekst z adresu tylko rozpoznajemy, nigdy go nie pokazujemy.
export function authReturnMessage(err: string): string {
  if (/cancel|denied/i.test(err)) return 'Logowanie przerwane.';
  if (/state.*expired/i.test(err)) return 'Logowanie trwało za długo. Spróbuj jeszcze raz.';
  return NO_EMAIL_RE.test(err.replace(/\+/g, ' ')) ? NO_EMAIL : LOGIN_FAILED;
}

// Dokończenie logowania z adresu powrotu (kod PKCE w ?code=…).
export async function completeAuthFromUrl(url: string): Promise<boolean> {
  await initBackend();
  const c = client;
  if (!c || !url) return false;
  const { code, error: err } = readAuthReturn(url);
  if (err) throw new ApiError(authReturnMessage(err));
  if (!code) return false;
  return oncePerCode(code, async () => {
    const { error } = await c.auth.exchangeCodeForSession(code);
    if (error) throw authError(error);
    emit();
    return true;
  });
}

// „Kontynuuj z Google / Facebookiem”: przeglądarka logowania → powrót do aplikacji → sesja.
// Zwraca false, gdy klient zamknął okno logowania.
export async function signInWithProvider(provider: OAuthProvider): Promise<boolean> {
  await initBackend();
  if (!client) throw new ApiError('Logowanie działa w aplikacji, nie w podglądzie.');
  const redirectTo = authRedirectUrl();
  const web = Platform.OS === 'web';
  const { data, error } = await client.auth.signInWithOAuth({
    provider,
    options: {
      redirectTo,
      skipBrowserRedirect: !web,
      scopes: provider === 'facebook' ? 'email public_profile' : undefined,
      queryParams: provider === 'google' ? { prompt: 'select_account' } : undefined,
    },
  });
  if (error) throw authError(error, provider);
  if (web) return true; // strona przechodzi do Google/Facebooka i wraca sama (detectSessionInUrl)
  if (!data?.url) throw new ApiError('Nie udało się otworzyć logowania.');
  // Wyłączony dostawca pokazałby w przeglądarce surowy błąd — sprawdzamy wcześniej.
  if ((await authProviders())[provider] === false) throw authError({ message: 'provider is not enabled' }, provider);
  const res = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (res.type !== 'success') return false;
  return completeAuthFromUrl(res.url);
}

export const cleanCode = (code: string) => code.replace(/\D/g, '');

// Numer telefonu: „600 100 200” → „+48600100200”, „0048…” → „+48…”. null = zły numer.
export function normalizePhone(raw: string): string | null {
  let d = raw.replace(/[^\d+]/g, '');
  if (d.startsWith('00')) d = '+' + d.slice(2);
  if (!d.startsWith('+')) {
    const digits = d.replace(/\D/g, '');
    if (digits.length === 9) return '+48' + digits;
    if (digits.length >= 10 && digits.length <= 15) return '+' + digits;
    return null;
  }
  return /^\+\d{9,15}$/.test(d) ? d : null;
}

// Logowanie numerem telefonu: kod przychodzi SMS-em (wysyła go telefon Zapiecka przez bramkę SMS). Konto zakłada się samo.
export async function sendPhoneCode(phone: string) {
  await initBackend();
  if (!client) throw new ApiError('Logowanie działa w aplikacji, nie w podglądzie.');
  const p = normalizePhone(phone);
  if (!p) throw new ApiError('Sprawdź numer telefonu, np. 600 100 200.');
  const { error } = await client.auth.signInWithOtp({ phone: p, options: { channel: 'sms', shouldCreateUser: true } });
  if (error) throw authError(error);
  return p;
}

export async function verifyPhoneCode(phone: string, code: string) {
  await initBackend();
  if (!client) throw new ApiError('Logowanie działa w aplikacji, nie w podglądzie.');
  const p = normalizePhone(phone);
  if (!p) throw new ApiError('Sprawdź numer telefonu.');
  const token = cleanCode(code);
  if (token.length < 6) throw new ApiError('Wpisz kod z SMS-a (6 cyfr).');
  const { error } = await client.auth.verifyOtp({ phone: p, token, type: 'sms' });
  if (error) throw authError(error);
  emit();
}

// Imię (konto z numerem telefonu nie dostaje imienia z Google/Facebooka).
export async function setMyName(name: string) {
  await call('set_my_name', { p_name: name });
  emit();
}

// „Nie pamiętam hasła”: kod na e-mail → nowe hasło (bez otwierania linków w przeglądarce).
export async function sendPasswordReset(email: string) {
  await initBackend();
  if (!client) throw new ApiError('Zmiana hasła działa w aplikacji, nie w podglądzie.');
  const e = email.trim();
  if (!e.includes('@')) throw new ApiError('Wpisz adres e-mail.');
  const { error } = await client.auth.resetPasswordForEmail(e, { redirectTo: authRedirectUrl() });
  if (error) throw authError(error);
}

export async function resetPasswordWithCode(email: string, code: string, newPassword: string) {
  await initBackend();
  if (!client) throw new ApiError('Zmiana hasła działa w aplikacji, nie w podglądzie.');
  if (newPassword.length < 8) throw new ApiError('Hasło musi mieć co najmniej 8 znaków.');
  const token = cleanCode(code);
  if (token.length < 6) throw new ApiError('Wpisz kod z e-maila (6 cyfr).');
  const { error } = await client.auth.verifyOtp({ email: email.trim(), token, type: 'recovery' });
  if (error) throw authError(error);
  const { error: e2 } = await client.auth.updateUser({ password: newPassword });
  if (e2) throw authError(e2);
  emit();
}

// Zmiana hasła zalogowanego (także konto z Google/Facebooka może dodać hasło).
export async function changePassword(newPassword: string) {
  await initBackend();
  if (!client) throw new ApiError('Zmiana hasła działa w aplikacji, nie w podglądzie.');
  if (newPassword.length < 8) throw new ApiError('Hasło musi mieć co najmniej 8 znaków.');
  const { error } = await client.auth.updateUser({ password: newPassword });
  if (error) throw authError(error);
}

// Wylogowanie tylko na tym urządzeniu (domyślnie supabase-js wylogowuje WSZYSTKIE urządzenia tego konta —
// wylogowanie z tabletu wyrzucało też z telefonu).
export async function signOut() {
  if (client) await client.auth.signOut({ scope: 'local' });
  emit();
}

// Usunięcie konta (wymóg sklepów): baza odwołuje przyszłe wizyty i usuwa dane osobowe, potem wylogowanie.
// onDeleted: sprzątanie w telefonie zaraz po udanym usunięciu, zanim wylogowanie pokaże ekran logowania.
export async function deleteMyAccount(onDeleted?: () => Promise<void>) {
  await call('delete_my_account');
  await onDeleted?.();
  if (client) await client.auth.signOut({ scope: 'local' });
  emit();
}

// Konto zalogowanej osoby; pytaj dopiero, gdy savedUserId() mówi, że ktoś jest zalogowany.
let therapistId: string | null = null;
export async function fetchMe(): Promise<Me | null> {
  const me = await call<Me | null>('app_me');
  therapistId = me?.therapistId ?? null;
  return me;
}
/** Zalogowany masażysta: jego zapisy idą do bazy bez `id`, a na ekranie trzeba wiedzieć, czyją pozycję zmienić. */
export const myTherapistId = () => therapistId;
