-- Testy migracji 0064: usunięcie konta czyści wynajmy, ukryte miejsca, notatki rezerwacji, limit sprawdzania adresów, kopia bazy.
\ir _helpers.sql
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now(), '{"full_name": "Paweł Właściciel"}'),
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Alicja Nowakowska"}'),
  ('00000000-0000-0000-0000-00000000c002', 'ola@example.com', now(), '{"full_name": "Ola Inna"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set A '00000000-0000-0000-0000-00000000c001'
\set B '00000000-0000-0000-0000-00000000c002'
select ((now() at time zone 'Europe/Warsaw')::date + 10)::text as d \gset
select app_events()->'types'->0->>'id' as t \gset
-- dostęp testu do danych, których klient nie czyta
create function public.t_text(q text) returns text language plpgsql security definer as $$ declare r text; begin execute q into r; return r; end $$;
grant execute on function public.t_text(text) to public;

\c - tester
\ir _helpers.sql
set role authenticated;

-- ===== ukryte miejsca =====
set test.uid = :'OWNER';
select jsonb_build_object('typeId', :'t', 'title', 'Noc', 'start', pg_temp.at(:'d'::date, '19:00'), 'end', pg_temp.at(:'d'::date, '23:00'), 'capacity', 25, 'price', 50) as base \gset
select admin_save_event(:'base'::jsonb) as ev \gset
set test.uid = :'B';
select book_session(:'ev', 7) as b7 \gset
select app_events()->'events'->0 as e \gset
select pg_temp.check((:'e'::jsonb->>'left')::int = 20 and (:'e'::jsonb->>'capacity')::int = 100 and (:'e'::jsonb->>'taken')::int = 80, 'klient: zamiast liczb tylko „są miejsca”');
set test.uid = :'A';
select pg_temp.expect_error(format('select book_session(%L, 19)', :'ev'), 'Wolnych miejsc jest mniej', 'za duża rezerwacja nie zdradza liczby');
set test.uid = :'OWNER';
select app_events()->'events'->0 as e \gset
select pg_temp.check((:'e'::jsonb->>'left')::int = 18 and (:'e'::jsonb->>'taken')::int = 7, 'właściciel widzi prawdziwe liczby');
set test.uid = :'B';
select book_session(:'ev', 13) as b13 \gset
set test.uid = :'A';
select pg_temp.check((app_events()->'events'->0->>'left')::int = 5 and app_events()->'events'->0->>'status' = 'open', 'mało miejsc: „ostatnie miejsca”');
select book_session(:'ev', 5) as b5 \gset
select pg_temp.check((app_events()->'events'->0->>'left')::int = 0 and app_events()->'events'->0->>'status' = 'full', 'komplet');
set test.uid = :'OWNER';
select admin_save_event(:'base'::jsonb || jsonb_build_object('id', :'ev', 'hideSeats', false, 'capacity', 30)) as x \gset
set test.uid = :'B';
select pg_temp.check((app_events()->'events'->0->>'left')::int = 5 and (app_events()->'events'->0->>'capacity')::int = 30, 'pokazane miejsca: prawdziwe liczby');
select pg_temp.expect_error(format('select session_seats_left(%L)', :'ev'), 'permission denied', 'liczby miejsc nie da się odczytać obok');

-- ===== notatki =====
select set_my_booking_note(:'b7', 'Uraz barku');
select set_my_booking_note(:'b7', 'Uraz barku');
select pg_temp.check(t_text(format('select notes from bookings where id = %L', :'b7')) = 'Uraz barku', 'klient zapisuje uwagi (ponowienie tego samego przechodzi)');
set test.uid = :'OWNER';
select admin_edit_booking(:'b7', '{"note": "Dzwonić po 17"}');
set test.uid = :'B';
select pg_temp.expect_error(format('select set_my_booking_note(%L, %L)', :'b7', 'moje'), 'już zapisane', 'klient nie nadpisze notatki obsługi');
select pg_temp.expect_error('select notes from bookings', 'permission denied', 'notatki nie widać w bezpośrednim odczycie');
select pg_temp.check((select count(*) from bookings) = 2, 'swoje rezerwacje klient nadal odczyta');

-- ===== usunięcie konta =====
set test.uid = :'A';
select submit_venue_inquiry('{"name": "Alicja Nowakowska", "company": "Firma Ali", "phone": "600100200", "email": "ala@example.com", "message": "prywatne"}') as q_new \gset
select submit_venue_inquiry('{"name": "Alicja Nowakowska", "phone": "600100200", "message": "prywatne"}') as q_rent \gset
set test.uid = :'B';
select submit_venue_inquiry('{"name": "Ola Inna", "phone": "600300400"}') as q_other \gset
set test.uid = :'OWNER';
select admin_accept_inquiry(:'q_rent', pg_temp.at(:'d'::date + 3, '12:00'), pg_temp.at(:'d'::date + 3, '15:00'), 500) as b_rent \gset
select pg_temp.check(t_text(format('select notes from bookings where id = %L', :'b_rent')) like '%600100200%', 'wynajem: kontakt trafia też do rezerwacji');
select pg_temp.check(t_text('select count(*)::text from push_messages where body like ''%Alicja Nowakowska%''')::int > 0, 'właściciel ma wiadomości z nazwiskiem');
set test.uid = :'A';
select delete_my_account();
select pg_temp.check(t_text(format('select concat_ws(''|'', contact_name, company, phone, email, message, source_key, status) from venue_inquiries where id = %L', :'q_new')) = 'Konto usunięte|cancelled', 'zapytanie bez odpowiedzi: dane znikają od razu');
select pg_temp.check(t_text(format('select (contact_name = ''Alicja Nowakowska'' and phone = ''600100200'' and erase_after = upper(wanted) + interval ''1 day'')::text from venue_inquiries where id = %L', :'q_rent')) = 'true', 'potwierdzony przyszły wynajem: kontakt zostaje do dnia po terminie');
select pg_temp.check(t_text(format('select contact_name || phone from venue_inquiries where id = %L', :'q_other')) = 'Ola Inna600300400', 'cudze zapytanie bez zmian');
select pg_temp.check(t_text('select count(*)::text from push_messages where body like ''%Alicja Nowakowska%''') = '0', 'nazwisko znika z wiadomości obsługi');
select pg_temp.expect_error('select erase_due_inquiries()', 'permission denied', 'czyszczenia nie wywoła klient');

\c - postgres
\ir _helpers.sql
select pg_temp.check(erase_due_inquiries() = 0, 'przed terminem nic nie znika');
update venue_inquiries set erase_after = now() - interval '1 minute' where id = :'q_rent';
select pg_temp.check(erase_due_inquiries() = 1, 'po terminie czyszczenie działa');
select pg_temp.check((select concat_ws('|', contact_name, phone, email, message, source_key, status) from venue_inquiries where id = :'q_rent') = 'Konto usunięte|accepted'
  and (select notes is null and booked_for_name = 'Konto usunięte' from bookings where id = :'b_rent'), 'po terminie: kontakt znika z wynajmu i rezerwacji');

-- ===== zakładanie konta: sprawdzanie adresów liczy się do limitu =====
\c - tester
\ir _helpers.sql
set role anon;
set "request.headers" = '{"cf-connecting-ip": "203.0.113.9"}';
select pg_temp.check(bool_and(register_with_password('{"email": "ola@example.com", "password": "abcdefgh1", "name": "Ktoś Obcy"}') = 'exists'), 'zajęty adres: odpowiedź „exists”') from generate_series(1, 20);
select pg_temp.expect_error($q$select register_with_password('{"email": "ola@example.com", "password": "abcdefgh1", "name": "Ktoś Obcy"}')$q$, 'Za dużo nowych kont', 'dwudziesta pierwsza próba zatrzymana');
set "request.headers" = '{"cf-connecting-ip": "203.0.113.10"}';
select pg_temp.check(register_with_password('{"email": "nowy@example.com", "password": "abcdefgh1", "name": "Nowa Osoba"}') = 'ok', 'nowe konto z innego adresu działa');

-- ===== kopia bazy =====
\c - postgres
\ir _helpers.sql
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (version text primary key, name text);
insert into supabase_migrations.schema_migrations values ('20261218', '0064_privacy_fixes') on conflict do nothing;
select backup_export()::jsonb as bk \gset
select pg_temp.check(:'bk'::jsonb->>'format' = 'zapiecek-backup-2' and :'bk'::jsonb->'migrationNames' ? '0064_privacy_fixes', 'kopia: format i nazwy migracji');
select pg_temp.check((:'bk'::jsonb->'sequences'->>'push_messages_id_seq')::bigint = (select last_value from push_messages_id_seq), 'kopia: liczniki');
select pg_temp.check(jsonb_typeof(:'bk'::jsonb->'files') = 'array', 'kopia: lista zdjęć');
