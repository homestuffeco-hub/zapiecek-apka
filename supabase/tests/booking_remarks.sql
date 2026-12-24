-- Testy migracji 0095, część 2: uwagi klienta osobno od notatek obsługi, „Usuń uwagi”, kasowanie 30 dni po wizycie.
\ir _helpers.sql
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now(), '{}'),
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Alicja Nowak"}'),
  ('00000000-0000-0000-0000-00000000c002', 'ola@example.com', now(), '{"full_name": "Ola Bąk"}'),
  ('00000000-0000-0000-0000-00000000d001', 'ania@example.com', now(), '{"full_name": "Ania"}'),
  ('00000000-0000-0000-0000-00000000d002', 'darek@example.com', now(), '{"full_name": "Darek"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set ALA '00000000-0000-0000-0000-00000000c001'
\set OLA '00000000-0000-0000-0000-00000000c002'
\set ANIA '00000000-0000-0000-0000-00000000d001'
\set DAREK '00000000-0000-0000-0000-00000000d002'
select md5('zapiecek:t-ania')::uuid as ta, md5('zapiecek:t-darek')::uuid as td \gset
select admin_link_therapist_account(:'ta', 'ania@example.com');
select admin_link_therapist_account(:'td', 'darek@example.com');
update locations set settings = jsonb_set(coalesce(settings, '{}'), '{massage}', '{"breakMin": 0}');
select pg_temp.next_dow(3) + 7 as d \gset
delete from availability_rules where provider_id in (:'ta', :'td');
insert into provider_shifts (provider_id, during) select x, tstzrange(pg_temp.at(:'d'::date, '08:00'), pg_temp.at(:'d'::date, '20:00'), '[)') from unnest(array[:'ta', :'td']::uuid[]) x;
select s.id as sv, v.id as v1 from services s join service_variants v on v.service_id = s.id where s.category = 'masaz' and s.active and v.active order by s.sort, v.duration_minutes limit 1 \gset
select (array_agg(id order by name))[1] as room1, (array_agg(id order by name))[2] as room2 from resources where kind = 'massage_room' \gset
update providers set all_services = true where id in (:'ta', :'td');
create function public.t_b(p uuid) returns jsonb language sql security definer as 'select to_jsonb(b) from bookings b where id = p';
-- przesuwa wizytę o tyle dni wstecz
create function public.t_back(p uuid, p_days int) returns void language sql security definer as $f$
  update resource_reservations set active = false, during = tstzrange(now() - make_interval(days => p_days, hours => 1), now() - make_interval(days => p_days), '[)') where booking_id = p $f$;
create function public.t_nightly() returns int language sql security definer as 'select erase_due_inquiries()';
grant execute on function public.t_b(uuid), public.t_back(uuid, int), public.t_nightly() to public;

\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'ALA';
select book_appointment(:'sv', :'room1', :'ta', pg_temp.at(:'d'::date, '09:00'), '{}', null, :'v1') as b1 \gset
select book_appointment(:'sv', :'room1', :'ta', pg_temp.at(:'d'::date, '12:00'), '{}', null, :'v1') as b2 \gset
select book_appointment(:'sv', :'room1', :'ta', pg_temp.at(:'d'::date, '15:00'), '{}', null, :'v1') as b3 \gset

-- ---------- uwagi klienta i notatka obsługi to dwie osobne rzeczy ----------
select set_my_booking_note(:'b1', '  Uraz lewego barku ');
select pg_temp.check(t_b(:'b1')->>'client_note' = 'Uraz lewego barku' and t_b(:'b1')->>'staff_note' is null and t_b(:'b1')->>'notes' = 'Uraz lewego barku', 'uwagi klienta w swojej kolumnie, plan dnia dalej je pokazuje');
select pg_temp.expect_error(format('select set_my_booking_note(%L, %L)', :'b1', 'inne'), 'już zapisane', 'uwagi zapisuje się raz');
select pg_temp.expect_error('select client_note from bookings', 'permission denied', 'uwag nie widać w bezpośrednim odczycie');
select pg_temp.expect_error('select staff_note from bookings', 'permission denied', 'notatek obsługi nie widać w bezpośrednim odczycie');
select pg_temp.expect_error($q$update bookings set client_note = 'x'$q$, 'permission denied', 'klient nie pisze do tabeli');
-- stara aplikacja masażystki: pole ma cały tekst, ona dopisuje na końcu
set test.uid = :'ANIA';
select therapist_edit_visit(:'b1', '{"note": "Uraz lewego barku · Dzwonić po 17"}');
select pg_temp.check(t_b(:'b1')->>'client_note' = 'Uraz lewego barku' and t_b(:'b1')->>'staff_note' = 'Dzwonić po 17' and t_b(:'b1')->>'notes' = 'Uraz lewego barku · Dzwonić po 17', 'dopisek obsługi trafia do notatki obsługi');
-- nowa aplikacja: samo pole notatki obsługi
select therapist_edit_visit(:'b1', '{"note": "Dzwonić po 18"}');
select pg_temp.check(t_b(:'b1')->>'client_note' = 'Uraz lewego barku' and t_b(:'b1')->>'staff_note' = 'Dzwonić po 18', 'zmiana notatki nie rusza uwag klienta');
set test.uid = :'OWNER';
select admin_edit_booking(:'b1', '{"note": ""}');
select pg_temp.check(t_b(:'b1')->>'client_note' = 'Uraz lewego barku' and t_b(:'b1')->>'staff_note' is null, 'wyczyszczenie notatki zostawia uwagi klienta');
-- stara aplikacja: dopisek w nowej linii, przed uwagami albo w środku zdania też nie zostawia kopii uwag klienta w notatce
select admin_edit_booking(:'b1', '{"note": "Uraz lewego barku\nDzwonić po 17"}');
select pg_temp.check(t_b(:'b1')->>'staff_note' = 'Dzwonić po 17' and t_b(:'b1')->>'notes' = 'Uraz lewego barku · Dzwonić po 17', 'dopisek w nowej linii: w notatce nie ma uwag klienta');
select admin_edit_booking(:'b1', '{"note": "Pilne · Uraz lewego barku"}');
select pg_temp.check(t_b(:'b1')->>'staff_note' = 'Pilne', 'dopisek przed uwagami: w notatce nie ma uwag klienta');
select admin_edit_booking(:'b1', '{"note": "Pilne: Uraz lewego barku. Dzwonić po 17"}');
select pg_temp.check(t_b(:'b1')->>'staff_note' not like '%Uraz%' and t_b(:'b1')->>'staff_note' like 'Pilne%Dzwonić po 17', 'uwagi w środku tekstu: w notatce zostaje tylko to, co dopisała obsługa');
select admin_edit_booking(:'b1', '{"note": "Uraz lewego barkuj"}');
select pg_temp.check(t_b(:'b1')->>'staff_note' = 'Uraz lewego barkuj', 'kawałek innego słowa to nie uwagi klienta');
-- nowa aplikacja zapisuje notatkę osobno, więc własnych słów obsługi nikt nie wycina
set test.uid = :'ANIA';
select set_staff_note(:'b1', '  Klientka pisze: Uraz lewego barku ');
select pg_temp.check(t_b(:'b1')->>'staff_note' = 'Klientka pisze: Uraz lewego barku' and t_b(:'b1')->>'client_note' = 'Uraz lewego barku', 'notatka z nowej aplikacji zapisana słowo w słowo');
select pg_temp.expect_error(format('select set_staff_note(%L, %L)', :'b1', repeat('a', 501)), 'najwyżej 500 znaków', 'za długa notatka');
select set_staff_note(:'b1', ' ');
select pg_temp.check(t_b(:'b1')->>'staff_note' is null and t_b(:'b1')->>'notes' = 'Uraz lewego barku', 'pusta notatka znika, uwagi klienta zostają');
set test.uid = :'DAREK';
select pg_temp.expect_error(format('select set_staff_note(%L, %L)', :'b1', 'x'), 'Nie ma takiej rezerwacji', 'inny masażysta nie zmieni notatki');
set test.uid = :'ALA';
select pg_temp.expect_error(format('select set_staff_note(%L, %L)', :'b1', 'x'), 'Nie ma takiej rezerwacji', 'klientka nie zmieni notatki obsługi');
reset role; set role anon;
select pg_temp.expect_error(format('select set_staff_note(%L, %L)', :'b1', 'x'), 'permission denied', 'niezalogowany nie zmieni notatki');
reset role; set role authenticated;
set test.uid = :'OWNER';
select set_staff_note(:'b1', 'Stała klientka');
-- notatka obsługi nie blokuje już uwag klienta
select admin_edit_booking(:'b2', '{"note": "Nowy ręcznik"}');
set test.uid = :'ALA';
select set_my_booking_note(:'b2', 'Alergia na olejki');
select pg_temp.check(t_b(:'b2')->>'client_note' = 'Alergia na olejki' and t_b(:'b2')->>'staff_note' = 'Nowy ręcznik', 'klient zapisuje uwagi, gdy jest już notatka obsługi');

-- ---------- co kto widzi ----------
select pg_temp.check(jsonb_array_length(my_booking_remarks()) = 2 and my_booking_remarks()::text like '%Uraz lewego barku%' and my_booking_remarks()::text not like '%Stała klientka%', 'klientka widzi swoje uwagi, a nie notatki obsługi');
select pg_temp.check(booking_remarks(jsonb_build_array(:'b1', :'b2')) = '[]', 'klientka nie odczyta podziału na notatki');
set test.uid = :'OLA';
select pg_temp.check(my_booking_remarks() = '[]', 'inna klientka nie widzi nic');
select pg_temp.expect_error(format('select delete_booking_remarks(%L)', :'b1'), 'Nie ma takiej rezerwacji', 'inna klientka nie usunie cudzych uwag');
set test.uid = :'DAREK';
select pg_temp.check(booking_remarks(jsonb_build_array(:'b1', :'b2')) = '[]', 'inny masażysta nie widzi uwag');
select pg_temp.expect_error(format('select delete_booking_remarks(%L)', :'b1'), 'Nie ma takiej rezerwacji', 'inny masażysta nie usunie uwag');
set test.uid = :'ANIA';
select pg_temp.check(jsonb_array_length(booking_remarks(jsonb_build_array(:'b1', :'b2'))) = 2 and booking_remarks(jsonb_build_array(:'b1'))->0->>'staffNote' = 'Stała klientka' and booking_remarks(jsonb_build_array(:'b1'))->0->>'clientNote' = 'Uraz lewego barku', 'masażystka widzi osobno uwagi i notatkę');
set test.uid = :'OWNER';
select pg_temp.check(jsonb_array_length(booking_remarks(jsonb_build_array(:'b1', :'b2'))) = 2, 'właściciel widzi oba');

-- ---------- „Usuń uwagi” ----------
set test.uid = :'ALA';
select delete_booking_remarks(:'b1');
select pg_temp.check(t_b(:'b1')->>'client_note' is null and t_b(:'b1')->>'notes' = 'Stała klientka', 'klientka usuwa swoje uwagi, notatka obsługi zostaje');
select delete_booking_remarks(:'b1');
select pg_temp.check(jsonb_array_length(my_booking_remarks()) = 1, 'drugie kliknięcie nic nie psuje');
select set_my_booking_note(:'b1', 'Jednak ważne: ciąża');
set test.uid = :'ANIA';
select delete_booking_remarks(:'b1');
select pg_temp.check(t_b(:'b1')->>'client_note' is null, 'masażystka usuwa uwagi na prośbę klientki');
set test.uid = :'ALA';
select set_my_booking_note(:'b1', 'Uraz lewego barku');
select set_my_booking_note(:'b3', 'Odwołana wizyta');
select cancel_booking(:'b3', true);
select pg_temp.check(my_booking_remarks()::text like '%Odwołana wizyta%', 'uwagi do odwołanej wizyty też widać');
select delete_booking_remarks(:'b3');
select pg_temp.check(t_b(:'b3')->>'client_note' is null, 'i da się je usunąć');

-- ---------- nocne kasowanie ----------
select t_back(:'b1', 31), t_back(:'b2', 29);
select t_nightly();
select pg_temp.check(t_b(:'b1')->>'client_note' is null and t_b(:'b1')->>'staff_note' = 'Stała klientka' and t_b(:'b1')->>'notes' = 'Stała klientka', '31 dni po wizycie: uwagi znikają, notatka obsługi zostaje');
select pg_temp.check(t_b(:'b2')->>'client_note' = 'Alergia na olejki', '29 dni po wizycie: jeszcze są');
select pg_temp.expect_error('select erase_old_remarks()', 'permission denied', 'nocnej funkcji nie woła nikt z aplikacji');

-- ---------- usunięcie konta ----------
select delete_my_account();
select pg_temp.check(t_b(:'b2')->>'client_note' is null and t_b(:'b2')->>'staff_note' is null and t_b(:'b2')->>'notes' is null, 'po usunięciu konta znikają uwagi i notatka');
reset role;
set role anon;
select pg_temp.expect_error(format('select delete_booking_remarks(%L)', :'b2'), 'permission denied', 'niezalogowany nie usuwa');
select pg_temp.expect_error('select my_booking_remarks()', 'permission denied', 'niezalogowany nie czyta');
reset role;

-- ---------- wpisy sprzed migracji ----------
\c - postgres
\ir _helpers.sql
insert into bookings (location_id, notes, source) select id, 'tel. 600100200 · Bon zwrócony', 'admin' from locations limit 1 returning id as b_old \gset
select pg_temp.check(t_b(:'b_old')->>'staff_note' = 'tel. 600100200 · Bon zwrócony' and t_b(:'b_old')->>'notes' = 'tel. 600100200 · Bon zwrócony', 'zapis starej funkcji to notatka obsługi, telefon dalej na początku');
