# Kopia zapasowa bazy (od 11.12.2026)

## Jak działa (samo, co noc)
- **03:23 czasu polskiego** (02:23 UTC) baza uruchamia `backup_tick()` (pg_cron `zapiecek-backup`).
- `backup_export()` składa wszystkie dane aplikacji w jeden plik JSON: wszystkie tabele `public`
  (bez dzienników technicznych: `push_requests`, `calendar_requests`, `signup_attempts`, `voucher_claim_attempts`,
  `backup_runs`), konta z `auth.users` **bez haseł** i ich tożsamości (Google itd.), listę wgranych migracji.
  Struktura bazy (tabele, funkcje) jest w repozytorium — `supabase/migrations/`.
- Baza wysyła plik do funkcji serwerowej `backup` (Edge Function, ten sam sekret z Vault co kalendarz),
  która go kompresuje (gzip) i zapisuje w **prywatnym** koszu Storage `backups`:
  `zapiecek-baza-RRRR-MM-DD.json.gz`. Trzymamy **35 ostatnich** plików; starsze funkcja usuwa.
- `backup_check()` (zaraz po ticku i o 03:33) porównuje sumę SHA-256 obliczoną w bazie z tą z funkcji
  → wpis w `backup_runs` ze statusem `ok` / `error`.
- Gdy dane nie zmieniły się od ostatniej udanej kopii (w ciągu 7 dni) — nocna kopia jest pomijana.
- Nic nie przechodzi przez czat ani przez AI — plik nie może się „przepisać” z błędem.
  (Próba 11.12.2026: kopia przepisana przez model różniła się jedną cyfrą — dlatego tak.)

## Sprawdzenie (przez connector Supabase)
- `select backup_check();` — ostatnia kopia i jej stan.
- `select * from backup_runs order by id desc limit 5;`
- Kopia od ręki: `select backup_tick(true);` (nazwa z godziną), po kilku sekundach `select backup_check();`.

## Przywracanie (sprawdzone 18.12.2026 na czterech kopiach)
Od migracji 0064 kopia ma też liczniki, nazwy migracji i listę zdjęć (format `zapiecek-backup-2`).

**Próba na tym komputerze (zawsze najpierw, nic nie zmienia na żywo):** uruchomić lokalny PostgreSQL (port 5499), potem
`node supabase/tools/restore-backup.mjs <kopia.json.gz> --psql C:\Users\User\pgtools\pgserver\pgserver\pginstall\bin\psql.exe`.
Dla kopii sprzed 18.12 dopisać `--schema`: 11.12 → `0034`, 12.12 → `0036`, 17.12 → `0052`. Wynik ma brzmieć „backup restores completely”.

**Prawdziwa awaria:**
1. Nowy, pusty projekt Supabase i migracje z repozytorium (do numeru z kopii).
2. To samo polecenie z `--out restore.sql` tworzy gotowy plik. Wgrać go w całości, jednym poleceniem. Plik zawiera dane klientów: nie do gita, po wszystkim skasować.
3. Nowsze migracje, potem zdjęcia z `kopie-bazy\zdjecia` do kosza `media` (te same ścieżki).
4. Sekrety funkcji, klucz w Vault, logowanie Google i adres projektu w aplikacji ustawić od nowa, bo kopia ich celowo nie ma.
5. Klienci logują się ponownie. Haseł w kopii nie ma, więc konta z e-mailem i hasłem trzeba odzyskać przez Google albo nowe hasło.

Nie wgrywać ręcznie „po kolei”: bez liczników pierwsza sprzedaż bonu kończy się błędem, a Supabase nie pozwala wyłączyć sprawdzania powiązań.

## Kopia na komputer i Dysk Google
Zapytanie i polecenie są opisane na górze `supabase/tools/save-backup.mjs`: wynik idzie prosto do pliku, suma SHA-256 pochodzi z bazy, zdjęcia pobierają się same. Na Dysk plik trafia przez odwołanie `sha256:<suma>:<ścieżka>`, bez przepisywania.

## Codziennie poza Supabase (zadanie `zapiecek-kopia-bazy`, odtworzone 22.12.2026)
- Zadanie lokalne aplikacji Claude na komputerze budującego (`C:\Users\User\.claude\scheduled-tasks\zapiecek-kopia-bazy\SKILL.md`), codziennie o 10:01, gdy aplikacja jest otwarta i komputer włączony (spóźnione uruchamia się po starcie aplikacji; spóźnione o ponad 7 dni jest pomijane).
- Kroki: łącznik Supabase `execute_sql` z zapytaniem z nagłówka `save-backup.mjs` (`backup_export()` + SHA-256 z bazy) → wynik ląduje w pliku → `node supabase/tools/save-backup.mjs <plik> kopie-bazy` (sprawdza sumę, zapisuje `zapiecek-baza-RRRR-MM-DD-GGMM.json.gz`, dociąga nowe zdjęcia do `kopie-bazy\zdjecia`) → Dysk Google (folder „Sauna Zapiecek — kopie bazy”, `1yCUlNsimi9G1qRJnbQCQSH0PqMo5QZBq`) przez `create_file` z odwołaniem `sha256:<suma>:<ścieżka>` → porównanie rozmiaru. Lokalnie i na Dysku zostaje 60 ostatnich kopii.
- Poprzednia wersja zadania (12–18.12) pobierała nocny plik z kosza `backups` przez Claude in Chrome; zniknęła z listy zadań po 18.12. Nowa nie potrzebuje przeglądarki ani logowania w Chrome.
- Pierwsza kopia tą drogą: 22.12.2026, 23:20 (`zapiecek-baza-2026-12-22-2320.json.gz`, 44 979 B, na komputerze i na Dysku, 16 zdjęć). Zadanie nie ma zapisanego trybu uprawnień: pierwszy bieg może pytać o zgody na łączniki i PowerShell; „Run now” w sekcji „Scheduled” aplikacji utrwala te zgody.
- Cotygodniowe zadania chmurowe z 11.12 (`trig_…`) są wyłączone i zostają wyłączone.

## Kopia poza Supabase (Google Drive) — co tydzień (od 11.12.2026)
Zaplanowane zadanie `trig_01UZBysYY8wasMh1t4swtBca` („… co tydzień, w tej rozmowie”): niedziela 04:41 czasu polskiego,
**odpala się w rozmowie budującego** (`session_01Q6kFHCuQYh5xvv5nVg2hJ6`), bo tam są connectory Supabase i Google Drive.
Kroki: `execute_sql` z `backup_export()` + SHA-256 liczone w bazie → wynik zapisany przez środowisko na dysk → plik →
Drive przez odwołanie `sha256:<suma>:<ścieżka>` (bez przepisywania przez model) → pobranie i porównanie SHA-256 →
12 ostatnich plików w folderze „Sauna Zapiecek — kopie bazy” (Drive homestuffeco) + `backup_check()`.
Pierwsza próba jako osobna sesja w tle (`trig_01RYHTTtoN9YEVV1UT8WeZLb`) padła — sesje w tle nie dostają connectorów
(organizacja nie pozwala ich dopiąć); to zadanie jest **wyłączone** (usunięcie wymaga zgody budującego).

### Dawny plan (zostaje jako alternatywa)
Teraz kopie leżą w tym samym projekcie Supabase (chronią przed błędem, złą migracją, usuniętymi danymi —
nie przed utratą całego projektu). Drugi krok: funkcja `backup` wysyła ten sam plik na Google Drive budującego
przez OAuth z zakresem `drive.file` (aplikacja widzi tylko pliki, które sama utworzyła; zakres nie wymaga
weryfikacji Google). Potrzebne raz, przy komputerze: identyfikator i sekret klienta OAuth z Google Cloud
(projekt „Sauna Zapiecek”) jako sekrety funkcji + jednorazowe „Zezwól” na telefonie.
Robot kalendarza (konto usługi) tego nie zrobi — konta usługi nie mają miejsca na zwykłym Drive.

Ręczna kopia 11.12.2026: Drive budującego (homestuffeco), folder „Sauna Zapiecek — kopie bazy”,
`zapiecek-baza-2026-12-11.json` — wysłana przez odwołanie do pliku (`base64Content: sha256:<suma>:<ścieżka>`),
więc bez przepisywania; SHA-256 po pobraniu = oryginał. (Pierwsza próba, przepisana przez model, miała 1 cyfrę
różnicy — usunięta do Kosza.) Ta sama metoda może posłużyć do cotygodniowej kopii na Drive z zaplanowanego zadania
(wynik `execute_sql` zapisany na dysku → plik → wysyłka przez odwołanie) — alternatywa dla OAuth bez klikania.
