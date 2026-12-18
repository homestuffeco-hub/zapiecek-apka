// Strona „Pobierz aplikację” + plik z numerem wersji dla aplikacji.
//
//   node tools/site-download.mjs --url <link do APK> --version 1.2.0 [--min 1.1.0]
//
// Zapisuje:
//   site/app-version.json   — { latest, min, url, page, date }; czyta go aplikacja (src/app-updates.ts)
//   site/pobierz/index.html — stały adres https://sauna-zapiecek.expo.app/pobierz/ z przyciskiem do najnowszego pliku
// Potem: commit + push + publikacja strony (workflow site.yml).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const versionRe = /^\d+(\.\d+){0,2}$/;
// stałe miejsce: publiczny kosz „apk” w Supabase (kopiuje tam supabase/functions/publish-apk); link z Expo wygasa po ok. 14 dniach
if (!/^https:\/\/(expo\.dev\/artifacts\/eas\/[\w-]+|giqiqimtvrnkifsvnvrv\.supabase\.co\/storage\/v1\/object\/public\/apk\/[\w.-]+)\.apk$/.test(args.url ?? '')) throw new Error('--url: link do APK z kosza „apk” w Supabase albo z expo.dev/artifacts');
if (!versionRe.test(args.version ?? '')) throw new Error('--version: np. 1.2.0');

const jsonPath = join(root, 'site/app-version.json');
let prev = {};
try { prev = JSON.parse(readFileSync(jsonPath, 'utf8')); } catch { /* pierwszy raz */ }
const min = args.min ?? prev.min ?? '1.0.0';
if (!versionRe.test(min)) throw new Error('--min: np. 1.1.0');

const page = 'https://sauna-zapiecek.expo.app/pobierz/';
const date = new Date().toISOString().slice(0, 10);
const info = { latest: args.version, min, url: args.url, page, date };
writeFileSync(jsonPath, JSON.stringify(info, null, 2) + '\n');

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const shortVersion = args.version.replace(/\.0$/, '');
const html = `<!doctype html>
<html lang="pl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Pobierz aplikację — Sauna Zapiecek</title>
<meta name="description" content="Aplikacja Sauna Zapiecek na Androida: rezerwacje masaży, wieczory w saunie, wydarzenia, bony i Dukaty.">
<link rel="icon" href="/logo.svg" type="image/svg+xml">
<link rel="stylesheet" href="/style.css">
</head>
<body>
<header class="top"><div class="wrap">
  <a class="brand" href="/"><img src="/logo.svg" alt="" width="34" height="34">Sauna <span>Zapiecek</span></a>
  <nav class="small"><a href="/">Strona główna</a><a href="/polityka-prywatnosci/">Prywatność</a></nav>
</div></header>

<main class="wrap doc">
  <h1>Aplikacja Sauna Zapiecek</h1>
  <p class="date">Android · wersja ${esc(shortVersion)} · ${esc(date.split('-').reverse().join('.'))}</p>

  <p><a class="btn" href="${esc(args.url)}">Pobierz na Androida</a></p>

  <h2>Jak zainstalować</h2>
  <ol>
    <li>Dotknij <strong>Pobierz na Androida</strong> i poczekaj, aż plik się pobierze.</li>
    <li>Otwórz pobrany plik (powiadomienie „Pobrano” albo folder <strong>Pobrane</strong>).</li>
    <li>Jeśli telefon zapyta o zgodę na instalowanie z tego źródła — <strong>zezwól</strong>. Plik pochodzi bezpośrednio od nas.</li>
    <li>Jeśli pojawi się ostrzeżenie Google Play Protect — wybierz <strong>Więcej szczegółów → Zainstaluj mimo to</strong>.</li>
    <li>Otwórz aplikację i zaloguj się w zakładce <strong>Konto</strong> — przez Google albo e-mailem.</li>
  </ol>
  <p class="note">Masz już aplikację? Nowa wersja zainstaluje się w miejsce starej, a Twoje konto, rezerwacje i Dukaty zostają.
  Drobne nowości aplikacja pobiera sama — ta strona jest potrzebna tylko przy pierwszej instalacji albo gdy aplikacja o to poprosi.</p>

  <h2>iPhone</h2>
  <p>Wersja na iPhone'a pojawi się w App Store. Do tego czasu zarezerwujesz wizytę telefonicznie albo na miejscu.</p>
</main>

<footer><div class="wrap">
  <span>© Sauna Zapiecek · ul. Podgórna 11, 16-010 Studzianki</span>
  <span><a href="/polityka-prywatnosci/">Polityka prywatności</a> · <a href="/usuwanie-danych/">Usuwanie danych</a></span>
</div></footer>
</body>
</html>
`;
mkdirSync(join(root, 'site/pobierz'), { recursive: true });
writeFileSync(join(root, 'site/pobierz/index.html'), html);
console.log('app-version.json:', JSON.stringify(info));
