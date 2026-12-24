-- Testy migracji 0078: klienci właściciela (notatka, etykiety, nieobecności, blokada rezerwacji, eksport) — edycja na maxa, partia 9 (W9).
-- Bez 0078 prawie wszystkie linie dają FAIL albo ERROR.
\ir _helpers.sql
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now(), '{"full_name": "Paweł Właściciel"}'),
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Ala Nowak"}'),
  ('00000000-0000-0000-0000-00000000c002', 'ola@example.com', now(), '{"full_name": "Ola Kot"}'),
  ('00000000-0000-0000-0000-00000000c003', 'ewa@example.com', now(), '{"full_name": "Ewa Lis"}'),
  ('00000000-0000-0000-0000-00000000c004', 'darek.z@example.com', now(), '{"full_name": "Darek Zych"}'),
  ('00000000-0000-0000-0000-00000000c005', 'iza@example.com', now(), '{"full_name": "Iza Bąk"}'),
  ('00000000-0000-0000-0000-00000000d001', 'ania@example.com', now(), '{"full_name": "Ania Masażystka"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set ALA '00000000-0000-0000-0000-00000000c001'
\set OLA '00000000-0000-0000-0000-00000000c002'
\set EWA '00000000-0000-0000-0000-00000000c003'
\set DAREK '00000000-0000-0000-0000-00000000c004'
\set IZA '00000000-0000-0000-0000-00000000c005'
\set ANIA '00000000-0000-0000-0000-00000000d001'
\set NOBODY '00000000-0000-0000-0000-000000000999'
\set MSG 'Nie możemy teraz przyjąć Twojej rezerwacji online. Zadzwoń do nas, chętnie pomożemy.'
select md5('zapiecek:t-ania')::uuid as ta, md5('zapiecek:t-darek')::uuid as td \gset
select admin_link_therapist_account(:'ta', 'ania@example.com') as x \gset
update profiles set phone = '+48 600 100 200' where id = :'ALA';
update profiles set phone = '511222333' where id = :'DAREK';
update profiles set created_at = now() - interval '200 days' where id in (:'OLA', :'EWA', :'IZA');
select (now() at time zone 'Europe/Warsaw')::date as today, (now() at time zone 'Europe/Warsaw')::date + 1 as d1 \gset
select s.id as sv from services s where s.category = 'masaz' and s.active and s.provider_id is null order by s.sort limit 1 \gset
-- od 0090 czasu z oferty bonu albo karnetu nie da się skasować, więc najpierw znikają oferty z danych startowych
delete from voucher_offers where service_id = :'sv';
delete from pass_offers where service_id = :'sv';
delete from service_variants v where v.service_id = :'sv' and not exists (select 1 from booking_items i where i.variant_id = v.id);
insert into service_variants (service_id, duration_minutes, price, sort) values (:'sv', 60, 150, 0) returning id as v60 \gset
select (array_agg(id order by name))[1] as room1, (array_agg(id order by name))[2] as room2 from resources where kind = 'massage_room' \gset
update providers set all_services = true where id in (:'ta', :'td');
delete from availability_rules where provider_id in (:'ta', :'td');
insert into provider_shifts (provider_id, during) select :'td', tstzrange(pg_temp.at(:'d1'::date + n, '10:00'), pg_temp.at(:'d1'::date + n, '22:00'), '[)') from generate_series(0, 9) n;
-- wizyty wpisane wprost jak historia (bez pilnowania grafiku); funkcje w public, bo test kilka razy zmienia połączenie
create function public.t_visit(p_client uuid, p_start timestamptz, p_status text default 'confirmed') returns uuid language plpgsql as $$
declare b uuid;
begin
  insert into bookings (location_id, client_id, status) values (current_location(), p_client, p_status::booking_status) returning id into b;
  insert into booking_items (booking_id, service_id, variant_id, unit_price)
    select b, v.service_id, v.id, v.price from service_variants v where v.duration_minutes = 60 and v.price = 150 order by v.id limit 1;
  insert into resource_reservations (booking_id, resource_id, provider_id, during)
    values (b, (select id from resources where kind = 'massage_room' order by name limit 1), md5('zapiecek:t-ania')::uuid, tstzrange(p_start, p_start + interval '60 minutes', '[)'));
  return b;
end $$;
-- od 0095 automat blokuje dopiero po ostrzeżeniu: tu klient dostał je dawno temu
create function public.t_warned(p_client uuid) returns void language sql security definer set search_path = public as $$
  insert into client_flags (client_id, location_id, warned_at) values (p_client, current_location(), now() - interval '1 year')
    on conflict (client_id) do update set warned_at = excluded.warned_at, no_show_reset_at = case when client_flags.no_show_reset_at is not null then now() - interval '2 years' end $$;
create function public.t_try(p_sql text) returns text language plpgsql as $f$ begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $f$;
grant execute on function public.t_try(text) to public;
select public.t_visit(:'ALA', pg_temp.at(:'today'::date - 3, '12:00')) as a1 \gset
select public.t_visit(:'ALA', pg_temp.at(:'today'::date - 4, '12:00')) as a2 \gset
select public.t_visit(:'ALA', pg_temp.at(:'today'::date - 5, '12:00')) as a3 \gset
select public.t_visit(:'ALA', pg_temp.at(:'today'::date + 3, '12:00')) as afut \gset
select public.t_visit(:'ALA', pg_temp.at(:'today'::date + 4, '12:00'), 'pending') as apend \gset
select public.t_visit(:'ALA', pg_temp.at(:'today'::date - 6, '12:00'), 'cancelled') as acanc \gset
select public.t_visit(:'OLA', pg_temp.at(:'today'::date - 100, '12:00')) as o1 \gset
select public.t_visit(:'DAREK', pg_temp.at(:'today'::date - 10, '12:00')) as da1 \gset
select public.t_visit(:'EWA', pg_temp.at(:'today'::date - 20, '12:00')) as e1 \gset
select public.t_visit(:'EWA', pg_temp.at(:'today'::date - 21, '12:00')) as e2 \gset
select public.t_visit(:'EWA', pg_temp.at(:'today'::date - 22, '12:00'), 'pending') as e3 \gset
select public.t_visit(null, pg_temp.at(:'today'::date - 30, '12:00')) as guest \gset
select public.t_visit(:'OWNER', pg_temp.at(:'today'::date - 31, '12:00')) as own \gset
select public.t_visit(:'ANIA', pg_temp.at(:'today'::date - 32, '12:00')) as staff \gset
-- wydarzenie z miejscami i wydarzenie na 1 miejsce (kupi je Darek → lista oczekujących)
select id as typ from services where category = 'wydarzenie' and location_id = current_location() and archived_at is null order by sort, name limit 1 \gset
insert into sessions (service_id, resource_id, title, starts_at, ends_at, capacity, price, kind, cancelled)
  values (:'typ', (select zone_id from sauna_config()), 'Noc testowa', pg_temp.at(:'d1'::date + 8, '19:00'), pg_temp.at(:'d1'::date + 8, '22:00'), 10, 50, 'event', false) returning id as ev \gset
insert into sessions (service_id, resource_id, title, starts_at, ends_at, capacity, price, kind, cancelled)
  values (:'typ', (select zone_id from sauna_config()), 'Pełna noc', pg_temp.at(:'d1'::date + 9, '19:00'), pg_temp.at(:'d1'::date + 9, '22:00'), 1, 50, 'event', false) returning id as evfull \gset

\c - tester
\ir _helpers.sql
set role authenticated;
create function pg_temp.names(p jsonb) returns text language sql as $$
  select coalesce(string_agg(split_part(c->>'name', ' ', 1), ',' order by n), '') from jsonb_array_elements(admin_clients(p)->'clients') with ordinality x(c, n) $$;
create function pg_temp.cl(p_client uuid) returns jsonb language sql as $$
  select c from jsonb_array_elements(admin_clients()->'clients') c where c->>'id' = p_client::text $$;
create function pg_temp.fl(p_client uuid) returns jsonb language sql as $$ select admin_client_flags(p_client) $$;

-- ===== (1) lista klientów
set test.uid = :'OWNER';
select pg_temp.check(pg_temp.names('{}') = 'Ala,Darek,Ewa,Iza,Ola' and (admin_clients()->>'total')::int = 5, 'lista: 5 klientów po nazwie, bez właściciela i masażystki');
select pg_temp.check(admin_clients(null)->'clients' = admin_clients()->'clients', 'brak parametrów = cała lista');
select pg_temp.check((pg_temp.cl(:'ALA')->>'visits')::int = 3 and pg_temp.cl(:'ALA')->>'email' = 'ala@example.com' and pg_temp.cl(:'ALA')->>'phone' = '+48 600 100 200'
  and pg_temp.cl(:'ALA')->>'createdAt' is not null, 'Ala: 3 wizyty (bez odwołanej i przyszłych), dane kontaktowe');
select pg_temp.check((pg_temp.cl(:'ALA')->>'lastVisit')::timestamptz = pg_temp.at(:'today'::date - 3, '12:00')
  and (pg_temp.cl(:'ALA')->>'nextVisit')::timestamptz = pg_temp.at(:'today'::date + 3, '12:00'), 'Ala: ostatnia i następna wizyta');
select pg_temp.check((pg_temp.cl(:'IZA')->>'visits')::int = 0 and pg_temp.cl(:'IZA')->>'lastVisit' is null and pg_temp.cl(:'IZA')->'labels' = '[]'::jsonb
  and not (pg_temp.cl(:'IZA')->>'blocked')::boolean and pg_temp.cl(:'IZA')->>'notePreview' = '' and (pg_temp.cl(:'IZA')->>'noShows')::int = 0, 'Iza bez wizyt: puste wartości');
select pg_temp.check((pg_temp.cl(:'EWA')->>'visits')::int = 2, 'Ewa: niepotwierdzona miniona rezerwacja nie jest wizytą');
select pg_temp.check(pg_temp.names('{"q": "NOWAK"}') = 'Ala' and (admin_clients('{"q": "NOWAK"}')->>'total')::int = 1, 'szukanie po nazwisku bez względu na wielkość liter');
select pg_temp.check(pg_temp.names('{"q": "600100"}') = 'Ala' and pg_temp.names('{"q": "600 100 200"}') = 'Ala', 'szukanie po cyfrach telefonu');
select pg_temp.check(pg_temp.names('{"q": "+48 511 222 333"}') = 'Darek', 'numer z +48 znajduje telefon zapisany bez kierunkowego');
select pg_temp.check(pg_temp.names('{"q": "darek.z@"}') = 'Darek', 'szukanie po e-mailu');
select pg_temp.check(pg_temp.names('{"q": "%"}') = '' and pg_temp.names('{"q": "_"}') = '' and pg_temp.names('{"q": "\\"}') = '', 'znaki %, _ i \ nie są wieloznacznikami');
select pg_temp.check(pg_temp.names('{"q": "  "}') = 'Ala,Darek,Ewa,Iza,Ola', 'puste szukanie = wszyscy');
select pg_temp.check(admin_clients()->'labels' = '[]'::jsonb and admin_clients()->'settings' = jsonb_build_object('noShowLimit', null, 'blockedMessage', :'MSG'), 'na starcie bez etykiet; ustawienia domyślne');
select pg_temp.expect_error($q$select admin_clients('{"szukaj": "x"}')$q$, 'Nieznane pole: szukaj.', 'nieznane pole listy odrzucone');
select pg_temp.expect_error($q$select admin_clients('{"filter": "xyz"}')$q$, 'Nieznany filtr.', 'nieznany filtr odrzucony');
select pg_temp.expect_error($q$select admin_clients('{"filter": "label: "}')$q$, 'Nieznany filtr.', 'filtr pustej etykiety odrzucony');

-- ===== (2) notatka i etykiety
select admin_save_client_flags(jsonb_build_object('clientId', :'ALA', 'note', '  Lubi ciszę  ')) as r1 \gset
select pg_temp.check(:'r1'::jsonb->>'note' = 'Lubi ciszę' and :'r1'::jsonb->>'clientId' = :'ALA' and :'r1'::jsonb = pg_temp.fl(:'ALA'), 'notatka zapisana, przycięta; zapis oddaje całą kartę');
select pg_temp.check(pg_temp.cl(:'ALA')->>'notePreview' = 'Lubi ciszę', 'początek notatki na liście');
select admin_save_client_flags(jsonb_build_object('clientId', :'ALA', 'labels', '[" Stały ", "vip", "VIP", "stały"]'::jsonb)) as r2 \gset
select pg_temp.check(:'r2'::jsonb->'labels' = '["Stały", "vip"]'::jsonb and :'r2'::jsonb->>'note' = 'Lubi ciszę', 'etykiety: przycięte, duplikaty pominięte, notatka bez zmian');
select admin_save_client_flags(jsonb_build_object('clientId', :'OLA', 'labels', '["VIP"]'::jsonb, 'note', repeat('a', 200))) as x \gset
select pg_temp.check(length(pg_temp.cl(:'OLA')->>'notePreview') = 80, 'na liście najwyżej 80 znaków notatki');
select admin_save_client_flags(jsonb_build_object('clientId', :'OLA', 'note', '   ')) as x \gset
select pg_temp.check(pg_temp.fl(:'OLA')->>'note' = '' and pg_temp.fl(:'OLA')->'labels' = '["VIP"]'::jsonb, 'pusta notatka czyści tekst, etykiety zostają');
select pg_temp.check((select count(*) from jsonb_array_elements(admin_clients()->'labels')) = 2
  and (select (l->>'count')::int from jsonb_array_elements(admin_clients()->'labels') l where lower(l->>'label') = 'vip') = 2, 'lista etykiet w użyciu z liczbą klientów');
select pg_temp.expect_error(format('select admin_save_client_flags(%L)', jsonb_build_object('clientId', :'ALA', 'labels', '["A"]'::jsonb)), 'Etykieta: od 2 do 30 znaków.', 'etykieta 1 znak odrzucona');
select pg_temp.expect_error(format('select admin_save_client_flags(%L)', jsonb_build_object('clientId', :'ALA', 'labels', jsonb_build_array(repeat('a', 31)))), 'Etykieta: od 2 do 30 znaków.', 'etykieta 31 znaków odrzucona');
select pg_temp.expect_error(format('select admin_save_client_flags(%L)', jsonb_build_object('clientId', :'ALA', 'labels', (select jsonb_agg('Etykieta ' || i) from generate_series(1, 16) i))), 'Najwyżej 15 etykiet.', '16 etykiet odrzucone');
select pg_temp.check(jsonb_array_length(admin_save_client_flags(jsonb_build_object('clientId', :'IZA', 'labels', (select jsonb_agg('Etykieta ' || i) from generate_series(1, 15) i)))->'labels') = 15, '15 etykiet przechodzi');
select pg_temp.check(admin_save_client_flags(jsonb_build_object('clientId', :'IZA', 'labels', '[]'::jsonb))->'labels' = '[]'::jsonb, 'pusta lista czyści etykiety');
select pg_temp.expect_error(format('select admin_save_client_flags(%L)', jsonb_build_object('clientId', :'ALA', 'labels', 'VIP')), 'zły format', 'etykiety muszą być listą');
select pg_temp.expect_error(format('select admin_save_client_flags(%L)', jsonb_build_object('clientId', :'ALA', 'labels', jsonb_build_array(E'\t\t\n'))), 'Etykieta: od 2 do 30 znaków.', 'etykieta z samych tabulatorów odrzucona');
select pg_temp.check(admin_save_client_flags(jsonb_build_object('clientId', :'IZA', 'labels', jsonb_build_array(E'\tStały \n klient ', 'Stały klient')))->'labels' = '["Stały klient"]'::jsonb, 'białe znaki w etykiecie = jedna spacja, bez duplikatu');
select admin_save_client_flags(jsonb_build_object('clientId', :'IZA', 'labels', '[]'::jsonb)) as x \gset
select pg_temp.expect_error(format('select admin_save_client_flags(%L)', jsonb_build_object('clientId', :'ALA', 'note', repeat('a', 2001))), 'najwyżej 2000', 'notatka 2001 znaków odrzucona');
select pg_temp.expect_error(format('select admin_save_client_flags(%L)', jsonb_build_object('clientId', :'ALA', 'blockReason', repeat('a', 201))), 'najwyżej 200', 'powód 201 znaków odrzucony');
select pg_temp.expect_error(format('select admin_save_client_flags(%L)', jsonb_build_object('clientId', :'ALA', 'blocked', 'tak')), 'tak albo nie', 'blokada jako tekst odrzucona');
select pg_temp.expect_error(format('select admin_save_client_flags(%L)', '{"clientId": "00000000-0000-0000-0000-00000000c001", "blocked": null}'), 'tak albo nie', 'blokada null odrzucona');
select pg_temp.expect_error(format('select admin_save_client_flags(%L)', jsonb_build_object('clientId', :'ALA', 'kolor', 'x')), 'Nieznane pole: kolor.', 'nieznane pole karty odrzucone');
select pg_temp.expect_error(format('select admin_save_client_flags(%L)', jsonb_build_object('clientId', :'NOBODY', 'note', 'x')), 'Nie ma takiego klienta.', 'nieistniejące konto odrzucone');
select pg_temp.expect_error($q$select admin_save_client_flags('{"note": "x"}')$q$, 'Nie ma takiego klienta.', 'brak klienta odrzucony');
select pg_temp.expect_error(format('select admin_save_client_flags(%L)', jsonb_build_object('clientId', :'OWNER', 'blocked', true)), 'Nie ma takiego klienta.', 'konta właściciela nie da się oznaczyć ani zablokować');
select pg_temp.expect_error(format('select admin_client_flags(%L)', :'NOBODY'), 'Nie ma takiego klienta.', 'karta nieistniejącego konta odrzucona');

-- karta: ostatnie rezerwacje w każdym stanie
select pg_temp.check(jsonb_array_length(pg_temp.fl(:'ALA')->'bookings') = 6 and pg_temp.fl(:'ALA')->'bookings'->0->>'id' = :'apend', 'karta Ali: 6 rezerwacji, najdalsza na górze');
select pg_temp.check((select b->>'status' = 'cancelled' and b->>'kind' = 'masaz' and b->>'title' is not null and (b->>'price')::numeric = 150 and not (b->>'settled')::boolean
  from jsonb_array_elements(pg_temp.fl(:'ALA')->'bookings') b where b->>'id' = :'acanc'), 'odwołana też jest na karcie: rodzaj, nazwa, cena');

-- ===== (3) filtry
select pg_temp.check(pg_temp.names('{"filter": "vip"}') = 'Ala,Ola', 'filtr VIP bez względu na wielkość liter');
-- wielkość liter tylko na literach bez ogonków: lokalna baza testowa (locale C) nie zamienia Ł na ł, żywa (UTF-8) tak
select pg_temp.check(pg_temp.names('{"filter": "label:Stały"}') = 'Ala' and pg_temp.names('{"filter": "label:STAły"}') = 'Ala' and pg_temp.names('{"filter": "label:Nikt"}') = '', 'filtr etykiety');
select pg_temp.check(pg_temp.names('{"filter": "new"}') = 'Ala,Darek', 'filtr nowych kont (30 dni)');
select pg_temp.check(pg_temp.names('{"filter": "inactive"}') = 'Iza,Ola', 'filtr nieaktywnych: bez wizyty od 90 dni albo wcale');
select pg_temp.check(pg_temp.names('{"filter": "blocked"}') = '' and pg_temp.names('{"filter": "noshow"}') = '', 'na razie bez blokad i nieobecności');
select pg_temp.check(pg_temp.names('{"filter": "vip", "q": "kot"}') = 'Ola' and pg_temp.names('{"filter": "all"}') = 'Ala,Darek,Ewa,Iza,Ola', 'filtr razem z szukaniem; „all” = wszyscy');

-- ===== (4) nieobecności
select pg_temp.expect_error(format('select admin_mark_no_show(%L)', :'afut'), 'dopiero po godzinie wizyty', 'przyszłej wizyty nie da się oznaczyć');
select pg_temp.expect_error(format('select admin_mark_no_show(%L)', :'apend'), 'dopiero po godzinie wizyty', 'przyszłej oczekującej też nie');
select pg_temp.expect_error(format('select admin_mark_no_show(%L)', :'acanc'), 'tylko, gdy jest aktywna', 'odwołanej nie da się oznaczyć');
select pg_temp.expect_error(format('select admin_mark_no_show(%L)', :'NOBODY'), 'Nie ma takiej rezerwacji.', 'nieistniejąca rezerwacja odrzucona');
select admin_settle_booking(:'a3', 150, 'cash') as x \gset
select pg_temp.expect_error(format('select admin_mark_no_show(%L)', :'a3'), 'już rozliczona', 'rozliczonej nie da się oznaczyć');
select pg_temp.check((select (b->>'settled')::boolean from jsonb_array_elements(pg_temp.fl(:'ALA')->'bookings') b where b->>'id' = :'a3'), 'karta pokazuje rozliczenie');
select admin_mark_no_show(:'a1') as m1 \gset
select pg_temp.check(:'m1'::jsonb = '{"status": "no_show", "blocked": false, "noShows": 1}'::jsonb, 'pierwsza nieobecność: policzona, bez blokady');
select pg_temp.check((pg_temp.cl(:'ALA')->>'noShows')::int = 1 and (pg_temp.cl(:'ALA')->>'visits')::int = 2 and (pg_temp.fl(:'ALA')->>'noShows')::int = 1, 'nieobecność na liście i karcie; nie liczy się jako wizyta');
select pg_temp.check((pg_temp.cl(:'ALA')->>'lastVisit')::timestamptz = pg_temp.at(:'today'::date - 4, '12:00'), 'ostatnia wizyta to ta, na której Ala była');
select pg_temp.check(pg_temp.names('{"filter": "noshow"}') = 'Ala', 'filtr nieobecności');
select pg_temp.expect_error(format('select admin_mark_no_show(%L)', :'a1'), 'tylko, gdy jest aktywna', 'drugi raz tej samej nie da się oznaczyć');
select pg_temp.check(admin_save_client_settings('{"noShowLimit": 2}') = jsonb_build_object('noShowLimit', 2, 'blockedMessage', :'MSG'), 'właściciel: blokada po 2 nieobecnościach');
select t_warned(:'ALA');
select admin_mark_no_show(:'a2') as m2 \gset
select pg_temp.check(:'m2'::jsonb = '{"status": "no_show", "blocked": true, "noShows": 2}'::jsonb, 'druga nieobecność blokuje');
select pg_temp.check((pg_temp.fl(:'ALA')->>'blocked')::boolean and (pg_temp.fl(:'ALA')->>'blockedAuto')::boolean and pg_temp.fl(:'ALA')->>'blockedAt' is not null
  and pg_temp.fl(:'ALA')->>'note' = 'Lubi ciszę', 'karta: blokada automatyczna z datą, notatka zostaje');
select pg_temp.check(pg_temp.names('{"filter": "blocked"}') = 'Ala', 'filtr zablokowanych');
select admin_save_promotion(jsonb_build_object('title', 'Wieczór we dwoje', 'eveningMode', 'any', 'eveningSeats', 2, 'price', 100)) as promo \gset

-- zablokowana klientka: ten sam komunikat w każdej drodze rezerwacji
select format('select book_appointment(%L, %L, %L, %L, %L, null, %L)', :'sv', :'room2', :'td', pg_temp.at(:'d1'::date + 1, '12:00'), '{}', :'v60') as q_mass,
       format('select book_sauna_evening(%L, 1)', :'d1'::date + 2) as q_eve, format('select book_session(%L, 1)', :'ev') as q_ev,
       format('select join_waitlist(%L, 1)', :'evfull') as q_wait, format('select book_promotion(%L, null, null, null, %L)', :'promo', :'d1'::date + 3) as q_promo \gset
set test.uid = :'DAREK';
select pg_temp.check(t_try(format('select book_session(%L, 1)', :'evfull')) = 'ok', 'Darek kupuje ostatnie miejsce na pełną noc');
set test.uid = :'ALA';
select pg_temp.check(t_try(:'q_mass') = :'MSG', 'zablokowana Ala: masaż odrzucony z komunikatem właściciela');
select pg_temp.check(t_try(:'q_eve') = :'MSG', 'zablokowana Ala: wieczór w saunie');
select pg_temp.check(t_try(:'q_ev') = :'MSG', 'zablokowana Ala: wydarzenie');
select pg_temp.check(t_try(:'q_wait') = :'MSG', 'zablokowana Ala: lista oczekujących');
select pg_temp.check(t_try(:'q_promo') = :'MSG', 'zablokowana Ala: promocja');
select pg_temp.check((app_me()->>'blocked')::boolean and app_me()->>'blockedMessage' = :'MSG' and app_me()->>'fullName' = 'Ala Nowak' and app_me() ? 'methods', 'app_me Ali: blokada z komunikatem, reszta danych bez zmian');
select pg_temp.check(position('Lubi' in app_me()::text) = 0, 'app_me nie zdradza notatki');
select cancel_booking(:'apend');
select pg_temp.check((select status from bookings where id = :'apend') = 'cancelled', 'zablokowana Ala nadal może odwołać swoją wizytę');
set test.uid = :'DAREK';
select pg_temp.check(not (app_me()->>'blocked')::boolean and app_me() ? 'blockedMessage' and app_me()->>'blockedMessage' is null, 'app_me Darka: bez blokady');
select pg_temp.check(t_try(:'q_mass') = 'ok' and t_try(:'q_eve') = 'ok' and t_try(:'q_ev') = 'ok' and t_try(:'q_promo') = 'ok', 'Darek rezerwuje wszystko jak dotąd');
select cancel_booking(id) from bookings where client_id = :'DAREK' and status = 'confirmed' and id <> :'da1'
  and exists (select 1 from booking_items i where i.booking_id = bookings.id and i.service_id = :'sv');
set test.uid = :'IZA';
select pg_temp.check(t_try(:'q_wait') = 'ok', 'Iza zapisuje się na listę oczekujących');
set test.uid = :'OWNER';
select pg_temp.check(t_try(format('select admin_add_guest(null, %L, 1, %L, %L)', :'d1'::date + 2, 'Ala Nowak', '600 100 200')) = 'ok', 'właściciel wpisuje zablokowaną Alę ręcznie');

-- ===== (5) odblokowanie: licznik od nowa
select admin_save_client_flags(jsonb_build_object('clientId', :'ALA', 'blocked', false)) as u1 \gset
select pg_temp.check(not (:'u1'::jsonb->>'blocked')::boolean and not (:'u1'::jsonb->>'blockedAuto')::boolean and :'u1'::jsonb->>'blockedAt' is null
  and :'u1'::jsonb->>'noShowResetAt' is not null and (:'u1'::jsonb->>'noShows')::int = 0, 'odblokowana Ala: bez blokady, licznik 0');
select pg_temp.check((pg_temp.cl(:'ALA')->>'noShows')::int = 0 and pg_temp.names('{"filter": "noshow"}') = '', 'lista też liczy od nowa');
set test.uid = :'ALA';
select pg_temp.check(t_try(:'q_mass') = 'ok', 'odblokowana Ala znów rezerwuje');
reset role; reset test.uid;
\c - postgres
select public.t_visit(:'ALA', now()) as anow \gset
\c - tester
\ir _helpers.sql
set role authenticated;
create function pg_temp.names(p jsonb) returns text language sql as $$
  select coalesce(string_agg(split_part(c->>'name', ' ', 1), ',' order by n), '') from jsonb_array_elements(admin_clients(p)->'clients') with ordinality x(c, n) $$;
create function pg_temp.fl(p_client uuid) returns jsonb language sql as $$ select admin_client_flags(p_client) $$;
create function pg_temp.exp(p_client text) returns jsonb language sql as $$
  select r from jsonb_array_elements(admin_export_clients()->'rows') r where r->>'email' = p_client $$;
set test.uid = :'OWNER';
select admin_mark_no_show(:'anow') as m3 \gset
select pg_temp.check(:'m3'::jsonb = '{"status": "no_show", "blocked": false, "noShows": 1}'::jsonb, 'jedna nowa nieobecność po odblokowaniu nie blokuje (limit 2); trwającą wizytę można oznaczyć');

-- ===== (6) cofnięcie pomyłki
select admin_mark_no_show(:'anow', false) as m4 \gset
select pg_temp.check(:'m4'::jsonb = '{"status": "confirmed", "blocked": false, "noShows": 0}'::jsonb, 'cofnięcie: znów potwierdzona, licznik w dół');
select pg_temp.expect_error(format('select admin_mark_no_show(%L, false)', :'anow'), 'nie jest oznaczona', 'cofnąć można tylko oznaczoną');
select admin_save_client_settings('{"noShowLimit": 1}') as x \gset
select t_warned(:'ALA');
select admin_mark_no_show(:'anow') as x \gset
select admin_mark_no_show(:'anow', false) as m5 \gset
select pg_temp.check((:'m5'::jsonb->>'blocked')::boolean and (:'m5'::jsonb->>'noShows')::int = 2, 'cofnięcie nie zdejmuje blokady, o tym decyduje właściciel');
select admin_save_client_flags(jsonb_build_object('clientId', :'ALA', 'blocked', false)) as x \gset

-- blokada właściciela zostaje jego; konta obsługi i goście bez konta
select admin_save_client_flags(jsonb_build_object('clientId', :'DAREK', 'blocked', true, 'blockReason', ' Awantura ')) as b1 \gset
select pg_temp.check((:'b1'::jsonb->>'blocked')::boolean and not (:'b1'::jsonb->>'blockedAuto')::boolean and :'b1'::jsonb->>'blockReason' = 'Awantura' and :'b1'::jsonb->>'blockedAt' is not null, 'ręczna blokada z powodem');
select admin_mark_no_show(:'da1') as x \gset
select pg_temp.check(not (pg_temp.fl(:'DAREK')->>'blockedAuto')::boolean and (pg_temp.fl(:'DAREK')->>'blocked')::boolean and pg_temp.fl(:'DAREK')->>'blockedAt' = :'b1'::jsonb->>'blockedAt', 'nieobecność nie nadpisuje ręcznej blokady');
select admin_mark_no_show(:'guest') as m6 \gset
select pg_temp.check(:'m6'::jsonb = '{"status": "no_show", "blocked": false, "noShows": 0}'::jsonb, 'gość bez konta: oznaczony, nie ma kogo liczyć');
select admin_mark_no_show(:'own') as m7 \gset
select admin_mark_no_show(:'staff') as m8 \gset
select pg_temp.check(not (:'m7'::jsonb->>'blocked')::boolean and not (:'m8'::jsonb->>'blocked')::boolean, 'limit nie blokuje właściciela ani masażystki');
set test.uid = :'DAREK';
select pg_temp.check(position('Awantura' in app_me()::text) = 0 and t_try(:'q_ev') = :'MSG', 'klient nie widzi powodu, tylko komunikat');

-- ===== (7) ustawienia
set test.uid = :'OWNER';
select admin_save_client_settings('{"blockedMessage": "  Zadzwoń: 500 000 000 (100% pomocy)  "}') as s1 \gset
select pg_temp.check(:'s1'::jsonb = '{"noShowLimit": 1, "blockedMessage": "Zadzwoń: 500 000 000 (100% pomocy)"}'::jsonb and admin_clients()->'settings' = :'s1'::jsonb and pg_temp.fl(:'ALA')->'settings' = :'s1'::jsonb, 'własny komunikat przycięty, limit bez zmian');
set test.uid = :'DAREK';
select pg_temp.check(t_try(:'q_ev') = 'Zadzwoń: 500 000 000 (100% pomocy)' and app_me()->>'blockedMessage' = 'Zadzwoń: 500 000 000 (100% pomocy)', 'klient widzi komunikat właściciela słowo w słowo');
set test.uid = :'OWNER';
select pg_temp.expect_error($q$select admin_save_client_settings('{"noShowLimit": 0}')$q$, 'Liczba nieobecności: wpisz liczbę od 1 do 20.', 'limit 0 odrzucony');
select pg_temp.expect_error($q$select admin_save_client_settings('{"noShowLimit": 21}')$q$, 'od 1 do 20', 'limit 21 odrzucony');
select pg_temp.expect_error($q$select admin_save_client_settings('{"noShowLimit": "abc"}')$q$, 'od 1 do 20', 'limit „abc” odrzucony');
select pg_temp.expect_error(format('select admin_save_client_settings(%L)', jsonb_build_object('blockedMessage', repeat('a', 301))), 'najwyżej 300', 'komunikat 301 znaków odrzucony');
select pg_temp.expect_error($q$select admin_save_client_settings('{"inne": 1}')$q$, 'Nieznane pole: inne.', 'nieznane ustawienie odrzucone');
select pg_temp.check(admin_save_client_settings('{"noShowLimit": null, "blockedMessage": " "}') = jsonb_build_object('noShowLimit', null, 'blockedMessage', :'MSG'), 'pusty limit = bez automatu, pusty komunikat = domyślny');
select admin_mark_no_show(:'e1') as x \gset
select admin_mark_no_show(:'e2') as x \gset
select admin_mark_no_show(:'e3') as m9 \gset
select pg_temp.check(:'m9'::jsonb = '{"status": "no_show", "blocked": false, "noShows": 3}'::jsonb, 'bez limitu 3 nieobecności nie blokują');

-- ===== (9) eksport
set test.uid = :'ALA';
select set_my_consent('marketing_push', false);
set test.uid = :'OWNER';
select pg_temp.check(jsonb_array_length(admin_export_clients()->'rows') = 5, 'eksport: 5 klientów');
select pg_temp.check(not (pg_temp.exp('ala@example.com')->>'marketing')::boolean and (pg_temp.exp('ola@example.com')->>'marketing')::boolean, 'zgoda marketingowa: Ala wyłączyła, Ola domyślnie tak');
select pg_temp.check(pg_temp.exp('ala@example.com')->'labels' = '["Stały", "vip"]'::jsonb and pg_temp.exp('ala@example.com')->>'note' = 'Lubi ciszę'
  and pg_temp.exp('ala@example.com')->>'name' = 'Ala Nowak' and pg_temp.exp('ala@example.com')->>'phone' = '+48 600 100 200' and (pg_temp.exp('ewa@example.com')->>'noShows')::int = 3
  and (pg_temp.exp('darek.z@example.com')->>'blocked')::boolean and pg_temp.exp('ala@example.com') ? 'createdAt' and pg_temp.exp('ala@example.com') ? 'lastVisit' and pg_temp.exp('ala@example.com') ? 'visits', 'eksport: komplet pól');
select pg_temp.check(jsonb_array_length(admin_export_clients('{"filter": "vip", "q": "ala"}')->'rows') = 1 and admin_export_clients('{"filter": "label:brak"}') = '{"rows": []}'::jsonb, 'eksport z filtrem i szukaniem');
select pg_temp.expect_error($q$select admin_export_clients('{"filter": "xyz"}')$q$, 'Nieznany filtr.', 'eksport: nieznany filtr odrzucony');

-- ===== (12) dotychczasowe działanie
set test.uid = :'ALA';
select cancel_booking(:'afut');
select pg_temp.check((select status from bookings where id = :'afut') = 'cancelled', 'odwołanie potwierdzonej działa jak dotąd');
select pg_temp.expect_error(format('select cancel_booking(%L)', :'a1'), 'Nie ma takiej rezerwacji', 'nieobecności nie da się odwołać');

-- ===== (11) uprawnienia
select pg_temp.expect_error('select admin_clients()', 'Tylko właściciel', 'klientka: brak listy klientów');
select pg_temp.expect_error('select admin_export_clients()', 'Tylko właściciel', 'klientka: brak eksportu');
select pg_temp.expect_error(format('select admin_client_flags(%L)', :'ALA'), 'Tylko właściciel', 'klientka nie widzi swojej karty u właściciela');
select pg_temp.expect_error(format('select admin_save_client_flags(%L)', jsonb_build_object('clientId', :'ALA', 'blocked', false)), 'Tylko właściciel', 'klientka się nie odblokuje');
select pg_temp.expect_error($q$select admin_save_client_settings('{"noShowLimit": null}')$q$, 'Tylko właściciel', 'klientka nie zmieni ustawień');
select pg_temp.expect_error(format('select admin_mark_no_show(%L, false)', :'a1'), 'Tylko właściciel', 'klientka nie cofnie nieobecności');
select pg_temp.expect_error('select * from client_flags', 'permission denied', 'klientka nie czyta tabeli wprost');
select pg_temp.expect_error('update client_flags set blocked = false', 'permission denied', 'klientka nie zmienia tabeli wprost');
select pg_temp.expect_error('select * from client_rows(null)', 'permission denied', 'funkcja pomocnicza niedostępna z aplikacji');
set test.uid = :'ANIA';
select pg_temp.expect_error('select admin_clients()', 'Tylko właściciel', 'masażystka: brak listy klientów właściciela');
select pg_temp.expect_error(format('select admin_mark_no_show(%L)', :'o1'), 'Tylko właściciel', 'masażystka nie oznacza nieobecności');
reset role; reset test.uid; set role anon;
select pg_temp.expect_error('select admin_clients()', 'permission denied', 'niezalogowany: brak listy');
select pg_temp.expect_error('select admin_export_clients()', 'permission denied', 'niezalogowany: brak eksportu');
select pg_temp.expect_error('select * from client_flags', 'permission denied', 'niezalogowany: brak tabeli');
select pg_temp.check(position('Awantura' in (select string_agg(settings::text, '') from locations)) = 0, 'publiczne ustawienia nie zawierają prywatnych danych');
reset role; set role authenticated;

-- ===== (10) usunięcie konta oznaczonej klientki
set test.uid = :'ALA';
select delete_my_account();
set test.uid = :'OWNER';
select pg_temp.check(pg_temp.names('{}') = 'Darek,Ewa,Iza,Ola' and (admin_clients()->>'total')::int = 4, 'po usunięciu konta Ali nie ma na liście');
select pg_temp.check((select count(*) from jsonb_array_elements(admin_clients()->'labels')) = 1, 'jej etykiety znikają z podpowiedzi');
reset role; reset test.uid;

\c - postgres
\ir _helpers.sql
select pg_temp.check(not exists (select 1 from client_flags where client_id = :'ALA') and exists (select 1 from client_flags where client_id = :'DAREK'), 'wiersz usuniętego konta znika, reszta zostaje');
select pg_temp.check((select status from bookings where id = :'a1') = 'no_show' and (select client_id from bookings where id = :'a1') is null, 'historia nieobecności zostaje bez osoby');
select pg_temp.check((select bool_and(has_function_privilege('authenticated', f, 'execute') and not has_function_privilege('anon', f, 'execute'))
  from unnest(array['admin_clients(jsonb)', 'admin_export_clients(jsonb)', 'admin_client_flags(uuid)', 'admin_save_client_flags(jsonb)', 'admin_save_client_settings(jsonb)', 'admin_mark_no_show(uuid, boolean)', 'app_me()',
    'book_appointment(uuid, uuid, uuid, timestamptz, uuid[], text, uuid, uuid)', 'book_sauna_evening(date, int, text, uuid)', 'book_session(uuid, int, text, uuid)',
    'book_promotion(uuid, uuid, uuid, timestamptz, date, text, uuid, int, numeric)', 'join_waitlist(uuid, int)']) f), 'uprawnienia: funkcje tylko dla zalogowanych, także po zmianie rezerwacji');
select pg_temp.check((select bool_and(not has_function_privilege('authenticated', f, 'execute') and not has_function_privilege('anon', f, 'execute'))
  from unnest(array['client_settings()', 'client_is_blocked(uuid)', 'client_blocked_check()', 'client_no_show_count(uuid)', 'client_labels(jsonb)', 'client_rows(jsonb)']) f)
  and not has_table_privilege('authenticated', 'client_flags', 'select') and not has_table_privilege('anon', 'client_flags', 'insert')
  and (select relrowsecurity from pg_class where oid = 'client_flags'::regclass), 'uprawnienia: pomocnicze i tabela niedostępne z aplikacji, RLS włączony');

-- ===== (13) nieobecność nie oddaje karnetu, bonu ani dukatów; cofnięcie + odwołanie oddaje wszystko
set test.uid = :'OWNER';
select admin_save_pass_offer(jsonb_build_object('title', 'Karnet testowy', 'serviceId', :'sv', 'entries', 5, 'price', 500)) as po \gset
select admin_sell_pass(jsonb_build_object('offerId', :'po', 'clientId', :'IZA', 'paidWith', 'cash'))->>'id' as pass \gset
select admin_sell_voucher('{"value": 200, "paidWith": "cash"}')->>'id' as vou \gset
update vouchers set holder_id = :'IZA' where id = :'vou';
select admin_adjust_dukaty(:'IZA', 500, 'Próba testowa', :'ta') is not null as x \gset
select dukat_balance(:'IZA', :'ta') as duk0 \gset
select public.t_visit(:'IZA', pg_temp.at(:'today'::date + 20, '12:00')) as p1 \gset
select public.t_visit(:'IZA', pg_temp.at(:'today'::date + 21, '12:00')) as p2 \gset
select public.t_visit(:'IZA', pg_temp.at(:'today'::date + 22, '12:00')) as p3 \gset
select pass_consume(:'pass', b, :'IZA', :'sv', :'v60', 1, :'today'::date) from unnest(array[:'p1', :'p2']::uuid[]) b;
set test.uid = :'IZA';
select pay_booking_with_dukaty(:'p3', 200) as x \gset
select pay_booking_with_voucher(:'p3', :'vou') as x \gset
-- opłacone wcześniej wizyty „mijają”
update resource_reservations set during = tstzrange(lower(during) - interval '60 days', upper(during) - interval '60 days', '[)') where booking_id in (:'p1', :'p2', :'p3');
set test.uid = :'OWNER';
select pg_temp.check(pass_left(:'pass') = 3 and (select balance from vouchers where id = :'vou') = 70 and dukat_balance(:'IZA', :'ta') = :duk0 - 200, 'przed: 2 wejścia, 130 zł z bonu i 200 dukatów wykorzystane');
select admin_mark_no_show(b) from unnest(array[:'p1', :'p2', :'p3']::uuid[]) b;
select pg_temp.check((select count(*) from bookings where id in (:'p1', :'p2', :'p3') and status = 'no_show') = 3
  and pass_left(:'pass') = 3 and (select balance from vouchers where id = :'vou') = 70 and dukat_balance(:'IZA', :'ta') = :duk0 - 200, 'nieobecność: karnet, bon i dukaty bez zmian');
select admin_undo_pass_use((select id from pass_uses where booking_id = :'p1')) is not null as x \gset
select pg_temp.check(pass_left(:'pass') = 4 and (select status from bookings where id = :'p1') = 'no_show', 'baza pozwala oddać wejście z karnetu za nieobecność');
select admin_mark_no_show(b, false) from unnest(array[:'p2', :'p3']::uuid[]) b;
select cancel_booking(b) from unnest(array[:'p2', :'p3']::uuid[]) b;
select pg_temp.check(pass_left(:'pass') = 5 and (select balance from vouchers where id = :'vou') = 200 and dukat_balance(:'IZA', :'ta') = :duk0, 'cofnięcie nieobecności i odwołanie oddaje wejście, bon i dukaty');

-- ===== (14) trwające wydarzenie: miejsca zwolnione, cofnięcie bez pilnowania limitu
insert into sessions (service_id, resource_id, title, starts_at, ends_at, capacity, price, kind, cancelled)
  values (:'typ', (select zone_id from sauna_config()), 'Trwa teraz', now() - interval '1 hour', now() + interval '1 hour', 2, 50, 'event', false) returning id as evnow \gset
select admin_add_guest(:'evnow', null, 2, 'Pan Jan', '601 111 222') as x \gset
select booking_id as g1 from booking_items where session_id = :'evnow' \gset
select admin_mark_no_show(:'g1') as x \gset
select pg_temp.check(session_taken(:'evnow') = 0, 'nieobecność na trwającym wydarzeniu zwalnia miejsca');
select admin_add_guest(:'evnow', null, 2, 'Pani Zofia', '602 111 222') as x \gset
select admin_mark_no_show(:'g1', false) as x \gset
select pg_temp.check(session_taken(:'evnow') = 4 and (select status from bookings where id = :'g1') = 'confirmed', 'cofnięcie działa także, gdy miejsca zajął ktoś inny: gość jednak przyszedł');

-- ===== (15) automatyczna blokada nie pokazuje powodu starej ręcznej
select admin_save_client_flags(jsonb_build_object('clientId', :'IZA', 'blocked', true, 'blockReason', 'Stary powód')) as x \gset
select admin_save_client_flags(jsonb_build_object('clientId', :'IZA', 'blocked', false)) as x \gset
update client_flags set no_show_reset_at = null, warned_at = now() - interval '1 year' where client_id = :'IZA';
select admin_save_client_settings('{"noShowLimit": 1}') as x \gset
select public.t_visit(:'IZA', pg_temp.at(:'today'::date - 45, '12:00')) as i1 \gset
select admin_mark_no_show(:'i1') as x \gset
select pg_temp.check((admin_client_flags(:'IZA')->>'blockedAuto')::boolean and admin_client_flags(:'IZA')->>'blockReason' = '', 'blokada z nieobecności: bez powodu z poprzedniej blokady');

-- ===== (16) limity: 30 rezerwacji na karcie, 500 klientów na liście
select count(public.t_visit(:'IZA', pg_temp.at(:'today'::date - 100 - n, '12:00'))) as x from generate_series(1, 31) n \gset
select pg_temp.check(jsonb_array_length(admin_client_flags(:'IZA')->'bookings') = 30
  and (admin_client_flags(:'IZA')->'bookings'->0->>'start')::timestamptz = (select max(booking_start(id)) from bookings where client_id = :'IZA'), 'karta: 30 najnowszych rezerwacji');
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
  select gen_random_uuid(), 'tlum' || n || '@example.com', now(), jsonb_build_object('full_name', 'Tłum ' || lpad(n::text, 3, '0')) from generate_series(1, 501) n;
select pg_temp.check(jsonb_array_length(admin_clients()->'clients') = 500 and (admin_clients()->>'total')::int = 505 and jsonb_array_length(admin_export_clients()->'rows') = 505, 'lista: 500 wierszy i pełna liczba, eksport bez limitu');
