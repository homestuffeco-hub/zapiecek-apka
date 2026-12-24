// Pakiet: dwie rezerwacje zrobione razem (masaż i sauna albo wydarzenie). Co mówimy przy odwołaniu jednej z nich (0095). Czyste funkcje, test: tests/shop.test.mjs.
import { formatDateTime } from './slots';

/** Podpis części pakietu, gdy baza nie podaje nazwy promocji. */
export const PACKAGE = 'To pakiet: masaż + wejście na saunę';
/** Po odwołaniu części pakietu: co z drugą. */
export const packageDone = (byClient: boolean, owner: boolean) => (byClient ? 'Odwołane są obie części pakietu.'
  : `Druga część pakietu została. ${owner ? 'W planie dnia jest' : 'Właściciel dostał'} zadanie, żeby zapytać o nią klienta.`);
// We cancel one half of a package: what happens to the other half (0095, booking_package_info).
// The reception (0096) neither sets prices nor sees tasks, so the rest goes to the owner.
export type PackageOther = { promotion: string | null; other: string; start: string };
export const packageCancelText = (p: PackageOther, owner: boolean) =>
  `${p.promotion ? `To część promocji „${p.promotion}”` : PACKAGE}. Druga część: ${p.other}, ${formatDateTime(new Date(p.start))}.\n\n`
  + `My odwołujemy: druga część zostaje. ${owner ? 'Zapytaj klienta, czy ją zostawia, i ustal cenę. Zadanie o tym będzie w planie dnia.'
    : 'Właściciel dostanie zadanie, żeby zapytać o nią klienta i ustalić cenę.'}\n\nKlient zrezygnował: odwołają się obie części.`;
