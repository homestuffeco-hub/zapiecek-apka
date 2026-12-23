// Numer zapisu (0090): sprzedaż, zamówienie, odbicie wejścia i realizacja bonu idą do bazy z numerem nadanym przez telefon.
// Gdy sieć padnie w trakcie, nie wiadomo, czy baza zdążyła zapisać. Ponowienie z tym samym numerem niczego nie powtórzy.
import { ApiError } from './backend';

/** Losowy uuid v4. To tylko znacznik zapisu, nie sekret, więc Math.random wystarcza. */
export const uuid4 = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
  const r = Math.floor(Math.random() * 16);
  return (c === 'x' ? r : (r & 3) | 8).toString(16);
});

export const UNSURE = 'Nie wiemy, czy się zapisało. Sprawdź na liście. Możesz też spróbować jeszcze raz: bez zmian w formularzu nie zrobi się podwójnie.';
/** Tytuł okienka z błędem: przy zerwanej sieci nie twierdzimy, że się nie udało. */
export const failTitle = (e: unknown, title = 'Nie udało się') => ((e as ApiError)?.code === 'unsure' ? 'Brak połączenia' : title);

/**
 * Jeden na otwarty formularz: `const [once] = useState(newSaver)`, potem `once(dane, (requestId) => zapis(…, requestId))`.
 * Te same dane po błędzie = ten sam numer. Zmienione dane albo udany zapis = nowy numer (następna taka sama sprzedaż to nowa sprzedaż).
 *
 * `check`: gdzie historia oddaje numery (karnet, bon), po zerwanej sieci od razu ją czytamy. Numer w niej jest = zapis doszedł, null = nie wiadomo.
 * `seen`: numery z historii, którą widać na ekranie. Zapis, który już widać, jest załatwiony, więc następne dotknięcie to nowe wejście.
 */
type Known<T> = { check?: (requestId: string) => Promise<T | null>; seen?: (string | null | undefined)[] };
export function newSaver() {
  let last: { key: string; id: string } | null = null;
  return async <T>(data: unknown, save: (requestId: string) => Promise<T>, { check, seen }: Known<T> = {}): Promise<T> => {
    const key = JSON.stringify(data);
    if (last?.key !== key || seen?.includes(last.id)) last = { key, id: uuid4() };
    const { id } = last;
    try {
      const r = await save(id);
      last = null;
      return r;
    } catch (e) {
      if (!(e instanceof ApiError && e.code === 'network')) throw e;
      const saved = check ? await check(id).catch(() => null) : null;
      if (saved) { last = null; return saved; }
      throw new ApiError(UNSURE, 'unsure');
    }
  };
}
