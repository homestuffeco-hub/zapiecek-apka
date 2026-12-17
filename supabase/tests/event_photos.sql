-- Testy migracji 0047: zdjęcia wydarzeń, rodzajów i promocji (do 30), edycja minionych wydarzeń, powielanie ze zdjęciami, uprawnienia.
\ir _helpers.sql
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now(), '{}'),
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Alicja Nowak"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set A '00000000-0000-0000-0000-00000000c001'
\set NOBODY '00000000-0000-0000-0000-000000000999'
select ((now() at time zone 'Europe/Warsaw')::date + 10)::text as d \gset
select ((now() at time zone 'Europe/Warsaw')::date)::text as today \gset
select ((now() at time zone 'Europe/Warsaw')::date + 30)::text as plus30 \gset
select app_events()->'types'->0->>'id' as t_noc \gset

\c - tester
\ir _helpers.sql
set role anon;
select pg_temp.expect_error(format('select admin_set_photos(%L, %L, %L)', 'event', :'NOBODY', '[]'), 'permission denied', 'niezalogowany nie zmienia zdjęć');
reset role;
set role authenticated;
set test.uid = :'A';
select pg_temp.expect_error(format('select admin_set_photos(%L, %L, %L)', 'event', :'NOBODY', '[]'), 'Tylko właściciel', 'klient nie zmienia zdjęć');
reset role; reset test.uid;

set role authenticated;
set test.uid = :'OWNER';
select app_events()->'types'->0->>'id' as t_noc \gset
select admin_save_event(jsonb_build_object('typeId', :'t_noc', 'title', 'Noc ze zdjęciami', 'description', 'Opis', 'start', pg_temp.at(:'d'::date, '19:00'),
  'end', pg_temp.at(:'d'::date, '23:00'), 'capacity', 20, 'price', 100)) as ev \gset
select pg_temp.check(app_events(true)->'events'->0->'photos' = '[]'::jsonb, 'nowe wydarzenie: pusta lista zdjęć');
select admin_set_photos('event', :'ev', '["site/wydarzenia/a.jpg", "site/wydarzenia/b.jpg"]');
select pg_temp.check(app_events()->'events'->0->'photos' = '["site/wydarzenia/a.jpg", "site/wydarzenia/b.jpg"]'::jsonb, 'zdjęcia zapisane, w tej samej kolejności, widoczne dla klientów');
select admin_set_photos('event', :'ev', '["site/wydarzenia/b.jpg", "site/wydarzenia/a.jpg", "site/wydarzenia/b.jpg"]');
select pg_temp.check(app_events()->'events'->0->'photos' = '["site/wydarzenia/b.jpg", "site/wydarzenia/a.jpg"]'::jsonb, 'zmiana kolejności; duplikaty znikają');
select pg_temp.expect_error(format('select admin_set_photos(%L, %L, %L)', 'event', :'ev', '["http://zly.pl/a.jpg"]'), 'Nieprawidłowe zdjęcie', 'zdjęcie spoza site/ odrzucone');
select pg_temp.expect_error(format('select admin_set_photos(%L, %L, %L)', 'event', :'ev', '["site/../sekret.jpg"]'), 'Nieprawidłowe zdjęcie', 'ścieżka z „..” odrzucona');
select pg_temp.expect_error(format('select admin_set_photos(%L, %L, %L)', 'event', :'ev', '"site/a.jpg"'), 'lista', 'nie-lista odrzucona');
select admin_set_photos('event', :'ev', (select jsonb_agg('site/wydarzenia/f' || i || '.jpg') from generate_series(1, 30) i));
select pg_temp.check(jsonb_array_length(app_events()->'events'->0->'photos') = 30, 'można dodać 30 zdjęć');
select pg_temp.expect_error(format('select admin_set_photos(%L, %L, %L)', 'event', :'ev', (select jsonb_agg('site/wydarzenia/f' || i || '.jpg') from generate_series(1, 31) i)::text),
  'Najwyżej 30', '31 zdjęć odrzucone');
select pg_temp.expect_error(format('select admin_set_photos(%L, %L, %L)', 'event', :'NOBODY', '[]'), 'Nie ma takiej pozycji', 'zdjęcia nieistniejącego wydarzenia');
select pg_temp.expect_error(format('select admin_set_photos(%L, %L, %L)', 'cos', :'ev', '[]'), 'Nieznany rodzaj', 'nieznany rodzaj pozycji');
select admin_set_photos('event', :'ev', '["site/wydarzenia/a.jpg", "site/wydarzenia/b.jpg"]');
-- powielenie kopiuje zdjęcia
select admin_duplicate_event(:'ev') as ev2 \gset
select pg_temp.check((select x->'photos' from jsonb_array_elements(app_events(true)->'events') x where x->>'id' = :'ev2') = '["site/wydarzenia/a.jpg", "site/wydarzenia/b.jpg"]'::jsonb, 'powielone wydarzenie ma te same zdjęcia');
-- rodzaj wydarzenia: zdjęcia
select admin_set_photos('type', :'t_noc', '["site/rodzaje/noc.jpg"]');
select pg_temp.check((select x->'photos' from jsonb_array_elements(admin_event_types()) x where x->>'id' = :'t_noc') = '["site/rodzaje/noc.jpg"]'::jsonb, 'rodzaj: zdjęcia zapisane i widoczne w panelu');
-- promocja: zdjęcia i kopia
select admin_save_promotion(jsonb_build_object('title', 'Promo ze zdjęciem', 'eveningMode', 'any', 'price', 50, 'validFrom', :'today', 'validTo', :'plus30')) as pr \gset
select admin_set_photos('promotion', :'pr', '["site/promocje/p1.jpg"]');
select pg_temp.check(app_promotions()->0->'photos' = '["site/promocje/p1.jpg"]'::jsonb, 'promocja: zdjęcia widoczne dla klientów');
select admin_duplicate_promotion(:'pr') as pr2 \gset
select pg_temp.check((select x->'photos' from jsonb_array_elements(admin_promotions()) x where x->>'id' = :'pr2') = '["site/promocje/p1.jpg"]'::jsonb, 'kopia promocji zachowuje zdjęcia');
reset role; reset test.uid;

-- ---------- minione wydarzenie: właściciel poprawia nazwę, opis, cenę i zdjęcia ----------
\c - postgres
\ir _helpers.sql
insert into sessions (service_id, resource_id, title, description, starts_at, ends_at, capacity, price, kind)
  values (:'t_noc', (select zone_id from sauna_config()), 'Sobotnia Noc', 'Stary opis', now() - interval '5 days', now() - interval '5 days' + interval '4 hours', 20, 100, 'event')
  returning id as past \gset
\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'OWNER';
select admin_save_event(jsonb_build_object('id', :'past', 'typeId', :'t_noc', 'title', 'Sobotnia Noc Saunowa', 'description', 'Jak było: pełna sala',
  'start', (select starts_at from sessions where id = :'past'), 'end', (select ends_at from sessions where id = :'past'), 'capacity', 20, 'price', 120));
select admin_set_photos('event', :'past', '["site/wydarzenia/past1.jpg"]');
select pg_temp.check((select x->>'title' = 'Sobotnia Noc Saunowa' and x->>'description' = 'Jak było: pełna sala' and (x->>'price')::numeric = 120 and x->>'status' = 'past'
                      from jsonb_array_elements(app_events(true)->'events') x where x->>'id' = :'past'), 'minione wydarzenie: nazwa, opis i cena poprawione, nadal „past”');
select pg_temp.check((select x->'photos' from jsonb_array_elements(app_events(true)->'events') x where x->>'id' = :'past') = '["site/wydarzenia/past1.jpg"]'::jsonb, 'minione wydarzenie: zdjęcia');
-- termin minionego wydarzenia się nie zmienia, nawet gdy ktoś go podeśle
select admin_save_event(jsonb_build_object('id', :'past', 'typeId', :'t_noc', 'title', 'X', 'start', now() + interval '3 days', 'end', now() + interval '3 days 4 hours', 'capacity', 5, 'price', 1));
select pg_temp.check((select (x->>'capacity')::int = 20 and (x->>'status') = 'past' from jsonb_array_elements(app_events(true)->'events') x where x->>'id' = :'past'), 'minione wydarzenie: termin i limit zostają jak były');
reset role; reset test.uid;

\c - postgres
\ir _helpers.sql
select pg_temp.check(not has_function_privilege('anon', 'admin_set_photos(text,uuid,jsonb)', 'execute') and has_function_privilege('authenticated', 'admin_set_photos(text,uuid,jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'clean_photo_paths(jsonb)', 'execute'), 'uprawnienia: zdjęcia tylko dla właściciela, funkcja walidująca wewnętrzna');
