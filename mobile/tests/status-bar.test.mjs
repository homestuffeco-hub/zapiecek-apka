// Godzina i bateria na górze telefonu muszą być widoczne: ciemne na jasnych ekranach obsługi, a u klienta według palety.
// Uwaga z 24.12.2026: w Panelu białe ikonki ginęły na jasnym tle.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { barStyle, isStaffScreen } from '../src/status-bar.ts';

const APP = new URL('../app/', import.meta.url);
const files = (dir = '') => readdirSync(new URL(dir, APP)).flatMap((name) => {
  const path = dir + name;
  return statSync(new URL(path, APP)).isDirectory() ? files(`${path}/`) : path.endsWith('.tsx') ? [path] : [];
});
const segments = (file) => file.replace(/\.tsx$/, '').split('/').filter((s) => s !== 'index');
const screens = files().filter((f) => !/(^|\/)[_+]/.test(f));

test('jasny ekran obsługi ma ciemne ikonki także przy ciemnej palecie klienta', () => {
  assert.equal(barStyle(['admin', 'karnety'], true), 'dark');
  assert.equal(barStyle(['(tabs)', 'panel'], true), 'dark');
  assert.equal(barStyle(['admin', 'karnety'], false), 'dark');
});

test('u klienta kolor ikonek zależy od palety', () => {
  for (const s of [['(tabs)'], ['(tabs)', 'konto'], ['karnety'], ['karnet'], []]) {
    assert.equal(barStyle(s, true), 'light', s.join('/'));
    assert.equal(barStyle(s, false), 'dark', s.join('/'));
  }
});

test('lista ekranów obsługi zgadza się z tym, co naprawdę jest jasne', () => {
  assert.ok(screens.length > 80, `znaleziono tylko ${screens.length} ekranów`);
  for (const file of screens) {
    const staff = file.startsWith('admin/') || /as\.screen|backgroundColor: A\.bg/.test(readFileSync(new URL(file, APP), 'utf8'));
    assert.equal(isStaffScreen(segments(file)), staff, `${file}: ${staff ? 'jasny ekran obsługi, dopisz go w src/status-bar.ts' : 'ekran klienta, usuń go z src/status-bar.ts'}`);
  }
});

test('ekran Panelu ma jasny nagłówek także w czasie wczytywania, inaczej ciemne ikonki giną na ciemnej palecie', () => {
  for (const file of screens.filter((f) => f.startsWith('admin/'))) {
    const code = readFileSync(new URL(file, APP), 'utf8');
    assert.match(code, /headerStyle: \{ backgroundColor: A\.bg \}/, `${file}: brak jasnego nagłówka`);
    // nagłówek stoi w tej samej linii co widok ekranu albo w następnej
    for (const [start] of code.matchAll(/return (\(\s*)?<View style=\{(\[as\.screen, as\.content\]|as\.screen)\}( \/)?>.*\n.*/g)) {
      if (!/<View style=\{as\.screen\}>\r?\n/.test(start)) assert.match(start, /\{(header|title)\}|headerStyle/, `${file}: ekran bez nagłówka: ${start}`);
    }
  }
});

test('dolny pasek z przyciskiem w Panelu ma pełne tło, więc lista pod nim nie prześwituje', () => {
  const style = readFileSync(new URL('../src/admin-ui.tsx', import.meta.url), 'utf8').match(/bottomBar: \{.*?\}/)[0];
  assert.match(style, /backgroundColor: A\.bg/);
});

test('układ aplikacji korzysta z tej reguły', () => {
  const layout = readFileSync(new URL('_layout.tsx', APP), 'utf8').replace(/\r\n/g, '\n');
  assert.match(layout, /const style = barStyle\(useSegments\(\), C\.dark\);/);
  assert.match(layout, /<StatusBar style=\{style\} \/>/);
  const bar = layout.slice(layout.indexOf('function AppStatusBar()'), layout.indexOf('function RootLayoutNav()'));
  assert.match(bar, /\n\s*setNavBarStyle\(style\);\n/, 'dolny pasek telefonu idzie za ikonkami na górze');
  assert.match(bar, /AppState\.addEventListener\('change', \(state\) => \{ if \(state === 'active'\) setNavBarStyle\(style\); \}\)/, 'po powrocie do aplikacji (np. z logowania Google) dolny pasek dostaje kolor jeszcze raz');
  assert.match(bar, /return \(\) => sub\.remove\(\);\n\s*\}, \[style\]\);/, 'nasłuch jest sprzątany');
  assert.match(layout, /<AppStatusBar \/>/);
});

// ── Pasek z przyciskami na dole telefonu (Android, moduł jest w pliku od 1.2.0) ──
// Uwagi z 24.12.2026: przy ciemnych kolorach pasek świecił na jasno, a po pierwszym logowaniu przez Google przyciski były
// białe na białym. Android potrafi utworzyć okno od nowa, więc ten sam kolor trzeba umieć ustawić drugi raz.
const styles = [];
let n = 0;
const BAR = { ExpoNavigationBar: { setStyle: async (s) => { styles.push(s); } } };
const loadBar = (os, native) => { process.env.EXPO_OS = os; globalThis.__NATIVE__ = native; return import(`../src/nav-bar.ts?${n++}`); };

test('stary plik aplikacji, iPhone i strona: dolnego paska nikt nie rusza', async () => {
  for (const [os, native] of [['android', {}], ['ios', BAR], ['web', BAR]]) (await loadBar(os, native)).setNavBarStyle('light');
  assert.deepEqual(styles, []);
});

test('nowy plik aplikacji: dolny pasek dostaje ten sam kolor, co ikonki', async () => {
  const { setNavBarStyle } = await loadBar('android', BAR);
  setNavBarStyle('light'); setNavBarStyle('dark');
  assert.deepEqual(styles.splice(0), ['light', 'dark']);
});

test('ten sam kolor drugi raz też idzie do telefonu, bo okno mogło powstać od nowa', async () => {
  const { setNavBarStyle } = await loadBar('android', BAR);
  setNavBarStyle('dark'); setNavBarStyle('dark');
  assert.deepEqual(styles.splice(0), ['dark', 'dark']);
});

test('kłopot z dolnym paskiem nie wywraca aplikacji', async () => {
  const unhandled = []; const note = (e) => unhandled.push(e); process.on('unhandledRejection', note);
  (await loadBar('android', { ExpoNavigationBar: { setStyle: () => { throw new Error('nie działa'); } } })).setNavBarStyle('light');
  (await loadBar('android', { ExpoNavigationBar: { setStyle: async () => { throw new Error('brak okna'); } } })).setNavBarStyle('light');
  (await loadBar('android', { ExpoNavigationBar: {} })).setNavBarStyle('light');
  await new Promise((r) => setTimeout(r, 20)); process.off('unhandledRejection', note);
  assert.deepEqual(unhandled, []);
});

test('biblioteki dolnego paska nikt nie importuje: pamięta kolor i nie ustawia go drugi raz, a starszy plik wywraca', () => {
  const src = readFileSync(new URL('../src/nav-bar.ts', import.meta.url), 'utf8');
  assert.match(src, /requireOptionalNativeModule<\w+>\('ExpoNavigationBar'\)/);
  assert.doesNotMatch(src, /(from|require\(|import\()\s*'expo-navigation-bar'/);
  for (const file of files()) assert.doesNotMatch(readFileSync(new URL(file, APP), 'utf8'), /expo-navigation-bar/, file);
});
