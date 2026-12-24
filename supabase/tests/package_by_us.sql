-- Testy migracji 0095, część 3: gdy to my odwołujemy jedną część pakietu, druga zostaje, klient wybiera, a obsługa ma zadanie.
\ir _helpers.sql
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now(), '{"full_name": "Paweł Właściciel"}'),
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Ala Nowak"}'),
  ('00000000-0000-0000-0000-00000000c002', 'ola@example.com', now(), '{"full_name": "Ola Kot"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set ALA '00000000-0000-0000-0000-00000000c001'
\set OLA '00000000-0000-0000-0000-00000000c002'
select (now() at time zone 'Europe/Warsaw')::date as today \gset
select (:'today'::date + 11)::text as d11, (:'today'::date + 12)::text as d12, (:'today'::date + 13)::text as d13, (:'today'::date + 14)::text as d14, (:'today'::date + 15)::text as d15, (:'today'::date + 16)::text as d16, (:'today'::date + 17)::text as d17, (:'today'::date + 18)::text as d18 \gset
create function public.t_massage(p_client uuid, p_start timestamptz, p_price numeric default 170) returns uuid language plpgsql security definer set search_path = public as $$
declare b uuid; r uuid; p uuid;
begin
  insert into resources (location_id, kind, name) values (current_location(), 'massage_room', 'Gabinet ' || gen_random_uuid()) returning id into r;
  insert into providers (location_id, display_name) values (current_location(), 'Basia') returning id into p;
  insert into bookings (location_id, client_id, status) values (current_location(), p_client, 'confirmed') returning id into b;
  insert into booking_items (booking_id, service_id, variant_id, unit_price) values (b, md5('zapiecek:s-relaks')::uuid, md5('zapiecek:v-relaks-60')::uuid, p_price);
  insert into resource_reservations (booking_id, resource_id, provider_id, during) values (b, r, p, tstzrange(p_start, p_start + interval '1 hour', '[)'));
  return b;
end $$;
create function public.t_session(p_kind text, p_title text, p_start timestamptz, p_end timestamptz, p_day date default null) returns uuid language sql security definer set search_path = public as $$
  insert into sessions (service_id, resource_id, title, starts_at, ends_at, capacity, price, kind, evening_date)
    select case p_kind when 'event' then md5('zapiecek:e-ceremonia')::uuid else md5('zapiecek:s-sauna-wieczor')::uuid end, c.zone_id, p_title, p_start, p_end, 20, 60, p_kind, p_day
    from sauna_config() c returning id $$;
-- część pakietu bez ceny: cała cena jest przy masażu
create function public.t_ticket(p_client uuid, p_session uuid, p_seats int default 2) returns uuid language plpgsql security definer set search_path = public as $$
declare b uuid;
begin
  insert into bookings (location_id, client_id, status) values (current_location(), p_client, 'confirmed') returning id into b;
  insert into booking_items (booking_id, service_id, session_id, seats, unit_price) select b, s.service_id, s.id, p_seats, 0 from sessions s where s.id = p_session;
  return b;
end $$;
create function public.t_pair(p_main uuid, p_other uuid) returns void language sql security definer set search_path = public as
  $$ update bookings set promotion_group = p_main, promotion_main = (id = p_main) where id in (p_main, p_other) $$;
-- pakiet opłacony bonem na masaż i saunę (0084): cały bon jest przy masażu
create function public.t_paid(p_main uuid, p_evening uuid) returns bigint language plpgsql security definer set search_path = public as $$
declare v vouchers;
begin
  insert into vouchers (code, location_id, kind, title, value, status, paid_at, valid_until, evening, massage_part, sauna_part, evening_booking_id)
    values (gen_random_uuid(), current_location(), 'service', 'Masaż i sauna', 250, 'used', now(), current_date + 90, true, 190, 60, p_evening) returning * into v;
  insert into voucher_redemptions (voucher_id, booking_id) values (v.id, p_main);
  return v.number;
end $$;
create function public.t_voucher(p_number bigint) returns text language sql security definer set search_path = public as 'select status from vouchers where number = p_number';
create function public.t_b(p uuid) returns jsonb language sql security definer set search_path = public as 'select to_jsonb(b) from bookings b where id = p';
create function public.t_active(p uuid) returns int language sql security definer set search_path = public as 'select count(*)::int from resource_reservations where booking_id = p and active';
create function public.t_price(p uuid) returns numeric language sql security definer set search_path = public as 'select sum(unit_price * seats) from booking_items where booking_id = p';
create function public.t_msgs(p_user uuid, p_like text) returns int language sql security definer set search_path = public as $$
  select count(*)::int from push_messages where user_id = p_user and (title || ' ' || body) like p_like $$;
create function public.t_tasks(p_like text) returns int language sql security definer set search_path = public as 'select count(*)::int from tasks where title like p_like and not done';
create function public.t_soon(p uuid) returns void language sql security definer set search_path = public as $$
  update resource_reservations set during = tstzrange(now() + interval '1 hour', now() + interval '2 hours', '[)') where booking_id = p $$;

\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'OWNER';

-- ---------- my odwołujemy masaż, wieczór zostaje ----------
select t_massage(:'ALA', pg_temp.at(:'d11', '14:00'), 250) as m1 \gset
select t_ticket(:'ALA', t_session('sauna_evening', null, pg_temp.at(:'d11', '17:00'), pg_temp.at(:'d11', '23:00'), :'d11')) as w1 \gset
select t_pair(:'m1', :'w1');
select admin_cancel_package_part(:'m1', 'Choroba masażystki');
select pg_temp.check(t_b(:'m1')->>'status' = 'cancelled' and t_active(:'m1') = 0, 'masaż odwołany');
select pg_temp.check(t_b(:'w1')->>'status' = 'confirmed', 'wieczór z pakietu zostaje');
select pg_temp.check(t_msgs(:'ALA', 'Wizyta odwołana%Druga część pakietu zostaje: %' || to_char(:'d11'::date, 'DD.MM') || ', 17:00%bez kosztów%Choroba masażystki%') = 1, 'jedna jasna wiadomość: co zostaje i że wybiera klientka');
select pg_temp.check(t_msgs(:'ALA', '%Odwołana jest też druga część%') = 0, 'nie ma zdania, że odwołane jest wszystko');
select pg_temp.check(t_price(:'w1') = 120, 'wieczór ma teraz swoją zwykłą cenę (2 × 60 zł), a nie zero');
select pg_temp.check(t_tasks('%Ala Nowak%' || to_char(:'d11'::date, 'DD.MM') || ', 17:00%') = 1 and jsonb_array_length(admin_tasks()) = 1, 'obsługa ma zadanie: kogo i o co zapytać');
select pg_temp.check((select x->>'dueDate' = :'today' and (x->>'important')::boolean from jsonb_array_elements(admin_tasks()) x), 'zadanie jest na dziś i ważne');
select pg_temp.check(t_msgs(:'OWNER', '%Druga część została%zadania%') = 1, 'właściciel dostaje przypomnienie');

-- ---------- my odwołujemy wieczór, masaż zostaje; klientka rezygnuje w ostatniej chwili ----------
select t_massage(:'ALA', pg_temp.at(:'d12', '14:00'), 250) as m2 \gset
select t_ticket(:'ALA', t_session('sauna_evening', null, pg_temp.at(:'d12', '17:00'), pg_temp.at(:'d12', '23:00'), :'d12')) as w2 \gset
select t_pair(:'m2', :'w2');
select admin_cancel_package_part(:'w2');
select pg_temp.check(t_b(:'w2')->>'status' = 'cancelled' and t_b(:'m2')->>'status' = 'confirmed' and t_active(:'m2') = 1, 'wieczór odwołany, masaż zostaje w grafiku');
select pg_temp.check(t_msgs(:'ALA', 'Rezerwacja odwołana%Druga część pakietu zostaje: Masaż, ' || to_char(:'d12'::date, 'DD.MM') || ', 14:00%') = 1, 'wiadomość mówi o masażu bez pełnej nazwy zabiegu');
select pg_temp.check(t_tasks('%Masaż, ' || to_char(:'d12'::date, 'DD.MM') || ', 14:00%') = 1, 'zadanie dla obsługi');
select t_soon(:'m2');
select pg_temp.check(visit_cancel_until(:'m2') is null, 'termin 3 godzin tu nie obowiązuje');
set test.uid = :'ALA';
select pg_temp.check((select (x->>'partLeft')::boolean and x->>'cancelUntil' is null from jsonb_array_elements(app_my_bookings()) x where x->>'id' = :'m2'), 'Konto wie, że to pozostała część pakietu, bez terminu odwołania');
select cancel_booking(:'m2', true);
select pg_temp.check(t_b(:'m2')->>'status' = 'cancelled' and not (t_b(:'m2')->>'late_cancel')::boolean, 'godzinę przed masażem klientka rezygnuje, bez śladu „w ostatniej chwili”');
select pg_temp.check(t_tasks('%14:00%') = 0 and t_tasks('%17:00%') = 1, 'zadanie zniknęło, bo nie ma już o co pytać');

-- ---------- zwykłe odwołania pakietu bez zmian ----------
select t_massage(:'ALA', pg_temp.at(:'d13', '14:00'), 250) as m3 \gset
select t_ticket(:'ALA', t_session('sauna_evening', null, pg_temp.at(:'d13', '17:00'), pg_temp.at(:'d13', '23:00'), :'d13')) as w3 \gset
select t_pair(:'m3', :'w3');
select cancel_booking(:'m3', true);
select pg_temp.check(t_b(:'m3')->>'status' = 'cancelled' and t_b(:'w3')->>'status' = 'cancelled', 'klientka odwołuje: znikają obie części');
set test.uid = :'OWNER';
select t_massage(:'ALA', pg_temp.at(:'d14', '14:00'), 250) as m4 \gset
select t_ticket(:'ALA', t_session('sauna_evening', null, pg_temp.at(:'d14', '17:00'), pg_temp.at(:'d14', '23:00'), :'d14')) as w4 \gset
select t_pair(:'m4', :'w4');
select therapist_cancel_visit(:'m4', null, true, true);
select pg_temp.check(t_b(:'w4')->>'status' = 'cancelled' and t_tasks('%' || to_char(:'d14'::date, 'DD.MM') || '%') = 0, 'klientka zrezygnowała przez telefon: obie części, bez zadania');
select pg_temp.check(t_msgs(:'ALA', 'Wizyta odwołana%Odwołana jest też druga część pakietu: %' || to_char(:'d14'::date, 'DD.MM') || ', 17:00%') = 1, 'wiadomość wymienia obie części');

-- ---------- odwołane całe wydarzenie ----------
select t_session('event', 'Noc ognia', pg_temp.at(:'d15', '19:00'), pg_temp.at(:'d15', '23:00')) as ev \gset
select t_massage(:'OLA', pg_temp.at(:'d15', '14:00'), 100) as m5 \gset
select t_ticket(:'OLA', :'ev') as e5 \gset
select t_pair(:'m5', :'e5');
select admin_remove_event(:'ev') is not null as x \gset
select pg_temp.check(t_b(:'e5')->>'status' = 'cancelled' and t_b(:'m5')->>'status' = 'confirmed', 'odwołane wydarzenie: masaż z pakietu zostaje');
select pg_temp.check(t_msgs(:'OLA', 'Wydarzenie odwołane%Masaż z tego pakietu (%) zostaje%bez kosztów%') = 1, 'wiadomość mówi, co z masażem');
select pg_temp.check(t_tasks('%Ola Kot%Masaż%14:00%') = 1, 'zadanie o masażu z pakietu');

-- ---------- cena nie rośnie, bon wraca ----------
select t_massage(:'OLA', pg_temp.at(:'d16', '14:00'), 99) as m6 \gset
select t_ticket(:'OLA', t_session('sauna_evening', null, pg_temp.at(:'d16', '17:00'), pg_temp.at(:'d16', '23:00'), :'d16')) as w6 \gset
select t_pair(:'m6', :'w6');
select admin_cancel_package_part(:'m6', null, false);
select pg_temp.check(t_price(:'w6') between 98 and 99, 'pozostała część nie kosztuje więcej niż cały pakiet');
select pg_temp.check(t_msgs(:'OLA', 'Wizyta odwołana%') = 0 and t_tasks('%' || to_char(:'d16'::date, 'DD.MM') || '%') = 1, '„bez wiadomości”: klientka nic nie dostaje, zadanie zostaje');

-- ---------- pakiet opłacony bonem ----------
select t_massage(:'OLA', pg_temp.at(:'d17', '14:00'), 250) as m7 \gset
select t_ticket(:'OLA', t_session('sauna_evening', null, pg_temp.at(:'d17', '17:00'), pg_temp.at(:'d17', '23:00'), :'d17')) as w7 \gset
select t_paid(:'m7', :'w7') as v7 \gset
select t_pair(:'m7', :'w7');
select admin_cancel_package_part(:'w7');
select pg_temp.check(t_msgs(:'OLA', 'Rezerwacja odwołana%Za odwołaną część nie płacisz, a opłaconą, na przykład bonem, rozliczymy%') = 1, 'bon: klientka wie, że odwołaną część rozliczymy');
select pg_temp.check(t_msgs(:'OLA', '%zapłacić mniej%') = 0, 'nikt nie każe płacić za pakiet z bonu');
select pg_temp.check(t_voucher(:v7) = 'used' and t_tasks('%' || to_char(:'d17'::date, 'DD.MM') || '%Opłacone bonem nr ' || :v7 || ', w nim za saunę 60 zł') = 1, 'odwołany wieczór: masaż dalej na bon, zadanie mówi, ile w bonie było za saunę');
select t_massage(:'OLA', pg_temp.at(:'d18', '14:00'), 250) as m8 \gset
select t_ticket(:'OLA', t_session('sauna_evening', null, pg_temp.at(:'d18', '17:00'), pg_temp.at(:'d18', '23:00'), :'d18')) as w8 \gset
select t_paid(:'m8', :'w8') as v8 \gset
select t_pair(:'m8', :'w8');
select admin_cancel_package_part(:'m8');
select pg_temp.check(t_voucher(:v8) = 'active' and t_tasks('%' || to_char(:'d18'::date, 'DD.MM') || '%Bon nr ' || :v8 || ' wrócił do klienta') = 1, 'odwołany masaż: bon wrócił i zadanie o tym mówi');

-- ---------- granice ----------
select pg_temp.expect_error(format('select admin_cancel_package_part(%L)', :'w6'), 'To nie jest część pakietu', 'sama rezerwacja: zwykłe odwołanie');
set test.uid = :'ALA';
select pg_temp.expect_error(format('select admin_cancel_package_part(%L)', :'w1'), 'Tylko właściciel', 'klientka tego nie wywoła');
select delete_my_account();
select pg_temp.check(t_tasks('%Ala Nowak%') = 0, 'po usunięciu konta nie zostaje zadanie z nazwiskiem');
reset role; set role anon;
select pg_temp.expect_error(format('select admin_cancel_package_part(%L)', :'w1'), 'permission denied', 'niezalogowany nie wywoła');
reset role;
