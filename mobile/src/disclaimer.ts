// Zastrzeżenie „nie jesteśmy lekarzami”: jedyne miejsce z tymi słowami w aplikacji. Ma być zawsze, więc nie ma go w Panelu
// (bez pola i bez przełącznika). Te same teksty są na stronie, w site/ i w tools/site-download.mjs: zmiana tutaj = zmiana tam.
// Wygląd: disclaimer-ui.tsx. Tego, że nie zniknie z ekranów ani ze strony, pilnuje tests/disclaimer.test.mjs.
export const WARNING = 'UWAGA!';
/** Treść dużej ramki, wszędzie ta sama. Brzmienie ustalone 24.12.2026: nie skracaj i nie przestawiaj zdań. */
export const WARNING_TEXT = 'Masaże relaksacyjne i sauna służą odpoczynkowi. Nie są świadczeniami zdrowotnymi i nie zastępują diagnozy, leczenia ani rehabilitacji. Nie jesteśmy lekarzami i nie udzielamy porad lekarskich. Jeśli jesteś w ciąży, chorujesz, przyjmujesz leki lub masz wątpliwości co do swojego zdrowia, przed wizytą zapytaj lekarza. Ta informacja nie ogranicza Twoich praw ani naszej odpowiedzialności według prawa.';
/** Krótka linia: przy rezerwacji, masażach, artykułach i na forum. */
export const NOT_DOCTORS_LINE = 'Masaże relaksacyjne i sauna służą odpoczynkowi, nie leczeniu. Nie jesteśmy lekarzami. W razie wątpliwości zapytaj lekarza.';
