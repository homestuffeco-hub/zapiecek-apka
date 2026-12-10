// Porównywanie numerów wersji aplikacji („1.2.0” vs „1.10”) i decyzja, czy poprosić o nową wersję.
// Czysta logika bez React Native — testy: tests/version.test.mjs.

/** < 0 gdy a starsza niż b, 0 gdy równe, > 0 gdy a nowsza. Brakujące części = 0, śmieci = 0. */
export function cmpVersion(a: string, b: string): number {
  const pa = String(a).split('.').map((x) => parseInt(x, 10) || 0);
  const pb = String(b).split('.').map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/** Plik `app-version.json` na stronie www (publikuje go tools/site-download.mjs). */
export type AppVersionInfo = { latest: string; min: string; url: string; page?: string; date?: string };

export type VersionAdvice = 'ok' | 'suggest' | 'required';

/** required — zainstalowana wersja jest starsza niż minimalna; suggest — jest nowsza do pobrania. */
export function versionAdvice(installed: string | undefined | null, info: Partial<AppVersionInfo> | null | undefined): VersionAdvice {
  if (!installed || !info || typeof info.latest !== 'string' || typeof info.url !== 'string' || !/^https:\/\//.test(info.url)) return 'ok';
  if (typeof info.min === 'string' && cmpVersion(installed, info.min) < 0) return 'required';
  if (cmpVersion(installed, info.latest) < 0) return 'suggest';
  return 'ok';
}
