// Co klient musi wiedzieć tuż przed rezerwacją: te same zasady co regulamin na stronie, punkty 5, 6, 9 i 13. Zmiana tam = zmiana tutaj.
// Czyste funkcje i teksty; wygląd w booking-terms-ui.tsx, test: tests/booking-terms.test.mjs.
import { formatPrice } from './catalog';

/** Napis na przycisku. Prawo wymaga jasnych słów o zapłacie, gdy klient bierze ją na siebie; karnet jest już opłacony,
 *  bezpłatne nic nie kosztuje, a bez ceny (null) rezerwacja jeszcze nie wiąże. `price` pominięte = klient jeszcze nie wybrał godziny. */
export function bookLabel({ price, pass }: { price?: number | null; pass?: boolean }): string {
  if (pass) return 'Rezerwuję · karnet';
  if (price === null || price === 0) return 'Rezerwuję';
  return `Rezerwuję z obowiązkiem zapłaty${price === undefined ? '' : ` · ${formatPrice(price)}`}`;
}

export const FIXED_DATE = 'Przy rezerwacji na konkretny dzień ustawowe 14 dni na odstąpienie od umowy nie działa. Zamiast niego obowiązują zasady odwołania.';
export const NO_PRICE_YET = 'Cenę dopiero podamy. Rezerwacja zacznie Cię wiązać, gdy się na nią zgodzisz. Chcesz zrezygnować? Odwołaj w Koncie albo zadzwoń do nas.';

// Zabiegi z prądem, impulsami lub ultradźwiękami rozpoznajemy po nazwie z cennika, więc nowy taki zabieg też dostanie pytanie.
const DEVICES = ['bem', 'rem', 'tim'], DEVICE = /ultradźwi|elektrostym|elektroter|impuls|prąd/;
export function usesDevice(name: string): boolean {
  const n = name.toLowerCase();
  return DEVICE.test(n) || n.split(/[^0-9a-ząćęłńóśźż]+/).some((w) => DEVICES.includes(w));
}
export const DEVICE_HEALTH = 'Nie mam rozrusznika serca ani innego wszczepionego urządzenia elektronicznego, nie jestem w ciąży, nie mam padaczki, zakrzepicy ani choroby nowotworowej';
export const DEVICE_IMPLANT = 'Masz metalowy implant lub endoprotezę? Najpierw zapytaj lekarza.';
export const DEVICE_MISSING: [string, string] = ['Ten zabieg nie jest dla każdego', 'Zaznacz potwierdzenie nad przyciskiem. Jeśli coś z tej listy Cię dotyczy, nie rezerwuj tego zabiegu. Zapytaj lekarza, czy możesz przyjść na zwykły masaż, albo zadzwoń do nas.'];
