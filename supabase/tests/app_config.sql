-- Testy migracji 0071: ustawienia aplikacji od właściciela (teksty, marka, przełączniki funkcji) — edycja na maxa, partia 2.
-- Bez 0071 każda linia daje FAIL albo ERROR (nie ma app_config ani admin_save_config).
\ir _helpers.sql

insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now());
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000c001', 'klientka@example.com', now(), '{"full_name": "Klientka"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set CL '00000000-0000-0000-0000-00000000c001'

\c - tester
\ir _helpers.sql
-- kod błędu zapytania (42501 = brak uprawnień)
create function pg_temp.state_of(q text) returns text language plpgsql as $$
begin
  execute q;
  return 'bez błędu';
exception when others then
  return sqlstate;
end $$;

-- ===== Bez logowania: czytanie tak, zapis nie =====
set role anon;
select pg_temp.check(app_config() = '{"texts": {}, "brand": {}, "features": {}}'::jsonb, 'bez logowania app_config daje trzy puste części (wszystko domyślne)');
select pg_temp.check(pg_temp.state_of($q$select admin_save_config('texts', '{"tab.start": "Dom"}')$q$) = '42501', 'niezalogowany nie zapisze ustawień (42501)');
reset role;
set role authenticated;
set test.uid = :'CL';
select pg_temp.check(pg_temp.state_of($q$select admin_save_config('texts', '{"tab.start": "Dom"}')$q$) = '42501', 'klientka bez roli nie zapisze ustawień (42501)');
select pg_temp.check(app_config()->'texts' = '{}'::jsonb, 'klientka czyta ustawienia (puste)');

-- ===== Właściciel: teksty =====
set test.uid = :'OWNER';
select pg_temp.check(admin_save_config('texts', '{"tab.start": "Dom", "home.greeting": "  Witaj u nas  "}')->'texts'
  = '{"tab.start": "Dom", "home.greeting": "Witaj u nas"}'::jsonb, 'zapis dwóch tekstów, spacje przycięte');
select pg_temp.check(app_config()->'texts'->>'tab.start' = 'Dom', 'app_config oddaje zapisany tekst');
select pg_temp.check(admin_save_config('texts', '{"tab.start": ""}')->'texts' = '{"home.greeting": "Witaj u nas"}'::jsonb, 'pusty tekst = powrót do domyślnego (klucz znika), inne zostają');
select pg_temp.check(admin_save_config('texts', '{"home.greeting": null}')->'texts' = '{}'::jsonb, 'null też usuwa klucz');
select pg_temp.check(admin_save_config('texts', '{"masaz.ctaHint": "2 gabinety · wybierz masaż, osobę, dzień i godzinę"}')->'texts'->>'masaz.ctaHint' like '2 gabinety%', 'klucz z wielką literą w drugiej części (ctaHint) jest dozwolony');
select pg_temp.expect_error($q$select admin_save_config('texts', '{"Tab.start": "x"}')$q$, 'Nieznane pole tekstu', 'klucz z wielką literą na początku odrzucony');
select pg_temp.expect_error($q$select admin_save_config('texts', '{"tab": "x"}')$q$, 'Nieznane pole tekstu', 'klucz bez kropki odrzucony');
select pg_temp.expect_error($q$select admin_save_config('texts', '{"a.b.c.d.e": "x"}')$q$, 'Nieznane pole tekstu', 'za głęboki klucz odrzucony');
select pg_temp.expect_error(format($q$select admin_save_config('texts', '{"tab.start": "%s"}')$q$, repeat('a', 301)), 'najwyżej 300 znaków', 'tekst dłuższy niż 300 znaków odrzucony');
select pg_temp.expect_error($q$select admin_save_config('texts', '{"tab.start": 5}')$q$, 'wpisz tekst', 'liczba zamiast tekstu odrzucona');
select pg_temp.expect_error($q$select admin_save_config('texts', '"x"')$q$, 'Nieprawidłowe ustawienia', 'nie-obiekt odrzucony');
select pg_temp.expect_error($q$select admin_save_config('texts', null)$q$, 'Nieprawidłowe ustawienia', 'null odrzucony');

-- ===== Marka =====
select pg_temp.check(admin_save_config('brand', '{"name": " Sauna Testowa ", "tagline": "Para z serca", "logoPath": "site/marka/cover-1.jpg", "logoBg": "dark", "logoOn": true, "heroOn": false}')->'brand'
  = '{"name": "Sauna Testowa", "tagline": "Para z serca", "logoPath": "site/marka/cover-1.jpg", "logoBg": "dark", "logoOn": true, "heroOn": false}'::jsonb,
  'zapis marki: nazwa, hasło, logo, tło, przełączniki');
select pg_temp.check(app_config()->'texts' = '{"masaz.ctaHint": "2 gabinety · wybierz masaż, osobę, dzień i godzinę"}'::jsonb and app_config()->'brand'->>'name' = 'Sauna Testowa', 'zapis marki nie rusza tekstów');
select pg_temp.check(admin_save_config('brand', '{"name": "", "logoPath": null}')->'brand'
  = '{"tagline": "Para z serca", "logoBg": "dark", "logoOn": true, "heroOn": false}'::jsonb, 'pusta nazwa i null logo = domyślne, reszta zostaje');
select pg_temp.check(admin_save_config('brand', '{"heroPath": "site/marka/cover-2.webp", "logoBg": null}')->'brand'
  = '{"tagline": "Para z serca", "heroPath": "site/marka/cover-2.webp", "logoOn": true, "heroOn": false}'::jsonb, 'zdjęcie na Start zapisane, tło logo wraca do domyślnego');
select pg_temp.expect_error(format($q$select admin_save_config('brand', '{"name": "%s"}')$q$, repeat('a', 61)), 'najwyżej 60', 'nazwa dłuższa niż 60 odrzucona');
select pg_temp.expect_error(format($q$select admin_save_config('brand', '{"tagline": "%s"}')$q$, repeat('a', 81)), 'najwyżej 80', 'hasło dłuższe niż 80 odrzucone');
select pg_temp.expect_error($q$select admin_save_config('brand', '{"logoPath": "https://zly.example/logo.png"}')$q$, 'nieprawidłowy plik', 'logo spoza kosza media odrzucone');
select pg_temp.expect_error($q$select admin_save_config('brand', '{"logoPath": "site/../x.png"}')$q$, 'nieprawidłowy plik', 'ścieżka z .. odrzucona');
select pg_temp.expect_error($q$select admin_save_config('brand', '{"heroPath": "site/marka/plik.exe"}')$q$, 'nieprawidłowy plik', 'plik nie-obrazek odrzucony');
select pg_temp.expect_error($q$select admin_save_config('brand', '{"heroPath": 7}')$q$, 'nieprawidłowy plik', 'liczba zamiast pliku odrzucona');
select pg_temp.expect_error($q$select admin_save_config('brand', '{"logoBg": "rozowe"}')$q$, 'Tło logo', 'nieznane tło odrzucone');
select pg_temp.expect_error($q$select admin_save_config('brand', '{"logoOn": "tak"}')$q$, 'tak albo nie', 'przełącznik jako tekst odrzucony');
select pg_temp.expect_error($q$select admin_save_config('brand', '{"kolor": "#fff"}')$q$, 'Nieznane pole marki', 'nieznane pole marki odrzucone');

-- ===== Funkcje =====
select pg_temp.check(admin_save_config('features', '{"forum": false, "blog": false}')->'features' = '{"forum": false, "blog": false}'::jsonb, 'wyłączenie forum i bloga');
select pg_temp.check(admin_save_config('features', '{"blog": true}')->'features' = '{"forum": false, "blog": true}'::jsonb, 'włączenie bloga z powrotem');
select pg_temp.check(admin_save_config('features', '{"blog": null}')->'features' = '{"forum": false}'::jsonb, 'null = domyślnie (włączone), klucz znika');
select pg_temp.expect_error($q$select admin_save_config('features', '{"sauna": false}')$q$, 'Nieznana funkcja', 'nieznana funkcja odrzucona');
select pg_temp.expect_error($q$select admin_save_config('features', '{"forum": "nie"}')$q$, 'włączona albo wyłączona', 'tekst zamiast tak/nie odrzucony');
select pg_temp.expect_error($q$select admin_save_config('inne', '{}')$q$, 'Nieznana część ustawień', 'nieznana część ustawień odrzucona');
select pg_temp.check(app_config()->'brand'->>'tagline' = 'Para z serca', 'zapis funkcji nie rusza marki');

-- ===== Bez logowania widać wynik =====
reset role;
set role anon;
select pg_temp.check(app_config()->'features' = '{"forum": false}'::jsonb and app_config()->'brand'->>'heroPath' = 'site/marka/cover-2.webp', 'bez logowania widać ustawienia właściciela');
