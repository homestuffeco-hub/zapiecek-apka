// Własny link do rezerwacji „u Ani” (edycja na maxa, M7): masażysta wkleja go na Instagram albo wysyła klientowi.
// Strona site/u/ otwiera aplikację od razu na tej osobie (saunazapiecek://masaz?t=…), a bez aplikacji prowadzi do /pobierz/.
// Czyste funkcje bez React i bez react-native (udostępnianie robi ekran) — test: tests/booking-link.test.mjs.

export const SITE_URL = 'https://sauna-zapiecek.expo.app';
export const APP_SCHEME = 'saunazapiecek';

export type LinkTarget = { id: string; name: string };

/** Link do wklejenia (https, działa wszędzie): /u/?t=<id masażysty>&n=<imię do napisu na stronie>. */
export function bookingLink(t: LinkTarget): string {
  const name = t.name.trim().slice(0, 40);
  return `${SITE_URL}/u/?t=${encodeURIComponent(t.id)}${name ? `&n=${encodeURIComponent(name)}` : ''}`;
}

/** Link prosto do aplikacji (schemat z app.json): ekran Masaż z wybraną osobą. */
export const appLink = (t: Pick<LinkTarget, 'id'>) => `${APP_SCHEME}://masaz?t=${encodeURIComponent(t.id)}`;

/** Tekst do udostępnienia: zdanie z linkiem. Imię w miejscowniku pisze sam masażysta, więc zostaje „u: Ania”. */
export const shareText = (t: LinkTarget) => `Umów się na masaż w Saunie Zapiecek u: ${t.name.trim()}\n${bookingLink(t)}`;
