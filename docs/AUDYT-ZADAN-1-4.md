# Audyt zadań 1–4 (aplikacja Sauna Zapiecek) — materiał dla drugiego audytora

Data: 17.12.2026. Autor zmian: Claude (Sonnet 5.5) w sesji z właścicielem projektu. Audytor ma sprawdzić tę pracę niezależnie.
Zakres główny: **zadania 1–4**. Zadania dodatkowe z tej samej sesji (rezerwacje, program lojalnościowy, karta wpisu) są opisane w sekcji 7, na końcu — sprawdź je, jeśli starczy czasu.

## 0. Prompt do wklejenia audytorowi

> Jesteś niezależnym audytorem. Przeczytaj `docs/AUDYT-ZADAN-1-4.md` w repo `apkaPawelClaude` (to jest cały kontekst), potem `CLAUDE.md` (sekcje „Edycja przez właściciela”, „Promocje”, „Rodzaje wydarzeń”, „Zdjęcia”). Sprawdź zadania 1–4 pod kątem błędów, luk bezpieczeństwa, regresji i rzeczy, które nie robią tego, co obiecuje interfejs. **Nic nie zmieniaj w żywej bazie ani w kodzie**; do bazy żywej wolno tylko czytać (`execute_sql` z `select`) albo uruchamiać bloki `do $$ … raise exception … $$`, które się cofają. Raport w formacie z sekcji 8. Nie ufaj opisowi: otwórz kod i migracje.

## 1. Kontekst projektu (skrót)
- Aplikacja mobilna salonu saun i masaży (Studzianki): Expo SDK 58 / React Native / TypeScript / Expo Router; baza Supabase (PostgreSQL 17, projekt `giqiqimtvrnkifsvnvrv`, Frankfurt); aktualizacje na telefony OTA (`eas update`, kanał `preview`).
- Cała logika i uprawnienia są w bazie (funkcje `SECURITY DEFINER`, RLS, klient nie pisze do tabel wprost). Aplikacja tylko woła funkcje (`call('nazwa', args)`).
- Role: **właściciel** (Paweł, `is_owner()`/`assert_owner()`), **masażysta**, **klient**, niezalogowany (`anon`). Decyzja właściciela projektu z 17.12: „właściciel edytuje wszystko, zwykli użytkownicy nic”.
- Kod: repo `homestuffeco-hub/zapiecek-apka`, gałąź `main`. Lokalnie: `C:\Users\User\Desktop\apka_główny_folder\apkaPawelClaude`.
- Zasady z `CLAUDE.md`: tłumaczyć prosto, nic nieodwracalnego bez zgody; sekretów nie ma w repo; po każdej zmianie wpis w `docs/HISTORIA-ZMIAN.md`.

## 2. Commity w zakresie audytu (od `6be1fb5`)
| Commit | Co |
|---|---|
| `f177d99` | zadanie 1: edycja Forum (migracja 0040) |
| `b5769d8`, `ca0d2e0` | edycja rezerwacji, powiadomień, klienta, masażu i ceny (0041–0043), sekcja 7 |
| `890d3e1` | zadanie 2: Promocje (0044) + zmiana nazwy |
| `0f7ffcc`, `9a92d69` | zadanie 3: rodzaje wydarzeń (0045) i poprawki po audycie własnym (0046) |
| `2392bb6` („galery”), `a20cb48` | zadanie 4: zdjęcia (0047). **`2392bb6` zrobił właściciel w GitHub Desktop** (zatwierdził moje nieskończone zmiany pod swoim nazwiskiem); treść to kod zdjęć, nie ma tam innych zmian autorstwa człowieka |
| `88adde0` | program lojalnościowy bez limitów (0048) i karta wpisu, sekcja 7 |
| `9cd92b2`, `778267d`, `aeeba10` | testy SQL, wpis w historii, nazwa „Forum” |

Wszystkie migracje 0040–0048 są **wgrane na żywą bazę** (przez connector Supabase `apply_migration`) i zgodne z plikami w `supabase/migrations`. Warto to zweryfikować: `select version from supabase_migrations.schema_migrations order by version desc limit 12` i porównać treść funkcji (`pg_get_functiondef`) z plikami.

## 3. Zadanie 1 — Forum: przycisk „Edytuj” (migracja `0040_forum_owner_edit.sql`)
- Prośba: właściciel edytuje temat i odpowiedź na forum (dawniej „Ławka”). Zwykli użytkownicy nie.
- Baza: kolumny `forum_topics.edited_at`, `forum_posts.edited_at`; funkcja `admin_forum_edit(p_kind, p_id, p jsonb)` (tytuł, treść, dział; odpowiedź: treść); podmienione `forum_topic_json` i `app_forum_topic` (+ `editedAt`).
- Aplikacja: `mobile/app/lawka-temat.tsx` (przycisk „Edytuj”, formularz inline), `mobile/src/forum.ts` (`forumAdmin.edit`, tryb przykładowy).
- Nazwa w aplikacji zmieniona z „Ławka” na „Forum” (pliki `index.tsx`, `panel.tsx`, `wiedza.tsx`, `lawka*.tsx`, `admin/lawka.tsx`, `home.ts`, `forum.ts`); trasy `/lawka` bez zmian.
- Test: `supabase/tests/owner_edit.sql` (część forum).
- **Na co spojrzeć:** czy `forum_check_text(…, true)` przy edycji nie pozwala właścicielowi na treści, które filtr normalnie blokuje (linki są tu dozwolone celowo); czy edycja cudzego wpisu zostawia ślad (jest tylko „edytowano” bez historii wersji); czy nie ma wycieku danych w `editedAt`; czy powiadomienia o „nowej odpowiedzi” nie wysyłają się przy edycji (nie powinny); czy dział w edycji tematu jest walidowany względem listy działów z ustawień; czy teksty w bazie (zasady, wpis powitalny, tytuły powiadomień „na Ławce”) nadal mówią „Ławka” (świadomie zostawione).

## 4. Zadanie 2 — Promocje (migracja `0044_promotions.sql`)
- Prośba właściciela (Paweł): „edytuj promocje” — sam wybiera masaż, wieczór, cenę, daty; bez limitów; dowolna liczba promocji; dukaty z możliwością wyłączenia.
- Baza: tabela `promotions` (RLS włączone, `revoke all` dla `anon`/`authenticated`), kolumny `bookings.promotion_id` i `promotion_main`; funkcje `promotion_json` (wewnętrzna), `app_promotions` (publiczna, tylko stan „live”), `admin_promotions`, `admin_save_promotion`, `admin_set_promotion_visible`, `admin_duplicate_promotion`, `admin_delete_promotion` (z rezerwacjami → archiwum), **`book_promotion`** (rezerwacja pakietu), oraz **podmieniona `dukat_earn`** (nie daje dukatów za wizytę z promocji z `dukaty = false`).
- Jak działa `book_promotion`: blokada wiersza promocji (`for update`), walidacja dat/limitu/wieczoru, potem woła istniejące `book_appointment` (masaż) i/lub `book_sauna_evening`; masaż dostaje `unit_price` = cena promocji, wieczór w pakiecie `unit_price` = 0 (sam wieczór: cena/osoby). Wszystko w jednej transakcji (błąd cofa obie rezerwacje).
- Aplikacja: `mobile/src/promotions.ts`, `promo-ui.tsx`, `app/promocja.tsx` (rezerwacja), `app/admin/promocje.tsx` + `promocja.tsx` (panel), karta na Start w `app/(tabs)/index.tsx`.
- Test: `supabase/tests/promotions.sql` (48 asercji).
- **Na co spojrzeć (moje podejrzenia):**
  1. **Anulowanie jednej z dwóch rezerwacji pakietu.** Masaż i wieczór to dwie osobne rezerwacje; odwołanie masażu zostawia wieczór za 0 zł (i odwrotnie — odwołanie wieczoru zostawia masaż w cenie całego pakietu). Czy to akceptowalne, czy trzeba spiąć rezerwacje?
  2. **Limit użyć** liczy tylko rezerwacje `promotion_main` o statusie aktywnym; czy ścieżki zmieniające status (odwołanie przez klienta, `admin_edit_booking`, usunięcie konta) nie rozjeżdżają licznika; czy `for update` na promocji wystarcza przy równoległych rezerwacjach (test równoległości lokalnie na Windows się nie uruchamia).
  3. **`dukat_earn`** — pełna podmiana funkcji z `0026`: sprawdź sygnaturę, ACL (`has_function_privilege` dla `anon`/`authenticated` = false), czy nie zmieniono zachowania dla innych rodzajów wpisów (`reward`, `manual`, `refund`, urodziny, polecenia).
  4. **Płatności pakietu:** `pay_booking_with_dukaty`, `pay_booking_with_voucher`, karnet (`p_pass` nie jest obsługiwany w pakiecie) — czy cena 0 zł wieczoru nie psuje rozliczeń (`admin_settle_booking`, `booking_price`, utarg dnia), pieczątki za wizytę z wieczorem po 0 zł.
  5. **Tryb wieczoru `any`:** wieczór dozwolony w oknie `valid_from`–`valid_to`; klient dostaje listę wieczorów z `app_sauna_evenings` (`sauna.evenings`), czy ekran `promocja.tsx` nie pokazuje wieczorów spoza zakresu ani zamkniętych/wynajętych.
  6. Pole `promotions.image` (pojedyncze zdjęcie) jest martwe po zadaniu 4 (zastąpione `photos`) — czy zostawić.
  7. `admin_save_promotion`: walidacja `serviceId`/`variantId`, liczby, daty; czy `eveningDates` w przeszłości są ignorowane; czy `price` 0 jest dozwolone (jest).
  8. Czas: `voucher_today()` (czas lokalny lokalizacji) vs daty `valid_from`/`valid_to`.

## 5. Zadanie 3 — Rodzaje wydarzeń (migracje `0045_event_types.sql`, `0046_event_types_fixes.sql`)
- Prośba: „dodać funkcję dodawania rodzajów i wydarzeń”. Rodzaj wydarzenia = wiersz `services` (`category = 'wydarzenie'`, `model = 'event'`) powiązany ze strefą saun w `service_resources`; wcześniej były trzy sztywne rodzaje z seeda.
- Baza: `admin_event_types`, `admin_save_event_type`, `admin_move_event_type`, `admin_delete_event_type`, `admin_duplicate_event` (powielanie wydarzenia; po 0046 liczy dni w czasie lokalnym).
- Aplikacja: `mobile/src/event-types.ts`, `mobile/app/admin/rodzaje-wydarzen.tsx`, skrót i podpowiedzi domyślnych wartości w `mobile/app/admin/wydarzenie.tsx`, `saunaAdmin.duplicateEvent` w `src/sauna.ts`.
- Test: `supabase/tests/event_types.sql` (33 asercje).
- Własny audyt (poprawione w 0046): limit `short_description` ≤ 120 znaków (tabela), martwy przełącznik zdrowotny (usunięty z UI; nowy rodzaj domyślnie wymaga oświadczenia), opis rodzaju podpowiada się w nowym wydarzeniu, powielanie wydarzenia przez zmianę czasu.
- **Na co spojrzeć:**
  1. `admin_delete_event_type`: ścieżka `foreign_key_violation` → archiwum; blok `begin … exception` w plpgsql cofa też `delete from service_resources` — sprawdź, że po archiwizacji rodzaj nadal ma powiązanie ze strefą (kod je odtwarza).
  2. Rodzaj ukryty (`active = false`) lub zarchiwizowany a istniejące wydarzenia/karnety/bony tego rodzaju: czy aplikacja nie pokazuje pustych etykiet; `karnet-rodzaj.tsx` używa listy rodzajów z `useSauna().types` (tylko aktywne).
  3. `admin_move_event_type` renumeruje `sort` wszystkich rodzajów (200+rn) przy każdym przesunięciu — czy to nie koliduje z `sort` innych kategorii usług (nie powinno, ale sprawdź indeksy i zapytania sortujące po `sort`).
  4. Unikalność nazwy: tylko w funkcji (bez ograniczenia w bazie); wyścig dwóch równoległych zapisów mógłby dodać duplikat.
  5. Pole `requires_health_statement` nie jest używane przez aplikację przy wydarzeniach (zawsze wymagane) — martwa kolumna, świadomie.
  6. `admin_duplicate_event` używa `timezone` lokalizacji; czy kolumna `locations.timezone` istnieje na żywej bazie (test lokalny przechodzi; na żywo sprawdzono w cofniętej transakcji).

## 6. Zadanie 4 — Zdjęcia wydarzeń, rodzajów i promocji (migracja `0047_event_photos.sql`)
- Prośba: „dodawanie zdjęć do wydarzeń”; decyzje właściciela: do 30 zdjęć („10, a jak jest miejsce, to więcej”), zdjęcia także przy rodzajach (podpowiadane) i promocjach, edycja także minionych wydarzeń.
- Baza: kolumny `photos text[]` w `sessions`, `services`, `promotions`; funkcja wewnętrzna `clean_photo_paths` (ścieżki `site/…`, bez `..`, max 30, bez duplikatów); `admin_set_photos(p_kind: event|type|promotion, p_id, p_photos)`; **podmienione w całości**: `app_events`, `admin_save_event`, `admin_event_types`, `promotion_json`, `admin_duplicate_event`, `admin_duplicate_promotion`.
- Zmiana semantyki `admin_save_event`: dla wydarzeń **minionych i odwołanych** zamiast błędu zapisuje tylko nazwę, opis i cenę (termin, limit, rodzaj zostają). Reszta funkcji ma być identyczna z wersją z `0007_sauna_events.sql` — **porównaj linia po linii** (regresja, np. walidacje limitu miejsc, nakładanie terminu, wyznaczenie zasobu).
- Aplikacja: `mobile/src/photos.ts`, `photo-editor.tsx` (panel: dodaj, kolejność, usuń; wysyłka od razu do kosza `media` przez `pickAndUploadSiteImage`), `photo-gallery.tsx` (klient: okładka i galeria), użyte w `app/admin/wydarzenie.tsx`, `rodzaje-wydarzen.tsx`, `promocja.tsx`, `app/(tabs)/wydarzenia.tsx`, `app/promocja.tsx`, `promo-ui.tsx`, `app/admin/wydarzenia.tsx` (miniatura).
- Test: `supabase/tests/event_photos.sql` (20 asercji); `sauna_events.sql` dostosowany (odwołane wydarzenie da się teraz poprawić).
- **Na co spojrzeć:**
  1. **Osierocone pliki w Storage:** usunięcie zdjęcia z listy nie kasuje pliku z kosza `media`; przerwanie formularza po wysłaniu zdjęć też zostawia pliki. Czy to akceptowalne (limit planu darmowego), czy dodać sprzątanie.
  2. **Uprawnienia Storage:** zapis do `site/` ma tylko właściciel (`media_can_write`, migracja 0024) — potwierdź w `storage.objects` policies; odczyt publiczny.
  3. `clean_photo_paths` pozwala na dowolną ścieżkę `site/…` (także cudzą/starą); czy właściciel może podpiąć plik, którego nie wysłał (nie ma kontroli istnienia pliku). Ryzyko niskie (to własny kosz).
  4. Zapis zdjęć jest **drugim wywołaniem** po zapisie wydarzenia (dwie operacje, nie transakcja); przy błędzie drugiej użytkownik dostaje komunikat, a wydarzenie zostaje bez zdjęć.
  5. Edycja minionego wydarzenia z formularza wysyła wszystkie pola; sprawdź, że serwer ignoruje zmianę terminu/limitu (test jest) i że UI nie pozwala na ich zmianę (kontrolki zablokowane).
  6. Wydajność: `app_events` zwraca zdjęcia wszystkich wydarzeń w jednej odpowiedzi (do 30 ścieżek na wydarzenie); lista klienta ładuje okładkę każdej karty.
  7. Dostępność: obrazy mają `accessibilityIgnoresInvertColors`, brak tekstu alternatywnego.

## 7. Zadania dodatkowe z tej samej sesji (niższy priorytet audytu)
- **Edycja rezerwacji przez właściciela (0041–0043):** `admin_edit_booking` (termin masażu, masażysta, gabinet; liczba osób i przeniesienie wieczoru; imię i notatka), `admin_move_evening_booking`, `admin_edit_massage` (rodzaj, czas, cena), `admin_edit_push` (zaplanowane powiadomienie), `admin_update_client`. Ekrany: `app/admin/rezerwacja.tsx`, `push-edytuj.tsx`, karta w `klient.tsx`, wejścia z `plan.tsx` i `guests.tsx`. Test: `owner_edit.sql` (46). Na co spojrzeć: przenoszenie rezerwacji przez dezaktywację i ponowną aktywację wierszy `resource_reservations` (ograniczenia `exclude`), brak sprawdzenia ważności karnetu/bonu po zmianie daty, powiadomienie do klienta (`push_personal` z kluczem deduplikacji), blokada edycji rozliczonych i opłaconych karnetem.
- **Program lojalnościowy bez limitów (0048):** `admin_save_loyalty_settings` i `therapist_save_loyalty` odrzucają tylko liczby niemożliwe (≤ 0, > 100% ceny, karta < 2 wizyty); w aplikacji pola liczbowe (`NumberField`) zamiast przycisków +/−. Na co spojrzeć: brak górnych limitów (np. `valuePer100` do 1 000 000, `earnPerZloty` do 100 000) pozwala właścicielowi ustawić nierealne wartości (decyzja właściciela: „niech sam decyduje”); przy 1 dukacie za 1 zł i 1 dukacie = 1 zł zwrot to 100% (UI pokazuje procent); zaokrąglenia `floor(kwota * earnPerZloty * mnożnik)` dla ułamków; testy `loyalty.sql`, `therapist_wallets.sql`.
- **Karta wpisu (`app/aktualnosc.tsx`):** dotknięcie karty aktualności/promocji na Start otwiera szczegóły, dopiero stamtąd przycisk do rezerwacji.

## 8. Czego NIE sprawdzono (luki w mojej weryfikacji)
- **Żaden nowy ekran nie był kliknięty na prawdziwym telefonie ani w emulatorze.** Sprawdzone: `npx tsc --noEmit`, testy SQL lokalne, bloki cofane na żywej bazie. Ewentualne błędy układu, nawigacji (`router.push` na nowe trasy), obsługi klawiatury, `Pressable` w `Pressable`, zachowania na wąskich ekranach i przy powiększonej czcionce mogą nie być wykryte.
- Brak testów jednostkowych JS dla nowych modułów (`promotions.ts`, `event-types.ts`, `photos.ts`).
- Testy równoległości (bon, karnet, dukaty) nie działają na tym komputerze (Windows, kodowanie); logika blokad `for update` w `book_promotion` nie była testowana równolegle.
- Tryb przykładowy (bez bazy) dla nowych funkcji zwraca błąd „W trybie przykładowym nie da się…”; podgląd claude.ai (`preview`) nie obsługuje nowych funkcji wprost.
- Migracje 0037–0039 (poprzednia tura) nie były wcześniej testowane lokalnie; dopiero 17.12 dopisano testy (`client_feedback_12_12.sql`).

## 9. Jak uruchomić testy lokalnie (Windows)
Lokalny PostgreSQL stoi w `C:\Users\User\pgtools` (serwer 17.12 + `psql` 16.2, port 5499). Jeśli serwer nie działa: `pg_ctl -D C:\Users\User\pgtools\data -o "-p 5499 -c listen_addresses=localhost" -l C:\Users\User\pgtools\pg.log -w start` (z `C:\Users\User\pgtools\pg17\bin`).
```powershell
$git = "C:\Users\User\AppData\Local\GitHubDesktop\app-4.0.0\resources\app\git"
$env:Path = "C:\Users\User\pgtools\pgserver\pgserver\pginstall\bin;$git\usr\bin;$git\cmd;" + $env:Path
$env:PGHOST = "localhost"; $env:PGPORT = "5499"; $env:PGUSER = "postgres"; $env:PGCLIENTENCODING = "UTF8"
Set-Location "C:\Users\User\Desktop\apka_główny_folder\apkaPawelClaude\supabase"
sh.exe tests/run_local.sh        # cała paczka, ok. 10 minut; wynik: linie „plik.sql: N ok, M FAIL”
```
Oczekiwane wyjątki środowiska (nie błędy kodu): `app_api.sql` 1 FAIL („duplikat nazwy”, baza lokalna ma `--locale=C`) oraz trzy testy równoległe (kodowanie, brak `seq`). Pojedynczy plik: skopiuj funkcję `fresh` z `run_local.sh` i uruchom `psql -d <baza> -f tests/<plik>.sql`.
Typy aplikacji: `cd mobile; npx tsc --noEmit`.

## 10. Wzór raportu audytora
Dla każdej uwagi: **ważność** (krytyczna / ważna / drobna), **zadanie i plik:linia**, **opis i scenariusz odtworzenia** (konkretne dane wejściowe → zły wynik), **proponowana poprawka**, **pewność** (potwierdzone w kodzie / uruchomione / podejrzenie). Osobno: lista rzeczy sprawdzonych i uznanych za poprawne. Nie poprawiaj kodu bez zgody właściciela; poprawki zgłoś jako propozycje.

## 11. Dostęp i bezpieczeństwo audytu
- Żywa baza: tylko odczyt i cofane transakcje (`do $$ … raise exception … $$`). **Nie** wywołuj funkcji `admin_*` ani `book_*` poza cofaną transakcją; w bazie są prawdziwe konta (kilka), brak rezerwacji klientów, 3 rodzaje wydarzeń z katalogu.
- Nie wysyłaj powiadomień, nie publikuj aktualizacji OTA, nie wgrywaj migracji.
- Nie wklejaj do raportu kluczy ani danych osobowych z bazy.
