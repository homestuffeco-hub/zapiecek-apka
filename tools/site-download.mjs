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
<meta name="description" content="Aplikacja Sauna Zapiecek na Androida: rezerwacje masaży i wydarzeń, sauna na wyłączność i karnety.">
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

  <h2>Zanim zainstalujesz</h2>
  <ul>
    <li><strong>Do czego służy:</strong> rezerwacje masaży i wydarzeń, prośby o saunę na wyłączność, karnety, forum i wiadomości od Zapiecka.</li>
    <li><strong>Jak działa:</strong> łączy się z internetem, zapamiętuje logowanie i sama pobiera poprawki. O zgodę na powiadomienia zapyta osobno.</li>
    <li><strong>Jak usunąć:</strong> przytrzymaj ikonę i wybierz Odinstaluj. Konto usuniesz w aplikacji albo <a href="/usuwanie-danych/">według tej instrukcji</a>.</li>
  </ul>
  <p>Instalując aplikację, zgadzasz się na jej zapisanie w telefonie. Przeczytaj też <a href="/regulamin/">regulamin</a>, <a href="/polityka-prywatnosci/">politykę prywatności</a> i stronę o <a href="/cookies/">cookies</a>.</p>

  <h2>Jak zainstalować</h2>
  <ol>
    <li>Dotknij <strong>Pobierz na Androida</strong> i poczekaj, aż plik się pobierze.</li>
    <li>Otwórz pobrany plik (powiadomienie „Pobrano” albo folder <strong>Pobrane</strong>).</li>
    <li>Jeśli telefon zapyta o zgodę na instalowanie z tego źródła — <strong>zezwól</strong>. Plik pochodzi bezpośrednio od nas.</li>
    <li>Jeśli pojawi się ostrzeżenie Google Play Protect — wybierz <strong>Więcej szczegółów → Zainstaluj mimo to</strong>.</li>
    <li>Otwórz aplikację i zaloguj się w zakładce <strong>Konto</strong> — na przykład przez Google albo e-mailem.</li>
  </ol>
  <p class="note">Masz już aplikację? Nowa wersja zainstaluje się w miejsce starej, a Twoje konto, rezerwacje i karnety zostają.
  Drobne nowości aplikacja pobiera sama — ta strona jest potrzebna tylko przy pierwszej instalacji albo gdy aplikacja o to poprosi.</p>

  <h2>iPhone</h2>
  <p>Wersja na iPhone'a jest w planach. Na razie zarezerwujesz wizytę telefonicznie albo na miejscu.</p>

  <section class="warning" aria-labelledby="uwaga">
    <h2 id="uwaga">UWAGA!</h2>
    <p>Masaże relaksacyjne i sauna służą odpoczynkowi. Nie są świadczeniami zdrowotnymi i nie zastępują diagnozy, leczenia ani rehabilitacji. Nie jesteśmy lekarzami i nie udzielamy porad lekarskich. Jeśli jesteś w ciąży, chorujesz, przyjmujesz leki lub masz wątpliwości co do swojego zdrowia, przed wizytą zapytaj lekarza. Ta informacja nie ogranicza Twoich praw ani naszej odpowiedzialności według prawa.</p>
  </section>
</main>

<footer><div class="wrap">
  <div class="cols">
    <nav aria-label="Zapiecek"><h2>Zapiecek</h2><a href="/">Strona główna</a><a href="/pobierz/">Aplikacja na Androida</a><a href="/zasady-forum/">Zasady forum i opinii</a></nav>
    <nav aria-label="Zakupy"><h2>Zakupy</h2><a href="/cennik/">Cennik karnetów</a><a href="/karnety/">Zasady karnetów</a><a href="/reklamacje/">Reklamacje i zwroty</a><a href="/reklamacje/#odstapienie">Odstąpienie od umowy</a></nav>
    <nav aria-label="Dokumenty"><h2>Dokumenty</h2><a href="/regulamin/">Regulamin</a><a href="/polityka-prywatnosci/">Polityka prywatności</a><a href="/cookies/">Cookies</a><a href="/usuwanie-danych/">Usuwanie konta i danych</a></nav>
    <nav aria-label="Kontakt"><h2>Kontakt</h2><a href="mailto:saunazapiecek@gmail.com">saunazapiecek<wbr>@gmail.com</a><a href="tel:+48793463105">793 463 105</a><a href="/#kontakt">Jak do nas trafić</a></nav>
  </div>
  <p class="firm">© 2026 Sauna Zapiecek. Obiekt i aplikację prowadzi PG HORYZONT Sp. z o.o., ul. Podgórna 11, 16-010 Studzianki, KRS 0001086238 (Sąd Rejonowy w Białymstoku, XII Wydział Gospodarczy KRS), NIP 5273097538, REGON 527697639, kapitał zakładowy 25 000 zł. Masaże relaksacyjne i sauna służą odpoczynkowi, nie leczeniu. Nie jesteśmy lekarzami. W razie wątpliwości zapytaj lekarza.</p>
</div></footer>
</body>
</html>
`;
mkdirSync(join(root, 'site/pobierz'), { recursive: true });
writeFileSync(join(root, 'site/pobierz/index.html'), html);
console.log('app-version.json:', JSON.stringify(info));
