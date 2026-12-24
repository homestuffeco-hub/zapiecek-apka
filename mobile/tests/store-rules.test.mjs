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
t('bez obietnic i nazw leczniczych', () => assert.deepEqual(hits(/leczni|terapeut|limfat|refleksolog|rehabilit/i, ['src/booking-form.ts', 'src/disclaimer.ts']), []));
// Porady zdrowotne usunięte 24.12.2026 (decyzja użytkownika). Piszemy o odpoczynku: bez obietnic, bez listy chorób i objawów, bez słów z gabinetu.
// Wolno tylko to, co niżej, słowo w słowo: zastrzeżenie, odesłanie do lekarza, prośby, żeby o zdrowiu nie pisać, i zasady forum.
// Nowe zdanie dopisz tu dopiero wtedy, gdy niczego nie obiecuje, o nic nie pyta i nie radzi, co robić z chorobą.
const HEALTH = new RegExp([
  'leczni|\\bleczy|uzdraw|uśmierz|łagodz|przeciwból|zdrow(?:ot|i[aeu]|ie[jm])|dla zdrow|medycz|terap|rehabilit|refleksolog|limfat|diagnoz|pacjent|zabieg|porad',
  'regener|odpornoś|krążeni|metaboli|toksyn|detoks|oczyszcz|odchudz|cellulit|samopoczuci|bezsenn|\\bstres|migren|kręgosłup|\\bstaw(?:y|ów|ach)\\b|napięt|napięci|zmęczon[aey]\\w* (?:plec|mięśni|nog)',
  'przeciwwskaz|(?<!ob)ciąż|\\burazu?\\b|urazie|urazy|kontuzj|stłucz|zawrot|kołatani|nudnoś|osłabieni|\\btętn|ciśnieni|na serce|stronę serca',
].join('|'), 'iu');
const HEALTH_OK = [
  ['src/disclaimer.ts', 'Masaże relaksacyjne i sauna służą odpoczynkowi. Nie są świadczeniami zdrowotnymi i nie zastępują diagnozy, leczenia ani rehabilitacji. Nie jesteśmy lekarzami i nie udzielamy porad lekarskich. Jeśli jesteś w ciąży, chorujesz, przyjmujesz leki lub masz wątpliwości co do swojego zdrowia, przed wizytą zapytaj lekarza. Ta informacja nie ogranicza Twoich praw ani naszej odpowiedzialności według prawa.'],
  ['src/disclaimer.ts', 'Masaże relaksacyjne i sauna służą odpoczynkowi, nie leczeniu. Nie jesteśmy lekarzami. W razie wątpliwości zapytaj lekarza.'],
  ['src/content-seed.ts', 'Nie wchodź z gorączką ani po alkoholu.'],
  ['src/content-seed.ts', 'Przy chorobie, ciąży, lekach albo wątpliwościach najpierw zapytaj lekarza.'],
  ['src/content-seed.ts', 'W aplikacji nie wpisuj informacji o zdrowiu.'],
  ['src/booking-terms.ts', 'Masz wątpliwości, czy to dla Ciebie? Najpierw zapytaj lekarza.'],
  // zabieg z prądem umawia obsługa przez telefon, bo nie jest dla każdego (0098): to ochrona klienta, nie obietnica
  ['src/booking-terms.ts', 'Ten zabieg umawiamy przez telefon'],
  ['src/booking-terms.ts', 'To zabieg z prądem albo ultradźwiękami.'],
  ['src/booking-terms.ts', 'Zapytaj o ten zabieg na miejscu.'],
  ['src/booking-form.ts', 'Aplikacja nie może pytać o zdrowie: choroby, ciążę, urazy ani leki. Google liczy to jako dane medyczne.'],
  ['src/remarks.ts', 'Nie wpisuj informacji o zdrowiu.'],
  ['app/masaz.tsx', 'Nie wpisuj tu informacji o zdrowiu.'],
  ['app/admin/formularz.tsx', 'O zdrowie nie pytaj tutaj, tylko na miejscu.'],
  ['app/admin/klient.tsx', 'Bez informacji o zdrowiu.'],
  ['app/admin/wiedza.tsx', 'Bez porad zdrowotnych.'],
  ['app/admin/lawka-decyzja.tsx', 'która zasada została złamana'],
  // podpis pola w Panelu, ten sam w bazie (0095): zmieniać oba naraz
  ['src/automation-texts.ts', 'Masaż (bez nazwy zabiegu)'],
  // forum: zakaz pisania o zdrowiu i powody zgłoszenia, dzięki którym cudze rady znikają
  ['src/forum.ts', 'Nie pisz o zdrowiu, swoim ani cudzym. Po poradę idź do lekarza.'],
  ['src/forum.ts', "'Rady groźne dla zdrowia'"],
  ['app/lawka-temat.tsx', "'Szkodliwe porady'"],
  // nazwy, których człowiek nie widzi: klucz artykułu i klucz działu w bazie
  ['src/content-seed.ts', "key: 'a-przeciwwskazania'"],
  ['src/forum.ts', "key: 'zdrowie'"],
];
/** Kod bez komentarzy i bez wzoru, który sam rozpoznaje pytania o zdrowie. */
const shown = (f, text) => (f === 'src/booking-form.ts' ? text.replace(/const HEALTH_WORD = [\s\S]*?\.join\('\|'\)/, '') : text)
  .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, '')).replace(/(^|[\s;,{}()])\/\/.*$/gm, '$1');
const healthHits = (list) => list.flatMap(([f, text]) => HEALTH_OK.filter(([file]) => file === f).reduce((x, [, s]) => x.replaceAll(s, ''), shown(f, text))
  .replace(/tej operacji/gi, '') // „Tej operacji nie da się cofnąć” to nie szpital
  .split('\n').flatMap((l, i) => (HEALTH.test(l) || asksHealth(l) ? [`${f}:${i + 1}: ${l.trim().slice(0, 160)}`] : [])));
t('strażnik zna obietnice i objawy, a zwykłych słów nie rusza', () => {
  const seen = (x) => healthHits([['src/x.ts', `'${x}'`]]).length > 0;
  for (const x of ['Łagodzi ból pleców', 'Poprawia krążenie i odporność', 'Oczyszcza z toksyn', 'Regeneruje mięśnie po treningu', 'Pomaga na bezsenność i migreny', 'Masaż leczniczy', 'Terapia manualna', 'Zabieg na kręgosłup',
    'Masz zawroty głowy? Usiądź', 'Chorujesz na serce', 'Jesteś w ciąży?', 'Masaż na zmęczone plecy', 'Rozluźnia napięte mięśnie', 'Dobre dla zdrowia', 'Artykuły i porady', 'Bierzesz leki na nadciśnienie']) assert.ok(seen(x), x);
  for (const x of ['Masaż pleców i karku', 'Para z Serca', 'Tej operacji nie da się cofnąć', 'Od razu', 'Lekki nacisk', 'Rozluźniający masaż stóp', 'Spokojne tempo i ciepły olej', 'Obciążenie', 'Po całym dniu przy biurku', 'Zrezygnował']) assert.ok(!seen(x), x);
  assert.equal(healthHits([['src/x.ts', "// 0098: baza bez danych o zdrowiu\nconst a = 1; // ciąża\nconst u = 'https://a.pl/x';"]]).length, 0, 'komentarze');
});
t('bez porad zdrowotnych, obietnic i listy chorób', () => assert.deepEqual(healthHits(code), []));
t('każdy wyjątek o zdrowiu jest jeszcze potrzebny', () => assert.deepEqual(HEALTH_OK.filter(([f, s]) => !code.find(([x]) => x === f)?.[1].includes(s)), []));
t('żadne pole ani napis nie pyta o zdrowie', () => {
  const asked = code.flatMap(([f, src]) => [...src.matchAll(/(?:placeholder|label|title)="([^"]+)"/g)].filter((m) => asksHealth(m[1])).map((m) => `${f}: ${m[1]}`));
  assert.deepEqual(asked, []);
});
console.log(`${ok}/${ok} OK`);
