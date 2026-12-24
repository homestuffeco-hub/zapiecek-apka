// Pasek z przyciskami na dole telefonu (Android): ciemny przy ciemnych kolorach, jasny przy jasnych i w Panelu.
// Bez tego system rysuje go zawsze na jasno, także pod ciemnym ekranem.
//
// expo-navigation-bar to moduł natywny: jest dopiero w plikach aplikacji od 1.2.0, a zwykły import bez modułu w środku
// wywraca starszą aplikację przy starcie. Dlatego najpierw sprawdzamy, czy jest. Pilnuje tego tests/status-bar.test.mjs.
import { requireOptionalNativeModule } from 'expo';

type SetStyle = (style: 'light' | 'dark') => void;

let setStyle: SetStyle | null = null;

if (process.env.EXPO_OS === 'android') {
  try {
    if (requireOptionalNativeModule('ExpoNavigationBar')) {
      setStyle = (require('expo-navigation-bar') as typeof import('expo-navigation-bar')).NavigationBar.setStyle;
    }
  } catch {
    // kolor paska nigdy nie może wywrócić aplikacji
  }
}

/** Kolor przycisków, tak samo jak ikonek na górze: 'light' = jasne przyciski na ciemnym pasku. */
export function setNavBarStyle(style: 'light' | 'dark'): void {
  try { setStyle?.(style); } catch { /* jak wyżej */ }
}
