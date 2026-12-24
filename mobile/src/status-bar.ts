// Kolor godziny, zasięgu i baterii na górze telefonu. Ekrany obsługi (kolory `A` z src/admin-ui.tsx) są zawsze jasne,
// więc ikonki muszą tam być ciemne bez względu na paletę klienta. Listy pilnuje tests/status-bar.test.mjs.
const STAFF = new Set([
  'admin', 'panel', 'cennik', 'ceny-dni', 'moi-klienci', 'moj-kalendarz', 'moj-masaz', 'moja-promocja', 'moje-bony', 'moje-dukaty',
  'moje-karnety', 'moje-promocje', 'moje-wiadomosci', 'plan', 'profil', 'przerwy', 'utarg', 'wizyta', 'wolne',
]);

/** `segments` z expo-routera, np. ['admin', 'bony'] albo ['(tabs)', 'panel']. */
export function isStaffScreen(segments: readonly string[]): boolean {
  const first = segments.find((s) => !s.startsWith('('));
  return first != null && STAFF.has(first);
}

export function barStyle(segments: readonly string[], darkPalette: boolean): 'light' | 'dark' {
  return darkPalette && !isStaffScreen(segments) ? 'light' : 'dark';
}
