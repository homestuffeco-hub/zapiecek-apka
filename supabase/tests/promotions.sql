-- Testy migracji 0044: promocje budowane przez właściciela (masaż + wieczór w jednej cenie, daty, limit, dukaty, widoczność),
-- rezerwacja pakietu przez klienta, uprawnienia.
\ir _helpers.sql
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now(), '{}'),
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Alicja Nowak"}'),
  ('00000000-0000-0000-0000-00000000c002', 'ola@example.com', now(), '{"full_name": "Ola Zielińska"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set A '00000000-0000-0000-0000-00000000c001'
\set B '00000000-0000-0000-0000-00000000c002'
\set NOBODY '00000000-0000-0000-0000-000000000999'
select ((now() at time zone 'Europe/Warsaw')::date + 3)::text as d \gset
select ((now() at time zone 'Europe/Warsaw')::date + 5)::text as e1 \gset
select ((now() at time zone 'Europe/Warsaw')::date + 6)::text as e2 \gset
select ((now() at time zone 'Europe/Warsaw')::date + 7)::text as e3 \gset
select ((now() at time zone 'Europe/Warsaw')::date)::text as today \gset
select ((now() at time zone 'Europe/Warsaw')::date + 30)::text as plus30 \gset
select ((now() at time zone 'Europe/Warsaw')::date + 2)::text as plus2 \gset
select ((now() at time zone 'Europe/Warsaw')::date - 3)::text as minus3 \gset
select ((now() at time zone 'Europe/Warsaw')::date - 1)::text as minus1 \gset
select id as p1 from providers where active order by sort, display_name limit 1 \gset
select id as room1 from resources where kind = 'massage_room' and active order by name limit 1 \gset
select s.id as svc from services s
  where s.category = 'masaz' and s.active and s.archived_at is null and provider_does_service(:'p1', s.id)
    and (select count(*) from service_variants v where v.service_id = s.id and v.active) >= 2
  order by s.sort limit 1 \gset
select id as v1 from service_variants where service_id = :'svc' and active order by duration_minutes limit 1 \gset
insert into provider_shifts (provider_id, during) values (:'p1', tstzrange(pg_temp.at(:'d'::date, '10:00'), pg_temp.at(:'d'::date, '20:00'), '[)'));

\c - tester
\ir _helpers.sql
-- ---------- bez logowania i zwykły klient ----------
set role anon;
select pg_temp.check(app_promotions() = '[]'::jsonb, 'promocje: na starcie pusto, lista czytelna bez logowania');
select pg_temp.expect_error($q$select admin_save_promotion('{}')$q$, 'permission denied', 'niezalogowany nie tworzy promocji');
select pg_temp.expect_error(format('select book_promotion(%L)', :'NOBODY'), 'permission denied', 'niezalogowany nie rezerwuje promocji');
reset role;
set role authenticated;
set test.uid = :'A';
select pg_temp.expect_error($q$select admin_save_promotion('{}')$q$, 'Tylko właściciel', 'klient nie tworzy promocji');
select pg_temp.expect_error($q$select admin_promotions()$q$, 'Tylko właściciel', 'klient nie widzi panelu promocji');
select pg_temp.expect_error(format('select admin_delete_promotion(%L)', :'NOBODY'), 'Tylko właściciel', 'klient nie usuwa promocji');
reset role; reset test.uid;

-- ---------- właściciel buduje promocje ----------
set role authenticated;
set test.uid = :'OWNER';
select pg_temp.expect_error($q$select admin_save_promotion('{"title": "", "serviceId": null, "eveningMode": "any", "price": 100}')$q$, 'Wpisz tytuł', 'bez tytułu');
select pg_temp.expect_error($q$select admin_save_promotion('{"title": "X", "price": 100}')$q$, 'masaż albo wieczór', 'promocja bez masażu i bez wieczoru');
select pg_temp.expect_error($q$select admin_save_promotion('{"title": "X", "eveningMode": "any", "price": -1}')$q$, 'Cena: od 0', 'ujemna cena');
select pg_temp.expect_error($q$select admin_save_promotion('{"title": "X", "eveningMode": "dates", "eveningDates": [], "price": 10}')$q$, 'co najmniej jeden wieczór', 'tryb „wybrane wieczory” bez dat');
select pg_temp.expect_error(format($q$select admin_save_promotion('{"title": "X", "eveningMode": "any", "price": 10, "validFrom": "%s", "validTo": "%s"}')$q$, :'plus30', :'today'), 'Data „od”', 'daty odwrotnie');
select pg_temp.expect_error(format($q$select admin_save_promotion('{"title": "X", "serviceId": "%s", "price": 10}')$q$, :'svc'), 'Wybierz czas masażu', 'masaż z wariantami wymaga czasu');
select pg_temp.expect_error($q$select admin_save_promotion('{"title": "X", "serviceId": "00000000-0000-0000-0000-000000000999", "price": 10}')$q$, 'Wybierz masaż z oferty', 'nieistniejący masaż');
select pg_temp.expect_error($q$select admin_save_promotion('{"title": "X", "eveningMode": "any", "price": 10, "maxUses": 0}')$q$, 'Limit', 'limit 0 odrzucony');
select pg_temp.expect_error($q$select admin_save_promotion('{"title": "X", "eveningMode": "any", "price": 10, "eveningSeats": 21}')$q$, 'od 1 do 20', 'za dużo osób na wieczór');
select pg_temp.expect_error($q$select admin_save_promotion('{"title": "X", "eveningMode": "any", "price": 10, "image": "http://zly.pl/a.jpg"}')$q$, 'Nieprawidłowe zdjęcie', 'zdjęcie tylko z katalogu site/');
-- pakiet: masaż + wieczór w jednej cenie, wybrane wieczory, limit 2
select admin_save_promotion(jsonb_build_object('title', 'Masaż + wieczór we dwoje', 'body', 'Prezent, który cieszy', 'serviceId', :'svc', 'variantId', :'v1',
  'eveningMode', 'dates', 'eveningDates', jsonb_build_array(:'e1', :'e2'), 'eveningSeats', 2, 'price', 199, 'validFrom', :'today', 'validTo', :'plus30',
  'maxUses', 2, 'dukaty', true)) as pid1 \gset
select pg_temp.check(jsonb_array_length(admin_promotions()) = 1 and admin_promotions()->0->>'state' = 'live' and (admin_promotions()->0->>'price')::numeric = 199
  and (admin_promotions()->0->>'left')::int = 2 and admin_promotions()->0->>'eveningMode' = 'dates', 'właściciel zapisuje pakiet: żywy, cena 199, zostają 2 użycia');
reset role; reset test.uid;

-- ---------- klientka rezerwuje pakiet ----------
set role authenticated;
set test.uid = :'A';
select pg_temp.check(jsonb_array_length(app_promotions()) = 1 and app_promotions()->0->>'title' = 'Masaż + wieczór we dwoje', 'klientka widzi promocję');
select pg_temp.expect_error(format('select book_promotion(%L, %L, %L, %L::timestamptz, %L::date)', :'pid1', :'room1', :'p1', pg_temp.at(:'d'::date, '12:00'), :'e3'),
  'nie ma wieczoru w tym dniu', 'wieczór spoza listy promocji odrzucony');
select pg_temp.expect_error(format('select book_promotion(%L, %L, %L, %L::timestamptz)', :'pid1', :'room1', :'p1', pg_temp.at(:'d'::date, '12:00')), 'Wybierz wieczór', 'pakiet wymaga wybranego wieczoru');
select pg_temp.expect_error(format('select book_promotion(%L, null, null, null, %L::date)', :'pid1', :'e1'), 'dzień i godzinę', 'pakiet wymaga terminu masażu');
select (book_promotion(:'pid1', :'room1', :'p1', pg_temp.at(:'d'::date, '12:00'), :'e1'::date)->>'bookingId') as bm1 \gset
set test.uid = :'B';
select (book_promotion(:'pid1', :'room1', :'p1', pg_temp.at(:'d'::date, '14:00'), :'e2'::date)->>'bookingId') as bm2 \gset
set test.uid = :'A';
select pg_temp.expect_error(format('select book_promotion(%L, %L, %L, %L::timestamptz, %L::date)', :'pid1', :'room1', :'p1', pg_temp.at(:'d'::date, '16:00'), :'e1'),
  'wyprzedana', 'limit 2 użyć: trzecia rezerwacja odrzucona');
select pg_temp.check(jsonb_array_length(app_promotions()) = 0, 'wyprzedana promocja znika klientom');
reset role; reset test.uid;

\c - postgres
\ir _helpers.sql
select pg_temp.check((select unit_price from booking_items where booking_id = :'bm1' and service_id is not null and session_id is null) = 199, 'pakiet: masaż wyceniony na cenę promocji (199)');
select pg_temp.check((select unit_price from booking_items where booking_id in (select id from bookings where promotion_id = :'pid1' and id <> :'bm1' and client_id = :'A')
                       and session_id is not null) = 0, 'pakiet: wieczór w cenie pakietu (0 zł osobno)');
select pg_temp.check((select seats from booking_items bi join bookings b on b.id = bi.booking_id where b.promotion_id = :'pid1' and b.client_id = :'A' and bi.session_id is not null) = 2,
  'pakiet: wieczór dla 2 osób z ustawienia promocji');
select pg_temp.check((select count(*) from bookings where promotion_id = :'pid1' and promotion_main) = 2 and (select count(*) from bookings where promotion_id = :'pid1') = 4,
  'pakiet: 2 rezerwacje główne + 2 wieczory, główna tylko masaż');
select pg_temp.check(booking_price(:'bm1') = 199, 'cena rezerwacji pakietu = cena promocji');

-- ---------- właściciel zmienia limit i widzi stan ----------
\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'OWNER';
select pg_temp.check(admin_promotions()->0->>'state' = 'soldout' and (admin_promotions()->0->>'used')::int = 2 and (admin_promotions()->0->>'left')::int = 0, 'właściciel widzi: wyprzedana, użyto 2');
select admin_save_promotion(jsonb_build_object('id', :'pid1', 'title', 'Masaż + wieczór we dwoje', 'serviceId', :'svc', 'variantId', :'v1', 'eveningMode', 'dates',
  'eveningDates', jsonb_build_array(:'e1', :'e2'), 'eveningSeats', 2, 'price', 179, 'validFrom', :'today', 'validTo', :'plus30', 'maxUses', 5, 'dukaty', true));
select pg_temp.check(admin_promotions()->0->>'state' = 'live' and (admin_promotions()->0->>'left')::int = 3 and (admin_promotions()->0->>'price')::numeric = 179,
  'zmiana limitu i ceny działa od razu (live, zostają 3)');
reset role; reset test.uid;
set role authenticated;
set test.uid = :'A';
select (book_promotion(:'pid1', :'room1', :'p1', pg_temp.at(:'d'::date, '16:00'), :'e1'::date)->>'bookingId') as bm3 \gset
-- odwołanie wizyty zwalnia użycie
select cancel_booking(:'bm3');
reset role; reset test.uid;
\c - postgres
\ir _helpers.sql
select pg_temp.check((select count(*) from bookings where promotion_id = :'pid1' and promotion_main and status in ('pending', 'confirmed')) = 2, 'odwołana rezerwacja zwalnia użycie promocji');
select pg_temp.check((select unit_price from booking_items where booking_id = :'bm3' and service_id is not null and session_id is null) = 179
  and (select unit_price from booking_items where booking_id = :'bm1' and service_id is not null and session_id is null) = 199, 'nowa cena (179) dotyczy tylko nowych rezerwacji; stare zostają po 199');

-- ---------- daty, widoczność, kopia, usuwanie ----------
\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'OWNER';
select admin_save_promotion(jsonb_build_object('title', 'Za tydzień', 'eveningMode', 'any', 'price', 50, 'validFrom', :'plus2', 'validTo', :'plus30')) as pfut \gset
select admin_save_promotion(jsonb_build_object('title', 'Sprzed tygodnia', 'eveningMode', 'any', 'price', 50, 'validFrom', :'minus3' , 'validTo', :'minus1')) as ppast \gset
select pg_temp.check((select x->>'state' from jsonb_array_elements(admin_promotions()) x where x->>'id' = :'pfut') = 'scheduled', 'promocja z przyszłą datą: zaplanowana');
select pg_temp.check((select x->>'state' from jsonb_array_elements(admin_promotions()) x where x->>'id' = :'ppast') = 'expired', 'promocja po terminie: zakończona');
-- bez dukatów, każdy wieczór w okresie
select admin_save_promotion(jsonb_build_object('title', 'Sauna 50 zł', 'eveningMode', 'any', 'eveningSeats', 1, 'price', 50, 'validFrom', :'today', 'validTo', :'plus30', 'dukaty', false)) as pnod \gset
select admin_set_promotion_visible(:'pnod', false);
select pg_temp.check((select x->>'state' from jsonb_array_elements(admin_promotions()) x where x->>'id' = :'pnod') = 'hidden', 'ukryta promocja: stan „ukryta”');
select admin_set_promotion_visible(:'pnod', true);
reset role; reset test.uid;
set role authenticated;
set test.uid = :'A';
select pg_temp.check(not exists (select 1 from jsonb_array_elements(app_promotions()) x where x->>'id' in (:'pfut', :'ppast')), 'klient nie widzi zaplanowanych ani zakończonych');
select pg_temp.expect_error(format('select book_promotion(%L, null, null, null, %L::date)', :'pfut', :'e1'), 'jeszcze się nie zaczęła', 'przed startem — odrzucone');
select pg_temp.expect_error(format('select book_promotion(%L, null, null, null, %L::date)', :'ppast', :'e1'), 'już się skończyła', 'po terminie — odrzucone');
select (book_promotion(:'pnod', null, null, null, :'e3'::date)->>'bookingId') as bnod \gset
select pg_temp.expect_error(format('select book_promotion(%L, null, null, null, %L::date)', :'pnod', (:'plus30'::date + 5)::text), 'nie ma wieczoru w tym dniu', 'wieczór poza okresem promocji — odrzucony');
reset role; reset test.uid;
\c - postgres
\ir _helpers.sql
select pg_temp.check((select unit_price from booking_items where booking_id = :'bnod' and session_id is not null) = 50, 'sam wieczór w promocji: cena 50 zł za osobę');

-- ---------- dukaty: promocja z wyłączonymi dukatami ich nie daje ----------
\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'OWNER';
select admin_settle_booking(:'bnod', 50, 'cash') is not null as settled_nod \gset
select admin_settle_booking(:'bm1', 199, 'cash') is not null as settled_pak \gset
reset role; reset test.uid;
\c - postgres
\ir _helpers.sql
select pg_temp.check((select count(*) from dukat_entries where booking_id = :'bnod' and kind = 'visit') = 0, 'promocja z wyłączonymi dukatami: wizyta nie daje dukatów');
select pg_temp.check((select coalesce(sum(points), 0) from dukat_entries where booking_id = :'bm1' and kind = 'visit') > 0, 'promocja z dukatami: wizyta daje dukaty');

-- ---------- kopia i usuwanie ----------
\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'OWNER';
select admin_duplicate_promotion(:'pid1') as pcopy \gset
select pg_temp.check((select x->>'title' || '|' || (x->>'visible') from jsonb_array_elements(admin_promotions()) x where x->>'id' = :'pcopy') = 'Masaż + wieczór we dwoje (kopia)|false', 'kopia promocji jest ukryta, do poprawienia');
select pg_temp.check(admin_delete_promotion(:'pcopy') = 'deleted', 'promocja bez rezerwacji: usunięta');
select pg_temp.check(admin_delete_promotion(:'pid1') = 'archived', 'promocja z rezerwacjami: archiwum (historia zostaje)');
select pg_temp.check(not exists (select 1 from jsonb_array_elements(admin_promotions()) x where x->>'id' = :'pid1'), 'zarchiwizowana znika z panelu');
select pg_temp.expect_error(format('select admin_delete_promotion(%L)', :'NOBODY'), 'Nie ma takiej promocji', 'usuwanie nieistniejącej');
reset role; reset test.uid;
\c - postgres
\ir _helpers.sql
select pg_temp.check(not has_function_privilege('anon', 'admin_save_promotion(jsonb)', 'execute') and not has_function_privilege('anon', 'admin_delete_promotion(uuid)', 'execute')
  and not has_function_privilege('anon', 'book_promotion(uuid,uuid,uuid,timestamptz,date,text,uuid,int,numeric)', 'execute') and not has_table_privilege('authenticated', 'promotions', 'select')
  and has_function_privilege('anon', 'app_promotions()', 'execute'), 'uprawnienia: edycja tylko dla właściciela, lista publiczna, tabela tylko przez funkcje');
