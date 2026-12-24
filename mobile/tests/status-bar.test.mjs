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
  assert.equal(barStyle(['admin', 'bony'], true), 'dark');
  assert.equal(barStyle(['(tabs)', 'panel'], true), 'dark');
  assert.equal(barStyle(['admin', 'bony'], false), 'dark');
});

test('u klienta kolor ikonek zależy od palety', () => {
  for (const s of [['(tabs)'], ['(tabs)', 'konto'], ['bony'], ['bon'], []]) {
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
  const layout = readFileSync(new URL('_layout.tsx', APP), 'utf8');
  assert.match(layout, /<StatusBar style=\{barStyle\(useSegments\(\), C\.dark\)\} \/>/);
  assert.match(layout, /<AppStatusBar \/>/);
});
