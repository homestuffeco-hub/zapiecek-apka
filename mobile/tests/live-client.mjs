// Sztuczny klient Supabase do testów trybu live. Importuj PRZED modułami z src/ (te wczytuj przez `await import`).
import { register } from 'node:module';
globalThis.__STORE__ = new Map(); globalThis.__ALERTS__ = []; globalThis.__ASKS__ = [];
globalThis.fetch = () => { throw new Error('sieć zabroniona w teście'); };
register('./live-hooks.mjs', import.meta.url);

export const NETWORK = 'TypeError: fetch failed: java.net.UnknownHostException: Unable to resolve host';
export const NO_NETWORK = 'Brak połączenia z internetem. Spróbuj ponownie.';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Baza: answers[funkcja] = odpowiedź albo (argumenty) => odpowiedź; fail = funkcje bez sieci; hold[funkcja] = obietnica, na którą odpowiedź czeka. */
export const db = { answers: {}, fail: new Set(), offline: false, hold: {}, calls: [], pending: 0 };
export const count = (fn) => db.calls.filter((c) => c.fn === fn).length;
/** Zatrzymuje odpowiedzi tej funkcji; wynik = „puść dalej”. */
export function hold(fn) { let go; db.hold[fn] = new Promise((r) => { go = r; }); return () => { delete db.hold[fn]; go(); }; }
export async function idle() { do await sleep(15); while (db.pending); }

/** Zapisane logowanie: session = kto, error = nieudane odświeżenie, listener = zdarzenia supabase-js. */
export const auth = { session: null, error: null, listener: () => {} };
export const signIn = (id) => { auth.session = { access_token: 'x', user: { id } }; auth.error = null; };

let started; // przy uruchomieniu zapisane logowanie jest znane dopiero po chwili, a supabase-js wysyła dwa zdarzenia
globalThis.__FAKE__ = {
  auth: {
    onAuthStateChange(f) {
      auth.listener = f;
      started = (async () => { await sleep(5); if (auth.session) f('SIGNED_IN'); })();
      started.then(() => f('INITIAL_SESSION'));
    },
    async getSession() { await started; return { data: { session: auth.session }, error: auth.error }; },
    async signOut() { auth.session = null; auth.error = null; auth.listener('SIGNED_OUT'); return { error: null }; },
    async signInWithOAuth() { return { data: { url: 'https://example.com' }, error: null }; },
    startAutoRefresh() {}, stopAutoRefresh() {},
  },
  async rpc(fn, args) {
    db.calls.push({ fn, args }); db.pending += 1;
    try {
      const a = db.answers[fn], down = db.offline || db.fail.has(fn);
      const data = down ? null : structuredClone((typeof a === 'function' ? a(args) : a) ?? null);
      await db.hold[fn];
      return down ? { data: null, error: { message: NETWORK, code: '' } } : { data, error: null };
    } finally { db.pending -= 1; }
  },
};

let n = 0, bad = 0;
/** Każdy przypadek liczony osobno: jeden błąd nie zasłania następnych. */
export async function check(name, run) {
  n += 1;
  try { await run(); console.log('OK', n, name); } catch (e) { bad += 1; console.log('FAIL', n, name, '-', String(e.message).split('\n').slice(0, 6).join(' | ')); }
}
export function done() { console.log(`${n - bad}/${n} OK`); process.exit(bad ? 1 : 0); }
