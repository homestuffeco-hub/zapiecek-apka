# CLAUDE.md — Sauna Zapiecek: aplikacja mobilna

> Instrukcja dla Claude Code. Przeczytaj w całości przed pierwszą zmianą w kodzie.

## Język i komunikacja
- **Nie poruszaj tematu RODO w rozmowie z właścicielem**, chyba że sam zapyta — rób robotę.
- **Zawsze odpowiadaj po polsku.** Kod, nazwy zmiennych, tabel i commitów — po angielsku. Teksty w UI — po polsku (przygotuj i18n od początku, PL domyślnie, EN później).
- Właściciel (użytkownik) **nie jest programistą**. Tłumacz decyzje techniczne prostym językiem, krótko. Zawsze proponuj najprostsze, najbardziej niezawodne i bezpieczne rozwiązanie.
- Zanim zrobisz coś nieodwracalnego (migracja kasująca dane, zmiana schematu na produkcji, publikacja w sklepach) — zapytaj.
- Pracuj małymi krokami: jedna funkcja → działa → commit → następna.

## Praca głównie z telefonu (ważne)
Właściciel pracuje **wyłącznie z telefonu**. Nie każ mu iść do komputera ani wykonywać list kroków — rób sam wszystko, co się da; proś tylko o to, czego naprawdę nie możesz zrobić, jednym zdaniem.
- **Źródło prawdy dla kodu: GitHub** — prywatne repozytorium `saunazapiecek-jpg/apkaPawelClaude` (od 29.11.2026). Układ: `mobile/` (aplikacja Expo), `supabase/` (migracje, seed, testy bazy), `docs/`, `brand/`, ten plik. Każda zmiana = commit z opisem; pracuj na gałęziach i przez pull requesty.
- **Google Drive**, folder **„sauna apka”**: kopie zapasowe (`kopie/`) i dokumenty dla właściciela.
- **Supabase (DZIAŁA od 29.11.2026):** projekt `sauna-zapiecek`, ref `giqiqimtvrnkifsvnvrv`, adres `https://giqiqimtvrnkifsvnvrv.supabase.co`, organizacja „Paweł”, region UE (Frankfurt, eu-central-1), plan Free, PostgreSQL 17. Wgrane migracje `0001`–`0011` oraz `seed_zapiecek.sql` (34 tabele z RLS, 16 masaży, 18 wariantów, 4 kategorie, 8 masażystów, 2 gabinety) i `seed_sauna_events.sql` (wieczór w saunie: limit 23, codziennie 17–23, cena pusta; 3 rodzaje wydarzeń) i `seed_content.sql` (4 artykuły w Wiedzy + szkic promocji; generowany z `mobile/src/content-seed.ts` przez `tools/gen-content-seed.ts`).
- **Claude ma dostęp do bazy przez connector Supabase (MCP)** podłączony do organizacji „Paweł”: zmiany schematu rób sam przez `apply_migration` (każda migracja też jako plik w `supabase/migrations/`), dane przez `execute_sql`, a po każdej zmianie DDL uruchom `get_advisors` (security). **Nie proś właściciela o klikanie w Supabase ani o klucze** — rób to przez connector.
- Stary pusty projekt `saunazapiecek` (ref `azujdupbwywqziqsxfar`, organizacja „saunazapiecek”) NIE jest używany — connector go nie widzi; właściciel może go usunąć.
- Hasło do bazy i klucze tajne (service_role / secret) nigdy w repo ani w czacie. Klucz **publishable** jest jawny z założenia (trafia do każdej zainstalowanej aplikacji, dane chronią RLS i funkcje bazy) — jest w `mobile/src/config.ts`, można go nadpisać zmiennymi `EXPO_PUBLIC_SUPABASE_URL` / `EXPO_PUBLIC_SUPABASE_KEY`.
- **Podgląd do klikania w telefonie (działa na ŻYWEJ bazie):** https://claude.ai/artifact/KirydveqqLeXC6Ck2PDGnW. Przeglądarka w ramce claude.ai nie może łączyć się z Supabase (blokada CSP), więc podgląd woła te same funkcje bazy przez **connector Supabase właściciela** (capability `mcp`: serwer `Supabase`, narzędzie `execute_sql`; działa jako właściciel bazy — rezerwacje klientów w podglądzie są wyłączone). Ktoś bez connectora zobaczy dane przykładowe.
  Publikacja po każdej zmianie ekranów: w `mobile/` `npx expo export --platform web --output-dir <dir>`; `index.html` z eksportu z podmienionym skryptem na `./js/app.js`, favicon na `./favicon.ico` i dopisanym na początku `<head>` skryptem `history.replaceState(null,"","/"+location.hash)` (trasa zawsze od „/”); pliki: `js/app.js` (= `_expo/static/js/web/entry-*.js`), `favicon.ico` i **wszystkie `assets/**`** (bez nich nie widać strzałki „wstecz”); `capabilities: {mcp: {servers: [{server: "Supabase", tools: ["execute_sql"]}]}}`. Przed publikacją: test `mobile/tests/e2e.cjs`.
- **Szkice na tablicy Design:** https://claude.ai/artifact/TnXU74rYkseWriCyhx34AX
- Docelowo podgląd natywny przez Expo Go / EAS Update i buildy w chmurze EAS — bez Xcode i bez komputera właściciela.
- Sekrety nigdy w plikach na Drive.

### Kopia zapasowa
- Kod: historia na GitHubie (każda zmiana = commit) — to jest kopia zapasowa kodu. Drive: tylko dokumenty dla właściciela.
- Baza Supabase: automatyczne backupy w projekcie + eksport przed ryzykowną migracją do `kopie/`.

## Fakty o obiekcie (potwierdzone przez właściciela 29.11.2026)
- **Sauna Zapiecek, ul. Podgórna 11, 16-010 Studzianki** (gm. Wasilków, okolice Białegostoku).
- **2 gabinety masażu. Masażyści: Ania — pełen etat (stałe godziny); Siergiej i Darek — dochodzą (sami otwierają grafik).** Naraz najwyżej 2 masaże (tyle, ile gabinetów i ile osób w pracy). Stały ma stałe godziny tygodniowe (`availability_rules`). **Dochodzący sami otwierają swój grafik** w aplikacji — ekran „Mój grafik” (`app/grafik.tsx`), tabela `provider_shifts` (migracja `0002_provider_shifts.sql`: RLS — każdy edytuje tylko swoje dyżury; dyżury nie mogą się nakładać; dyżuru z klientami nie da się usunąć ani skrócić; `book_appointment` odrzuca rezerwację poza dyżurem/godzinami i w czasie urlopu). Klient wybiera „Dowolna osoba” albo konkretnego masażystę. Wolne godziny w aplikacji liczy `freeSlots` w `src/slots.ts` (masażysta w pracy + wolny gabinet z buforem sprzątania); testy `node --experimental-strip-types mobile/tests/slots.test.mjs` 11/11, testy bazy `supabase/tests/rezerwacje.sql` (T, V, S1–S14, C1–C9) wszystkie zgodnie z oczekiwaniem.
- **Sauna mokra (8 miejsc) i sucha duża (15 miejsc).**
- **Sauna to NIE tury.** Jedno wejście na cały wieczór **17:00–23:00**, w cenie: obie sauny, basen, prysznice, domki, leżaki, ognisko. W bazie (migracja `0007_sauna_events.sql`): jeden wieczór = jeden wiersz `sessions` z `kind = 'sauna_evening'` i `evening_date`, zakładany dopiero przy pierwszej rezerwacji albo zmianie właściciela (`ensure_sauna_evening`); do tego czasu wieczór wynika z godzin tygodniowych strefy saun (`availability_rules` zasobu `Strefa saun`). Limit osób = pojemność strefy (`resources.capacity`), cena = cena usługi „Wieczór w saunie”. Klient: `book_sauna_evening(data, osoby)`; zapisy do **2 h przed końcem wieczoru** [DO POTWIERDZENIA], najwyżej **20 osób w jednej rezerwacji** (większa grupa = zapytanie). Pełny wieczór → lista oczekujących (`join_waitlist`). Właściciel: `admin_save_sauna_settings` (cena, limit, opis „co w cenie”, dni i godziny; wieczór z gośćmi nigdy nie zamyka się sam), `admin_set_sauna_evening` (zamknij/otwórz/limit jednego wieczoru), `admin_session_guests` (lista gości + oczekujący), `admin_add_guest` (gość z telefonu — zajmuje miejsca jak rezerwacja), `cancel_booking` (właściciel odwołuje każdą rezerwację).
- **Wydarzenia** (noce saunowe, ceremonie, warsztaty): `sessions` z `kind = 'event'` (tytuł, opis, start/koniec — może kończyć się po północy, limit miejsc, cena). Rodzaje = usługi z kategorią `wydarzenie`. Właściciel: `admin_save_event`, `admin_remove_event` (bez biletów — usuwa; z biletami — odwołuje i anuluje rezerwacje). Klient: `app_events`, `book_session`. Cena zapisuje się w rezerwacji (`booking_items.unit_price`) — późniejsza zmiana ceny nie rusza kupionych biletów.
- **Priorytet: masaż dopracowany; sauna i wydarzenia działają na bazie (v10).**
- Czeka na właściciela: lista masaży z czasem i ceną, godziny pracy Ani, kto jakie masaże robi, czas sprzątania gabinetu, zasady odwołania, do kiedy można zapisać się na wieczór (teraz 2 h przed końcem). **Cenę wieczoru w saunie, limit osób i dni otwarcia właściciel ustawia sam w Panel → Sauna** (cena jest pusta — klient widzi „cenę podamy wkrótce”).
- Facebook i Fresha są zablokowane w środowisku chmurowym (i FB wymaga logowania) — dane z fanpage'a brać ze zrzutów ekranu od właściciela.

## Katalog edytowany przez właściciela (29.11.2026, v7)
- **Właściciel sam zarządza ofertą w Panelu** (Konto → Panel właściciela → Masaże / Masażyści / Kategorie): dodaje, nazywa, opisuje, wycenia, oznacza (Nowość / Popularne / Promocja), chowa, usuwa (= Archiwum, do przywrócenia), duplikuje, ustawia kolejność; masaż może mieć kilka wariantów czasu z własną ceną. Masażyści: imię, opis, kolor, przyjmuje/nie, etat (stałe godziny) / dochodzi (sam otwiera grafik), wszystkie masaże albo wybrane.
- Kod: `src/catalog.ts` (stan + reguły + walidacja, interfejs gotowy do podmiany na Supabase), `src/seed.ts` (katalog startowy: 4 kategorie, 16 masaży — 15 widocznych, 18 wariantów, 8 masażystów: Ania, Siergiej, Darek + 5 wyłączonych miejsc), `app/admin/*` (ekrany panelu, jasny motyw, `src/admin-ui.tsx`), `src/components.tsx` (karta masażu wspólna dla klienta i podglądu w panelu).
- Baza: `0003_catalog.sql` (service_categories, service_variants, badge, archived_at, providers.all_services/color/sort, `book_appointment` z `p_variant`, `provider_does_service`, `remove_service` — archiwum gdy jest historia). Katalog do bazy: `supabase/seed_zapiecek.sql` generowany przez `node --experimental-strip-types tools/gen-seed.ts` (w `mobile/`), stałe ID (md5), można wgrywać wielokrotnie.
- Testy: patrz sekcja „Aplikacja połączona z bazą” niżej.
- `0004_hardening.sql` (po Security Advisor): stały `search_path` w funkcjach, `btree_gist` w schemacie `extensions`, funkcje rezerwacji tylko dla zalogowanych, funkcje wewnętrzne (`provider_available`, `provider_does_service`, `protect_booked_shift`) niedostępne z API. Celowo publiczne: `is_admin()`, `my_provider_id()` (potrzebne w RLS), `session_seats_left()`. Do poprawy później: warianty ukrytych masaży są widoczne w API (aplikacja je filtruje).
- **Ceny w katalogu startowym są PRZYKŁADOWE** — do potwierdzenia przez właściciela.
- **Komercjalizacja (plan właściciela: sprzedaż jako płatna usługa dla innych salonów).** Wszystko ma `location_id`, ale uprawnienia `is_admin()` są globalne — przed drugim klientem trzeba zrobić wielodostępność (organizacje, członkostwa z rolami, RLS per organizacja). Zrobić to PRZED wejściem na produkcję.

## Aplikacja połączona z bazą (29.11.2026, v8–v11)
- **Tryby** (`mobile/src/backend.ts`, wybór przy starcie): `live` — aplikacja na telefonie/stronie: supabase-js, logowanie, RLS; `preview` — podgląd na claude.ai przez connector właściciela; `demo` — dane przykładowe (bez połączenia, testy). Ekrany wołają tylko `call('funkcja', argumenty)`.
- **API w bazie** (`supabase/migrations/0005_app_api.sql`): `app_catalog(p_include_hidden)`, `app_availability(p_from, p_to)` (zajętość bez danych klientów: masaże, blokady gabinetów, urlopy, dyżury), `app_me()`, `app_my_bookings()`, `admin_save_service/…_set_service_visible/…_archive_service/…_restore_service/…_duplicate_service/…_move_service`, `admin_save_category/…_delete_category/…_move_category`, `admin_save_therapist/…_delete_therapist/…_move_therapist/…_set_therapist_does`, `shift_add/shift_remove`, plus `book_appointment(…, p_variant)` i `cancel_booking`. Walidacja i uprawnienia SĄ W BAZIE. Właściciel = `is_owner()`: zalogowany admin ALBO sesja właściciela bazy (`session_user = postgres` — SQL Editor / connector; przez API niemożliwe).
- **Konta:** e-mail + hasło (`Konto`). Profil zakłada się sam (wyzwalacz na `auth.users`). **Pierwsze konto z potwierdzonym e-mailem zostaje właścicielem (admin)** — przy komercjalizacji zastąpić zaproszeniami. Link potwierdzający z e-maila przekierowuje na Site URL (domyślnie localhost — strona z błędem, ale konto JEST potwierdzone); ustawienie Site URL / szablonów e-mail wymaga panelu Supabase (connector tego nie zmienia). **Konta masażystów:** masażysta zakłada konto w aplikacji, właściciel wpisuje jego e-mail w Panel → Masażyści → (osoba) → „Konto do logowania” (`admin_link_therapist_account`, migracja `0006_accounts.sql`); potem masażysta widzi i zmienia tylko swój grafik. **Usuwanie konta** (wymóg sklepów): Konto → Usuń konto (`delete_my_account`) — przyszłe wizyty odwołane, historia bez danych osobowych, konto i dane osobowe usunięte; jedyny właściciel nie może usunąć swojego konta.
- **Ekrany na żywej bazie:** Start (najbliższa rezerwacja, wolne miejsca dziś w saunie, najbliższe wydarzenie), Masaż (katalog, zajętość, rezerwacja + „zostań na wieczór w saunie” rezerwuje też wieczór), Sauna (`app/sauna.tsx`: 14 wieczorów, liczba osób, oświadczenie o braku przeciwwskazań, lista oczekujących), Wydarzenia (`app/(tabs)/wydarzenia.tsx`: bilety, lista oczekujących), Konto (logowanie, moje wizyty: masaże, sauna, wydarzenia — z odwołaniem), Grafik, Panel (gabinety, osoby w saunie dziś, najbliższe wydarzenie; Masaże / Masażyści / Kategorie / **Sauna** `app/admin/sauna.tsx` + jeden wieczór `app/admin/wieczor.tsx` / **Wydarzenia** `app/admin/wydarzenia.tsx` + `app/admin/wydarzenie.tsx`; lista gości `src/guests.tsx`). Stan sauny i wydarzeń: `src/sauna.ts` (tryby live/preview/demo jak reszta).
- **v11 (migracje 0008–0011):** **Plan dnia** (`app/plan.tsx`, `app_day_agenda`): właściciel — masaże z klientem, uwagami do wizyty i kontaktem, sauna, wydarzenia, wynajem obiektu, dyżury, zadania; masażysta — tylko swoje masaże i dyżury. **Lista zadań** właściciela w Panelu (`src/tasks.tsx`, `admin_tasks/…`). **Uwagi klienta do masażu** zapisywane przy rezerwacji (`set_my_booking_note` → `bookings.notes`). **Zapytania o wynajem** (`app/zapytanie.tsx` → `submit_venue_inquiry`, także bez logowania, limit 30/h; panel `app/admin/zapytania.tsx` + `zapytanie.tsx`: status, notatka, cena, „Zablokuj termin” = `admin_accept_inquiry` blokuje cały obiekt przez `venue_block`, odmawia przy gościach sauny/masażach; `admin_cancel_rental` zwalnia). **Aktualności i promocje** na Start (`app_posts`, panel `admin/aktualnosci.tsx` + `wpis.tsx`; przycisk tylko do ekranów aplikacji) i **Wiedza** z bazy (`app_articles`, `app/artykul.tsx`, panel `admin/wiedza.tsx` + `artykul.tsx`). **Ustawienia klienta** (`app_my_settings`, `set_my_consent`, `set_my_notification`; przełączniki w formularzu rejestracji zapisywane z kontem przez `handle_auth_user`; `src/settings.ts`). Stany: `src/owner.ts`, `src/content.ts`, `src/settings.ts`.
- **Testy:** w `mobile/`: `npx tsc --noEmit`; `node --experimental-strip-types --import ./tests/register.mjs tests/<backend|catalog|slots|sauna|owner|content>.test.mjs` (19/17/11/31/16/12 OK); całość w przeglądarce: `tests/e2e.cjs` (preview 44/44 przez atrapę connectora → lokalny PostgreSQL, demo 6/6, live bez sieci 7/7; baza „e2e” z trzech plików seed). Baza: `supabase/tests/run_local.sh` (lokalny PostgreSQL 16+ z atrapą auth; `rezerwacje.sql` 22 zamierzone odrzucenia, `app_api.sql` 64 ok, `accounts.sql` 21 ok, `sauna_events.sql` 116 ok, `owner_tools.sql` 30 ok, `inquiries.sql` 37 ok, `content.sql` 23 ok, `settings.sql` 14 ok, 30 równoległych rezerwacji na 23 miejsca → sprzedane dokładnie 23). Wspólne funkcje testów: `supabase/tests/_helpers.sql`. Uwaga: funkcja STABLE nie widzi zmian zrobionych w tym samym zapytaniu — w testach zapis i sprawdzenie w osobnych poleceniach. Lokalny PostgreSQL ginie przy restarcie sesji — uruchom go ponownie przed testami. Kontener chmurowy nie ma dostępu do `*.supabase.co` — żywą bazę sprawdzaj przez connector (`execute_sql`, `get_advisors`).
- **Budowanie aplikacji (przygotowane):** `mobile/app.json` — `ios.bundleIdentifier` i `android.package` = `pl.saunazapiecek.app` (DO POTWIERDZENIA przed pierwszą publikacją w sklepach — potem nie do zmiany), `runtimeVersion` = wersja aplikacji; `mobile/eas.json` — profil `preview` (APK do testów na telefonie, kanał `preview`) i `production` (kanał `production`). Brakuje: połączenia **Expo** w claude.ai (właściciel klika Connect w claude.ai/customize/connectors) — potem projekt EAS, build i aktualizacje robi Claude przez connector.
- **Następne kroki:** aplikacja na telefon (connector Expo → EAS build / update), Site URL i e-maile w Supabase, powiadomienia push (przypomnienia 24 h / 2 h, zwolnione miejsce z listy oczekujących, nowe wydarzenia — z uwzględnieniem ustawień klienta), zdjęcia (Supabase Storage) do wpisów i masaży, karnety i vouchery, wielodostępność przed sprzedażą innym salonom.

## Czym jest projekt
Własna aplikacja mobilna obiektu **Sauna Zapiecek** (strefa saun + gabinety masażu + cykliczne wydarzenia saunowe: noce saunowe, ceremonie zapachowe).

Cel aplikacji (w kolejności ważności):
1. **Komunikacja z klientem** — aktualności, push, promocje, bonusy, nowości.
2. **Sprzedaż i upsell** — dodatki w koszyku, pakiety, karnety, vouchery.
3. **Rezerwacje** — masaże, wejścia na saunę, wydarzenia, najem pokoi, wynajem całego obiektu.
4. **Edukacja** — jak saunować, przeciwwskazania, opisy ceremonii i masaży.
5. **Narzędzia właściciela** — panel, kalendarz wszystkiego, lista zadań (to‑do).

Wszystko synchronizowane z **Google Calendar**.
**Płatności online: NIE w pierwszej wersji** (ale model danych ma je przewidywać — pola statusu płatności, ceny).

## Dokumenty — czytaj w tej kolejności
- `docs/01-research-rynek.md` — co robią Booksy, Fresha, Bookero, Mindbody, systemy saunowe, warsztaty. Skąd wzięły się wymagania.
- `docs/02-specyfikacja-produktu.md` — role, funkcje, typy rezerwacji, MVP vs później.
- `docs/03-architektura-i-dane.md` — stack, model danych, zasady bezpieczeństwa, Google Calendar.
- `docs/05-research-usa-mindbody.md` — Mindbody (właściciel go znał i cenił), Boulevard, Mangomint, Vagaro: funkcje do przeniesienia + Mindbody Public API jako wzorzec modelu danych. **Lista 12 dopisków do specyfikacji na końcu — uwzględnij je.**
- `docs/04-otwarte-pytania.md` — decyzje, które **trzeba zadać właścicielowi** zanim powstanie schemat bazy. Zacznij od nich.
- `brand/README.md` — skąd brać kolory, fonty, styl i zdjęcia.

Aktualizuj te dokumenty, gdy zapadają decyzje (sekcja „Decyzje” w `docs/04-otwarte-pytania.md`).

## Stack (ustalony kierunek)
- **Aplikacja klienta:** Expo (React Native) + TypeScript + Expo Router. Jeden kod iOS + Android.
- **Panel właściciela / terapeutów:** web (Expo Router web albo osobny Next.js — zdecyduj z właścicielem; preferuj jeden monorepo).
- **Backend:** Supabase (PostgreSQL, Auth, Storage, Edge Functions, Row Level Security). **Region UE** (RODO).
- **Push:** Expo Notifications. **SMS:** tylko przypomnienia/odwołania (np. SMSAPI.pl).
- **Kalendarz:** Google Calendar API, synchronizacja dwukierunkowa przez Edge Functions + webhooki (push notifications kanałów).
- Monorepo: `apps/mobile`, `apps/admin`, `supabase/` (migracje SQL, funkcje), `packages/shared` (typy, logika slotów).

Nie bierz jako bazy Cal.com/Cal.diy ani LibreBooking (uzasadnienie w docs/01). Wolno podpatrywać rozwiązania.

## Zasady krytyczne (nie łam ich)
1. **Brak podwójnych rezerwacji pilnuje baza**, nie aplikacja: PostgreSQL `EXCLUDE USING gist` na `tstzrange` per zasób (rozszerzenie `btree_gist`). Sesje z limitem miejsc — licznik + transakcja/blokada.
2. **Wynajem całego obiektu** blokuje wszystkie zasoby podrzędne (hierarchia zasobów).
3. **RLS na każdej tabeli od pierwszej migracji.** Zewnętrzny terapeuta widzi tylko swoje rezerwacje i swoich klientów. Klient widzi tylko swoje dane.
4. **Czas:** przechowuj w UTC (`timestamptz`), wyświetlaj w `Europe/Warsaw`. Testuj zmianę czasu (marzec/październik).
5. **RODO:** osobne zgody (regulamin / marketing push / marketing SMS / e‑mail) — marketingowe domyślnie włączone z decyzji właściciela, log zgód z datą, przycisk „Usuń konto” w aplikacji (wymóg Apple i Google), eksport danych klienta. Umowa powierzenia z zewnętrznymi terapeutami — przypomnij właścicielowi.
6. **Sekrety** tylko w zmiennych środowiskowych / Supabase secrets. Nigdy w repo. `.env` w `.gitignore`.
7. **Push = darmowy marketing, SMS = płatny, tylko transakcyjny.**
8. Logowanie bez haseł: Apple, Google, kod SMS/e‑mail (magic link). Logowanie to największa bariera adopcji.

## Kolejność pracy (proponowana)
Zrobione (29.11.2026): `supabase/migrations/0001_init.sql` — pełny schemat + funkcje rezerwacji + RLS, przetestowany na PostgreSQL 16 (`supabase/tests_rezerwacje.sql`: podwójna rezerwacja, bufor sprzątania, limit miejsc, odwołanie, RLS — wszystko OK). `mobile/` — aplikacja Expo SDK 58 + Expo Router, ekrany: Start, Rezerwuj, Masaż, Sauna, Wydarzenia, Wiedza, Konto (zgody RODO, usuń konto), Zapytanie o wynajem, Panel właściciela; dane przykładowe w `src/mock.ts`; `tsc` czysto, eksport web działa.
Masaż (v5, 29.11.2026): `src/slots.ts` liczy wolne godziny dla 2 gabinetów z buforem sprzątania i min. 2 h wyprzedzenia (testy: `node --experimental-strip-types mobile/tests/slots.test.mjs`, 7/7 OK); ekran masażu: 14 dni, godziny, upsell wieczoru w saunie, oświadczenie o braku przeciwwskazań + uwagi dla terapeuty (dane szczególne → `client_health_notes`), podsumowanie. Komunikaty przez `notify()` z `src/ui.tsx` (Alert z RN nie działa na web). Zgody marketingowe (push/SMS/e-mail) i przełącznik powiadomień o wydarzeniach są **domyślnie WŁĄCZONE — decyzja właściciela 29.11.2026, nie cofać**.
Weryfikacja 29.11.2026 (v4): pełny test na czystym PostgreSQL 16 — 14 testów OK (dodane testy wynajmu całego obiektu V1–V7) + test 20 równoczesnych rezerwacji na 12 miejsc (sprzedano dokładnie 12). Naprawione: `block_resource_tree` nie działała (błąd kolumny), wynajem obiektu nie blokował tur sauny (teraz: puste tury → `is_private`, tury z gośćmi → błąd, `book_session` sprawdza blokady zasobu). W aplikacji: poprawna odmiana „1 miejsce / 2 miejsca / 5 miejsc” (`src/plural.ts`), `.env` w `.gitignore`. Do testów bazy lokalnie potrzebna atrapa schematu `auth` Supabase (auth.users, auth.uid() z `test.uid`, role anon/authenticated/service_role).
1. Zadaj właścicielowi pytania z `docs/04-otwarte-pytania.md`, zapisz odpowiedzi.
2. ~~Projekt Supabase (UE) + wgranie migracji + połączenie aplikacji~~ (zrobione 29.11.2026, masaże/panel/grafik na żywej bazie; sauna i wydarzenia jeszcze przykładowe).
3. Logowanie: ~~e-mail + hasło~~ (zrobione); dalej Apple / Google / kod SMS.
4. Rezerwacja masażu → rezerwacja sauny (sloty z limitem) → wydarzenia.
5. Panel właściciela: kalendarz wszystkiego + to‑do.
6. Google Calendar sync.
7. Push + automaty (przypomnienia 24 h / 2 h, „tęsknimy”, prośba o opinię).
8. Upsell, karnety, edukacja, program lojalnościowy.
9. Najem pokoi dla zewnętrznych terapeutów, zapytania o wynajem całego obiektu.
10. Wersja testowa (TestFlight / Google Play internal testing) → publikacja.

Wcześnie (równolegle z krokiem 2–3) przypomnij właścicielowi o: koncie Apple Developer (99 USD/rok), Google Play Console (25 USD jednorazowo), projekcie Google Cloud + **weryfikacji OAuth przez Google** dla zakresów kalendarza (może trwać tygodnie), polityce prywatności i regulaminie aplikacji.

## Szkice ekranów (punkt wyjścia UI)
Pierwsze szkice (5 ekranów: Start, Rezerwacja masażu, Wejście na saunę, Wydarzenia, Panel właściciela) są na tablicy Design: https://claude.ai/artifact/TnXU74rYkseWriCyhx34AX
Kolory szkiców są robocze (ciemny brąz #1C1714, krem #F3EBE1, bursztyn #D9A05B) — do podmiany na kolory marki.

## Styl wizualny
Marka **Sauna Zapiecek**. Kolory, fonty, styl i zdjęcia są już przygotowane w folderach Sauna Zapiecek na komputerze właściciela (z pracy nad postami na social media). Szczegóły: `brand/README.md`. Zanim zaprojektujesz UI, wyciągnij z nich design tokens do `packages/shared/theme.ts`.
