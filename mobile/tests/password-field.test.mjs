// Pole hasła ma oczko, które pokazuje wpisany tekst (uwaga budującego z 24.12.2026: „nie ma oczka, tylko kropki”).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const ROOT = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, ROOT), 'utf8');
const files = ['app', 'src'].flatMap((dir) => readdirSync(new URL(dir, ROOT), { recursive: true })
  .map((name) => dir + '/' + String(name).replaceAll('\\', '/')).filter((name) => name.endsWith('.tsx')));

test('każde pole hasła to PasswordInput, więc wszędzie jest oczko', () => {
  assert.ok(files.length > 80, 'znaleziono tylko ' + files.length + ' plików');
  const own = files.filter((f) => /secureTextEntry/.test(read(f)));
  assert.deepEqual(own, ['src/ui.tsx']);
  for (const f of files.filter((x) => x !== 'src/ui.tsx')) {
    for (const [field] of read(f).matchAll(/<TextInput\b[\s\S]*?\/>/g)) assert.doesNotMatch(field, /hasło|-password/i, f + ': pole hasła bez oczka');
  }
  for (const f of ['src/login-ui.tsx', 'app/(tabs)/konto.tsx']) assert.match(read(f), /<PasswordInput /, f);
});

test('hasło na początku jest zakryte, a oczko mówi czytnikowi ekranu, co zrobi', () => {
  const code = read('src/ui.tsx'); const field = code.slice(code.indexOf('export function PasswordInput'), code.indexOf('export function SectionTitle'));
  assert.match(field, /const \[shown, setShown\] = useState\(false\);/);
  assert.match(field, /secureTextEntry=\{!shown\}/);
  assert.match(field, /accessibilityLabel=\{shown \? 'Ukryj hasło' : 'Pokaż hasło'\}/);
  // odkryte hasło to dla klawiatury zwykły tekst: bez poprawiania, wielkich liter i podpowiedzi
  assert.match(field, /autoCorrect=\{false\}/); assert.match(field, /autoCapitalize="none"/);
});
