# Przegląd błędów — 2026-12-01

Przegląd najnowszej wersji aplikacji (gałąź `ccr-95ab6752-pcvfk3` = PR #4, z 30.11.2026), poprawki na gałęzi `ccr-d0b507ca-i280vq`.
Uwaga: gałąź `main` to stara wersja z 29.11 (tylko migracje 0001–0003) — **zawsze zaczynaj od najnowszej gałęzi z PR**,
a stan żywej bazy sprawdzaj przez connector Supabase (`list_migrations`).

## Jak szukano
- Baza: odczytane **efektywne** definicje wszystkich 175 funkcji i 101 reguł dostępu (RLS) po migracji 0017
  (z lokalnej bazy: `pg_get_functiondef`, `pg_policies` — komendy na końcu), uprawnienia `EXECUTE` dla `anon` / `authenticated`.
- Aplikacja: przeczytany kod `mobile/src` i `mobile/app`.
- Każde podejrzenie **potwierdzone próbą** na lokalnym PostgreSQL 16 z atrapą Supabase (`supabase/tests/auth_shim.sql`).
- Każda poprawka ma test, który **na starej bazie (0001–0017) daje FAIL, a z poprawką ok** — `supabase/tests/fixes_2026_12_01.sql`
  (35 × ok, także zmiana czasu w marcu i październiku; bez 0018 — 18 × FAIL / błąd), w aplikacji `mobile/tests/slots.test.mjs` (testy 12–15).
- Całość w przeglądarce na emulowanym telefonie Pixel 7: `mobile/tests/e2e.cjs` — podgląd 66/66, dane przykładowe 14/14, live 7/7.

## Baza danych — migracja `supabase/migrations/0018_fixes_2026_12_01.sql`
**Wgrana do żywej bazy 01.12.2026** (za zgodą właściciela, przez connector Supabase). Sprawdzone po wgraniu: sumy MD5 definicji 7 zmienionych funkcji, wyzwalacze, uprawnienia, reguły i klucze obce = lokalna, przetestowana baza; Security Advisor — bez nowych uwag (te same, celowe co wcześniej: publiczne funkcje aplikacji, `owner_invites` bez reguł).


| ID | Waga | Co widać | Gdzie był błąd |
|----|------|----------|----------------|
| B1 | **KRYTYCZNY (bezpieczeństwo)** | obcy człowiek może zostać „masażystą” i zobaczyć jego klientów | reguła `own_profile_upd` (0001_init.sql:577) + `admin_link_therapist_account` (0006_accounts.sql:8) |
| B2 | drobny | po zmianie adresu e-mail konta profil pokazuje stary adres | wyzwalacz `on_auth_user_confirmed` (0005_app_api.sql:540) |
| B3 | średni (sprzedaż) | brak wolnych godzin na styku dwóch dyżurów albo stałych godzin i dyżuru | `provider_available` (0002_provider_shifts.sql:23) |
| B4 | drobny | ochrona dyżuru z klientami liczona inaczej niż godziny pracy | `protect_booked_shift` (0002_provider_shifts.sql:100) |
| B5 | średni | zmiana godzin Ani zostawia zapisanych klientów poza jej godzinami | `admin_save_therapist` (0005_app_api.sql:348) |
| B6 | drobny (wyścig) | przy dwóch sąsiednich dyżurach równoległe usunięcie mogło zostawić klienta bez masażysty | `book_appointment` — blokada `for share` (0017_passes.sql:732) |
| B7 | średni | usunięcie konta inną drogą niż przycisk w aplikacji kończy się błędem | klucze obce bez `on delete` (bookings.client_id, vouchers.buyer_id, tasks.owner_id, profiles.referred_by) |
| B8 | drobny | ocena (feedback) do cudzej rezerwacji | reguła `own_feedback` (0001_init.sql:590) |

### B1 — podszycie się pod masażystę (KRYTYCZNY)
- **Jak wywołać:** dowolny klient z kontem wysyła bezpośrednio do API (z pominięciem aplikacji) `update profiles set email = 'siergiej@…'`.
  Reguła `own_profile_upd` sprawdzała tylko „swój wiersz i rola = klient”, więc pozwalała zmienić e-mail, telefon, imię, polecającego.
  Gdy właściciel w Panelu → Masażyści → Siergiej → „Konto do logowania” wpisał adres Siergieja, funkcja szukała konta po `profiles.email`
  i łączyła **konto napastnika**.
- **Skutek:** napastnik widzi plan dnia Siergieja z klientami (imię, telefon, e-mail, uwagi do wizyty — także zdrowotne) i zmienia jego grafik.
  Potwierdzone próbą: wynik `linked`, połączone konto `napastnik@example.com`.
- **Poprawka:** reguła usunięta (aplikacja nigdy nie zmienia profilu bezpośrednio — `grep -rn "\.from(" mobile/src mobile/app` = 0 wyników,
  wszystko idzie przez funkcje bazy); łączenie po **potwierdzonym** adresie z `auth.users`; jednorazowo `profiles.email` = adres z konta logowania.
  Niepotwierdzone konto → jasny komunikat „Konto … nie jest jeszcze potwierdzone”.
- **Test:** `fixes_2026_12_01.sql` B1 (6 sprawdzeń).

### B2 — stary e-mail w profilu
- Wyzwalacz reagował tylko na `update of email_confirmed_at` — po zmianie adresu e-mail profil (widoczny w Koncie i dla właściciela) zostawał stary.
- **Poprawka:** wyzwalacz na `update of email, email_confirmed_at`. **Test:** B2.

### B3 — godziny pracy na styku dyżurów (sprzedaż)
- **Jak wywołać:** Siergiej w „Mój grafik” klika „Rano” (10–14) i „Popołudnie” (14–18) → pracuje 10–18, ale klient nie zarezerwuje 13:30 (60 min)
  ani 13:00 (90 min). Tak samo Ania (etat 12–20) + dodatkowy dyżur 20–22: wizyta 19:30–20:30 niemożliwa.
- **Przyczyna:** `provider_available` wymagała, żeby JEDEN dyżur albo JEDNA reguła tygodniowa obejmowała całą wizytę; aplikacja (`workWindows`
  w `mobile/src/slots.ts`) liczyła tak samo, więc godzin w ogóle nie pokazywała.
- **Poprawka:** `provider_works` — suma przedziałów (dyżury + stałe godziny, `range_agg`), `provider_available` = `provider_works` + brak urlopu;
  aplikacja łączy stykające się okna w jedno. Przerwa między dyżurami i urlop dalej blokują.
- **Test:** B3 (4 sprawdzenia) + `slots.test.mjs` 12–15 (także dyżur do północy).

### B4 — ochrona dyżuru z klientami
- Po B3 musi liczyć tak samo: nie da się usunąć jednego z dwóch dyżurów, na których styku jest wizyta; wydłużenie dyżuru nie jest już odrzucane;
  dyżur zbędny (wizytę pokrywają stałe godziny) można usunąć. Wyzwalacz sprawdza stan PO zmianie (AFTER). Komunikat podaje najbliższą wizytę.
- **Test:** B4 (6 sprawdzeń).

### B5 — zmiana stałych godzin przy zapisanych klientach
- **Jak wywołać:** Panel → Masażyści → Ania: piątek 12–21 → 12–20, a w piątek o 20:00 jest klient. Albo przełączenie „Na etacie” → „Dochodzi”.
  Zapis przechodził — klient przychodził, a w grafiku nikt nie pracował.
- **Poprawka:** `admin_save_therapist` odrzuca zmianę z datą najbliższej takiej wizyty („Ania ma zapisanych klientów poza nowymi godzinami…”).
- **Test:** B5 (4 sprawdzenia).

### B6 — wyścig przy rezerwacji
- `book_appointment` blokował (`for share`) tylko dyżur obejmujący całą wizytę. Przy wizycie na styku dwóch dyżurów żaden jej nie obejmował,
  więc równoległe usunięcie dyżuru mogło przejść. Teraz blokowane są wszystkie dyżury nachodzące na wizytę.

### B7 — usuwanie konta inną drogą
- „Usuń konto” w aplikacji działało (`delete_my_account`), ale usunięcie w panelu Supabase / przez SQL (np. klient prosi telefonicznie)
  kończyło się błędem klucza obcego `bookings_client_id_fkey`.
- **Poprawka:** wyzwalacz `profiles_before_delete` robi to samo co przycisk (odwołuje przyszłe wizyty, zwalnia terminy, usuwa dane osobowe z historii,
  anuluje nieopłacone bony i karnety), a klucze obce mają `on delete set null`. **Test:** B7 (5 sprawdzeń).

### B8 — ocena cudzej wizyty
- Numery rezerwacji są publicznie widoczne w zajętości (`resource_reservations`, reguła `public_busy`), a reguła `own_feedback` sprawdzała tylko
  autora oceny. Teraz ocena tylko do własnej rezerwacji. **Test:** B8.

## Aplikacja — `mobile/`

| ID | Waga | Co widać | Gdzie |
|----|------|----------|-------|
| A1 | **wysoki (Android)** | ucięte napisy dolnych zakładek na telefonach z przyciskami nawigacji | `app/(tabs)/_layout.tsx` — `height: 64` |
| A2 | **wysoki (Android)** | „Zapisz / Anuluj / + Dodaj” w panelu wchodzi pod przyciski systemowe telefonu | `src/admin-ui.tsx` `as.bottomBar` (18 ekranów `app/admin/*`) |
| A3 | średni | po uruchomieniu 1–3 s: „Dane przykładowe”, przyciski „Panel właściciela / Grafik / Plan dnia” u KAŻDEGO klienta, zalogowany widzi formularz logowania | `src/session.ts` stan początkowy `isOwner: true`, `mode: 'demo'`; ładowanie po kolei |
| A4 | średni (zaufanie) | wizyta opłacona karnetem w „Moich wizytach” jako „170 zł · płatność na miejscu” | `app/(tabs)/konto.tsx` `BookingRow`, typ `MyBooking` bez `pass` |
| A5 | drobny | „Odwołaj” przy wizycie, która już trwa / się odbyła (baza i tak odmawia) | `konto.tsx` `BookingRow` |
| A6 | drobny | Start „Twoja następna wizyta” pokazuje poranną, już odbytą wizytę; „2 masaży w ofercie” | `app/(tabs)/index.tsx` — `bookings[0]` |
| A7 | drobny | wylogowanie na tablecie wylogowuje też telefon | `src/backend.ts` `signOut()` (domyślnie wszystkie urządzenia) |
| A8 | średni (telefon) | dotknięcie powiadomienia otwiera ekran dwa razy / aplikacja wraca do starego powiadomienia | `src/notifications.ts` `listenForNotificationTaps` |
| A9 | średni | = B3 w aplikacji + gotowe dyżury nachodziły („Wieczór” 17–21 na „Popołudnie” 14–18 → „Ten dyżur nachodzi…”) | `src/slots.ts` `workWindows`, `app/grafik.tsx` `PRESETS` |
| A10 | drobny (sprzedaż) | Masaż: zawsze zaznaczone „jutro”, nawet gdy jutro nikt nie pracuje → „Brak wolnych terminów” | `app/masaz.tsx` `useState(DAYS[1].key)` |
| A11 | drobny (dostępność) | przycisk w przycisku („Dodaj” w karcie „Zostań na wieczór w saunie”) | `app/masaz.tsx` |
| A12 | drobny | „2 nowych”, „2 nadchodzących” w panelu | `app/panel.tsx` |
| A13 | drobny (mały telefon) | „Wydarzenia” ucięte do „Wydarze…” na ekranie 360 pt | `app/(tabs)/_layout.tsx` |

Szczegóły:
- **A1:** biblioteka zakładek (`expo-router/build/react-navigation/bottom-tabs/views/BottomTabBar.js`: `height: tabBarHeight, paddingBottom: insets.bottom`)
  odejmuje systemowy pasek od stałej wysokości 64 → na Androidzie z 3 przyciskami (ok. 48 pt) na napisy zostawało ok. 16 pt. Teraz `56 + insets.bottom`.
  Aplikacja na SDK 58 / RN 0.88 / targetSdk 36 działa zawsze „od krawędzi do krawędzi” — to dotyczy każdego Androida 15+.
- **A2:** nowy komponent `BottomBar` (odsuwa się od paska systemowego), większy zapas pod treścią (`st.content` 72, `as.content` 160).
- **A3:** `isOwner` na starcie `false`, tryb znany od razu, Konto pokazuje „Wczytuję konto…”, potem konto; ustawienia/skrzynka/bony/karnety równolegle.
  Brak sieci przy starcie: karta „Brak połączenia — Spróbuj ponownie” (zamiast samego formularza logowania).
- **A4:** „Opłacone karnetem nr 501” (i liczba wejść przy saunie) zamiast ceny. Dane były już w bazie (`app_my_bookings` → `booking_pass`).
- **A5:** zasada jak w `cancel_booking`: masaż/wydarzenie do rozpoczęcia, wieczór w saunie do 2 h przed końcem (`cancelDeadline` w `src/session.ts`);
  po terminie: „Odwołanie: zadzwoń” albo „Zakończona”.
- **A8:** każde dotknięcie obsługiwane raz (`identifier` + `actionIdentifier`), po obsłużeniu `clearLastNotificationResponse()` (API SDK 58).

## Symulacja testów Google (raport przedpremierowy Google Play)
**Jak:** w kontenerze nie ma wirtualizacji (emulatora Androida), a emulatory w chmurze Expo są płatne — dlatego symulacja w przeglądarce
z emulacją telefonów z Androidem, tak jak robi to Google w raporcie przedpremierowym:
1. **Robot** (jak „Robo test”): 39 ekranów (klient + panel) × 3 urządzenia — Galaxy S8 (mały, 360 pt), Pixel 7, Galaxy Tab S4 (tablet) = 117 ekranów;
   do 15 dotknięć na ekranie (162 kliknięcia; robot nie wysyła formularzy i niczego nie usuwa); błędy JS, awarie, zrzuty ekranu.
2. **Dostępność** jak Accessibility Scanner / ATF Google: cele dotyku ≥ 48 dp, kontrast tekstu ≥ 4,5:1, podpisy, element klikalny w klikalnym (axe-core 4.10).
3. **Paczka na Androida** (`npx expo export --platform android`) — kompiluje się do kodu Hermes; przegląd konfiguracji pod wymagania Google Play.
Skrypt: `mobile/tests/prelaunch.cjs` (instrukcja w nagłówku pliku).

| Sprawdzenie | Przed poprawkami | Po |
|-------------|------------------|----|
| Błędy JS / awarie ekranów (117 ekranów) | 0 | 0 |
| Awarie po dotknięciu (robot, 162 kliknięcia) | 0 | 0 |
| Ekran szerszy niż telefon (przewijanie w bok) | 0 | 0 |
| Kontrast tekstu | 5 elementów na 3 ekranach (przyciemnione wieczory w saunie 2,74:1, „Aktywny” w panelu 2,48:1) | 0 |
| Element klikalny w klikalnym | 9 na 7 ekranach panelu (przełącznik w wierszu) + karta „Zostań na wieczór w saunie” | 0 |
| Cele dotyku < 48 dp (rodzaje, Pixel 7) | 360 | 100 — **na ekranach klienta 0**; reszta w panelu właściciela (dni w Planie/Panelu, zadania) i strzałka „wstecz” z wersji web (w aplikacji na telefonie ma 48 dp) |
| „Wydarzenia” w dolnym pasku na telefonie 360 pt | ucięte „Wydarze…” | całe |
| Pasek zakładek i dolne paski na Androidzie z przyciskami | ucięte / pod paskiem systemowym | poprawione (A1, A2) |

Poprawki z tej symulacji (oprócz A1/A2/A11/A13): przyciski i chipy z polem dotyku 48 pt (`Button`, `Chip` w `src/ui.tsx`, `Pill`, `Btn` link,
`Stepper` w `src/admin-ui.tsx`), własny przełącznik 48 × 48 z rolą „przełącznik” i stanem `aria-checked` (`AppSwitch`, `AdminSwitch`, `ToggleRow`)
zamiast systemowego `Switch` (ok. 40 × 20 na Androidzie), link tekstowy `TextLink` (48 pt), dzwonek 48 × 48, kontrast przyciemnionych wieczorów
(0.45 → 0.75) i kolorów stanu bonu/karnetu na jasnym tle panelu (`STATE_COLOR_LIGHT`, `PassBadge light`), stan „niedostępny” dni bez masażysty.
Przy okazji: pola „zaznacz” nie podawały stanu w wersji web (`accessibilityState` nie wystarcza w react-native-web — dodane `aria-checked`).

**Wymagania Google Play poza kodem:**
- ✅ `targetSdk` 36 (Android 16), `minSdk` 24 — spełnia wymagania; zgoda na powiadomienia (Android 13+) pytana w aplikacji.
- ✅ Usuwanie konta w aplikacji (Konto → Usuń konto). Google wymaga **także strony WWW**, na której można poprosić o usunięcie konta bez aplikacji — do przygotowania (link wpisuje się w Play Console).
- ⚠️ **Ikona = domyślna ikona Expo** (niebieskie „A”) — sklep i ekran telefonu pokażą ją zamiast logo.
- ⚠️ **Polityka prywatności** (adres WWW wymagany w Play Console) i formularz **„Bezpieczeństwo danych”** (zbierane: e-mail, imię i nazwisko, wizyty, uwagi do wizyt, adres powiadomień telefonu).
- ⚠️ Do sklepu idzie paczka **AAB** — profil `production` w `eas.json` (profil `preview` robi APK tylko do testów).
- ⚠️ Nowe konto **osobiste** Google Play Console: przed publikacją test zamknięty z kilkunastoma testerami przez 14 dni (wymóg Google — sprawdzić aktualne liczby przy zakładaniu konta; konto firmowe tego nie wymaga).
- ℹ️ Nazwa pakietu `pl.saunazapiecek.app` — po pierwszej publikacji nie do zmiany.

## Znane, świadomie zostawione albo do decyzji właściciela
1. **Strefa czasowa telefonu** (zasada krytyczna nr 4): wolne godziny, dni i godziny wizyt liczone w strefie telefonu — ok. 34 miejsca
   (`getHours`, `new Date(r, m, d, …)`, `toDateString` w `src/slots.ts`, `src/sauna.ts`, `app/grafik.tsx`, `app/panel.tsx`, `app/admin/*`).
   Telefon w Polsce = poprawnie; telefon na czasie litewskim (+1 h) albo białoruskim (+2 h) — przesunięte godziny i błędy „Masażysta nie pracuje”.
   Plan: moduł `src/tz.ts` bez `Intl` (reguły UE czasu letniego: ostatnia niedziela marca/października, 01:00 UTC) i zamiana pomocników w `slots.ts`;
   testy uruchamiać z `TZ=Europe/Vilnius` i `TZ=America/New_York`.
2. **Brak „Nie pamiętam hasła”** — klient, który zapomni hasła, nie odzyska konta. Wymaga Site URL / przekierowań w panelu Supabase
   (connector tego nie zmienia) i ekranu w aplikacji; alternatywa zgodna z zasadą nr 8: logowanie kodem z e-maila (szablon e-mail z `{{ .Token }}`).
3. **Ikona aplikacji = domyślna ikona Expo** (`mobile/assets/images/icon.png`, `android-icon-*.png`, `app.json` `adaptiveIcon.backgroundColor` `#E6F4FE`)
   — przed publikacją w Google Play podmienić na logo marki (pliki marki są na komputerze właściciela, `brand/README.md`).
4. `providers.room_rate_per_hour` czytelne publicznie (reguła `public_read` na `providers`) — dziś puste; przed wpisaniem stawek najmu przenieść do osobnej tabeli.
5. `public_busy` na `resource_reservations` ujawnia numery rezerwacji (aplikacja używa `app_availability`) — można usunąć regułę.
6. Odwołanie wynajmu całego obiektu przez `cancel_booking` (zamiast `admin_cancel_rental`) zostawia zapytanie w stanie „accepted”.

## Gdzie zacząć szukać następnym razem
1. **Najnowsza gałąź** (PR) i stan żywej bazy (`list_migrations`), nie `main`.
2. **Reguły RLS z prawem zapisu** (`for all`, `for update`, `for insert`): czy aplikacja ich używa? Każda pozwala klientowi zapisać coś
   z pominięciem walidacji. Szukaj miejsc, gdzie baza „ufa” polom, które klient może sam zmienić (e-mail, telefon, imię w `profiles`).
3. **Funkcje `security definer` dostępne dla `anon` / `authenticated`** — lista jednym zapytaniem (niżej); każda musi sama sprawdzać, kto woła.
4. **Ta sama reguła w bazie i w aplikacji** — `provider_works` ↔ `workWindows` (`src/slots.ts`), `cancel_booking` ↔ `cancelDeadline`,
   `session_book` ↔ `MAX_SEATS`; po każdej zmianie jednej strony test drugiej.
5. **Start aplikacji** (`src/session.ts`): co widać, zanim przyjdą dane (stan początkowy, `ready`).
6. **Android od krawędzi do krawędzi:** wszystko, co przyklejone do dołu ekranu (`position: 'absolute', bottom: 0`, stała `height`) — potrzebuje
   `useSafeAreaInsets`. Zrzuty z małego telefonu (360 pt) i z tabletu.
7. **Powiadomienia** (`src/notifications.ts`): obsługa dotknięcia dokładnie raz.
8. **Czas:** `getHours`, `getDay`, `new Date(r, m, d, …)`, `toDateString` = strefa telefonu.
9. **Liczebniki** w tekstach: zawsze `plural()` z `src/plural.ts`.
10. **Pieniądze i wejścia** (bony, karnety): testy równoległe w `run_local.sh` — przy każdej zmianie funkcji `pass_consume`, `admin_redeem_voucher`.

### Komendy
```
# baza (lokalny PostgreSQL 16, port 5499)
PGHOST=/var/tmp/zapiecek-pg PGPORT=5499 PGUSER=postgres bash supabase/tests/run_local.sh
# efektywne definicje funkcji i reguł po wszystkich migracjach (w bazie testowej)
psql -At -c "select pg_get_functiondef(p.oid) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'"
psql -At -c "select tablename, policyname, cmd, qual, with_check from pg_policies where schemaname = 'public'"
# kto może wywołać funkcję
psql -At -c "select p.proname, has_function_privilege('anon', p.oid, 'execute'), has_function_privilege('authenticated', p.oid, 'execute') from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prosecdef"
# aplikacja (w mobile/)
npx tsc --noEmit
for t in backend catalog slots sauna owner content push vouchers passes; do node --experimental-strip-types --import ./tests/register.mjs tests/$t.test.mjs; done
npx expo export --platform web --output-dir /tmp/web && PGDATABASE=e2e node tests/e2e.cjs /tmp/web /tmp/shots preview   # demo | live
npx expo export --platform android   # paczka na telefon kompiluje się (Hermes)
```
