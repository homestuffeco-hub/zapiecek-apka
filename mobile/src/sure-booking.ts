// Rezerwacja wysłana, a odpowiedź nie wróciła, bo padła sieć: baza mogła ją przyjąć. „Nie udało się” skłaniałoby do drugiej rezerwacji,
// więc najpierw sprawdzamy listę moich wizyt. Używają tego Masaż, Wydarzenia i Promocja. Ten sam kłopot przy innych zapisach
// (zapłata bonem i dukatami, odwołanie, prośba o wynajem) rozwiązuje sureWrite z backend.ts.
import { reloadAvailability } from './availability';
import { ApiError, refreshed } from './backend';
import { reloadEvents } from './sauna';
import { freshBookings, getSessionState, refreshBookings, type MyBooking } from './session';

export const UNSURE = 'Nie wiemy, czy rezerwacja się zapisała. Sprawdź w Koncie, zanim zarezerwujesz drugi raz.';
/** Tytuł komunikatu po nieudanym zapisie; treść = message błędu. */
export const failTitle = (e: unknown, title = 'Nie udało się zarezerwować') => ((e as ApiError).code === 'unsure' ? 'Brak połączenia' : title);

/** Wizyta z listy moich wizyt zaczyna się dokładnie o tej porze. */
export const startsAt = (b: MyBooking, start: Date | null | undefined) => !!b.start && !!start && Date.parse(b.start) === +start;

/** `send` = zapis w bazie. Gdy padnie na nim sieć, a na świeżej liście jest nowa wizyta pasująca do `mine`, wynikiem jest `fromList` (zwykły sukces);
 *  gdy jej nie ma albo listy nie da się wczytać, błąd UNSURE. Odmowa bazy (np. zajęty termin) przechodzi bez zmian. */
export async function sureBooking<T>(send: () => Promise<T>, mine: (b: MyBooking) => boolean, fromList: (b: MyBooking) => T): Promise<T> {
  const before = new Set(getSessionState().bookings.map((b) => b.id));
  try {
    return await send();
  } catch (e) {
    if ((e as ApiError).code !== 'network') throw e;
    // także wolne terminy: ten jeden może być już zajęty
    await Promise.all([refreshBookings(), refreshed(reloadAvailability(), reloadEvents())]);
    const found = getSessionState().bookings.find((b) => !before.has(b.id) && mine(b));
    if (found) return fromList(found);
    throw new ApiError(UNSURE, 'unsure');
  }
}

/** Ta wizyta w bazie teraz; null = nie ma jej na liście (odwołana). */
export const freshVisit = async (id: string) => (await freshBookings()).find((b) => b.id === id) ?? null;
