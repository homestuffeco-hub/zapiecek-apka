// Zapamiętany wybór kolorów na tym urządzeniu: { owner: paleta właściciela z bazy, mine: własny wybór klienta }.
// Odczyt MUSI być synchroniczny (theme-boot działa przed wczytaniem ekranów): web — localStorage,
// telefon — mały plik w katalogu aplikacji (expo-file-system, textSync). Każdy błąd = brak zapisu (kolory domyślne).
import { Platform } from 'react-native';
import type { ThemeChoice } from './theme';

export type StoredTheme = { owner: ThemeChoice | null; mine: ThemeChoice | null };
const KEY = 'zapiecek.theme.v1';

function nativeFile() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { File, Paths } = require('expo-file-system') as typeof import('expo-file-system');
  return new File(Paths.document, 'zapiecek-theme.json');
}

function parse(raw: string | null | undefined): StoredTheme | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    if (!v || typeof v !== 'object') return null;
    return { owner: v.owner ?? null, mine: v.mine ?? null };
  } catch { return null; }
}

export function readThemeSync(): StoredTheme | null {
  try {
    if (Platform.OS === 'web') return parse(globalThis.localStorage?.getItem(KEY));
    const f = nativeFile();
    return f.exists ? parse(f.textSync()) : null;
  } catch { return null; }
}

// Zapis; zwraca true tylko wtedy, gdy da się go od razu odczytać (inaczej przeładowanie nic by nie dało).
export async function writeTheme(v: StoredTheme): Promise<boolean> {
  const raw = JSON.stringify(v);
  try {
    if (Platform.OS === 'web') globalThis.localStorage?.setItem(KEY, raw);
    else {
      const f = nativeFile();
      if (!f.exists) f.create();
      await f.write(raw);
    }
  } catch { return false; }
  const back = readThemeSync();
  return !!back && JSON.stringify(back) === raw;
}
