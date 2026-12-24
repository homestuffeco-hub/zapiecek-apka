// Pamięć logowania na tym telefonie: którą drogą i na jakie konto ktoś się ostatnio logował.
// Każda droga (Facebook, Google, telefon, e-mail) może być innym kontem — gdy klient wybiera inną drogę niż ostatnio,
// ostrzegamy PRZED logowaniem, a jeśli i tak powstało nowe, puste konto — PO logowaniu proponujemy powrót do poprzedniego.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { deleteMyAccount, signInWithProvider, type LoginMethod, type Me } from './backend';
import { confirmAsk, notify } from './ui';

// returned: klient wrócił stąd do poprzedniego konta; jeśli i tak znowu powstanie nowe, drugi raz tego nie proponujemy
export type LoginMemory = { userId: string; method: LoginMethod; name: string | null; hint: string | null; returned?: boolean };
const KEY = 'zapiecek.login.v1';

export const METHOD_LABEL: Record<LoginMethod, string> = { facebook: 'Facebook', google: 'Google', phone: 'telefon', email: 'e-mail' };
/** Czy pokazać ten sposób logowania. Bez odpowiedzi z serwera (brak sieci) zostają drogi, które działają zawsze;
 *  numer telefonu tylko wtedy, gdy serwer potwierdzi, że jest włączony. */
export function canUse(m: LoginMethod, enabled: Partial<Record<string, boolean>> | null): boolean {
  if (!enabled || !Object.keys(enabled).length) return m !== 'phone';
  return m === 'email' ? enabled.email !== false : !!enabled[m];
}
// „przez Facebooka”, „przez Google”, „numerem telefonu”, „e-mailem”
export const viaText = (m: LoginMethod) => ({ facebook: 'przez Facebooka', google: 'przez Google', phone: 'numerem telefonu', email: 'e-mailem' })[m];

export async function readMemory(): Promise<LoginMemory | null> {
  try {
    const raw = Platform.OS === 'web' ? globalThis.localStorage?.getItem(KEY) ?? null : await AsyncStorage.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw);
    if (v && v.method === 'whatsapp') v.method = 'phone'; // zapis sprzed 11.12.2026
    return v && typeof v.userId === 'string' && v.method in METHOD_LABEL ? v as LoginMemory : null;
  } catch { return null; }
}
async function writeMemory(v: LoginMemory) {
  try {
    const raw = JSON.stringify(v);
    if (Platform.OS === 'web') globalThis.localStorage?.setItem(KEY, raw); else await AsyncStorage.setItem(KEY, raw);
  } catch { /* brak zapisu = bez ostrzeżeń, logowanie działa dalej */ }
}
/** Po usunięciu konta: telefon nie pamięta imienia, adresu ani drogi logowania osoby, której już nie ma. */
export async function forgetLogin() {
  pending = null;
  try {
    if (Platform.OS === 'web') globalThis.localStorage?.removeItem(KEY); else await AsyncStorage.removeItem(KEY);
  } catch { /* konto i tak jest usunięte */ }
}

// „a***@gmail.com” albo „+48 *** *** 200” — żeby klient poznał swoje konto, ale obcy nie odczytał adresu.
export function maskHint(me: Pick<Me, 'email' | 'phone'>): string | null {
  if (me.email) { const [u, d] = me.email.split('@'); return `${u.slice(0, 1)}***@${d}`; }
  if (me.phone) return `${me.phone.slice(0, 3)} *** *** ${me.phone.slice(-3)}`;
  return null;
}
const methodFrom = (me: Me): LoginMethod => {
  const m = me.methods ?? [];
  if (m.includes('facebook')) return 'facebook';
  if (m.includes('google')) return 'google';
  if (m.includes('phone')) return 'phone';
  return 'email';
};

// Droga, którą klient właśnie wybrał (ustawia ekran logowania przed logowaniem).
let pending: LoginMethod | null = null;
export const setPendingMethod = (m: LoginMethod) => { pending = m; };

// Przed logowaniem inną drogą niż ostatnio: pytanie. true = klient chce tej drogi; false = zostaje na ekranie
// (poprzednia droga jest tam zaznaczona „ostatnio”).
export async function confirmMethod(m: LoginMethod): Promise<boolean> {
  const mem = await readMemory();
  if (!mem || mem.method === m) return true;
  return new Promise((resolve) => {
    confirmAsk(`Ostatnio logowałeś się tu ${viaText(mem.method)}`,
      `${mem.name ? `${mem.name}${mem.hint ? ` (${mem.hint})` : ''}. ` : ''}Twoje wizyty, karnety i bony są na tamtym koncie. `
        + `Jeśli teraz wejdziesz ${viaText(m)} na inny adres, powstanie drugie, osobne konto. Czy tego chcesz?`,
      `Tak, ${viaText(m)}`, () => resolve(true), () => resolve(false));
  });
}

// Po wczytaniu konta (session.ts). Tylko po świeżym logowaniu na tym telefonie: jeśli powstało NOWE konto,
// a ostatnio był tu ktoś na innym koncie — propozycja powrotu (nowe, puste konto usuwamy).
export async function afterLogin(me: Me | null) {
  if (!me) return;
  const mem = await readMemory();
  const justLoggedIn = pending;
  pending = null;
  const method = justLoggedIn ?? (mem?.userId === me.id ? mem.method : methodFrom(me));
  const now: LoginMemory = { userId: me.id, method, name: me.fullName ?? null, hint: maskHint(me) };
  const fresh = !!me.createdAt && Date.now() - Date.parse(me.createdAt) < 10 * 60_000;
  // mem.returned: poprzedniego konta pod tą drogą już nie ma (np. usunięte na innym telefonie), więc powrót kręciłby się w kółko
  if (!justLoggedIn || !mem || mem.userId === me.id || !fresh || mem.returned) { await writeMemory(now); return; }
  const prev = mem;
  confirmAsk('To jest nowe konto',
    `Wszedłeś ${viaText(method)} i powstało nowe, puste konto. Twoje poprzednie konto `
      + `(${viaText(prev.method)}${prev.name ? `, ${prev.name}` : ''}) ma Twoje wizyty, karnety i bony. Wrócić do niego?`,
    'Wróć do poprzedniego', async () => {
      try {
        await deleteMyAccount(); // nowe konto jest puste — usuwamy, żeby nie było dwóch
        await writeMemory({ ...prev, returned: true });
        if (prev.method === 'google' || prev.method === 'facebook') { setPendingMethod(prev.method); await signInWithProvider(prev.method); }
        else notify(`Zaloguj się ${viaText(prev.method)}`, 'Wybierz tę samą drogę co ostatnio — jest zaznaczona na ekranie logowania.');
      } catch (e) {
        notify('Nie udało się', (e as Error).message);
      }
    },
    () => { writeMemory(now); });
}
