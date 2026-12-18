-- Testy migracji 0058: własne masaże masażysty, własny opis i czas wspólnego masażu, tło profilu, granice między osobami.
\ir _helpers.sql
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now(), '{}'),
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Alicja Nowak"}'),
  ('00000000-0000-0000-0000-00000000d001', 'ania@example.com', now(), '{"full_name": "Ania"}'),
  ('00000000-0000-0000-0000-00000000d002', 'darek@example.com', now(), '{"full_name": "Darek"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set A '00000000-0000-0000-0000-00000000c001'
\set ANIA '00000000-0000-0000-0000-00000000d001'
\set DAREK '00000000-0000-0000-0000-00000000d002'
select md5('zapiecek:t-ania')::uuid as tania, md5('zapiecek:t-darek')::uuid as tdarek, md5('zapiecek:g1')::uuid as g1, md5('zapiecek:s-relaks')::uuid as srel,
       md5('zapiecek:v-relaks-60')::uuid as v60 \gset
select ((now() at time zone 'Europe/Warsaw')::date + 5)::text as d \gset
insert into provider_shifts (provider_id, during) select x, tstzrange(pg_temp.at(:'d'::date, '08:00'), pg_temp.at(:'d'::date, '22:00'), '[)') from unnest(array[:'tania', :'tdarek']::uuid[]) x;
create function public.t_svc(p_id text) returns jsonb language sql as $f$ select x from jsonb_array_elements(app_catalog()->'services') x where x->>'id' = p_id $f$;
create function public.t_th(p_id text) returns jsonb language sql as $f$ select x from jsonb_array_elements(app_catalog()->'therapists') x where x->>'id' = p_id $f$;
grant execute on function public.t_svc(text), public.t_th(text) to public;

\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'OWNER';
select admin_link_therapist_account(:'tania', 'ania@example.com') as x \gset
select admin_link_therapist_account(:'tdarek', 'darek@example.com') as x \gset

-- ---------- dostęp ----------
reset role; reset test.uid; set role anon;
select pg_temp.expect_error($q$select therapist_save_service('{}')$q$, 'permission denied', 'niezalogowany nie dodaje masażu');
reset role; set role authenticated; set test.uid = :'A';
select pg_temp.expect_error($q$select therapist_save_service('{"service": {"name": "X", "variants": [{"minutes": 60}]}}')$q$, 'nie jest kontem masażysty', 'klient nie dodaje masażu');
select pg_temp.expect_error($q$select service_save('{}', null)$q$, 'permission denied', 'wspólny zapis niedostępny z aplikacji');
select pg_temp.expect_error(format('select admin_set_therapist_self(%L, true)', :'tania'), 'Tylko właściciel', 'klient nie przełącza uprawnień');

-- ---------- Ania dodaje własny masaż ----------
set test.uid = :'ANIA';
select jsonb_build_object('name', 'Masaż Ani', 'short', 'Krótko', 'description', 'Długi opis', 'badge', 'new', 'visible', true,
  'photos', jsonb_build_array('providers/' || :'tania' || '/cover-1.jpg'), 'variants', '[{"minutes": 75, "price": 210}, {"minutes": 45, "price": 140}]'::jsonb) as base \gset
select pg_temp.expect_error($q$select therapist_save_service('{"service": {"name": "", "variants": [{"minutes": 60}]}}')$q$, 'Wpisz nazwę', 'bez nazwy');
select pg_temp.expect_error($q$select therapist_save_service('{"service": {"name": "X", "variants": []}}')$q$, 'czas trwania', 'bez czasu');
select pg_temp.expect_error(format('select therapist_save_service(%L)', jsonb_build_object('service', :'base'::jsonb || jsonb_build_object('photos', jsonb_build_array('providers/' || :'tdarek' || '/a.jpg')))), 'Nieprawidłowe zdjęcie', 'zdjęcie z cudzego folderu');
select therapist_save_service(jsonb_build_object('service', :'base'::jsonb)) as own \gset
select pg_temp.check(t_svc(:'own')->>'providerId' = :'tania' and jsonb_array_length(t_svc(:'own')->'variants') = 2 and jsonb_array_length(t_svc(:'own')->'photos') = 1, 'własny masaż od razu w ofercie: właścicielka, czasy, zdjęcie');
select pg_temp.expect_error(format('select therapist_save_service(%L)', jsonb_build_object('service', :'base'::jsonb)), 'już istnieje', 'ta sama nazwa drugi raz u tej samej osoby');
select pg_temp.expect_error(format('select therapist_save_service(%L)', jsonb_build_object('service', :'base'::jsonb || jsonb_build_object('id', :'srel'))), 'Nie ma takiego masażu', 'masażysta nie zmieni wspólnego masażu');
select pg_temp.expect_error(format('select therapist_save_service(%L)', jsonb_build_object('id', :'tdarek', 'service', :'base'::jsonb)), 'tylko swój', 'masażysta nie doda masażu komuś');
select v->>'id' as own45 from jsonb_array_elements(t_svc(:'own')->'variants') v where (v->>'minutes')::int = 45 \gset

-- ---------- Darek: cudzy masaż nietykalny, ta sama nazwa dozwolona ----------
set test.uid = :'DAREK';
select pg_temp.expect_error(format('select therapist_save_service(%L)', jsonb_build_object('service', :'base'::jsonb || jsonb_build_object('id', :'own', 'photos', '[]'::jsonb))), 'Nie ma takiego masażu', 'Darek nie zmieni masażu Ani');
select pg_temp.expect_error(format('select therapist_service_action(%L)', jsonb_build_object('serviceId', :'own', 'action', 'delete')), 'Nie ma takiego masażu', 'Darek nie usunie masażu Ani');
select pg_temp.check(therapist_save_service(jsonb_build_object('service', :'base'::jsonb || jsonb_build_object('photos', '[]'::jsonb))) is not null, 'Darek ma własny masaż o tej samej nazwie');
select pg_temp.expect_error(format('select therapist_set_service(%L)', jsonb_build_object('serviceId', :'own', 'on', true)), 'własny masaż jednej osoby', 'Darek nie włączy sobie masażu Ani');
select pg_temp.check((t_th(:'tdarek')->>'allServices')::boolean, '„wszystkie masaże” zostaje mimo cudzych własnych masaży');

-- ---------- klientka ----------
set test.uid = :'A';
select pg_temp.expect_error(format('select book_appointment(p_service => %L, p_resource => %L, p_provider => %L, p_start => %L, p_variant => %L)', :'own', :'g1', :'tdarek', pg_temp.at(:'d'::date, '10:00'), :'own45'), 'nie wykonuje', 'masażu Ani nie zrobi Darek');
select pg_temp.check(book_appointment(p_service => :'own', p_resource => :'g1', p_provider => :'tania', p_start => pg_temp.at(:'d'::date, '10:00'), p_variant => :'own45') is not null, 'klientka rezerwuje własny masaż Ani');

-- ---------- własny opis i czas wspólnego masażu ----------
set test.uid = :'ANIA';
select therapist_save_text(jsonb_build_object('serviceId', :'srel', 'short', 'Po mojemu', 'description', 'Z olejem lawendowym'));
select pg_temp.check(t_th(:'tania')->'texts'->:'srel'->>'description' = 'Z olejem lawendowym' and t_th(:'tdarek')->'texts' = '{}'::jsonb and t_svc(:'srel')->>'description' <> 'Z olejem lawendowym', 'własny opis tylko u Ani, wspólny bez zmian');
select pg_temp.expect_error(format('select therapist_save_text(%L)', jsonb_build_object('serviceId', :'srel', 'short', repeat('a', 121))), 'max 120', 'za długi krótki opis');
select pg_temp.expect_error(format('select therapist_save_variant(%L)', jsonb_build_object('serviceId', :'srel', 'minutes', 60, 'price', 100)), 'już czas 60', 'istniejący czas — podpowiedź o cenie');
select therapist_save_variant(jsonb_build_object('serviceId', :'srel', 'minutes', 75, 'price', 190)) as v75 \gset
select pg_temp.check((select v->>'providerId' from jsonb_array_elements(t_svc(:'srel')->'variants') v where v->>'id' = :'v75') = :'tania', 'własny czas 75 min oznaczony jako Ani');
set test.uid = :'DAREK';
select pg_temp.expect_error(format('select therapist_save_variant(%L)', jsonb_build_object('serviceId', :'srel', 'variantId', :'v75', 'remove', true)), 'Nie ma takiego czasu', 'Darek nie usunie czasu Ani');
set test.uid = :'A';
select pg_temp.expect_error(format('select book_appointment(p_service => %L, p_resource => %L, p_provider => %L, p_start => %L, p_variant => %L)', :'srel', :'g1', :'tdarek', pg_temp.at(:'d'::date, '14:00'), :'v75'), '', 'czasu Ani nie zrobi Darek');
select book_appointment(p_service => :'srel', p_resource => :'g1', p_provider => :'tania', p_start => pg_temp.at(:'d'::date, '14:00'), p_variant => :'v75') as b75 \gset
reset role; reset test.uid;
\c - postgres
\ir _helpers.sql
select pg_temp.check((select unit_price from booking_items where booking_id = :'b75') = 190, 'własny czas rezerwuje się za cenę Ani');

-- ---------- właściciel ----------
\c - tester
\ir _helpers.sql
set role authenticated; set test.uid = :'OWNER';
select pg_temp.check((select x->>'providerId' from jsonb_array_elements(app_catalog(true)->'services') x where x->>'id' = :'own') = :'tania', 'właściciel widzi masaż Ani');
select admin_save_service(jsonb_build_object('id', :'srel', 'name', 'Masaż relaksacyjny', 'variants', jsonb_build_array(jsonb_build_object('id', :'v60', 'minutes', 60, 'price', 150)))) as x \gset
select pg_temp.check(exists (select 1 from jsonb_array_elements(t_svc(:'srel')->'variants') v where v->>'id' = :'v75'), 'zapis wspólnego masażu nie kasuje czasu Ani');
select admin_save_service(:'base'::jsonb || jsonb_build_object('id', :'own', 'name', 'Masaż Ani 2')) as x \gset
select pg_temp.check(t_svc(:'own')->>'name' = 'Masaż Ani 2' and t_svc(:'own')->>'providerId' = :'tania', 'właściciel poprawia masaż Ani, dalej jest jej');
select admin_set_therapist_does(:'tdarek', :'srel', false);
select pg_temp.check(not (t_th(:'tdarek')->>'allServices')::boolean and not (t_th(:'tdarek')->'serviceIds') ? :'own', 'wyłączenie jednego masażu nie dopisuje cudzych');
select admin_set_therapist_does(:'tdarek', :'srel', true);
select pg_temp.check((t_th(:'tdarek')->>'allServices')::boolean, 'po włączeniu znowu wszystkie');
select admin_set_therapist_self(:'tania', false);
set test.uid = :'ANIA';
select pg_temp.expect_error(format('select therapist_save_service(%L)', jsonb_build_object('service', :'base'::jsonb)), 'wyłączona', 'przełącznik właściciela blokuje zmianę oferty');
select pg_temp.check(jsonb_array_length(therapist_services()) = 1, 'swoje masaże dalej widzi');
set test.uid = :'OWNER';
select pg_temp.check(therapist_save_service(jsonb_build_object('id', :'tania', 'service', :'base'::jsonb || jsonb_build_object('name', 'Od Pawła'))) is not null, 'właściciel dodaje masaż za Anię mimo wyłączenia');
select admin_set_therapist_self(:'tania', true);

-- ---------- operacje ----------
set test.uid = :'ANIA';
select therapist_service_action(jsonb_build_object('serviceId', :'own', 'action', 'hide'));
select pg_temp.check(t_svc(:'own') is null and jsonb_array_length(therapist_services()) = 2, 'ukryty: klienci nie widzą, Ania widzi');
select therapist_service_action(jsonb_build_object('serviceId', :'own', 'action', 'show'));
select therapist_service_action(jsonb_build_object('serviceId', :'own', 'action', 'duplicate')) as copy \gset
select pg_temp.check((select x->>'name' || '|' || (x->>'visible') || '|' || jsonb_array_length(x->'variants') from jsonb_array_elements(therapist_services()) x where x->>'id' = :'copy') = 'Masaż Ani 2 (kopia)|false|2', 'kopia: ukryta, z czasami');
select therapist_services()->0->>'id' as first \gset
select therapist_service_action(jsonb_build_object('serviceId', :'first', 'action', 'down'));
select pg_temp.check(therapist_services()->1->>'id' = :'first', 'kolejność: niżej');
select therapist_service_action(jsonb_build_object('serviceId', :'first', 'action', 'up'));
select pg_temp.check(therapist_services()->0->>'id' = :'first', 'kolejność: wyżej');
select pg_temp.check(therapist_service_action(jsonb_build_object('serviceId', :'copy', 'action', 'delete')) = 'deleted', 'masaż bez wizyt: usunięty');
select pg_temp.check(therapist_service_action(jsonb_build_object('serviceId', :'own', 'action', 'delete')) = 'archived', 'masaż z wizytą: archiwum');
select pg_temp.expect_error(format('select therapist_service_action(%L)', jsonb_build_object('serviceId', :'own', 'action', 'show')), 'w archiwum', 'z archiwum najpierw przywrócić');
select therapist_service_action(jsonb_build_object('serviceId', :'own', 'action', 'restore'));
select pg_temp.check((select x->>'archived' from jsonb_array_elements(therapist_services()) x where x->>'id' = :'own') = 'false', 'przywrócony z archiwum');
select therapist_service_action(jsonb_build_object('serviceId', :'own', 'action', 'show'));
select therapist_save_variant(jsonb_build_object('serviceId', :'srel', 'variantId', :'v75', 'remove', true));
select pg_temp.check(not exists (select 1 from jsonb_array_elements(t_svc(:'srel')->'variants') v where v->>'id' = :'v75'), 'usunięty czas znika z oferty (wizyta zostaje)');
select therapist_save_text(jsonb_build_object('serviceId', :'srel', 'short', '', 'description', ' '));
select pg_temp.check(t_th(:'tania')->'texts' = '{}'::jsonb, 'puste pola: wraca opis Zapiecka');

-- ---------- tło profilu ----------
select pg_temp.expect_error($q$select therapist_save_profile('{"bg": "tęcza"}')$q$, 'Wybierz tło', 'nieznane tło');
select pg_temp.check(therapist_save_profile('{"bg": "dark"}')->>'profileBg' = 'dark' and t_th(:'tania')->>'profileBg' = 'dark' and t_th(:'tdarek')->>'profileBg' = 'app', 'ciemne tło tylko u Ani');
select therapist_save_profile('{"bio": "Nowy opis"}') as x \gset
select pg_temp.check(t_th(:'tania')->>'profileBg' = 'dark', 'zapis ze starszej aplikacji nie zmienia tła');

-- ---------- masażysta nieaktywny i usunięty ----------
reset role; reset test.uid;
\c - postgres
\ir _helpers.sql
update providers set active = false where id = :'tania';
select pg_temp.check(t_svc(:'own') is null, 'nieaktywna osoba: jej masaże znikają klientom');
insert into providers (location_id, display_name, is_external, active) select id, 'Tymczasowy', true, true from locations limit 1 returning id as tmp \gset
insert into services (location_id, name, category, model, duration_minutes, provider_id) select id, 'Masaż tymczasowego', 'masaz', 'appointment', 60, :'tmp' from locations limit 1 returning id as stmp \gset
delete from providers where id = :'tmp';
select pg_temp.check((select archived_at is not null and not active and provider_id is null from services where id = :'stmp'), 'usunięty masażysta: jego masaż w archiwum, nie w ofercie Zapiecka');
select pg_temp.check(not has_table_privilege('authenticated', 'provider_service_texts', 'insert') and has_table_privilege('anon', 'provider_service_texts', 'select'), 'opisy: odczyt jawny, zapis tylko przez funkcje');
