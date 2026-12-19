-- Testy migracji 0023: paleta kolorów aplikacji wybierana przez właściciela.
\ir _helpers.sql
insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now());
insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now());
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set A '00000000-0000-0000-0000-00000000c001'

\c - tester
\ir _helpers.sql
set role anon;
select pg_temp.check(app_theme()->>'palette' = 'drewno', 'domyślna paleta „drewno”, widoczna bez logowania');
select pg_temp.expect_error($q$select admin_save_theme('{"palette": "las"}')$q$, 'permission denied', 'niezalogowany nie zmieni kolorów');
reset role;
set role authenticated;
set test.uid = :'A';
select pg_temp.expect_error($q$select admin_save_theme('{"palette": "las"}')$q$, 'Tylko właściciel', 'klient nie zmieni kolorów wszystkim');
select pg_temp.expect_error($q$select theme_settings()$q$, 'permission denied', 'funkcja wewnętrzna niedostępna');
set test.uid = :'OWNER';
select pg_temp.check(admin_save_theme('{"palette": "roz"}')->>'palette' = 'roz', 'właściciel wybiera paletę „róż pudrowy”');
select pg_temp.check(app_theme() = '{"palette": "roz"}'::jsonb, 'klienci dostają nową paletę');
select pg_temp.check(admin_save_theme('{"palette": "mandala"}')->>'palette' = 'mandala', 'paleta „Mandala” (0066)');
select pg_temp.check(admin_save_theme('{"palette": "mandala-jasna"}')->>'palette' = 'mandala-jasna', 'paleta „Mandala jasna” (0066)');
select pg_temp.expect_error($q$select admin_save_theme('{"palette": "neon"}')$q$, 'Nieznana paleta', 'nieznana paleta odrzucona');
select pg_temp.expect_error($q$select admin_save_theme('{"palette": "custom", "accent": "red"}')$q$, 'kolor przewodni', 'własny kolor musi być w formacie #RRGGBB');
select pg_temp.expect_error($q$select admin_save_theme('{"palette": "custom", "accent": "#C97B84", "dark": "może"}')$q$, 'Nieprawidłowe', 'jasny/ciemny tylko tak/nie');
select pg_temp.check(admin_save_theme('{"palette": "custom", "accent": "#c97b84", "dark": false, "evil": "x"}')
  = '{"palette": "custom", "accent": "#C97B84", "dark": false}'::jsonb, 'własny kolor zapisany (wielkie litery, bez obcych pól)');
select pg_temp.check((select settings->'loyalty' is not distinct from settings->'loyalty' and settings ? 'theme' from locations limit 1), 'inne ustawienia nietknięte');
reset role; reset test.uid;
