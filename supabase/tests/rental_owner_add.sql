-- Testy migracji 0070: właściciel wpisuje wynajem sauny „z telefonu” i od razu blokuje termin — uwaga Pawła nr 37 z 21.12.2026.
-- Bez 0070 test pada: 21 × FAIL i błędy (nie ma funkcji admin_add_rental ani klucza byOwner); z 0070: 37 ok.
\ir _helpers.sql

insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now());
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000c001', 'klientka@example.com', now(), '{"full_name": "Klientka"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set CL '00000000-0000-0000-0000-00000000c001'
select ((now() at time zone 'Europe/Warsaw')::date + 5)::text as d5 \gset
select ((now() at time zone 'Europe/Warsaw')::date + 6)::text as d6 \gset
select ((now() at time zone 'Europe/Warsaw')::date + 7)::text as d7 \gset
select ((now() at time zone 'Europe/Warsaw')::date + 8)::text as d8 \gset
select ((now() at time zone 'Europe/Warsaw')::date + 9)::text as d9 \gset
-- prośba klientki (jak w aplikacji) i „czy termin jest wśród zajętych godzin wynajmu”
create function public.t_req(p_key text, p_date text, p_time text) returns jsonb language sql as
  $f$ select submit_private_sauna(jsonb_build_object('packages', jsonb_build_array(p_key), 'people', 4, 'date', p_date, 'time', p_time, 'name', 'Jan', 'phone', '600100200')) $f$;
create function public.t_busy(p_from timestamptz, p_to timestamptz) returns boolean language sql as
  $f$ select exists (select 1 from jsonb_array_elements(app_rental()->'busy') b where (b->>'start')::timestamptz = p_from and (b->>'end')::timestamptz = p_to) $f$;
grant execute on function public.t_req(text, text, text), public.t_busy(timestamptz, timestamptz) to public;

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
-- wpis właściciela: sauna mokra, 4 osoby, 3 witki, bez ceny (= cennik: 250 + zestaw 2 witek 50 + 1 witka 10 = 310 zł)
select jsonb_build_object('start', pg_temp.at(:'d5'::date, '16:00'), 'end', pg_temp.at(:'d5'::date, '19:00'), 'name', 'Ola Telefon', 'phone', '600 700 800',
  'people', 4, 'packages', jsonb_build_array('wet'), 'whisks', 3, 'note', 'Zaliczka 100 zł na miejscu') as base \gset
create function pg_temp.add(p jsonb) returns text language sql as $$ select format('select admin_add_rental(%L::jsonb)', p) $$;

-- ===== Bez roli właściciela =====
set role anon;
select pg_temp.check(pg_temp.state_of(pg_temp.add(:'base'::jsonb)) = '42501', 'niezalogowany nie wpisze wynajmu (42501)');
reset role;
set role authenticated;
set test.uid = :'CL';
select pg_temp.check(pg_temp.state_of(pg_temp.add(:'base'::jsonb)) = '42501', 'klientka bez roli nie wpisze wynajmu (42501)');

-- ===== Właściciel: błędy =====
set test.uid = :'OWNER';
select pg_temp.expect_error(pg_temp.add(:'base'::jsonb || jsonb_build_object('start', now() - interval '2 days', 'end', now() - interval '2 days' + interval '3 hours')),
  'Termin wynajmu musi być w przyszłości', 'termin w przeszłości odrzucony');
select pg_temp.expect_error(pg_temp.add(:'base'::jsonb || jsonb_build_object('start', pg_temp.at(:'d5'::date, '19:00'), 'end', pg_temp.at(:'d5'::date, '16:00'))),
  'Koniec wynajmu musi być później niż początek', 'koniec przed początkiem odrzucony');
select pg_temp.expect_error(pg_temp.add(:'base'::jsonb || jsonb_build_object('end', pg_temp.at(:'d5'::date + 4, '16:00'))),
  'najwyżej 3 dni', 'dłużej niż 3 dni odrzucone');
select pg_temp.expect_error(pg_temp.add(:'base'::jsonb || '{"phone": "  "}'), 'Wpisz telefon klienta', 'brak telefonu odrzucony');
select pg_temp.expect_error(pg_temp.add(:'base'::jsonb - 'phone'), 'Wpisz telefon klienta', 'bez klucza telefonu odrzucone');
select pg_temp.expect_error(pg_temp.add(:'base'::jsonb || '{"phone": "dzwoń wieczorem"}'), 'Sprawdź numer telefonu', 'zły telefon odrzucony');
select pg_temp.expect_error(pg_temp.add(:'base'::jsonb || '{"name": "O"}'), 'Imię i nazwisko', 'za krótkie imię odrzucone');
select pg_temp.expect_error(pg_temp.add(:'base'::jsonb || '{"price": -5}'), 'Cena nie może być ujemna', 'ujemna cena odrzucona');
select pg_temp.expect_error(pg_temp.add(:'base'::jsonb || '{"price": "dużo"}'), 'Cena musi być liczbą', 'cena nie-liczba odrzucona');
select pg_temp.expect_error(pg_temp.add(:'base'::jsonb || '{"packages": []}'), 'Wybierz', 'nic nie wybrane z cennika — odrzucone');
select pg_temp.expect_error(pg_temp.add(:'base'::jsonb || '{"people": 7}'), 'najwyżej 6 osób', 'za dużo osób w małej saunie — jak w cenniku');
select pg_temp.expect_error(pg_temp.add(:'base'::jsonb || '{"email": "a@b.pl"}'), 'Nieznane pole', 'nieznane pole odrzucone');

-- ===== Właściciel: wpis bez ceny → cena z kalkulatora, termin zablokowany =====
select admin_add_rental(:'base'::jsonb) as r1 \gset
select pg_temp.check(:'r1' is not null, 'wynajem wpisany');
reset role; reset test.uid;
\c - postgres
\ir _helpers.sql
select pg_temp.check((select status = 'accepted' and kind = 'sauna' and client_id is null and booking_id is not null and source_key = 'owner'
                      from venue_inquiries where id = :'r1'), 'zapytanie przyjęte, sauna, bez konta, z rezerwacją, oznaczone jako wpis właściciela');
select pg_temp.check((select price = 310 and quote = 310 and whisks = 3 and people = 4 and owner_note = 'Zaliczka 100 zł na miejscu' and phone = '600 700 800'
                      from venue_inquiries where id = :'r1'), 'cena z kalkulatora (310 zł), witki, osoby, notatka, telefon');
select pg_temp.check((select b.status = 'confirmed' and b.source = 'admin' and b.client_id is null and b.booked_for_name = 'Ola Telefon'
                      from bookings b join venue_inquiries q on q.booking_id = b.id where q.id = :'r1'), 'rezerwacja potwierdzona, na imię klienta');
select pg_temp.check((select bi.unit_price = 310 from booking_items bi join venue_inquiries q on q.booking_id = bi.booking_id where q.id = :'r1'), 'cena w rezerwacji 310 zł');
select pg_temp.check((select count(*) from resource_reservations rr join venue_inquiries q on q.booking_id = rr.booking_id
                      where q.id = :'r1' and rr.active and rr.during = tstzrange(pg_temp.at(:'d5'::date, '16:00'), pg_temp.at(:'d5'::date, '19:00'), '[)')) > 0,
  'strefa saun zablokowana na 16:00–19:00');
select pg_temp.check((select count(*) from bookings where client_id is null and source = 'admin') = 1, 'nieudane próby nie zostawiły rezerwacji');

\c - tester
\ir _helpers.sql
-- ===== Klientka i wydarzenia: termin zajęty =====
set role anon;
select pg_temp.check(t_busy(pg_temp.at(:'d5'::date, '16:00'), pg_temp.at(:'d5'::date, '19:00')), 'termin wśród zajętych godzin w Wynajmie');
select pg_temp.expect_error(format('select t_req(%L, %L, %L)', 'dry', :'d5', '17:00'), 'zajęty', 'prośba klientki na ten czas — odmowa');
reset role;
set role authenticated;
set test.uid = :'OWNER';
select app_events()->'types'->0->>'id' as t \gset
select jsonb_build_object('typeId', :'t', 'title', 'Ceremonia', 'description', '', 'start', pg_temp.at(:'d5'::date, '17:00'), 'end', pg_temp.at(:'d5'::date, '20:00'),
  'capacity', 20, 'price', 50) as ev \gset
select pg_temp.expect_error(format('select admin_save_event(%L)', :'ev'), 'sauna jest wynajęta', 'wydarzenie na wynajęty termin — pyta jak przy innych wynajmach');
select pg_temp.expect_error(format('select admin_add_rental(%L::jsonb)', :'base'::jsonb || jsonb_build_object('start', pg_temp.at(:'d5'::date, '18:00'), 'end', pg_temp.at(:'d5'::date, '20:00'))),
  'strefa saun jest już wynajęta', 'drugi wynajem na zajęty termin odrzucony');
select admin_save_event(:'ev'::jsonb || jsonb_build_object('start', pg_temp.at(:'d8'::date, '18:00'), 'end', pg_temp.at(:'d8'::date, '22:00'))) as e8 \gset
select pg_temp.expect_error(format('select admin_add_rental(%L::jsonb)', :'base'::jsonb || jsonb_build_object('start', pg_temp.at(:'d8'::date, '19:00'), 'end', pg_temp.at(:'d8'::date, '21:00'))),
  'jest wydarzenie „Ceremonia”', 'wynajem w czasie wydarzenia odrzucony, z nazwą wydarzenia');

-- ===== Właściciel: własna cena =====
select admin_add_rental(:'base'::jsonb || jsonb_build_object('start', pg_temp.at(:'d6'::date, '12:00'), 'end', pg_temp.at(:'d6'::date, '15:00'), 'name', 'Piotr Grupa',
  'packages', jsonb_build_array('dry'), 'people', 5, 'whisks', 0, 'price', '450', 'note', '')) as r2 \gset
select admin_add_rental(:'base'::jsonb || jsonb_build_object('start', pg_temp.at(:'d7'::date, '10:00'), 'end', pg_temp.at(:'d7'::date, '13:00'), 'name', 'Ewa Jacuzzi',
  'packages', jsonb_build_array('jacuzzi'), 'people', 2, 'whisks', 0, 'price', '', 'note', '  ')) as r3 \gset
select pg_temp.check((select (x->>'price')::numeric = 450 and (x->>'quote')::numeric = 300 from jsonb_array_elements(admin_inquiries()) x where x->>'id' = :'r2'),
  'własna cena 450 zł zapisana, wg cennika 300 zł');
select pg_temp.check((select (x->>'price')::numeric = 300 and x->>'ownerNote' is null from jsonb_array_elements(admin_inquiries()) x where x->>'id' = :'r3'),
  'pusta cena = cennik (jacuzzi 300 zł), pusta notatka bez notatki');
select t_req('dry', :'d9', '12:00')->>'id' as rq \gset
select pg_temp.check((select (x->>'byOwner')::boolean and not (x->>'hasAccount')::boolean and x->>'status' = 'accepted' from jsonb_array_elements(admin_inquiries()) x where x->>'id' = :'r1')
  and (select not (x->>'byOwner')::boolean from jsonb_array_elements(admin_inquiries()) x where x->>'id' = :'rq'),
  'lista w Panelu: wpis właściciela oznaczony (byOwner), prośba klientki nie');

-- ===== Plan dnia, zmiana i odwołanie jak przy każdym wynajmie =====
select pg_temp.check((select x->>'name' = 'Sauna na wyłączność: Ola Telefon' and x->>'note' like '%600 700 800%' and x->>'note' like '%4 os.%'
                      from jsonb_array_elements(app_day_agenda(:'d5'::date)->'rentals') x), 'plan dnia właściciela pokazuje wynajem z telefonem');
select admin_edit_rental(:'r1', '{"price": "320", "people": 5}');
select pg_temp.check((select (x->>'price')::numeric = 320 and (x->>'people')::int = 5 from jsonb_array_elements(admin_inquiries()) x where x->>'id' = :'r1'), 'zmiana wynajmu działa (cena, osoby)');
select admin_cancel_rental(:'r1');
select pg_temp.check((select x->>'status' = 'cancelled' from jsonb_array_elements(admin_inquiries()) x where x->>'id' = :'r1'), 'odwołanie działa');
reset role; reset test.uid;
set role anon;
select pg_temp.check(not t_busy(pg_temp.at(:'d5'::date, '16:00'), pg_temp.at(:'d5'::date, '19:00')), 'po odwołaniu termin znowu wolny');
reset role;

\c - postgres
\ir _helpers.sql
select pg_temp.check((select bi.unit_price = 320 from booking_items bi join venue_inquiries q on q.booking_id = bi.booking_id where q.id = :'r1'), 'po zmianie cena w rezerwacji 320 zł');
select pg_temp.check((select b.status = 'cancelled' from bookings b join venue_inquiries q on q.booking_id = b.id where q.id = :'r1'), 'po odwołaniu rezerwacja odwołana');
select pg_temp.check((select count(*) from push_messages where user_id is distinct from :'OWNER'::uuid) = 0, 'klient bez konta: wiadomości poszły tylko do właściciela (prośba klientki), do nikogo więcej');
select pg_temp.check(not has_function_privilege('anon', 'admin_add_rental(jsonb)', 'execute') and has_function_privilege('authenticated', 'admin_add_rental(jsonb)', 'execute'),
  'uprawnienia: tylko zalogowani, dalej sprawdza właściciela');
