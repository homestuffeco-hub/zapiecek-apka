// „Dodaj do kalendarza” u klienta: otwiera Kalendarz Google z wypełnionym wpisem, a klient sam go zapisuje. Aplikacja nie prosi o dostęp
// do jego konta i nie wie, czy wpis powstał, więc nie może go potem zmienić ani usunąć (mówi o tym CALENDAR_NOTE).
// Treść trafia do adresu linku: samo „Masaż” bez nazwy zabiegu (0095), bez imion, telefonu, ceny i uwag.
// Kalendarz robota i masażysty to co innego: src/calendar.ts. Test: tests/calendar-link.test.mjs.
import { router } from 'expo-router';
import { Linking } from 'react-native';
import { getConfig } from './app-config';
import { ADDRESS } from './config';
import type { MyRental } from './rental';
import { getSessionState, type MyBooking } from './session';
import { formatDateTime, formatTime } from './slots';
import { notify } from './ui';

export type Term = { title: string; start: Date; end: Date };
export const CALENDAR_NOTE = 'Wpis w Twoim kalendarzu nie zmieni się sam po odwołaniu albo zmianie terminu.';

const term = (title: string, start: Date | null, end: Date | null, now: Date): Term | null =>
  (start && end && start > now && end > start ? { title, start, end } : null);

/** Termin wizyty do wpisania w kalendarz; null = bez przycisku (czeka na potwierdzenie, już się zaczęła albo brak godzin). */
export const visitTerm = (b: MyBooking, now = new Date()): Term | null => (b.status !== 'confirmed' ? null
  : term(b.kind === 'masaz' ? 'Masaż' : b.service ?? 'Wieczór w saunie', b.start ? new Date(b.start) : null, b.end ? new Date(b.end) : null, now));

/** Wynajem dopiero po zatwierdzeniu: wcześniej to tylko prośba o termin. */
export const rentalTerm = (r: MyRental, now = new Date()): Term | null =>
  (r.status === 'accepted' ? term('Wynajem na wyłączność', r.start, r.end, now) : null);

// Czas UTC z „Z” na końcu wskazuje jedną chwilę: kalendarz pokaże polską godzinę także po zmianie czasu i na telefonie w innej strefie.
const stamp = (d: Date) => d.toISOString().replace(/[-:]|\.\d{3}/g, '');

/** Adres `calendar/render` (a nie `r/eventedit`), bo tylko on otwiera nowy wpis także w aplikacji Kalendarz na Androidzie. */
export function calendarUrl(t: Term): string {
  const name = getConfig().brand.name;
  const fields = { action: 'TEMPLATE', text: `${t.title} · ${name}`, dates: `${stamp(t.start)}/${stamp(t.end)}`,
    location: `${name}, ${ADDRESS}`, details: 'Zmiany i odwołanie w aplikacji Sauna Zapiecek.' };
  return `https://calendar.google.com/calendar/render?${Object.entries(fields).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}`;
}

export function addToCalendar(t: Term) {
  Linking.openURL(calendarUrl(t)).catch(() => notify('Nie udało się otworzyć Kalendarza Google',
    `Wpisz ten termin samodzielnie: ${t.title}, ${formatDateTime(t.start)}–${formatTime(t.end)}.`));
}

/** Okienko po udanej rezerwacji. Wizyty szuka na świeżej liście po numerze, bo o tej samej porze klient może mieć też starszą.
 *  Nowej nie ma na liście albo czeka na potwierdzenie = zwykłe okienko bez przycisku.
 *  Pakiet ma dwa terminy, a okienko znika po pierwszym dotknięciu, dlatego prowadzi do Konta: tam każda część ma swój przycisk. */
export function notifyBooked(title: string, message: string, ids: (string | null | undefined)[]) {
  const terms = getSessionState().bookings.filter((b) => ids.includes(b.id)).flatMap((b) => visitTerm(b) ?? []);
  if (!terms.length) return notify(title, message);
  if (terms.length === 1) return notify(title, message, { label: 'Dodaj do kalendarza', note: CALENDAR_NOTE, onPress: () => addToCalendar(terms[0]) });
  notify(title, message, { label: 'Otwórz Konto', note: 'Oba terminy dodasz do kalendarza w Koncie, w „Moich wizytach”.', onPress: () => router.push('/konto') });
}
