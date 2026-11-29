\set ON_ERROR_STOP 0
insert into auth.users values ('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002');
insert into profiles(id,full_name,role) values ('00000000-0000-0000-0000-000000000001','Klient A','client'),('00000000-0000-0000-0000-000000000002','Klient B','client') on conflict (id) do update set full_name = excluded.full_name, role = excluded.role;
insert into locations(id,name) values ('10000000-0000-0000-0000-000000000000','Sauna Zapiecek');
insert into resources(id,location_id,kind,name) values ('20000000-0000-0000-0000-000000000000','10000000-0000-0000-0000-000000000000','venue','Cały obiekt');
insert into resources(id,location_id,parent_id,kind,name,buffer_minutes) values ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000000','20000000-0000-0000-0000-000000000000','massage_room','Gabinet 1',15);
insert into resources(id,location_id,parent_id,kind,name,capacity) values ('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000000','20000000-0000-0000-0000-000000000000','sauna','Sauna fińska',12);
insert into providers(id,location_id,display_name) values ('30000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000000','Masażysta 1');
-- stały masażysta: codziennie 08:00–23:00 (od migracji 0002 masaż tylko w godzinach pracy)
insert into availability_rules(provider_id,weekday,start_time,end_time) select '30000000-0000-0000-0000-000000000001', d, '08:00','23:00' from generate_series(1,7) d;
insert into services(id,location_id,name,category,model,duration_minutes,price) values
 ('40000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000000','Masaż relaksacyjny','masaz','appointment',60,200),
 ('40000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000000','Wejście 3h','sauna','capacity_session',180,80);
insert into sessions(id,service_id,resource_id,starts_at,ends_at,capacity) values ('50000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000002', now()+interval '1 day', now()+interval '1 day 3 hours', 12);

\echo '--- T1: klient A rezerwuje masaż jutro 10:00 (powinno przejść)'
set test.uid='00000000-0000-0000-0000-000000000001';
select book_appointment('40000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001', date_trunc('day',now())+interval '1 day 10 hours') is not null as ok;
\echo '--- T2: klient B ten sam gabinet 10:30 (powinien dostać błąd)'
set test.uid='00000000-0000-0000-0000-000000000002';
select book_appointment('40000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001', date_trunc('day',now())+interval '1 day 10 hours 30 minutes');
\echo '--- T3: klient B 11:05 — w czasie sprzątania 11:00-11:15 (powinien dostać błąd)'
select book_appointment('40000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001', date_trunc('day',now())+interval '1 day 11 hours 5 minutes');
\echo '--- T4: klient B 11:15 (powinno przejść)'
select book_appointment('40000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001', date_trunc('day',now())+interval '1 day 11 hours 15 minutes') is not null as ok;
\echo '--- T5: sauna: A bierze 10 miejsc, B chce 3 (błąd), B bierze 2 (ok), zostaje 0'
set test.uid='00000000-0000-0000-0000-000000000001';
select book_session('50000000-0000-0000-0000-000000000001',10) is not null as ok;
set test.uid='00000000-0000-0000-0000-000000000002';
select book_session('50000000-0000-0000-0000-000000000001',3);
select book_session('50000000-0000-0000-0000-000000000001',2) is not null as ok;
select session_seats_left('50000000-0000-0000-0000-000000000001') as zostalo;
\echo '--- T6: odwołanie A → zwalnia 10 miejsc'
set test.uid='00000000-0000-0000-0000-000000000001';
select cancel_booking((select id from bookings where client_id='00000000-0000-0000-0000-000000000001' and id in (select booking_id from booking_items where session_id is not null)));
select session_seats_left('50000000-0000-0000-0000-000000000001') as zostalo;
\echo '--- T7: RLS: klient B widzi tylko swoje rezerwacje'
grant usage on schema public to authenticated; grant select on all tables in schema public to authenticated;
set role authenticated; set test.uid='00000000-0000-0000-0000-000000000002';
select count(*) as widzi_rezerwacji, (select count(*) from profiles) as widzi_profili from bookings;
reset role;
select count(*) as wszystkich_rezerwacji from bookings;

-- ===== Wynajem całego obiektu (dodane 29.11.2026, wersja v4) =====
reset test.uid;
insert into auth.users values ('00000000-0000-0000-0000-0000000000aa');
insert into profiles(id,full_name,role) values ('00000000-0000-0000-0000-0000000000aa','Wlasciciel','admin') on conflict (id) do update set full_name = excluded.full_name, role = excluded.role;
insert into bookings(id,location_id,client_id) values ('60000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000000','00000000-0000-0000-0000-0000000000aa');
insert into sessions(id,service_id,resource_id,starts_at,ends_at,capacity) values ('50000000-0000-0000-0000-000000000002','40000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000002', date_trunc('day',now())+interval '2 day 19 hours', date_trunc('day',now())+interval '2 day 22 hours', 12);
\echo '--- V1: wynajem obiektu jutro 9-12 (koliduje z masażem 10:00 i turą sauny z gośćmi) → błąd'
set test.uid='00000000-0000-0000-0000-0000000000aa';
select block_resource_tree('20000000-0000-0000-0000-000000000000', tstzrange(date_trunc('day',now())+interval '1 day 9 hours', date_trunc('day',now())+interval '1 day 12 hours'), '60000000-0000-0000-0000-000000000001');
\echo '--- V2: klient nie może wynająć obiektu (tylko właściciel) → błąd'
set test.uid='00000000-0000-0000-0000-000000000001';
select block_resource_tree('20000000-0000-0000-0000-000000000000', tstzrange(date_trunc('day',now())+interval '2 day 18 hours', date_trunc('day',now())+interval '2 day 23 hours'), '60000000-0000-0000-0000-000000000001');
\echo '--- V3: właściciel wynajmuje obiekt pojutrze 18-23 (wolne) → ok, 3 zasoby zablokowane, pusta tura zamknięta'
set test.uid='00000000-0000-0000-0000-0000000000aa';
select block_resource_tree('20000000-0000-0000-0000-000000000000', tstzrange(date_trunc('day',now())+interval '2 day 18 hours', date_trunc('day',now())+interval '2 day 23 hours'), '60000000-0000-0000-0000-000000000001');
select count(*) as zablokowane_zasoby from resource_reservations where booking_id='60000000-0000-0000-0000-000000000001' and active;
select is_private as tura_zamknieta from sessions where id='50000000-0000-0000-0000-000000000002';
\echo '--- V4: klient chce masaż pojutrze 19:00 w czasie wynajmu → błąd'
set test.uid='00000000-0000-0000-0000-000000000001';
select book_appointment('40000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001', date_trunc('day',now())+interval '2 day 19 hours');
\echo '--- V5: klient chce miejsce w saunie w czasie wynajmu → błąd'
select book_session('50000000-0000-0000-0000-000000000002',2);
\echo '--- V6: tura dodana PO wynajmie (zapomniana przez obsługę) → klient i tak dostaje błąd'
reset test.uid;
insert into sessions(id,service_id,resource_id,starts_at,ends_at,capacity) values ('50000000-0000-0000-0000-000000000003','40000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000002', date_trunc('day',now())+interval '2 day 20 hours', date_trunc('day',now())+interval '2 day 21 hours', 12);
set test.uid='00000000-0000-0000-0000-000000000001';
select book_session('50000000-0000-0000-0000-000000000003',1);
\echo '--- V7: bez logowania → błąd'
reset test.uid;
select book_session('50000000-0000-0000-0000-000000000001',1);

-- ===== Grafik masażystów: dyżury dochodzących (migracja 0002) =====
reset role; reset test.uid;
insert into auth.users values ('00000000-0000-0000-0000-0000000000b1');
insert into profiles(id,full_name,role) values ('00000000-0000-0000-0000-0000000000b1','Gość 1','external_therapist') on conflict (id) do update set full_name = excluded.full_name, role = excluded.role;
insert into providers(id,location_id,display_name,is_external,profile_id) values ('30000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000000','Gość 1',true,'00000000-0000-0000-0000-0000000000b1');
insert into resources(id,location_id,parent_id,kind,name,buffer_minutes) values ('20000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000000','20000000-0000-0000-0000-000000000000','massage_room','Gabinet 2',15);
grant insert, update, delete on provider_shifts to authenticated;
\echo '--- S1: klient chce masaż u dochodzącego, który nie otworzył grafiku → błąd'
set test.uid='00000000-0000-0000-0000-000000000001';
select book_appointment('40000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','30000000-0000-0000-0000-000000000002', date_trunc('day',now())+interval '3 day 15 hours');
\echo '--- S2: dochodzący sam otwiera dyżur za 3 dni 14:00–18:00 → ok'
set role authenticated; set test.uid='00000000-0000-0000-0000-0000000000b1';
insert into provider_shifts(provider_id,during) values ('30000000-0000-0000-0000-000000000002', tstzrange(date_trunc('day',now())+interval '3 day 14 hours', date_trunc('day',now())+interval '3 day 18 hours'));
select count(*) as moje_dyzury from provider_shifts where provider_id='30000000-0000-0000-0000-000000000002';
\echo '--- S3: dochodzący próbuje wpisać dyżur za stałego masażystę → błąd (RLS)'
insert into provider_shifts(provider_id,during) values ('30000000-0000-0000-0000-000000000001', tstzrange(date_trunc('day',now())+interval '4 day 10 hours', date_trunc('day',now())+interval '4 day 12 hours'));
\echo '--- S4: dochodzący wpisuje dyżur nakładający się na swój → błąd'
insert into provider_shifts(provider_id,during) values ('30000000-0000-0000-0000-000000000002', tstzrange(date_trunc('day',now())+interval '3 day 17 hours', date_trunc('day',now())+interval '3 day 20 hours'));
reset role;
\echo '--- S5: klient: dochodzący 15:00 w Gabinecie 2 → ok'
set test.uid='00000000-0000-0000-0000-000000000001';
select book_appointment('40000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','30000000-0000-0000-0000-000000000002', date_trunc('day',now())+interval '3 day 15 hours') is not null as ok;
\echo '--- S6: w tym samym czasie stały masażysta w Gabinecie 1 → ok (2 masaże naraz)'
set test.uid='00000000-0000-0000-0000-000000000002';
select book_appointment('40000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001', date_trunc('day',now())+interval '3 day 15 hours') is not null as ok;
\echo '--- S7: trzeci klient w tym samym czasie → błąd (oba gabinety zajęte)'
set test.uid='00000000-0000-0000-0000-000000000001';
select book_appointment('40000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','30000000-0000-0000-0000-000000000002', date_trunc('day',now())+interval '3 day 15 hours 30 minutes');
\echo '--- S8: dochodzący 17:30 (masaż do 18:30, dyżur do 18:00) → błąd'
select book_appointment('40000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','30000000-0000-0000-0000-000000000002', date_trunc('day',now())+interval '3 day 17 hours 30 minutes');
\echo '--- S9: dochodzący 16:30 (koniec 17:30, w dyżurze, po sprzątaniu) → ok'
select book_appointment('40000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','30000000-0000-0000-0000-000000000002', date_trunc('day',now())+interval '3 day 16 hours 30 minutes') is not null as ok;
\echo '--- S10: stały masażysta ma urlop za 5 dni → rezerwacja wtedy błąd'
reset test.uid;
insert into availability_exceptions(provider_id,during,reason) values ('30000000-0000-0000-0000-000000000001', tstzrange(date_trunc('day',now())+interval '5 day', date_trunc('day',now())+interval '6 day'),'urlop');
set test.uid='00000000-0000-0000-0000-000000000001';
select book_appointment('40000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001', date_trunc('day',now())+interval '5 day 12 hours');
\echo '--- S11: dochodzący chce usunąć dyżur, na który ma klientów → błąd'
set role authenticated; set test.uid='00000000-0000-0000-0000-0000000000b1';
delete from provider_shifts where provider_id='30000000-0000-0000-0000-000000000002';
\echo '--- S12: skraca dyżur do 14:00–16:00 (klient o 16:30) → błąd'
update provider_shifts set during = tstzrange(lower(during), lower(during)+interval '2 hours') where provider_id='30000000-0000-0000-0000-000000000002';
\echo '--- S13: wydłuża dyżur do 20:00 → ok'
update provider_shifts set during = tstzrange(lower(during), lower(during)+interval '6 hours') where provider_id='30000000-0000-0000-0000-000000000002';
select to_char(upper(during),'HH24:MI') as nowy_koniec from provider_shifts where provider_id='30000000-0000-0000-0000-000000000002';
\echo '--- S14: dyżur bez klientów (za 6 dni) → usunięcie ok'
insert into provider_shifts(provider_id,during) values ('30000000-0000-0000-0000-000000000002', tstzrange(date_trunc('day',now())+interval '6 day 10 hours', date_trunc('day',now())+interval '6 day 12 hours'));
delete from provider_shifts where lower(during) = date_trunc('day',now())+interval '6 day 10 hours';
select count(*) as zostalo_dyzurow from provider_shifts;
reset role;

-- ===== Katalog edytowany przez właściciela (migracja 0003) =====
reset role; reset test.uid;
insert into service_categories(id,location_id,name) values ('70000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000000','Relaks');
insert into services(id,location_id,category_id,name,category,model,duration_minutes,price) values ('40000000-0000-0000-0000-000000000009','10000000-0000-0000-0000-000000000000','70000000-0000-0000-0000-000000000001','Masaż gorącymi kamieniami','masaz','appointment',60,200);
insert into service_variants(id,service_id,duration_minutes,price) values ('80000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000009',90,260),('80000000-0000-0000-0000-000000000002','40000000-0000-0000-0000-000000000009',60,190);
\echo '--- C1: rezerwacja wariantu 90 min → blokada 90 min i cena 260 zapamiętana'
set test.uid='00000000-0000-0000-0000-000000000001';
select book_appointment('40000000-0000-0000-0000-000000000009','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001', date_trunc('day',now())+interval '7 day 12 hours', '{}', null, '80000000-0000-0000-0000-000000000001') is not null as ok;
select upper(rr.during)-lower(rr.during) as czas, bi.unit_price as cena
from booking_items bi join resource_reservations rr on rr.booking_id=bi.booking_id and rr.provider_id is not null
where bi.variant_id='80000000-0000-0000-0000-000000000001';
\echo '--- C2: właściciel zmienia cenę wariantu na 300 → stara rezerwacja dalej 260'
reset test.uid; update service_variants set price=300 where id='80000000-0000-0000-0000-000000000001';
select unit_price as cena_w_rezerwacji from booking_items where variant_id='80000000-0000-0000-0000-000000000001';
\echo '--- C3: wariant z innego masażu → błąd'
set test.uid='00000000-0000-0000-0000-000000000001';
select book_appointment('40000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001', date_trunc('day',now())+interval '7 day 16 hours', '{}', null, '80000000-0000-0000-0000-000000000001');
\echo '--- C4: Siergiej (gość) robi tylko wybrane masaże, kamieni nie → błąd'
reset test.uid; update providers set all_services=false where id='30000000-0000-0000-0000-000000000002';
insert into service_providers values ('40000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000002');
insert into provider_shifts(provider_id,during) values ('30000000-0000-0000-0000-000000000002', tstzrange(date_trunc('day',now())+interval '8 day 10 hours', date_trunc('day',now())+interval '8 day 18 hours'));
set test.uid='00000000-0000-0000-0000-000000000001';
select book_appointment('40000000-0000-0000-0000-000000000009','20000000-0000-0000-0000-000000000003','30000000-0000-0000-0000-000000000002', date_trunc('day',now())+interval '8 day 12 hours');
\echo '--- C5: ten sam Siergiej, masaż który robi → ok'
select book_appointment('40000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','30000000-0000-0000-0000-000000000002', date_trunc('day',now())+interval '8 day 12 hours') is not null as ok;
\echo '--- C6: klient próbuje dodać masaż do katalogu → błąd (RLS)'
grant insert on services to authenticated; set role authenticated;
insert into services(location_id,name,category,model,duration_minutes) values ('10000000-0000-0000-0000-000000000000','Hack','masaz','appointment',10);
reset role;
\echo '--- C7: klient nie może usunąć masażu (remove_service) → błąd'
select remove_service('40000000-0000-0000-0000-000000000009');
\echo '--- C8: właściciel usuwa masaż z historią → archiwum; masaż bez historii → skasowany'
set test.uid='00000000-0000-0000-0000-0000000000aa';
select remove_service('40000000-0000-0000-0000-000000000009') as kamienie;
reset test.uid;
insert into services(id,location_id,name,category,model,duration_minutes) values ('40000000-0000-0000-0000-000000000010','10000000-0000-0000-0000-000000000000','Testowy','masaz','appointment',30);
set test.uid='00000000-0000-0000-0000-0000000000aa';
select remove_service('40000000-0000-0000-0000-000000000010') as testowy;
\echo '--- C9: klient nie widzi zarchiwizowanego masażu i nie zarezerwuje go'
set role authenticated; set test.uid='00000000-0000-0000-0000-000000000001';
select count(*) as widzi_kamieni from services where id='40000000-0000-0000-0000-000000000009';
reset role;
select book_appointment('40000000-0000-0000-0000-000000000009','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001', date_trunc('day',now())+interval '7 day 17 hours', '{}', null, '80000000-0000-0000-0000-000000000002');
