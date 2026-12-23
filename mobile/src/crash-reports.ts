// Zgłaszanie awarii (EAS Observe): błędy aplikacji i awarie Androida widać na expo.dev → Observe → Errors.
//
// Wysyłamy tylko błędy. Statystyki szybkości (sampleRate 0) i zapis ruchu w sieci (networkTraces) są wyłączone.
// Bez zgody klienta moduł niczego nie zbiera i nie wysyła: tak ustawia go wtyczka w app.json (consent: not-granted).
// Zgodę daje i cofa przełącznik w Koncie (src/crash-consent.ts), zgodnie z polityką prywatności.
//
// expo-observe to moduł natywny: jest dopiero w APK nowszych niż 1.1.0. Ten sam kod trafia aktualizacją także na starsze
// telefony, a samo `import 'expo-observe'` bez modułu w środku wywraca aplikację przy starcie. Dlatego najpierw sprawdzamy,
// czy moduł jest, i dopiero wtedy go wczytujemy. NIE zamieniaj tego na zwykły import (pilnuje tests/release.test.mjs).
//
// Wczytywane jako pierwsze w index.js, żeby złapać też błędy przy starcie.
import { requireOptionalNativeModule } from 'expo';

type Observe = typeof import('expo-observe').Observe;

let observe: Observe | null = null;

// Warunek obejmuje całość, żeby budowanie strony i podglądu pominęło expo-observe.
if (process.env.EXPO_OS !== 'web') {
  try {
    if (requireOptionalNativeModule('ExpoObserve') && requireOptionalNativeModule('ExpoAppMetrics')) {
      const { Observe } = require('expo-observe') as typeof import('expo-observe');
      Observe.configure({ sampleRate: 0, errorSampleRate: 1, networkTraces: false });
      observe = Observe;
      // Moduł sam wysyła dopiero, gdy ktoś wyjdzie z aplikacji. Telefon, na którym pada ona przy każdym starcie, nie zgłosiłby nic.
      Observe.dispatchEvents().catch(() => {});
    }
  } catch {
    // zgłaszanie awarii nigdy nie może samo wywrócić aplikacji
  }
}

/** Czy ta wersja aplikacji umie zgłaszać awarie (moduł jest dopiero w pliku nowszym niż 1.1.0). */
export const crashReportsAvailable = (): boolean => observe !== null;

/** Zgoda klienta. Moduł zapamiętuje ją w telefonie; po cofnięciu przestaje zbierać i kasuje niewysłane raporty. */
export async function allowCrashReports(on: boolean): Promise<void> {
  await observe?.setConsent(on ? 'granted' : 'not-granted');
}

/**
 * Błąd, który aplikacja złapała sama (np. ekran „Coś poszło nie tak”).
 * Same zgłaszają się: błędy, których nikt nie złapał, i awarie Androida. NIE zgłaszają się: odrzucone obietnice (async bez
 * catch) i błędy połknięte przez catch. Nie włączaj zgłaszania wszystkich odrzuceń: w ich treści bywa telefon lub e-mail
 * (np. nieudane otwarcie `tel:` albo `mailto:`).
 */
export function reportError(error: unknown): void {
  try { observe?.reportError(error); } catch { /* jak wyżej */ }
}
