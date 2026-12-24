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

// Zabiegi z prądem, impulsami lub ultradźwiękami rozpoznajemy po nazwie z cennika. Nie są dla każdego, a aplikacja nie pyta o zdrowie,
// więc takiego zabiegu nie da się zarezerwować samemu: umawia go obsługa przez telefon.
const DEVICES = ['bem', 'rem', 'tim'], DEVICE = /ultradźwi|elektrostym|elektroter|impuls|prąd/;
export function usesDevice(name: string): boolean {
  const n = name.toLowerCase();
  return DEVICE.test(n) || n.split(/[^0-9a-ząćęłńóśźż]+/).some((w) => DEVICES.includes(w));
}
export const BY_PHONE = 'Ten zabieg umawiamy przez telefon';
export const BY_PHONE_WHY = 'Zadzwoń, a sprawdzimy, czy jest dla Ciebie, i znajdziemy termin.';

/** Klient nie zaznaczył, że zna zasady: tytuł i treść komunikatu. */
export const RULES_MISSING: [string, string] = ['Potwierdź, że znasz zasady', 'Zaznacz zdanie nad przyciskiem rezerwacji. Masz wątpliwości, czy to dla Ciebie? Zadzwoń do nas.'];
export const RULES_LINK = 'Przeczytaj zasady bezpieczeństwa';
