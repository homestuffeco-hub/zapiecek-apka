// Zgoda na raporty o awariach: przełącznik w Koncie, domyślnie wyłączony. Moduł zna zgodę, ale nie umie jej oddać, więc
// to, co pokazuje przełącznik, trzymamy obok.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { allowCrashReports } from './crash-reports';

const KEY = 'zapiecek.crashReports.v1';

export async function readCrashConsent(): Promise<boolean> {
  try { return (await AsyncStorage.getItem(KEY)) === '1'; } catch { return false; }
}

/** Kolejność ma znaczenie: przełącznik nigdy nie może pokazywać „wyłączone”, gdy raporty wychodzą. */
export async function setCrashConsent(on: boolean): Promise<void> {
  if (!on) {
    await allowCrashReports(false);
    await AsyncStorage.removeItem(KEY);
    return;
  }
  await AsyncStorage.setItem(KEY, '1');
  try {
    await allowCrashReports(true);
  } catch (e) {
    await AsyncStorage.removeItem(KEY).catch(() => {});
    throw e;
  }
}
