// Co klient musi wiedzieć tuż przed rezerwacją: te same zasady co regulamin na stronie, punkty 5, 6, 9 i 13. Zmiana tam = zmiana tutaj.
// Czyste funkcje i teksty; wygląd w booking-terms-ui.tsx, test: tests/booking-terms.test.mjs.
import { formatPrice, type Service, type Therapist } from './catalog';
import { norm } from './panel-layout';

/** Napis na przycisku. Prawo wymaga jasnych słów o zapłacie, gdy klient bierze ją na siebie; karnet jest już opłacony,
 *  bezpłatne nic nie kosztuje, a bez ceny (null) rezerwacja jeszcze nie wiąże. `price` pominięte = klient jeszcze nie wybrał godziny. */
export function bookLabel({ price, pass }: { price?: number | null; pass?: boolean }): string {
  if (pass) return 'Rezerwuję · karnet';
  if (price === null || price === 0) return 'Rezerwuję';
  return `Rezerwuję z obowiązkiem zapłaty${price === undefined ? '' : ` · ${formatPrice(price)}`}`;
}

export const FIXED_DATE = 'Przy rezerwacji na konkretny dzień ustawowe 14 dni na odstąpienie od umowy nie działa. Zamiast niego obowiązują zasady odwołania.';
export const NO_PRICE_YET = 'Cenę dopiero podamy. Rezerwacja zacznie Cię wiązać, gdy się na nią zgodzisz. Chcesz zrezygnować? Odwołaj w Koncie albo zadzwoń do nas.';

// Zabiegi z prądem, impulsami lub ultradźwiękami rozpoznajemy po nazwie i opisie (w cenniku bywa samo „Kark i barki”, a o prądzie mówi
// dopiero opis). Nie są dla każdego, a aplikacja nie pyta o zdrowie, więc takiego zabiegu nie da się zarezerwować samemu:
// umawia go obsługa przez telefon. Porównujemy bez polskich znaków, bo „ultradzwieki” to też ultradźwięki.
// „Elektronika w szatni”, „elektroniczny bilet” i „elektrolity” to nie zabieg, a „elektroniczny masażer” tak. Ten sam wzór jest w bazie (uses_device, 0098): zmieniaj oba naraz.
const DEVICES = ['bem', 'rem', 'tim', 'tens', 'ems'], DEVICE = new RegExp('ultradzwi|elektro(?!nik|nicz|lit(?!ycz))|mikroprad|impuls|galwan|(?:^|[^a-z])prad(?:y|u|em|ow|ami|zie)?(?![a-z])'
  + '|elektroniczn(?:[a-z]* (?:stymul|akupunkt)|(?!ie)[a-z]* masaz)|(?:stymul|akupunkt)[a-z]* elektroniczn'
  + '|masaz(?:e|er[a-z]*)? elektr(?:yczn|oniczn)|masaz[a-z]* elektr(?:yczn|oniczn)(?:ego|ym|ych)');
export function usesDevice(words: string): boolean {
  const n = norm(words);
  return DEVICE.test(n) || n.split(/[^0-9a-z]+/).some((w) => DEVICES.includes(w));
}
/** Czy masaż umawiamy tylko przez telefon; liczą się też własne opisy osób, które go robią (0058). */
export const phoneOnly = (s: Service, doers: Therapist[]): boolean =>
  usesDevice([s.name, s.short, s.description, ...doers.flatMap((t) => [t.texts?.[s.id]?.short, t.texts?.[s.id]?.description])].join(' '));
export const BY_PHONE = 'Ten zabieg umawiamy przez telefon';
export const BY_PHONE_WHY = 'Zadzwoń, a sprawdzimy, czy jest dla Ciebie, i znajdziemy termin.';
/** Dla właściciela i masażysty, w formularzu masażu. */
export const BY_PHONE_HINT = 'W nazwie lub opisie jest prąd, impulsy albo ultradźwięki, więc klient umówi ten masaż tylko przez telefon.';
export const BY_PHONE_PROMO = 'To zabieg z prądem albo ultradźwiękami. Klient nie zarezerwuje tej promocji w aplikacji: zobaczy prośbę, żeby zadzwonić.';
/** Zamiast numeru, gdy właściciel go nie podał. */
export const BY_PHONE_NO_NUMBER = 'Zapytaj o ten zabieg na miejscu.';

/** Klient nie zaznaczył, że zna zasady: tytuł i treść komunikatu. */
export const RULES_MISSING: [string, string] = ['Potwierdź, że znasz zasady', 'Zaznacz zdanie nad przyciskiem rezerwacji. Masz wątpliwości, czy to dla Ciebie? Najpierw zapytaj lekarza.'];
export const RULES_LINK = 'Przeczytaj zasady bezpieczeństwa';
