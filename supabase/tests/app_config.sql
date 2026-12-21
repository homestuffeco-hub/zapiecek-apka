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
select pg_temp.check(app_config() = '{"texts": {}, "brand": {}, "features": {}, "bookingForm": {}, "documents": {}}'::jsonb, 'bez logowania app_config daje pięć pustych części (wszystko domyślne)');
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

-- ===== Formularz rezerwacji =====
select pg_temp.check(admin_save_config('bookingForm', '{"massageHealthOn": false, "eventHealthText": " Znam zasady sauny ", "questions": [{"id": "olejek", "label": " Ulubiony olejek ", "kind": "text", "required": true, "where": "masaz"}, {"id": "ciaza", "label": "Ciąża?", "kind": "yesno"}]}')->'bookingForm'
  = '{"massageHealthOn": false, "eventHealthText": "Znam zasady sauny", "questions": [{"id": "olejek", "label": "Ulubiony olejek", "kind": "text", "required": true, "where": "masaz"}, {"id": "ciaza", "label": "Ciąża?", "kind": "yesno", "required": false, "where": "masaz"}]}'::jsonb,
  'formularz: przełącznik, tekst, dwa pytania (brakujące pola domyślne)');
select pg_temp.check(admin_save_config('bookingForm', '{"questions": []}')->'bookingForm'->'questions' = '[]'::jsonb, 'pusta lista pytań');
select pg_temp.check((admin_save_config('bookingForm', '{"questions": null, "massageHealthOn": null}')->'bookingForm') = '{"eventHealthText": "Znam zasady sauny"}'::jsonb, 'null usuwa pytania i przełącznik');
select pg_temp.expect_error($q$select admin_save_config('bookingForm', '{"questions": [{"id": "Zle", "label": "x"}]}')$q$, 'poprawnego id', 'złe id pytania odrzucone');
select pg_temp.expect_error($q$select admin_save_config('bookingForm', '{"questions": [{"id": "a", "label": "x"}, {"id": "a", "label": "y"}]}')$q$, 'powtórzone id', 'powtórzone id odrzucone');
select pg_temp.expect_error($q$select admin_save_config('bookingForm', '{"questions": [{"id": "a", "label": "  "}]}')$q$, 'od 1 do 120', 'puste pytanie odrzucone');
select pg_temp.expect_error($q$select admin_save_config('bookingForm', '{"questions": [{"id": "a", "label": "x", "kind": "lista"}]}')$q$, 'Nieznany rodzaj', 'nieznany rodzaj pytania odrzucony');
select pg_temp.expect_error($q$select admin_save_config('bookingForm', '{"questions": [{"id": "a", "label": "x", "where": "sauna"}]}')$q$, 'Nieznane miejsce', 'nieznane miejsce pytania odrzucone');
select pg_temp.expect_error($q$select admin_save_config('bookingForm', '{"questions": [{"id": "a", "label": "x", "required": "tak"}]}')$q$, 'tak albo nie', 'pole wymagane jako tekst odrzucone');
select pg_temp.expect_error(format($q$select admin_save_config('bookingForm', '{"questions": %s}')$q$, (select jsonb_agg(jsonb_build_object('id', 'q' || i, 'label', 'P' || i)) from generate_series(1, 11) i)), 'Najwyżej 10', 'więcej niż 10 pytań odrzucone');
select pg_temp.expect_error($q$select admin_save_config('bookingForm', '{"massageHealthOn": "tak"}')$q$, 'tak albo nie', 'przełącznik oświadczenia jako tekst odrzucony');
select pg_temp.expect_error($q$select admin_save_config('bookingForm', '{"inne": 1}')$q$, 'Nieznane pole formularza', 'nieznane pole formularza odrzucone');

-- ===== Dokumenty: PDF bonu i regulamin karnetu =====
select pg_temp.check(admin_save_config('documents', '{"voucherLogoOn": false, "voucherHeadline": "Bon prezentowy", "voucherAccent": "#9a5f24", "passRules": "Karnet jest imienny."}')->'documents'
  = '{"voucherLogoOn": false, "voucherHeadline": "Bon prezentowy", "voucherAccent": "#9A5F24", "passRules": "Karnet jest imienny."}'::jsonb, 'dokumenty: logo, nagłówek, kolor (wielkimi literami), regulamin karnetu');
select pg_temp.check((admin_save_config('documents', '{"voucherAccent": "", "voucherLogoOn": null}')->'documents') = '{"voucherHeadline": "Bon prezentowy", "passRules": "Karnet jest imienny."}'::jsonb, 'pusty kolor i null = domyślne');
select pg_temp.expect_error($q$select admin_save_config('documents', '{"voucherAccent": "czerwony"}')$q$, '#RRGGBB', 'kolor bez zapisu #RRGGBB odrzucony');
select pg_temp.expect_error(format($q$select admin_save_config('documents', '{"passRules": "%s"}')$q$, repeat('a', 2001)), 'najwyżej 2000', 'regulamin dłuższy niż 2000 odrzucony');
select pg_temp.expect_error($q$select admin_save_config('documents', '{"kolor": 1}')$q$, 'Nieznane pole dokumentów', 'nieznane pole dokumentów odrzucone');
select pg_temp.check(app_config()->'bookingForm'->>'eventHealthText' = 'Znam zasady sauny' and app_config()->'features' = '{"forum": false}'::jsonb, 'dokumenty nie ruszają formularza ani funkcji');

-- ===== Bez logowania widać wynik =====
reset role;
set role anon;
select pg_temp.check(app_config()->'features' = '{"forum": false}'::jsonb and app_config()->'brand'->>'heroPath' = 'site/marka/cover-2.webp', 'bez logowania widać ustawienia właściciela');
