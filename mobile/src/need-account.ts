// Zanim klient coś zarezerwuje, kupi albo napisze: czy jest konto. Logowanie jest, a konta nie udało się wczytać (brak sieci) to nie
// wylogowanie, więc zamiast „Zaloguj się” mówimy „Brak połączenia” i wczytujemy konto jeszcze raz.
import { router } from 'expo-router';
import { accountMissing, getSessionState, retry } from './session';
import { notify } from './ui';

/** true = zatrzymaj, klient już wie dlaczego. `why`: zdanie dla niezalogowanego. */
export function needAccount(why: string): boolean {
  const s = getSessionState();
  if (s.mode !== 'live' || s.me) return false;
  if (accountMissing(s)) {
    retry().catch(() => {}); // wynik widać w Koncie i przy następnym dotknięciu
    notify('Brak połączenia', 'Nie udało się wczytać Twojego konta. Sprawdź internet i spróbuj jeszcze raz.');
  } else {
    notify('Zaloguj się', why);
    router.push('/konto');
  }
  return true;
}
