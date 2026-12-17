---
name: zapiecek-baza
description: Zmiana w bazie Supabase aplikacji Sauna Zapiecek - migracja, funkcja SQL, uprawnienia, testy lokalne, wgranie na żywo i kontrola. Użyj przy każdej zmianie w supabase/, gdy ekran potrzebuje nowych danych lub zapisu, gdy funkcja zwraca błąd, przy dukatach, karnetach, bonach, rezerwacjach i powiadomieniach. Ma pierwszeństwo przed supabase i supabase-postgres-best-practices.
---

# Baza Zapiecka

Baza jest jedna, żywa, z prawdziwymi klientami. **`apply_migration` i `execute_sql`, które cokolwiek zmieniają, tylko po zgodzie budującego w tej rozmowie.** Czytanie (`list_migrations`, `get_advisors`, `select`) bez pytania.

Ogólne skille Supabase radzą próbować zmian przez `execute_sql`. Tutaj to oznacza pracę na żywych danych, więc próbuj wyłącznie na lokalnym PostgreSQL. `supabase db push` odpada: próbowałby wgrać wszystkie migracje od nowa.

## Jak działa ta baza

Aplikacja nie pisze do tabel. Każdy zapis i większość odczytów idzie przez funkcje wołane z `call('nazwa', argumenty)` w `mobile/src/`. Reguły biznesowe (terminy, miejsca, ceny, uprawnienia) są w bazie, ekran tylko je pokazuje.

| Przedrostek | Dla kogo | Kontrola na początku |
|---|---|---|
| `admin_` | właściciel | `perform assert_owner();` |
| `therapist_` | masażysta u siebie, właściciel z `id` | `provider_target(p)` |
| `app_`, `book_`, `pay_`, `forum_`, `my` | klient | `auth.uid()` |
| pomocnicze | tylko inne funkcje | brak dostępu z API |

## 1. Rozpoznanie

Porównaj `list_migrations` z `supabase/migrations/`. Pliki bywają przed żywą bazą. Dla funkcji, którą zmieniasz, znajdź **ostatnią** migrację z jej definicją (`Grep "function nazwa"`) i wyjdź od niej: starsza wersja po cichu cofnęłaby poprawki.

## 2. Migracja

Nowy plik `supabase/migrations/NNNN_krotki_opis.sql`, kolejny wolny numer. Wgranych plików nie zmieniaj. Na górze komentarz po angielsku: skąd uwaga i co się zmienia.

- `security definer set search_path = public` (dodaj `extensions`, jeśli funkcja z nich korzysta).
- Uprawnienia po każdej nowej funkcji, także po `drop` + `create`, bo wtedy wracają domyślne:
  ```sql
  revoke all on function admin_x(uuid) from public, anon;
  grant execute on function admin_x(uuid) to authenticated;
  ```
  Pomocnicze: `revoke all … from public, anon, authenticated`.
- Nowa tabela: RLS włączony od razu, w politykach `(select auth.uid())`, indeks na każdym kluczu obcym.
- Komunikaty `raise exception` po polsku i zrozumiałe dla klienta, bo aplikacja pokazuje je wprost. Długości tekstu sprawdzaj w funkcji zgodnie z limitem kolumny.
- Czas: `timestamptz`, a dni i godziny licz w `Europe/Warsaw` (`at time zone`), żeby godzina przetrwała zmianę czasu.
- Limity miejsc, sald i użyć sprawdzaj po zablokowaniu wiersza (`for update`). Nakładanie rezerwacji pilnuje `exclude using gist`.
- Automaty pamiętają, co już wysłały, po wierszach. „Usuń” w powiadomieniach to ukrycie (`hidden_at`, `deleted_at`), a nie `delete`.
- Coś z historią (rezerwacje, płatności) idzie do archiwum zamiast do kosza.
- Stara aplikacja musi działać z nową bazą, bo telefony aktualizują się później. Parametry dodawaj na końcu z wartością domyślną, brak klucza w JSON traktuj jako „bez zmian”, a kolumny i klucze usuwaj dopiero w osobnej, późniejszej migracji.

## 3. Test

Nowy `supabase/tests/<temat>.sql` według `event_types.sql`: `\ir _helpers.sql`, `pg_temp.check`, `pg_temp.expect_error`, role `anon` / klient / masażysta / właściciel. Dopisz go do `run_local.sh`. Zapis i sprawdzenie w osobnych poleceniach, bo funkcja `stable` nie widzi zmian z tego samego zapytania.

Test musi umieć paść: uruchom go raz na bazie bez nowej migracji i zobacz `FAIL`.

```powershell
$git = (Get-ChildItem "$env:LOCALAPPDATA\GitHubDesktop\app-*\resources\app\git" | Select-Object -Last 1).FullName
$env:Path = "C:\Users\User\pgtools\pgserver\pgserver\pginstall\bin;$git\usr\bin;$git\cmd;" + $env:Path
$env:PGHOST = 'localhost'; $env:PGPORT = '5499'; $env:PGUSER = 'postgres'; $env:PGCLIENTENCODING = 'UTF8'
# tylko gdy serwer nie działa (ginie po restarcie):
& C:\Users\User\pgtools\pg17\bin\pg_ctl.exe -D C:\Users\User\pgtools\data -o '"-p 5499 -c listen_addresses=localhost"' -l C:\Users\User\pgtools\pg.log -w start
sh.exe supabase/tests/run_local.sh   # ok. 10 minut, uruchom w tle
```

Znane wyjątki tego komputera, nie błędy kodu: 1 FAIL w `app_api.sql` („duplikat nazwy”) i testy równoległe w pętli powłoki. Równoległość sprawdzaj przez node i `spawn('psql')`.

Gotowe, gdy każda linia poza wyjątkami ma 0 FAIL.

## 4. Wgranie (po zgodzie)

Poproś o zgodę jednym zdaniem: co się zmieni dla klientów i czy da się cofnąć. Potem:
1. Kopia: ostatni wiersz `backup_runs` ma status `ok` i dzisiejszą datę. Przed zmianą kasującą dane zrób świeżą.
2. Sprawdź, czy inna sesja nie wgrywa tego samego, i jeszcze raz odczytaj `list_migrations`.
3. `apply_migration` z treścią pliku. Duże pliki dziel na części po 20–40 KB na granicach `-- =====`, nazwy `NNNN_opis_part1…`, bo connector zrywa połączenie.
4. Porównaj `md5(prosrc)` zmienionych funkcji na żywo i lokalnie. To wyłapie literówkę z przepisywania.
5. `get_advisors` (security). Nowa funkcja pomocnicza na liście oznacza brak `revoke`.
6. Próbę na żywo rób w transakcji zakończonej `rollback`.

## 5. Zapis

Wpis w `docs/HISTORIA-ZMIAN.md` (numer migracji, co wgrane, wynik testów) i stan w `0_SPIS.md` w folderze nadrzędnym. Dopiero teraz wysyłka ekranów przez `zapiecek-wydanie`.

Sekrety zostają w Supabase (Vault, Edge Functions → Secrets). W repo i rozmowie może być tylko klucz publishable.
