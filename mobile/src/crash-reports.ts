// Zgłaszanie awarii (EAS Observe): błędy aplikacji i awarie Androida widać na expo.dev → Observe → Errors.
//
// Wysyłamy tylko błędy. Statystyki szybkości (sampleRate 0) i zapis ruchu w sieci (networkTraces) są wyłączone.
//
// expo-observe to moduł natywny: jest dopiero w APK nowszych niż 1.1.0. Ten sam kod trafia aktualizacją także na starsze
// telefony, a samo `import 'expo-observe'` bez modułu w środku wywraca aplikację przy starcie. Dlatego najpierw sprawdzamy,
// czy moduł jest, i dopiero wtedy go wczytujemy. NIE zamieniaj tego na zwykły import (pilnuje tests/release.test.mjs).
//
// Wczytywane jako pierwsze w index.js, żeby złapać też błędy przy starcie.
import { requireOptionalNativeModule } from 'expo';

type Observe = typeof import('expo-observe').Observe;

function start(): Observe | null {
  if (process.env.EXPO_OS === 'web') return null;
  try {
    if (!requireOptionalNativeModule('ExpoObserve') || !requireOptionalNativeModule('ExpoAppMetrics')) return null;
    const { Observe } = require('expo-observe') as typeof import('expo-observe');
    Observe.configure({ sampleRate: 0, errorSampleRate: 1, networkTraces: false });
    return Observe;
  } catch {
    return null; // zgłaszanie awarii nigdy nie może samo wywrócić aplikacji
  }
}

const observe = start();

/** Błąd, który aplikacja złapała sama (np. ekran „Coś poszło nie tak”). Pozostałe zgłaszają się bez naszego udziału. */
export function reportError(error: unknown): void {
  try { observe?.reportError(error); } catch { /* jak wyżej */ }
}
