// Ustawienia pliku dla klientów i zgłaszanie awarii.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/release.test.mjs
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

let ok = 0, bad = 0;
const t = async (name, fn) => { try { await fn(); ok++; console.log('ok', name); } catch (e) { bad++; console.log('FAIL', name, '—', String(e.message).split('\n')[0]); } };
const json = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
const text = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const app = json('../app.json').expo, eas = json('../eas.json').build;

// ── app.json ──
await t('kopia Androida nie obejmuje sesji logowania', () => assert.equal(app.android.allowBackup, false));
await t('tylko połączenia szyfrowane', () => {
  const props = app.plugins.find((p) => Array.isArray(p) && p[0] === 'expo-build-properties');
  assert.equal(props?.[1]?.android?.usesCleartextTraffic, false);
});
await t('plik dla klientów mieści się w koszu (50 MB): biblioteki w APK są skompresowane', () => {
  const props = app.plugins.find((p) => Array.isArray(p) && p[0] === 'expo-build-properties');
  assert.equal(props?.[1]?.android?.useLegacyPackaging, true);
});
await t('aktualizacja trafia tylko do tej samej wersji pliku', () => assert.deepEqual(app.runtimeVersion, { policy: 'appVersion' }));

// ── eas.json ──
await t('klienci nie są na kanale próbnym', () => {
  assert.equal(eas.clients?.channel, 'production');
  assert.equal(eas.production.channel, 'store', 'aplikacja ze sklepu ma własny kanał');
  assert.equal(eas.preview.channel, 'preview');
});
await t('plik dla klientów: APK na telefony, kolejny numer', () => {
  assert.equal(eas.clients?.android?.buildType, 'apk');
  assert.equal(eas.clients.distribution, 'internal');
  assert.equal(eas.clients.autoIncrement, true);
  assert.equal(eas.clients.android.env.ORG_GRADLE_PROJECT_reactNativeArchitectures, eas.preview.android.env.ORG_GRADLE_PROJECT_reactNativeArchitectures);
});
await t('do sklepu nadal AAB', () => assert.notEqual(eas.production.android?.buildType, 'apk'));
await t('awarie wskażą miejsce w kodzie (mapy źródeł)', () => { for (const p of ['preview', 'clients', 'production']) assert.equal(eas[p]?.uploadSourceMaps, true, p); });

await t('awarie samego Androida da się odczytać (symbole R8)', () => { for (const p of ['preview', 'clients', 'production']) assert.equal(eas[p]?.android?.uploadDebugSymbols, true, p); });

await t('aplikacja ze sklepu nie proponuje pliku spoza sklepu', () => {
  const src = text('../src/app-updates.ts');
  assert.match(src, new RegExp(`STORE_CHANNEL = '${eas.production.channel}'`));
  assert.match(src, /async function checkInstallVersion\(\): Promise<void> \{\s+if \(Platform\.OS !== 'android' \|\| Updates\.channel === STORE_CHANNEL\) return;/);
});
await t('bez dostępu do pamięci telefonu i rysowania po ekranie', () => {
  for (const p of ['SYSTEM_ALERT_WINDOW', 'READ_EXTERNAL_STORAGE', 'WRITE_EXTERNAL_STORAGE']) assert.ok(app.android.blockedPermissions.includes(`android.permission.${p}`), p);
});
await t('raporty o awariach są wyłączone, dopóki klient się nie zgodzi', () =>
  assert.deepEqual(app.plugins.find((p) => Array.isArray(p) && p[0] === 'expo-observe'), ['expo-observe', { consent: 'not-granted' }]));

// ── src/crash-reports.ts ──
const configured = [], reported = [], consents = [];
let sent = 0;
let loads = 0, n = 0;
globalThis.require = (name) => {
  assert.equal(name, 'expo-observe'); loads++;
  if (globalThis.__BROKEN__) throw new Error('moduł uszkodzony');
  return { Observe: { configure: (c) => configured.push(c), setConsent: async (c) => { if (globalThis.__FULL__) throw new Error('brak miejsca'); consents.push(c); }, reportError: (e) => { if (globalThis.__BROKEN__) throw e; reported.push(e); }, dispatchEvents: async () => { sent++; if (globalThis.__OFFLINE__) throw new Error('brak sieci'); } } };
};
const load = (os, native) => { process.env.EXPO_OS = os; globalThis.__NATIVE__ = native; return import(`../src/crash-reports.ts?${n++}`); };
const BOTH = { ExpoObserve: {}, ExpoAppMetrics: {} };

await t('stary APK bez modułu: nic nie wczytuje i nie pada', async () => {
  for (const native of [{}, { ExpoObserve: {} }, { ExpoAppMetrics: {} }]) { const m = await load('android', native); m.reportError(new Error('x')); }
  assert.equal(loads, 0); assert.equal(reported.length, 0);
});
await t('strona i podgląd: nic nie wczytuje', async () => { const m = await load('web', BOTH); m.reportError(new Error('x')); assert.equal(loads, 0); });
await t('nowy APK: tylko błędy, bez statystyk i bez śledzenia ruchu', async () => {
  await load('android', BOTH);
  assert.equal(loads, 1);
  assert.deepEqual(configured, [{ sampleRate: 0, errorSampleRate: 1, networkTraces: false }]);
});
await t('błąd ekranu jest zgłaszany', async () => { const m = await load('android', BOTH); const e = new Error('ekran'); m.reportError(e); assert.equal(reported.at(-1), e); });
await t('zaległe awarie wychodzą zaraz po starcie, nie dopiero po wyjściu z aplikacji', async () => { const before = sent; await load('android', BOTH); assert.equal(sent, before + 1); });
await t('brak internetu przy wysyłce nie szkodzi', async () => { globalThis.__OFFLINE__ = true; const m = await load('android', BOTH); await new Promise((r) => setTimeout(r, 5)); globalThis.__OFFLINE__ = false; const e = new Error('po'); m.reportError(e); assert.equal(reported.at(-1), e); });
await t('uszkodzone zgłaszanie nie wywraca aplikacji', async () => {
  const works = await load('android', BOTH);
  globalThis.__BROKEN__ = true;
  works.reportError(new Error('zepsuło się w trakcie'));
  const m = await load('android', BOTH); m.reportError(new Error('zepsute od początku'));
  globalThis.__BROKEN__ = false;
});
await t('zgłaszanie startuje przed resztą aplikacji', () => {
  const imports = readFileSync(new URL('../index.js', import.meta.url), 'utf8').match(/^import .*$/gm);
  assert.equal(imports[0], "import './src/crash-reports';");
});
await t('expo-observe nigdzie nie jest wczytywane bez sprawdzenia', () => {
  const root = new URL('../', import.meta.url);
  const files = ['app', 'src', 'components', 'constants'].flatMap((d) => readdirSync(new URL(d, root), { recursive: true }).map((f) => `${d}/${f}`.replaceAll('\\', '/')))
    .filter((f) => /\.(ts|tsx|js|jsx)$/.test(f)).concat('index.js');
  assert.ok(files.length > 100 && files.includes('src/crash-reports.ts'), `znalezione pliki: ${files.length}`);
  const loads = files.flatMap((f) => text(`../${f}`).split('\n')
    .filter((l) => !/^\s*(\/\/|\*)/.test(l) && /['"]expo-(observe|app-metrics)[/'"]/.test(l.replace(/typeof import\([^)]*\)/g, '')) && !/^\s*import type /.test(l))
    .map((l) => `${f}: ${l.trim()}`));
  assert.deepEqual(loads.map((l) => l.split(':')[0]), ['src/crash-reports.ts'], loads.join(' | '));
  const src = text('../src/crash-reports.ts');
  assert.ok(src.indexOf("requireOptionalNativeModule('ExpoObserve')") < src.indexOf("require('expo-observe')"));
});
await t('zgoda: domyślnie nie, przełącznik włącza i wyłącza, a błąd zapisu nie zostawia „włączone”', async () => {
  const kept = new Map(), AsyncStorage = (await import('@react-native-async-storage/async-storage')).default;
  Object.assign(AsyncStorage, { getItem: async (k) => kept.get(k) ?? null, setItem: async (k, v) => { kept.set(k, v); }, removeItem: async (k) => { kept.delete(k); } });
  process.env.EXPO_OS = 'android'; globalThis.__NATIVE__ = BOTH;
  const { readCrashConsent, setCrashConsent } = await import('../src/crash-consent.ts'), { crashReportsAvailable } = await import('../src/crash-reports.ts');
  assert.equal(crashReportsAvailable(), true);
  assert.deepEqual([await readCrashConsent(), consents], [false, []], 'samo uruchomienie o nic nie prosi modułu');
  await setCrashConsent(true); assert.deepEqual([await readCrashConsent(), consents.at(-1)], [true, 'granted']);
  await setCrashConsent(false); assert.deepEqual([await readCrashConsent(), consents.at(-1)], [false, 'not-granted']);
  globalThis.__FULL__ = true;
  await assert.rejects(setCrashConsent(true)); assert.equal(await readCrashConsent(), false);
  globalThis.__FULL__ = false; await setCrashConsent(true); globalThis.__FULL__ = true;
  await assert.rejects(setCrashConsent(false)); assert.equal(await readCrashConsent(), true, 'cofnięcie się nie zapisało: nie udajemy, że wyłączone');
  globalThis.__FULL__ = false;
});
await t('ekran błędu jest podłączony i zgłasza awarię', () => {
  assert.match(text('../app/_layout.tsx'), /export \{ ErrorScreen as ErrorBoundary \} from '@\/src\/error-screen';/);
  assert.match(text('../src/error-screen.tsx'), /useEffect\(\(\) => \{ reportError\(error\); \}, \[error\]\);/);
});

console.log(bad ? `${bad} FAIL, ${ok} OK` : `${ok}/${ok} OK`);
process.exitCode = bad ? 1 : 0;
