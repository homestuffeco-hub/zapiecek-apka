# Audyt bezpieczeństwa i gotowości do sprzedaży (18.12.2026)

Pierwszy audyt skillem `zapiecek-audyt`. Badane: `zapiecek-1.1.0-3` (APK), kod, żywa baza (tylko odczyt), historia gita. Sam audyt niczego nie zmienił. Poprawki Z1 i Z2 włączono na żywo 18.12.2026.

**Werdykt:** baza i plik APK są w dobrym stanie, ale logowanie ma jedną poważną dziurę (Z1). Zamknięta tego samego dnia migracją 0063; czeka jeszcze próba na telefonie.

## Drugi przebieg, pełny audyt (18.12.2026 wieczorem, po migracji 0063)

Audyt był samym odczytem. Poprawki weszły osobno tego samego dnia:
- **Na żywo (migracja `0064_privacy_fixes.sql`):** Z3, Z7, Z8, Z9 i pełniejsza kopia bazy. Przed wgraniem zrobiona kopia, po wgraniu próba usunięcia konta na żywej bazie z wycofaniem.
- **W kodzie, czeka na aktualizację telefonów (OTA):** Z11 i komunikat „Konto już istnieje” po zmianie Z9. Do tego czasu osoba, która zakłada konto na zajęty adres, zobaczy komunikat o złym haśle.
- **Otwarte:** Z10 (wyłączenie Facebooka w panelu Supabase).

**Werdykt:** nie ma dziury, przez którą obca osoba dostałaby się do danych klientów albo przejęła konto znaną nam drogą. Do poprawy przed Google Play jest jedna rzecz: dane, które zostają po usunięciu konta (Z7).

### Z7. Po usunięciu konta zostają imię, telefon i e-mail w zapytaniach o wynajem
**Waga: średnia, przed sklepem do poprawy. Status: POTWIERDZONE** (odtworzone lokalnie).

- **Dowód:** `delete_my_account` i `profiles_before_delete` nie dotykają `venue_inquiries`. Klucz obcy zeruje tylko `client_id`. W próbie po usunięciu konta zostały: imię i nazwisko, telefon, e-mail, treść wiadomości oraz `source_key` z numerem konta.
- **Co może się stać:** aplikacja i strona `usuwanie-danych` obiecują usunięcie tych danych, a tak się nie dzieje. Google Play wymaga, żeby usunięcie konta usuwało też powiązane dane.
- **Poprawka:** w `profiles_before_delete` (działa przy każdej drodze usunięcia) wyczyścić dane kontaktowe, wiadomość i `source_key`. Prośby bez odpowiedzi anulować. Do decyzji: co z potwierdzonym przyszłym wynajmem, bo Paweł musi wiedzieć, kto przyjedzie.
- **Sprawdzenie:** test SQL: zapytanie, usunięcie konta, brak danych osoby w `venue_inquiries`.

### Drobne (waga niska)

| Nr | Co | Dowód | Poprawka |
|---|---|---|---|
| Z3, szerzej | Ukrytą liczbę miejsc oddaje samo `app_events`, nie tylko `session_seats_left`. Dawna poprawka by nie wystarczyła | żywe API bez logowania: 3 z 3 wydarzeń z `hideSeats` mają `left`, `taken` i `capacity` | baza oddaje gotowy napis („Są wolne miejsca”, „Ostatnie miejsca”), a liczby tylko właścicielowi; ekran liczy dziś napis z `left` (`sauna.ts:147`) |
| Z8 | Notatka Pawła lub masażysty do rezerwacji to to samo pole, co uwagi klienta. Klient może ją odczytać przez API i nadpisać | `bookings.notes`; próba lokalna: klient przeczytał i zmienił notatkę właściciela. W aplikacji klient jej nie widzi | osobna kolumna na notatkę obsługi, bez prawa odczytu dla klienta |
| Z9 | Można bez limitu sprawdzać, czy dany e-mail ma konto | `register_with_password` odpowiada „Konto już istnieje” przed limitem; 50 prób, 0 zapisanych | liczyć też te próby. Uwaga: `raise` cofa zapis próby, więc funkcja musi zwrócić wynik, jak `claim_voucher` |
| Z10 | Facebook jest ukryty w aplikacji, ale włączony na serwerze | `/auth/v1/settings`: `facebook: true`; `login.hidden` | jeśli na razie niepotrzebny, wyłączyć w panelu Supabase |
| Z11 | Po wylogowaniu bez internetu telefon może dalej dostawać powiadomienia poprzedniej osoby. Status: PRAWDOPODOBNE | `notifications.ts:49`: adres telefonu jest tylko w pamięci, a błąd wyrejestrowania jest pomijany | zapamiętać adres w telefonie i ponowić wyrejestrowanie |

Nadal otwarte z pierwszego przebiegu: Z4, Z5, Z6 (następny APK), kopia bazy poza Supabase, zbieranie awarii.

### Wyniki sprawdzeń
- **Testy SQL:** 43 pliki. Jedyny FAIL (`app_api.sql`, duplikat nazwy z „Ą”) to skutek ustawienia językowego `C` w lokalnej bazie. Żywa baza ma `en_US.UTF-8` i porównuje polskie litery poprawnie. Testy równoległe zgodne z oczekiwaniem: 4/5/23/5.
- **Aplikacja:** `tsc` bez błędów, 15 z 15 plików testów JS przechodzi. Funkcje serwerowe: 14 i 11 testów OK.
- **Żywe API jako gość:** zero wierszy z profili, rezerwacji, zapytań, bonów, opinii i adresów telefonów. Katalog nie oddaje e-maili masażystów.
- **Baza:** każda tabela z RLS, zero zapisu z pominięciem funkcji, kopia z 18.12 `ok`, zero błędów cron w dobie, w logach API z doby brak odpowiedzi 5xx.
- **Funkcje serwerowe:** `backup`, `send-sms` i `publish-apk` na serwerze mają ten sam kod co repozytorium.
- **APK:** wynik bez zmian, ten sam certyfikat. Ostatnia aktualizacja OTA to grupa `a6492a27` z poprawką logowania.
- **Historia gita:** brak kluczy w sprawdzonych wzorach.
- **Wydajność (Supabase Advisor):** 68 kluczy obcych bez indeksu, 240 uwag o nakładających się regułach, 13 o `auth.uid()` w regułach. Przy kilkudziesięciu wierszach w tabelach bez znaczenia, wrócić przed większym ruchem.

- **Serena (692 eksporty w 65 plikach `mobile/src`, potwierdzone wyszukiwaniem tekstu):** 9 nieużywanych: `isCatalogLoaded`, `getForumState`, `PREVIEW_FORUM`, `articles` i `place` w `mock.ts`, `clearOwner`, `eveningOn`, `useShifts`, `isSame`. Kolejnych 8 używają tylko testy. Osiem można usunąć. `clearOwner` lepiej podłączyć do wylogowania: zadania i zapytania właściciela zostają dziś w pamięci do zamknięcia aplikacji (ekrany zasłania `OwnerGate`, więc nikt ich nie zobaczy).

### Uzupełnienie: wszystkie funkcje, adresy powrotu, odtworzenie bazy
- **Funkcje:** przeczytana treść wszystkich 419 funkcji żywej bazy. Nowej drogi do cudzych danych nie ma. Dodatkowo: dane z wynajmu były kopiowane także do notatki rezerwacji (objęte poprawką Z7). Wewnętrznie `book_sauna_evening` nadal przyjmuje pojedynczy wieczór, choć ekran go nie sprzedaje (migracja 0052 ukryła tylko ekran); zostaje, bo korzystają z tego promocje.
- **Adresy powrotu po logowaniu:** serwer odrzuca obce strony i `localhost`, przyjmuje tylko adresy `saunazapiecek://`. Sprawdzone z zewnątrz celowo złym kodem.
- **Odtworzenie z kopii:** cztery kopie (11, 12, 17 i 18.12) odtworzone lokalnie, każda tabela co do wiersza zgodna, powiązania całe, nowsze migracje wchodzą na odtworzone dane. Znalezione i naprawione luki:
  1. po dawnej instrukcji trzy liczniki (bony, dukaty, wiadomości) stałyby w miejscu i pierwsza sprzedaż bonu kończyłaby się błędem,
  2. kolumny `vouchers.code_key` nie wolno wgrywać, bo baza liczy ją sama,
  3. Supabase nie pozwala wyłączyć sprawdzania powiązań, więc tabele trzeba wgrywać w dobrej kolejności,
  4. zdjęć nie było w żadnej kopii.

### Nie sprawdzono w tym przebiegu
- Telefon: logowanie Google po 0063, powiadomienia, wylogowanie bez internetu.
- Panel Supabase: limity prób logowania i SMTP (Chrome był wylogowany z Supabase). 2FA na kontach, wymiana klucza Firebase. Odtworzenie na prawdziwym, pustym projekcie Supabase (sprawdzone tylko lokalnie).
- `calendar-sync`: plik `sync.ts` nie był porównany z repozytorium.

## Znaleziska z pierwszego przebiegu

### Z1. Ktoś może założyć konto na cudzy e-mail i zachować do niego dostęp
**Waga: wysoka. Status: PRAWDOPODOBNE** (droga wynika z kodu i dokumentacji Supabase, nie była odtwarzana).

- **Dowód:** `register_with_password` (`supabase/migrations/0031_password_signup.sql:46`) wpisuje `email_confirmed_at = now()` i `email_verified: true` bez sprawdzenia adresu. Supabase łączy konta o tym samym e-mailu i usuwa przy tym tylko tożsamości [niepotwierdzone](https://supabase.com/docs/guides/auth/auth-identity-linking). Nasza funkcja omija więc tę ochronę.
- **Co może się stać:** obca osoba zakłada konto na adres klienta i ustawia swoje hasło. Klient wchodzi później przez Google i trafia na to samo konto. Obca osoba nadal loguje się swoim hasłem i widzi wizyty, bony oraz uwagi o zdrowiu.
- **Gorszy wariant:** to samo z adresem masażysty. `admin_link_therapist_account` (`0030_one_login.sql`) łączy po samym adresie, więc właściciel nadałby obcej osobie dostęp do klientów tego masażysty.
- **Co ogranicza szkodę:** roli właściciela tak się nie zdobędzie, bo `owner_promote` wymaga, żeby pierwszą drogą logowania było Google lub Facebook. Dziś wszystkie 4 konta są z Google i żadne nie ma hasła, więc nikt nie został tak przejęty.
- **Poprawka (WGRANA 18.12.2026):** migracja `0063_login_takeover.sql`. Gdy Google lub Facebook pierwszy raz potwierdzi adres konta z hasłem, baza kasuje stare hasło, otwarte sesje, dopięty numer telefonu, klucze dostępu i telefony zapisane do powiadomień. Panel łączy masażystę po e-mailu tylko wtedy, gdy Google lub Facebook potwierdził ten adres; łączenie po numerze telefonu bez zmian. Zakładanie konta bez maila potwierdzającego zostaje.
- **Sprawdzenie:** `supabase/tests/login_takeover.sql` 18 ok, bez migracji 9 FAIL. Prawdziwego łączenia kont przez serwer logowania Supabase nie da się odtworzyć lokalnie, więc potrzebna jest próba na koncie testowym. Próba w żywej bazie z wycofaniem przeszła.
- **Co zostaje:** token wydany przed przejęciem działa do wygaśnięcia, w Supabase domyślnie godzinę. Klient, który sam założył konto hasłem, po pierwszym wejściu przez Google loguje się już przez Google.

### Z2. Link może zalogować telefon na cudze konto
**Waga: średnia. Status: POTWIERDZONE w kodzie**, nie próbowane na telefonie.

- **Dowód:** `mobile/src/backend.ts:289-296` przyjmuje z linku `saunazapiecek://auth-callback` gotowe `access_token` i `refresh_token`. Taki link może wywołać każda strona i aplikacja.
- **Co może się stać:** wylogowany klient klika link i nieświadomie pracuje na koncie atakującego, np. wpisuje tam telefon i uwagi o zdrowiu. Zalogowanych chroni warunek w `app/auth-callback.tsx:22`.
- **Poprawka (WYSŁANA 18.12.2026):** aplikacja bierze z linku tylko `code` (`readAuthReturn` w `backend.ts`). Kod PKCE działa wyłącznie w telefonie, który zaczął logowanie. Test `backend.test.mjs` 20–22. Wystarczy OTA.

### Drobne

| Nr | Co | Dowód | Poprawka |
|---|---|---|---|
| Z3 | Liczbę wolnych miejsc, ukrytą na ekranie, można odczytać przez API | `session_seats_left` dostępna bez logowania; `sessions.capacity` czytelne; 25 terminów z `hide_seats` | funkcja zwraca pusto, gdy `hide_seats`; odebrać odczyt kolumny `capacity`, jeśli nic go nie używa |
| Z4 | Kopia zapasowa Androida może objąć sesję logowania | `allowBackup` = true, sesja w AsyncStorage (`backend.ts:52`) | `allowBackup: false` w następnym APK |
| Z5 | Zbędny dostęp do pamięci telefonu | `READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE` w APK | dopisać do `blockedPermissions`, sprawdzić wybór zdjęć |
| Z6 | Android 7 i 8 dopuszcza `http://` | brak wpisu `usesCleartextTraffic`, minSdk 24; własne adresy są https | ustawić na false w następnym APK |

## Fałszywe alarmy
- `sb_secret_…` w paczce JS: to sklejone stałe z Expo Router, nie klucz. Skaner już to rozróżnia.
- `minimatch` w `npm audit`: narzędzie Expo do budowania (`@expo/fingerprint`), nie działa w telefonie. `npm audit fix --force` cofnąłby Expo do wersji 52.
- Funkcje `therapist_*` i `admin_settle_booking` bez widocznej kontroli: kontrola jest w `provider_can_manage` i `can_settle`.
- Funkcje składające SQL: żadna wartość od użytkownika nie trafia do zapytań w trzech z nich. Czwarta, `backup_export`, nie jest dostępna dla klientów.
- `publish-apk` bez logowania: plik, nazwa i suma SHA-256 są wpisane w kod, a istniejącego pliku nie nadpisuje.

## Sprawdzone i dobre
- 63 tabele, każda z RLS. Żadnej nie da się zmienić z pominięciem funkcji. Wszystkie funkcje `security definer` mają stały `search_path`.
- Publicznie widoczne kolumny nie zawierają danych klientów. Realtime wyłączony, kopie bazy w prywatnym koszu.
- APK: brak kluczy tajnych, bez debugowania, targetSdk 36, 26 z 26 bibliotek 64-bit gotowych na 16 KB, certyfikat ten sam co w poprzedniej wersji.
- Historia gita (184 commity): brak kluczy w czterech sprawdzonych wzorach.
- Nocna kopia z 18.12 `ok`, 0 nieudanych zadań cron w ostatniej dobie. Security Advisor: znane uwagi i wyłączona ochrona przed wyciekłymi hasłami.

## Nie sprawdzono
- Prawdziwy telefon: linki, wylogowanie, powiadomienia, zdjęcia, TalkBack.
- Panel Supabase: adresy powrotu, limity prób. Włączone 2FA na Expo, GitHub, Google i Supabase.
- Czy klucz Firebase Admin ze zrzutu z 10.12 został wymieniony.
- Kryptograficzna weryfikacja podpisu APK (wymaga `apksigner`).
- Odtworzenie bazy z kopii. Pełny przegląd treści wszystkich funkcji: czytane były tylko te z listy podejrzanych.

## Co mamy, czego brakuje, co dodać

Poziomy: **1** = przed szerszym udostępnieniem, **2** = przed Google Play, **3** = przed sprzedażą innym salonom, **4** = przewaga nad konkurencją.

| Obszar | Mamy | Brakuje | Dodać | Poziom |
|---|---|---|---|---|
| Logowanie | Google, e-mail, PKCE, usuwanie konta | Z1, Z2, działające „Nie pamiętam hasła” | dwie poprawki, własna poczta wysyłająca | 1 |
| Kopie | nocna kopia w Supabase, suma kontrolna | druga kopia poza Supabase, próba odtworzenia | codzienna kopia na Dysk, odtworzenie raz na kwartał | 1 |
| Awarie | ekran błędu Expo Router | zbieranie awarii, alarm, gdy staje kopia lub cron | `expo-observe`, powiadomienie do budującego | 1 |
| Dostęp do kont | sekrety poza repo | potwierdzone 2FA, pewność wymiany klucza Firebase | jednorazowy przegląd kont | 1 |
| Google Play | API 36, 16 KB, polityka, zasady forum | konto dewelopera, formularze, plik AAB, opis | lista w `zapiecek-sklep` | 2 |
| Uprawnienia APK | brak `SYSTEM_ALERT_WINDOW` | Z4, Z5, Z6 | trzy wpisy w `app.json`, nowy APK | 2 |
| Testy | testy SQL i 16 plików JS | automat po każdej zmianie, aktualny `e2e.cjs` | GitHub Actions: `tsc`, testy JS, testy SQL | 2 |
| Wiele salonów | `location_id` w części tabel | `is_admin()` jest globalne, `current_location()` bierze pierwszy obiekt | organizacje, role i RLS na salon, testy izolacji | 3 |
| Marka salonu | palety kolorów, układ ekranu głównego | nazwa, logo, ikona i adresy wpisane na stałe | konfiguracja marki na salon, osobne buildy | 3 |
| Zakładanie salonu | pliki startowe pisane ręcznie | kreator dla nowego właściciela | import usług, personelu i godzin | 3 |
| Zarabianie na aplikacji | nic | cennik, abonament, umowa, regulamin, pomoc | pakiety, rozliczenia, panel klientów | 3 |
| Płatności online | statusy i kwoty w bazie | przedpłata, BLIK, zwroty | operator płatności, najpierw bony i karnety | 4 |
| iPhone | wspólny kod Expo | konto Apple, build, testy | wersja iOS, logowanie Apple | 4 |
| Języki | polski | teksty wpisane w ekranach | i18n, potem angielski | 4 |
| Dostępność | etykiety i role na większości przycisków | próba z TalkBack i dużą czcionką | przegląd na telefonie | 4 |
| Wartość dla właściciela | utarg, lojalność, push, kalendarz | raport „ile zarobiła aplikacja” | powroty klientów, puste terminy, skuteczność promocji | 4 |

**Kolejność:** Z1 i Z2, kopia i zbieranie awarii, nowy APK z Z4–Z6, Google Play, a wielodostępność dopiero potem, jako osobny projekt. Jeden salon działający kilka tygodni bez wpadki jest najlepszym argumentem sprzedażowym.
