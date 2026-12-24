// Zastrzeżenie „nie jesteśmy lekarzami”: jedyne miejsce z tymi słowami w aplikacji. Ma być zawsze, więc nie ma go w Panelu
// (bez pola i bez przełącznika). Te same teksty są na stronie, w site/ i w tools/site-download.mjs: zmiana tutaj = zmiana tam.
// Wygląd: disclaimer-ui.tsx. Tego, że nie zniknie z ekranów ani ze strony, pilnuje tests/disclaimer.test.mjs.
export const WARNING = 'UWAGA!';
export const NOT_DOCTORS = 'Nie jesteśmy lekarzami i nie udzielamy porad lekarskich.';
/** Treść dużej ramki; `where` = o czyich informacjach mowa (strona ma „na tej stronie i w aplikacji”). */
export const warningText = (where = 'w aplikacji') =>
  `Masaże i sauna służą odpoczynkowi. Nie są świadczeniami zdrowotnymi i nie zastępują leczenia ani wizyty u lekarza. Informacje ${where} są ogólne. Jeśli jesteś w ciąży, chorujesz, bierzesz leki lub masz wątpliwości, najpierw zapytaj lekarza.`;
/** Krótka linia: przy rezerwacji, masażach, artykułach i na forum. */
export const NOT_DOCTORS_LINE = `${NOT_DOCTORS} Masaże i sauna służą odpoczynkowi, nie leczeniu.`;
