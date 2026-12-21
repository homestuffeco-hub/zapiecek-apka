// Mała pamięć podręczna czytana SYNCHRONICZNIE przy starcie (jak zapamiętane kolory w theme-store): na webie localStorage,
// na telefonie plik w katalogu aplikacji (expo-file-system, textSync). Dzięki niej nazwy zakładek, marka i przełączniki
// właściciela są widoczne od pierwszego rysowania ekranu, a nie dopiero po odpowiedzi bazy. Każdy błąd = brak zapisu.
import { Platform } from 'react-native';

function nativeFile(name: string) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { File, Paths } = require('expo-file-system') as typeof import('expo-file-system');
  return new File(Paths.document, `zapiecek-${name}.json`);
}
const webKey = (name: string) => `zapiecek.${name}.v1`;

export function readBootJson<T>(name: string): T | null {
  try {
    let raw: string | null | undefined;
    if (Platform.OS === 'web') raw = globalThis.localStorage?.getItem(webKey(name));
    else { const f = nativeFile(name); raw = f.exists ? f.textSync() : null; }
    if (!raw) return null;
    const v = JSON.parse(raw);
    return v && typeof v === 'object' ? (v as T) : null;
  } catch { return null; }
}

export async function writeBootJson(name: string, value: unknown): Promise<boolean> {
  try {
    const raw = JSON.stringify(value);
    if (Platform.OS === 'web') globalThis.localStorage?.setItem(webKey(name), raw);
    else {
      const f = nativeFile(name);
      if (!f.exists) f.create();
      await f.write(raw);
    }
    return true;
  } catch { return false; }
}
