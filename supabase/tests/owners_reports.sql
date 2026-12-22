-- Testy migracji 0079: współwłaściciele (W10a) i raport za wybrany zakres dat (W12) — edycja na maxa, partia 10.
-- Bez 0079 większość linii daje FAIL albo ERROR.
\ir _helpers.sql
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, raw_app_meta_data) values
  ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now(), '{"full_name": "Paweł"}', '{"provider": "google"}'),
  ('00000000-0000-0000-0000-00000000a002', 'Drugi@Example.com', now(), '{"full_name": "Drugi Wspólnik"}', '{"provider": "google"}'),
  ('00000000-0000-0000-0000-00000000a003', 'haslo@example.com', now(), '{"full_name": "Hasłowy"}', '{"provider": "email"}'),
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Ala Nowak"}', '{"provider": "email"}'),
  ('00000000-0000-0000-0000-00000000c002', 'ola@example.com', now(), '{"full_name": "Ola Kot"}', '{"provider": "email"}'),
  ('00000000-0000-0000-0000-00000000d001', 'ania@example.com', now(), '{"full_name": "Ania"}', '{"provider": "google"}'),
  ('00000000-0000-0000-0000-00000000d002', 'darek@example.com', now(), '{"full_name": "Darek"}', '{"provider": "google"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set DRUGI '00000000-0000-0000-0000-00000000a002'
\set ALA '00000000-0000-0000-0000-00000000c001'
\set OLA '00000000-0000-0000-0000-00000000c002'
\set ANIA '00000000-0000-0000-0000-00000000d001'
\set DAREK '00000000-0000-0000-0000-00000000d002'
select md5('zapiecek:t-ania')::uuid as ta, md5('zapiecek:t-darek')::uuid as td, md5('zapiecek:t-siergiej')::uuid as ts \gset
select admin_link_therapist_account(:'ta', 'ania@example.com') as x \gset
select admin_link_therapist_account(:'td', 'darek@example.com') as x \gset
-- telefon widziany później niż logowanie: liczy się późniejsza chwila
update auth.users set last_sign_in_at = '2026-12-01 10:00+01' where id = :'OWNER';
insert into push_tokens (token, user_id, platform, last_seen_at) values ('ExponentPushToken[t61]', :'OWNER', 'android', '2026-12-05 12:00+01');
select pg_temp.check((select x->'me' = 'null'::jsonb and not (x->'owners'->0->>'isMe')::boolean from admin_owners() x),
  'z bazy (bez konta): nikt nie jest „mną”');

\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'OWNER';
-- ===== 1. Lista właścicieli =====
select admin_owners() as o \gset
select pg_temp.check(:'o'::jsonb->>'me' = :'OWNER' and jsonb_array_length(:'o'::jsonb->'owners') = 1, 'jeden właściciel, „me” to on');
select pg_temp.check((select (x->>'isMe')::boolean and x->>'name' = 'Paweł' and x->>'email' = 'wlasciciel@example.com' and x->'therapist' = 'null'::jsonb
  and x ? 'createdAt' from jsonb_array_elements(:'o'::jsonb->'owners') x), 'właściciel: imię, e-mail, „to ja”, bez masażysty');
select pg_temp.check((:'o'::jsonb->'owners'->0->>'lastSeen')::timestamptz = '2026-12-05 12:00+01', 'ostatnio widziany: późniejsze z logowania i telefonu');
select pg_temp.check(:'o'::jsonb->'invites' = '[]'::jsonb, 'wykorzystane zaproszenie nie jest pokazywane');

-- ===== 2–3. Zapraszanie =====
select pg_temp.check(admin_invite_owner('drugi@example.com') = 'promoted', 'konto Google: od razu właściciel');
select admin_owners() as o \gset
select pg_temp.check((select count(*) = 1 from jsonb_array_elements(:'o'::jsonb->'owners') x where x->>'id' = :'DRUGI' and not (x->>'isMe')::boolean),
  'drugi właściciel na liście, nie „ja”');
select pg_temp.check((select x->'lastSeen' = 'null'::jsonb from jsonb_array_elements(:'o'::jsonb->'owners') x where x->>'id' = :'DRUGI'), 'bez logowania: lastSeen puste');
select pg_temp.check(:'o'::jsonb->'owners'->0->>'id' in (:'OWNER', :'DRUGI') and jsonb_array_length(:'o'::jsonb->'owners') = 2
  and :'o'::jsonb->'invites' = '[]'::jsonb, 'dwóch właścicieli, zaproszeń brak (wielkość liter bez znaczenia)');
select pg_temp.check(admin_invite_owner(' Nowy@example.com ') = 'invited', 'nowy adres: zaproszony');
select pg_temp.check(admin_invite_owner('haslo@example.com') = 'invited', 'konto z hasłem: tylko zaproszone');
select admin_owners() as o \gset
select pg_temp.check((select x->>'state' = 'waiting' and x ? 'createdAt' from jsonb_array_elements(:'o'::jsonb->'invites') x where x->>'email' = 'nowy@example.com'), 'nowy: czeka');
select pg_temp.check((select x->>'state' = 'blocked' from jsonb_array_elements(:'o'::jsonb->'invites') x where x->>'email' = 'haslo@example.com'), 'konto z hasłem: zablokowane');
select pg_temp.check(jsonb_array_length(:'o'::jsonb->'invites') = 2, 'dokładnie dwa zaproszenia');

-- ===== 4. Cofnięcie zaproszenia =====
select admin_cancel_owner_invite(' NOWY@example.com ') as o \gset
select pg_temp.check(:'o'::jsonb ? 'owners' and jsonb_array_length(:'o'::jsonb->'invites') = 1 and :'o'::jsonb->'invites'->0->>'email' = 'haslo@example.com',
  'cofnięte zaproszenie znika, wynik to świeża lista');
select pg_temp.check(jsonb_array_length(admin_cancel_owner_invite('nieznany@example.com')->'invites') = 1, 'adres bez zaproszenia: bez błędu');
select pg_temp.expect_error($q$select admin_cancel_owner_invite('drugi@example.com')$q$, 'już właścicielem', 'właścicielowi nie cofa się zaproszenia');
select pg_temp.expect_error($q$select admin_cancel_owner_invite('bez-malpy')$q$, 'Sprawdź adres e-mail.', 'zły adres');
select pg_temp.expect_error($q$select admin_cancel_owner_invite(null)$q$, 'Sprawdź adres e-mail.', 'pusty adres');

-- ===== 5. Odebranie dostępu =====
select pg_temp.expect_error(format('select admin_revoke_owner(%L)', :'OWNER'), 'sobie', 'sobie nie odbierze');
select pg_temp.expect_error(format('select admin_revoke_owner(%L)', :'ALA'), 'nie jest właścicielem', 'klientka nie jest właścicielem');
select pg_temp.expect_error('select admin_revoke_owner(null)', 'nie jest właścicielem', 'bez osoby');
select admin_revoke_owner(:'DRUGI') as o \gset
select pg_temp.check(jsonb_array_length(:'o'::jsonb->'owners') = 1 and :'o'::jsonb->'owners'->0->>'id' = :'OWNER', 'odebrany dostęp: zostaje jeden właściciel');
select pg_temp.expect_error(format('select admin_revoke_owner(%L)', :'DRUGI'), 'nie jest właścicielem', 'drugi raz: już nie jest właścicielem');
set test.uid = :'DRUGI';
select pg_temp.expect_error('select admin_owners()', 'Tylko właściciel', 'po odebraniu nie widzi listy');
set test.uid = :'OWNER';
select pg_temp.check(admin_invite_owner('ania@example.com') = 'promoted' and admin_invite_owner('darek@example.com') = 'promoted', 'masażyści zostają właścicielami');
select pg_temp.check((select x->>'therapist' = 'Ania' from jsonb_array_elements(admin_owners()->'owners') x where x->>'id' = :'ANIA'), 'przy właścicielce widać, że to masażystka Ania');
select admin_revoke_owner(:'ANIA') as x \gset
select admin_revoke_owner(:'DAREK') as x \gset

\c - postgres
\ir _helpers.sql
select pg_temp.check((select role = 'client' from profiles where id = :'DRUGI'), 'bez masażysty: wraca rola klienta');
select pg_temp.check(not exists (select 1 from owner_invites where email in ('drugi@example.com', 'ania@example.com', 'darek@example.com')), 'zaproszenia odebranych osób usunięte');
select pg_temp.check((select role = 'staff' from profiles where id = :'ANIA'), 'Ania (etat): wraca rola staff');
select pg_temp.check((select role = 'external_therapist' from profiles where id = :'DAREK'), 'Darek (dochodzi): wraca rola external_therapist');
update auth.users set last_sign_in_at = now() where id in (:'DRUGI', :'ANIA');
select pg_temp.check((select bool_and(role <> 'admin') from profiles where id in (:'DRUGI', :'ANIA')), 'kolejne logowanie nie przywraca dostępu');
select pg_temp.expect_error(format('select admin_revoke_owner(%L)', :'OWNER'), 'przynajmniej jeden', 'ostatni właściciel zostaje (także z bazy)');
select pg_temp.check((select role = 'admin' from profiles where id = :'OWNER'), 'ostatni właściciel nadal ma dostęp');

-- ===== 6. Uprawnienia =====
\c - tester
\ir _helpers.sql
set role anon;
select pg_temp.expect_error('select admin_owners()', 'permission denied', 'bez logowania: lista właścicieli');
select pg_temp.expect_error(format('select admin_revoke_owner(%L)', :'OWNER'), 'permission denied', 'bez logowania: odebranie dostępu');
select pg_temp.expect_error($q$select admin_cancel_owner_invite('haslo@example.com')$q$, 'permission denied', 'bez logowania: cofnięcie zaproszenia');
select pg_temp.expect_error('select admin_report(current_date, current_date)', 'permission denied', 'bez logowania: raport');
reset role;
set role authenticated;
set test.uid = :'ALA';
select pg_temp.expect_error('select admin_owners()', 'Tylko właściciel', 'klientka: lista właścicieli');
select pg_temp.expect_error(format('select admin_revoke_owner(%L)', :'OWNER'), 'Tylko właściciel', 'klientka: odebranie dostępu');
select pg_temp.expect_error($q$select admin_cancel_owner_invite('haslo@example.com')$q$, 'Tylko właściciel', 'klientka: cofnięcie zaproszenia');
select pg_temp.expect_error('select admin_report(current_date, current_date)', 'Tylko właściciel', 'klientka: raport');
set test.uid = :'ANIA';
select pg_temp.expect_error('select admin_report(current_date, current_date)', 'Tylko właściciel', 'masażystka: raport');
select pg_temp.expect_error(format('select first_identity_email(%L)', :'OWNER'), 'permission denied', 'e-mail logowania: funkcja wewnętrzna');
select pg_temp.expect_error(format('select provider_work_spans(%L, tstzrange(now(), now() + interval ''1 day''))', :'ta'), 'permission denied', 'godziny pracy: funkcja wewnętrzna');
select pg_temp.expect_error('select report_minutes(''{}''::tstzmultirange)', 'permission denied', 'minuty: funkcja wewnętrzna');

-- ===== 7. Raport: dane =====
-- pełny miniony tydzień (pn–nd) i tydzień przed nim; godziny Ani: pn–czw 12–20, pt 12–21, sb 10–18 = 2940 min
\c - postgres
\ir _helpers.sql
select date_trunc('week', now() at time zone 'Europe/Warsaw')::date - 7 as mon, (now() at time zone 'Europe/Warsaw')::date as today \gset
select :'mon'::date + 1 as tue, :'mon'::date + 2 as wed, :'mon'::date + 3 as thu, :'mon'::date + 4 as fri, :'mon'::date + 6 as sun,
       :'mon'::date - 7 as pmon, :'mon'::date - 6 as ptue, :'mon'::date - 1 as psun, :'today'::date + 1 as tom, :'today'::date + 10 as plus10 \gset
create temp table t_room as select (array_agg(id order by name))[1] as r1, (array_agg(id order by name))[2] as r2 from resources where kind = 'massage_room';
create function pg_temp.visit(p_client uuid, p_prov uuid, p_start timestamptz, p_second boolean default false, p_active boolean default true) returns uuid language plpgsql as $$
declare b uuid;
begin
  insert into bookings (location_id, client_id, status) values (current_location(), p_client, 'confirmed') returning id into b;
  insert into booking_items (booking_id, service_id, variant_id, unit_price) values (b, md5('zapiecek:s-relaks')::uuid, md5('zapiecek:v-relaks-60')::uuid, 170);
  if p_prov is not null then
    insert into resource_reservations (booking_id, resource_id, provider_id, during, active)
      select b, case when p_second then r2 else r1 end, p_prov, tstzrange(p_start, p_start + interval '1 hour', '[)'), p_active from t_room;
  end if;
  return b;
end $$;
select pg_temp.visit(:'ALA', :'ta', pg_temp.at(:'tue', '13:00')) as b1 \gset
select pg_temp.visit(:'OLA', :'ta', pg_temp.at(:'thu', '19:30')) as b2 \gset
select pg_temp.visit(null, null, null) as b3 \gset
select pg_temp.visit(:'OLA', :'ta', pg_temp.at(:'ptue', '13:00')) as b0 \gset
select pg_temp.visit(:'ALA', :'td', pg_temp.at(:'tue', '11:00'), true) as b4 \gset
select pg_temp.visit(null, :'ts', pg_temp.at(:'wed', '15:00'), true) as b5 \gset
-- odwołana wizyta (zwolniony termin) nie zajmuje godzin
select pg_temp.visit(:'ALA', :'ta', pg_temp.at(:'mon', '15:00'), false, false) as b6 \gset
update bookings set status = 'cancelled' where id = :'b6';
-- grafik: dodatkowy dyżur Ani (śr 19–21, godzina wspólna z etatem), wolne śr 12–14, zamknięte gabinety pt 12–13; zamknięta sauna nic nie zmienia
insert into provider_shifts (provider_id, during) values
  (:'ta', tstzrange(pg_temp.at(:'wed', '19:00'), pg_temp.at(:'wed', '21:00'))),
  (:'td', tstzrange(pg_temp.at(:'tue', '10:00'), pg_temp.at(:'tue', '14:00')));
insert into availability_exceptions (provider_id, during) values (:'ta', tstzrange(pg_temp.at(:'wed', '12:00'), pg_temp.at(:'wed', '14:00')));
insert into closures (location_id, scope, during) values
  (current_location(), 'massage', tstzrange(pg_temp.at(:'fri', '12:00'), pg_temp.at(:'fri', '13:00'))),
  (current_location(), 'sauna', tstzrange(pg_temp.at(:'thu', '12:00'), pg_temp.at(:'thu', '20:00')));
-- promocja (już w archiwum): pakiet z dwóch rezerwacji, liczy się jedna główna
insert into promotions (location_id, title, evening_mode, price, archived_at) values (current_location(), 'Pakiet jesienny', 'any', 230, now()) returning id as promo \gset
insert into promotions (location_id, title, evening_mode, price) values (current_location(), 'Nikt nie kupił', 'any', 10);
update bookings set promotion_id = :'promo', promotion_main = (id = :'b1'), promotion_group = :'b1' where id in (:'b1', :'b3');

\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'OWNER';
select admin_settle_booking(:'b1', 170, 'card') as x \gset
select admin_settle_booking(:'b2', 240, 'cash') as x \gset
select admin_settle_booking(:'b3', 60, 'blik') as x \gset
select admin_settle_booking(:'b0', 100, 'cash') as x \gset
\c - postgres
\ir _helpers.sql
-- 00:30 w Polsce = jeszcze poprzedni dzień w UTC: dzień ma być polski
update bookings set settled_at = pg_temp.at(:'tue', '14:00') where id = :'b1';
update bookings set settled_at = pg_temp.at(:'thu', '20:30') where id = :'b2';
update bookings set settled_at = pg_temp.at(:'thu', '00:30') where id = :'b3';
update bookings set settled_at = pg_temp.at(:'ptue', '14:00') where id = :'b0';

\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'OWNER';
select admin_report(:'mon', :'sun') as r \gset
-- ----- utarg i dni -----
select pg_temp.check(:'r'::jsonb->>'from' = :'mon' and :'r'::jsonb->>'to' = :'sun', 'raport: zakres');
select pg_temp.check(:'r'::jsonb->'revenue' = admin_revenue(:'mon', :'sun'), 'utarg identyczny jak admin_revenue');
select pg_temp.check((:'r'::jsonb->'revenue'->>'total')::numeric = 470 and (:'r'::jsonb->'revenue'->>'count')::int = 3, 'utarg: 170 + 240 + 60');
select pg_temp.check(jsonb_array_length(:'r'::jsonb->'days') = 2 and :'r'::jsonb->'days'->0->>'day' = :'tue' and :'r'::jsonb->'days'->1->>'day' = :'thu',
  'dni: tylko z rozliczeniami, po kolei, według czasu w Polsce');
select pg_temp.check((select sum((d->>'total')::numeric) = 470 and sum((d->>'count')::int) = 3 from jsonb_array_elements(:'r'::jsonb->'days') d), 'dni razem = utarg');
select pg_temp.check((:'r'::jsonb->'days'->1->>'total')::numeric = 300 and (:'r'::jsonb->'days'->1->>'count')::int = 2, 'czwartek: 300 zł z dwóch wizyt');
-- ----- klienci -----
select pg_temp.check(:'r'::jsonb->'clients' = '{"new": 1, "returning": 1, "unknown": 1}'::jsonb, 'klienci: Ala nowa, Ola powraca, jedna wizyta bez konta');
select pg_temp.check(admin_report(:'pmon', :'psun')->'clients' = '{"new": 1, "returning": 0, "unknown": 0}'::jsonb, 'tydzień wcześniej Ola jest nowa');
select pg_temp.check(admin_report(:'pmon', :'sun')->'clients' = '{"new": 2, "returning": 0, "unknown": 1}'::jsonb, 'oba tygodnie: dwie nowe osoby, każda raz');
-- ----- promocje -----
select pg_temp.check(jsonb_array_length(:'r'::jsonb->'promotions') = 1, 'promocje: tylko ta z rezerwacją');
select pg_temp.check((select p->>'title' = 'Pakiet jesienny' and p->>'id' = :'promo' and (p->>'bookings')::int = 1 and (p->>'revenue')::numeric = 230 and (p->>'archived')::boolean
  from jsonb_array_elements(:'r'::jsonb->'promotions') p), 'pakiet: jedna rezerwacja, utarg z obu części, archiwalny');
select pg_temp.check(admin_report(:'pmon', :'psun')->'promotions' = '[]'::jsonb, 'tydzień wcześniej bez promocji');
-- ----- obłożenie -----
select x as oa from jsonb_array_elements(:'r'::jsonb->'occupancy') x where x->>'id' = :'ta' \gset
select x as od from jsonb_array_elements(:'r'::jsonb->'occupancy') x where x->>'id' = :'td' \gset
select x as os from jsonb_array_elements(:'r'::jsonb->'occupancy') x where x->>'id' = :'ts' \gset
select pg_temp.check((:'oa'::jsonb->>'workMin')::int = 2940 + 60 - 120 - 60, 'Ania: godziny + dyżur (bez podwójnej godziny) − wolne − zamknięcie');
select pg_temp.check((:'oa'::jsonb->>'bookedMin')::int = 60 + 30, 'Ania: 60 min i 30 min w godzinach pracy, odwołana nie liczy się');
select pg_temp.check((:'oa'::jsonb->>'outsideMin')::int = 30, 'Ania: 30 min po godzinach');
select pg_temp.check((:'oa'::jsonb->>'emptyMin')::int = 2820 - 90 and (:'oa'::jsonb->>'pct')::int = 3, 'Ania: puste = praca − zajęte, 3%');
select pg_temp.check(:'oa'::jsonb->>'name' = 'Ania' and :'oa'::jsonb->>'color' like '#%', 'Ania: imię i kolor');
select pg_temp.check((:'od'::jsonb->>'workMin')::int = 240 and (:'od'::jsonb->>'bookedMin')::int = 60 and (:'od'::jsonb->>'pct')::int = 25
  and (:'od'::jsonb->>'outsideMin')::int = 0, 'Darek (dyżur 4 h, wizyta 1 h): 25%');
select pg_temp.check((:'os'::jsonb->>'workMin')::int = 0 and (:'os'::jsonb->>'outsideMin')::int = 60 and :'os'::jsonb->'pct' = 'null'::jsonb,
  'Siergiej bez dyżuru: wizyta poza grafikiem, procent pusty');
select pg_temp.check(jsonb_array_length(:'r'::jsonb->'occupancy') = 3, 'masażyści bez pracy i wizyt nie są pokazywani');
select pg_temp.check((select (x->>'workMin')::int = 480 and (x->>'bookedMin')::int = 60 from jsonb_array_elements(admin_report(:'tue', :'tue')->'occupancy') x
  where x->>'id' = :'ta'), 'jeden dzień: 8 h pracy, godzina zajęta');
select pg_temp.check(admin_report(:'tom', :'plus10')->'occupancy' = '[]'::jsonb, 'przyszłość: obłożenia jeszcze nie ma');

-- ----- bony i karnety (dziś) -----
select pg_temp.check((select x->'vouchers' = '{"sold": 0, "soldValue": 0, "redeemed": 0, "redeemedValue": 0}'::jsonb
  and x->'passes' = '{"sold": 0, "soldValue": 0, "used": 0, "usedValue": 0}'::jsonb and x->'rentals' = '{"count": 0, "total": 0}'::jsonb
  from admin_report(:'mon', :'sun') x), 'bez sprzedaży i wynajmów: same zera');
select admin_sell_voucher('{"kind": "amount", "value": 200, "paidWith": "cash"}')->>'id' as v1 \gset
select admin_redeem_voucher(:'v1', 50) as x \gset
select admin_report(:'today', :'today') as t \gset
select pg_temp.check((:'t'::jsonb->'vouchers'->>'sold')::int = 1 and (:'t'::jsonb->'vouchers'->>'soldValue')::numeric = 200, 'bony: sprzedany 1 za 200 zł');
select pg_temp.check((:'t'::jsonb->'vouchers'->>'redeemed')::int = 1 and (:'t'::jsonb->'vouchers'->>'redeemedValue')::numeric = 50, 'bony: wykorzystane 50 zł');
select admin_sell_voucher('{"kind": "service", "title": "Masaż dla dwojga", "value": 300, "paidWith": "card"}')->>'id' as v2 \gset
select admin_redeem_voucher(:'v2') as x \gset
select admin_sell_voucher('{"kind": "amount", "value": 999, "paid": false}')->>'id' as v3 \gset
select admin_sell_voucher('{"kind": "amount", "value": 777, "paidWith": "cash"}')->>'id' as v4 \gset
select admin_cancel_voucher(:'v4', 'pomyłka') as x \gset
select pg_temp.check((admin_report(:'today', :'today')->'vouchers') = '{"sold": 2, "soldValue": 500.00, "redeemed": 2, "redeemedValue": 350.00}'::jsonb,
  'bon na usługę liczy się w całości; nieopłacony i anulowany nie');
select o->>'id' as poffer, (o->>'price')::numeric as pprice, (o->>'entries')::int as pentries from jsonb_array_elements(admin_pass_offers()) o limit 1 \gset
select admin_sell_pass(jsonb_build_object('offerId', :'poffer', 'holderName', 'Jan Testowy', 'paidWith', 'card'))->>'id' as p1 \gset
select admin_use_pass(:'p1', 1) as x \gset
select pg_temp.check((select (x->>'sold')::int = 1 and (x->>'soldValue')::numeric = :'pprice'::numeric and (x->>'used')::int = 1
  and (x->>'usedValue')::numeric = round(:'pprice'::numeric / :'pentries'::int, 2) from (select admin_report(:'today', :'today')->'passes' as x) q),
  'karnety: sprzedany 1, wejście 1 o wartości cena / liczba wejść');
-- ----- wynajem (według terminu) -----
select admin_add_rental(jsonb_build_object('start', pg_temp.at(:'today'::date + 5, '11:00'), 'end', pg_temp.at(:'today'::date + 5, '14:00'),
  'name', 'Jan Telefon', 'phone', '600 100 200', 'people', 4, 'packages', jsonb_build_array('dry'), 'whisks', 0, 'price', 333)) as rent \gset
select pg_temp.check(admin_report(:'today', :'plus10')->'rentals' = '{"count": 1, "total": 333.00}'::jsonb, 'wynajem: 1 za 333 zł');
select pg_temp.check((admin_report(:'today', :'tom')->'rentals'->>'count')::int = 0, 'wynajem poza zakresem nie liczy się');

-- ----- cofnięte użycia i ceny zapasowe -----
\c - postgres
\ir _helpers.sql
update voucher_redemptions set undone_at = now() where voucher_id = :'v1';
update pass_uses set undone_at = now() where pass_id = :'p1';
update vouchers set source = 'reward' where id = :'v2';
update venue_inquiries set price = null, quote = 240 where id = :'rent';
select pg_temp.check(admin_report(:'today', :'today')->'vouchers' = '{"sold": 1, "soldValue": 200.00, "redeemed": 1, "redeemedValue": 300.00}'::jsonb,
  'cofnięte użycie i nagroda z karty: nie są sprzedażą ani użyciem');
select pg_temp.check((select (x->>'used')::int = 0 and (x->>'usedValue')::numeric = 0 and (x->>'sold')::int = 1 from (select admin_report(:'today', :'today')->'passes' as x) q),
  'cofnięte wejście z karnetu nie liczy się');
select pg_temp.check(admin_report(:'today', :'plus10')->'rentals' = '{"count": 1, "total": 240.00}'::jsonb, 'wynajem bez ceny: kwota z kalkulatora');
update venue_inquiries set status = 'cancelled' where id = :'rent';
select pg_temp.check((admin_report(:'today', :'plus10')->'rentals'->>'count')::int = 0, 'odwołany wynajem nie liczy się');
-- zmiana czasu w nocy 24/25.10.2026: stałe godziny przed nią i po niej
select pg_temp.check(report_minutes(provider_work_spans(:'ta', tstzrange('2026-10-24 00:00 Europe/Warsaw', '2026-10-27 00:00 Europe/Warsaw'))) = 480 + 480,
  'zmiana czasu: sobota i poniedziałek po 8 h');
select pg_temp.check(provider_work_spans(:'ta', tstzrange('2026-10-26 12:00 Europe/Warsaw', '2026-10-26 13:00 Europe/Warsaw'))
  = '{["2026-10-26 12:00 Europe/Warsaw","2026-10-26 13:00 Europe/Warsaw")}'::tstzmultirange, 'po zmianie czasu praca nadal od 12:00');

-- ----- zakres dat -----
\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'OWNER';
select pg_temp.expect_error(format('select admin_report(%L, %L)', :'sun', :'mon'), 'Wybierz zakres dat.', 'zakres od końca');
select pg_temp.expect_error('select admin_report(null, current_date)', 'Wybierz zakres dat.', 'brak daty');
select pg_temp.expect_error('select admin_report(current_date - 400, current_date)', 'Najwyżej rok naraz.', '400 dni to za dużo');
select pg_temp.check(admin_report(:'today'::date - 366, :'today') ? 'occupancy', 'pełny rok przechodzi');
reset role; reset test.uid;
