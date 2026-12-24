// Pliki, które aplikacja tworzy tylko po to, żeby je wysłać: lista klientów właściciela, a w starszych wersjach także pliki PDF.
// Znikają minutę po powrocie z okna wysyłania, a resztki (np. po zamknięciu aplikacji) przy następnym starcie.
import { Platform } from 'react-native';

type Gone = { exists: boolean; delete: () => void };
type Entry = { name: string };
const LATER_MS = 60_000; // aplikacja, która dostała plik, może go jeszcze czytać

const drop = (x: Gone) => { try { if (x.exists) x.delete(); } catch { /* zajęty plik zniknie przy następnym starcie */ } };
export const isSharedCsv = (name: string): boolean => /^klienci-zapiecek-[\d-]+\.csv$/.test(name);

/** Po wysłaniu: skasuj plik za chwilę. */
export function forgetFile(file: Gone, after = LATER_MS): void { setTimeout(() => drop(file), after); }

/** `print` = folder, do którego starsze wersje (expo-print) zapisywały PDF-y z danymi osób; `cache` = pamięć podręczna aplikacji. */
export function sweepShared({ print, cache }: { print: Gone; cache: { exists: boolean; list: () => Entry[] } }): void {
  drop(print);
  let files: Entry[] = [];
  try { files = cache.exists ? cache.list() : []; } catch { /* brak dostępu: nic nie kasujemy */ }
  files.filter((f) => isSharedCsv(f.name)).forEach((f) => drop(f as unknown as Gone));
}

/** Start aplikacji (app/_layout.tsx). Tylko telefon: w przeglądarce plik od razu trafia do pobranych. */
export function sweepSharedFiles(): void {
  if (Platform.OS === 'web') return;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Directory, Paths } = require('expo-file-system') as typeof import('expo-file-system');
    sweepShared({ print: new Directory(Paths.cache, 'Print'), cache: Paths.cache });
  } catch { /* sprzątanie nigdy nie zatrzymuje startu */ }
}
