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

## Przywracanie (gdyby coś poszło źle)
1. Pobrać plik z Supabase → Storage → `backups` (albo z Drive), rozpakować (gzip).
2. Na czystym projekcie wgrać migracje z repozytorium (`supabase/migrations/`).
3. Wgrać dane tabel z pliku (`tables` → `insert … select * from jsonb_populate_recordset(...)`),
   w kolejności zależności (najpierw `locations`, `resources`, `services`…). Robi to Claude przez connector.
4. Konta: klienci logują się ponownie przez Google (te same adresy → te same profile po `id` z `authUsers`).
   Hasła z logowania e-mailem nie są w kopii — trzeba je ustawić na nowo.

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
