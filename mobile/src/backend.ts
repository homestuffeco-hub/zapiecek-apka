// Jedno wejście do bazy dla całej aplikacji. Trzy tryby:
//  * live    — prawdziwa aplikacja (telefon / strona): Supabase przez supabase-js, logowanie, RLS,
//  * preview — podgląd na claude.ai: przeglądarka nie może łączyć się z Supabase (blokada w ramce),
//              więc te same funkcje bazy woła connector Supabase właściciela (SQL, jako właściciel bazy),
//  * demo    — brak połączenia: dane przykładowe w pamięci.
// Ekrany nie wiedzą, który tryb działa: wołają call('nazwa_funkcji', argumenty).
import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
import { Platform } from 'react-native';
import { PREVIEW_CONNECTOR, SUPABASE_KEY, SUPABASE_PROJECT_REF, SUPABASE_URL } from './config';

export type Mode = 'live' | 'preview' | 'demo';
export type Role = 'client' | 'staff' | 'external_therapist' | 'sauna_master' | 'admin';
export type Me = { id: string; email: string | null; fullName: string | null; role: Role; therapistId: string | null };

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
      },
    });
    client.auth.onAuthStateChange(() => emit());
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

export async function call<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  await initBackend();
  if (!FN_NAME.test(fn)) throw new ApiError('Nieprawidłowa nazwa funkcji');
  if (mode === 'live' && client) {
    const { data, error } = await client.rpc(fn, args);
    if (error) throw new ApiError(cleanMessage(error.message), error.code);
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
      throw new ApiError(cleanMessage(err.message ?? String(e)), err.code);
    }
    const rows = parseSqlRows(res);
    return (rows[0]?.r ?? null) as T;
  }
  throw new ApiError('Brak połączenia z bazą', 'demo');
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

// Komunikaty z bazy po ludzku: bez kodów i technicznych dopisków.
export function cleanMessage(msg: string): string {
  // „Failed to run sql query: ERROR:  P0001: Wpisz nazwę…\nCONTEXT: …” — także gdy całość jest zapisana w JSON (\n jako tekst)
  const m = msg.match(/ERROR:\s+(?:[0-9A-Z]{5}:\s+)?(.+?)(?:\\n|\n|"|$)/);
  let out = (m ? m[1] : msg).trim();
  try {
    const j = JSON.parse(out);
    if (j?.error?.message) out = cleanMessage(String(j.error.message));
  } catch {}
  if (/permission denied|42501/.test(out)) return 'Brak uprawnień do tej operacji.';
  if (/Failed to fetch|Network request failed|NetworkError/i.test(out)) return 'Brak połączenia z internetem. Spróbuj ponownie.';
  return out;
}

// ---------- logowanie (tylko tryb live) ----------
export async function getSession(): Promise<Session | null> {
  await initBackend();
  if (mode !== 'live' || !client) return null;
  const { data } = await client.auth.getSession();
  return data.session;
}

export async function signIn(email: string, password: string) {
  await initBackend();
  if (!client) throw new ApiError('Logowanie działa w aplikacji, nie w podglądzie.');
  const { error } = await client.auth.signInWithPassword({ email: email.trim(), password });
  if (error) {
    if (/Email not confirmed/i.test(error.message)) throw new ApiError('Najpierw potwierdź adres e-mail — kliknij link w wiadomości od nas.');
    if (/Invalid login credentials/i.test(error.message)) throw new ApiError('Zły e-mail albo hasło.');
    throw new ApiError(cleanMessage(error.message));
  }
  emit();
}

export async function signUp(email: string, password: string, fullName: string, consents?: Record<string, boolean>) {
  await initBackend();
  if (!client) throw new ApiError('Zakładanie konta działa w aplikacji, nie w podglądzie.');
  if (password.length < 8) throw new ApiError('Hasło musi mieć co najmniej 8 znaków.');
  const { data, error } = await client.auth.signUp({
    email: email.trim(), password, options: { data: { full_name: fullName.trim(), consents: consents ?? {} } },
  });
  if (error) {
    if (/already registered/i.test(error.message)) throw new ApiError('Konto z tym adresem już istnieje — zaloguj się.');
    throw new ApiError(cleanMessage(error.message));
  }
  emit();
  return { needsConfirmation: !data.session };
}

// Wylogowanie tylko na tym urządzeniu (domyślnie supabase-js wylogowuje WSZYSTKIE urządzenia tego konta —
// wylogowanie z tabletu wyrzucało też z telefonu).
export async function signOut() {
  if (client) await client.auth.signOut({ scope: 'local' });
  emit();
}

// Usunięcie konta (wymóg sklepów): baza odwołuje przyszłe wizyty i usuwa dane osobowe, potem wylogowanie.
export async function deleteMyAccount() {
  await call('delete_my_account');
  if (client) await client.auth.signOut({ scope: 'local' });
  emit();
}

export async function fetchMe(): Promise<Me | null> {
  if (mode !== 'live') return null;
  const s = await getSession();
  if (!s) return null;
  return call<Me | null>('app_me');
}
