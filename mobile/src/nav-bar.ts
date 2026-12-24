// Pasek z przyciskami na dole telefonu (Android): ciemny przy ciemnych kolorach, jasny przy jasnych i w Panelu.
// Bez tego system rysuje go zawsze na jasno, także pod ciemnym ekranem.
//
// Moduł natywny jest dopiero w plikach aplikacji od 1.2.0, więc najpierw sprawdzamy, czy jest.
// Wołamy go wprost, a nie przez bibliotekę expo-navigation-bar: ona pamięta ostatni kolor i tego samego drugi raz nie
// ustawia. Android potrafi jednak utworzyć okno od nowa (np. przy powrocie z logowania Google) i wtedy przyciski
// zostawały białe na białym. Pilnuje tego tests/status-bar.test.mjs.
import { requireOptionalNativeModule } from 'expo';

type NavBarModule = { setStyle: (style: 'light' | 'dark') => Promise<void> };

let bar: NavBarModule | null = null;

if (process.env.EXPO_OS === 'android') {
  try { bar = requireOptionalNativeModule<NavBarModule>('ExpoNavigationBar'); } catch { /* kolor paska nigdy nie może wywrócić aplikacji */ }
}

/** Kolor przycisków, tak samo jak ikonek na górze: 'light' = jasne przyciski na ciemnym pasku. */
export function setNavBarStyle(style: 'light' | 'dark'): void {
  try { bar?.setStyle(style)?.catch(() => {}); } catch { /* jak wyżej */ }
}
