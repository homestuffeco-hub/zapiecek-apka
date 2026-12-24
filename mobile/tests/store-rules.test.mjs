// Strażnik zasad Google Play: w kodzie aplikacji nie ma programu nagród, sprzedaży prezentów, pytań o zdrowie ani obietnic leczenia.
// Powód: dwa odrzucenia 24.12.2026. Pada też wtedy, gdy coś takiego wróci z inną gałęzią kodu.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/store-rules.test.mjs
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { asksHealth } from '../src/booking-form.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const files = ['app', 'src'].flatMap((d) => readdirSync(join(root, d), { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile() && /\.tsx?$/.test(f.name)).map((f) => join(f.parentPath, f.name)));
const code = files.map((f) => [relative(root, f).replaceAll('\\', '/'), readFileSync(f, 'utf8')]);
const hits = (re, skip = []) => code.filter(([f]) => !skip.includes(f)).flatMap(([f, t]) => t.split('\n').flatMap((l, i) => (re.test(l) ? [`${f}:${i + 1}: ${l.trim().slice(0, 100)}`] : [])));

let ok = 0;
const t = (name, fn) => { fn(); ok++; console.log('ok', name); };

t('skan widzi ekrany i logikę', () => assert.ok(code.length > 150 && code.some(([f]) => f === 'app/masaz.tsx'), String(code.length)));
t('bez programu nagród: dukaty, pieczątki, lojalność, nagrody', () => assert.deepEqual(hits(/dukat|pieczątk|lojalno|nagrod|nagród/i), []));
// Bony usunięte 24.12.2026 (decyzja użytkownika: „nie ma prawa być śladu”). Zostają tylko nazwy, które zna baza, i stare adresy z powiadomień.
const VOUCHER = /voucher|(?<!\p{L})bon(y|u|em|ów|ach|ami|om|ie|owi)?(?!\p{L})|\\nbon|podarunk|obdarow/iu;
const ALLOWED = [['src/passes.ts', "'admin_voucher_offers'"], ['src/passes.ts', "'admin_save_voucher_settings'"], ['src/push.ts', "'/bony', '/admin/bony', '/moje-bony'"]];
const voucherHits = (list) => list.flatMap(([f, text]) => ALLOWED.filter(([file]) => file === f).reduce((x, [, name]) => x.replace(name, ''), text)
  .split('\n').flatMap((l, i) => (VOUCHER.test(l) ? [`${f}:${i + 1}: ${l.trim().slice(0, 100)}`] : [])));
t('strażnik zna odmianę słowa i nie myli go z innymi', () => {
  for (const x of ['Kup bon', 'Bony 🎁', 'bonów', 'z bonem', "'Tekst.\\n\\nBon wraca'", '/admin/bony', 'useVouchers', 'Karta podarunkowa', 'dla obdarowanego']) assert.ok(VOUCHER.test(x), x);
  for (const x of ['abonament', 'bonus', 'Karnet', 'Prezent, który cieszy', 'ustalona', 'carbon']) assert.ok(!VOUCHER.test(x), x);
});
t('bez bonów w aplikacji', () => assert.deepEqual(voucherHits(code), []));
// Stary adres zasad jest w telefonach i e-mailach: folder zostaje, ale w środku ma być samo przekierowanie.
const repo = join(root, '..');
const web = [...readdirSync(join(repo, 'site'), { recursive: true }).map((f) => `site/${f.replaceAll('\\', '/')}`).filter((f) => /\.(html|css|js|json|xml|txt|webmanifest|svg)$/.test(f)), 'tools/site-download.mjs']
  .map((f) => [f, readFileSync(join(repo, f), 'utf8')]);
t('bez bonów na stronie www', () => { assert.ok(web.length > 13 && web.some(([f]) => f === 'site/karnety/index.html'), String(web.length)); assert.deepEqual(voucherHits(web), []); });
// „Kod polecający” i „historia punktów” zostają w polityce prywatności i usuwaniu danych, dopóki takie wpisy są w bazie.
t('bez dukatów i programu lojalnościowego na stronie www', () => {
  assert.deepEqual(web.flatMap(([f, text]) => text.split('\n').flatMap((l, i) => (/dukat|pieczątk|lojalno/i.test(l) ? [`${f}:${i + 1}: ${l.trim().slice(0, 100)}`] : []))), []);
});
t('stary adres zasad prowadzi do karnetów', () => {
  const [, old] = web.find(([f]) => f === 'site/bony-i-karnety/index.html');
  assert.match(old, /http-equiv="refresh" content="0; url=\/karnety\/"/); assert.match(old, /location\.replace\('\/karnety\/'/); assert.ok(old.length < 5000, String(old.length));
  const anchors = web.flatMap(([, text]) => [...text.matchAll(/href="\/karnety\/#([^"]+)"/g)].map((m) => m[1])), [, rules] = web.find(([f]) => f === 'site/karnety/index.html');
  for (const a of ['karnety', 'odwolanie', 'zwroty', ...anchors]) assert.ok(rules.includes(`id="${a}"`), a);
});
t('każdy wyjątek strażnika jest jeszcze potrzebny', () => { for (const [f, name] of ALLOWED) assert.ok(code.find(([x]) => x === f)[1].includes(name), `${f}: ${name}`); });
t('bez obietnic i nazw leczniczych', () => assert.deepEqual(hits(/leczni|terapeut|limfat|refleksolog|rehabilit/i, ['src/booking-form.ts']), []));
// booking-form.ts rozpoznaje takie słowa, content-seed.ts to artykuł, kiedy nie iść do sauny,
// disclaimer.ts to zastrzeżenie „nie jesteśmy lekarzami”: o nic nie pyta, tylko odsyła do lekarza
t('o chorobach, ciąży i lekach tylko tam, gdzie wolno', () => assert.deepEqual(hits(/przeciwwskaz|ciąż[ayęą]|alergi|padacz|nowotwor|chorob/i, ['src/booking-form.ts', 'src/content-seed.ts', 'src/disclaimer.ts']), []));
t('żadne pole ani napis nie pyta o zdrowie', () => {
  const asked = code.flatMap(([f, src]) => [...src.matchAll(/(?:placeholder|label|title)="([^"]+)"/g)].filter((m) => asksHealth(m[1])).map((m) => `${f}: ${m[1]}`));
  assert.deepEqual(asked, []);
});
console.log(`${ok}/${ok} OK`);
