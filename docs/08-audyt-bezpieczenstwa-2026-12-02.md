# Audyt bezpieczeństwa — 02.12.2026

Migracja: `supabase/migrations/0019_security_2026_12_02.sql`. Testy: `supabase/tests/security_2026_12_02.sql` (14 ok).
Bez migracji 0019 ten sam test daje 11 × FAIL, czyli każdą lukę naprawdę wyłapuje.

## Co sprawdzono

| Obszar | Wynik |
|---|---|
| RLS na każdej tabeli `public` | ✅ wszystkie 35 tabel mają RLS |
| Funkcje dostępne bez logowania (anon) | ✅ tylko odczyt oferty, wolnych terminów, wpisów, artykułów i sklepów; bez danych klientów |
| Funkcje `admin_*` (77) | ✅ każda zaczyna się od `assert_owner()` |
| Funkcje klienta (`book_*`, `order_*`, `claim_voucher`, …) | ✅ sprawdzają `auth.uid()` i limity nadużyć |
| Security Advisor Supabase | ✅ tylko celowe uwagi: funkcje API i `owner_invites` bez reguł, bo ta tabela jest celowo niedostępna z aplikacji |
| Aplikacja: dostęp do bazy | ✅ wyłącznie `client.rpc(...)` (`mobile/src/backend.ts`); żadnych bezpośrednich zapytań do tabel, Storage ani Realtime |
| Klucze w repozytorium | ✅ tylko klucz publishable, który jest jawny z założenia |

## Znalezione i naprawione

### S1 — bezpośredni zapis do tabel z pominięciem funkcji (średni)
**Gdzie:** domyślne uprawnienia Supabase (`grant all on tables to anon, authenticated`) razem z regułami RLS typu „własne wiersze: wszystko” (`own_waitlist`, `own_consents_ins`, `own_push`, `own_prefs`, `own_shifts`, `own_health`, `own_feedback`).

**Jak wywołać:** zalogowany klient z kluczem publishable woła REST `POST /rest/v1/waitlist`, `/consents` albo `/push_tokens` z dowolną treścią.

**Skutki:**
- zapis na listę oczekujących dowolnego wydarzenia, bez sprawdzeń z `join_waitlist`;
- antydatowane zgody w rejestrze zgód;
- przypisanie sobie dowolnego tokenu push;
- masażysta dodaje dyżur z pominięciem `shift_add`.

**Poprawka:** odebrane INSERT/UPDATE/DELETE/TRUNCATE/REFERENCES/TRIGGER wszystkim tabelom dla `anon` i `authenticated`, także jako uprawnienia domyślne dla przyszłych tabel. Aplikacja i tak zapisuje wszystko przez funkcje SECURITY DEFINER. `block_resource_tree` jest teraz tylko funkcją wewnętrzną.

**Uwaga dla testów:** `supabase/tests/grants.sql` wgrywa się teraz PRZED migracjami jako uprawnienia domyślne, tak jak w prawdziwym Supabase. Wcześniej wgrywał się po migracjach i zamazywał każde odebranie uprawnień w migracji.

### S2 — kod nieopłaconego bonu do odczytania wprost z tabeli (średni)
**Gdzie:** reguła `own_vouchers` w `0015_vouchers.sql` oraz `own_passes` / `own_pass_uses` / `own_redemptions`.

**Jak wywołać:** klient zamawia bon (płatność na miejscu), a potem czyta `GET /rest/v1/vouchers?select=code`. Dostaje kod, który aplikacja celowo ukrywa do opłacenia. Widzi też wewnętrzną notatkę właściciela (`note`), a w karnetach dane kupującego.

**Poprawka:** te reguły odczytu są usunięte. „Moje bony” i „Moje karnety” działają przez `app_my_vouchers` / `app_my_passes`.

### S3 — jeden spamer blokował formularz wynajmu wszystkim (niski/średni)
**Gdzie:** `submit_venue_inquiry` miało limit 30 zapytań na godzinę wspólny dla wszystkich nadawców.

**Jak wywołać:** 30 wywołań bez logowania w ciągu godziny. Prawdziwi klienci dostają wtedy „Za dużo zapytań”, a właściciel ma skrzynkę pełną spamu.

**Poprawka:** limit 5 na godzinę od jednego nadawcy, czyli od konta albo od adresu IP z nagłówków żądania (`request_source_key()`, kolumna `venue_inquiries.source_key`). Do tego wspólny próg bezpieczeństwa 120 na godzinę.

## Gdzie szukać następnym razem
- Każda nowa tabela: czy RLS jest włączone i czy nie dostała praw zapisu. Test S1 sprawdza to automatycznie dla wszystkich tabel.
- Każda nowa funkcja `admin_*`: czy pierwsza linia to `perform assert_owner();`. Szybkie sprawdzenie:
  `select proname from pg_proc where proname like 'admin\_%' and prosrc !~ 'assert_owner'`.
- Każda funkcja dostępna bez logowania: czy nie zwraca danych klientów.
- Storage (zdjęcia), gdy powstanie: reguły dla bucketów, czyli zapis tylko właściciel, odczyt publiczny tylko dla zdjęć oferty.
- Logowanie Google/Facebook, gdy powstanie: lista dozwolonych adresów przekierowania w Supabase Auth.
