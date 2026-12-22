-- Testy migracji 0074: galeria, certyfikaty, specjalizacje i języki masażysty (M5) oraz prywatne notatki o klientach
-- i stali klienci (M6) — edycja na maxa, partia 6. Bez 0074 większość linii daje FAIL albo ERROR.
\ir _helpers.sql
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now(), '{}'),
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Ala Nowak"}'),
  ('00000000-0000-0000-0000-00000000c002', 'ola@example.com', now(), '{"full_name": "Ola Kot"}'),
  ('00000000-0000-0000-0000-00000000c003', 'ewa@example.com', now(), '{"full_name": "Ewa Lis"}'),
  ('00000000-0000-0000-0000-00000000d001', 'ania@example.com', now(), '{"full_name": "Ania"}'),
  ('00000000-0000-0000-0000-00000000d002', 'darek@example.com', now(), '{"full_name": "Darek"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set ALA '00000000-0000-0000-0000-00000000c001'
\set OLA '00000000-0000-0000-0000-00000000c002'
\set EWA '00000000-0000-0000-0000-00000000c003'
\set ANIA '00000000-0000-0000-0000-00000000d001'
\set DAREK '00000000-0000-0000-0000-00000000d002'
select md5('zapiecek:t-ania')::uuid as ta, md5('zapiecek:t-darek')::uuid as td \gset
select admin_link_therapist_account(:'ta', 'ania@example.com') as x \gset
select admin_link_therapist_account(:'td', 'darek@example.com') as x \gset
update profiles set phone = '600 100 200' where id = :'ALA';
select (now() at time zone 'Europe/Warsaw')::date as today \gset
select s.id as sv from services s where s.category = 'masaz' and s.active and s.provider_id is null order by s.sort limit 1 \gset
select v.id as v60 from service_variants v where v.service_id = :'sv' and v.active order by v.duration_minutes limit 1 \gset
select (array_agg(id order by name))[1] as room1 from resources where kind = 'massage_room' \gset
-- wizyty wpisane wprost jak historia: rezerwacja + pozycja + zajęty gabinet z masażystą (bez pilnowania grafiku)
create temp table t_ids as select :'sv'::uuid as sv, :'v60'::uuid as v60, :'room1'::uuid as room1;
create function pg_temp.visit(p_client uuid, p_prov uuid, p_start timestamptz) returns uuid language plpgsql as $$
declare b uuid;
begin
  insert into bookings (location_id, client_id, status) values (current_location(), p_client, 'confirmed') returning id into b;
  insert into booking_items (booking_id, service_id, variant_id, unit_price) select b, sv, v60, 150 from t_ids;
  insert into resource_reservations (booking_id, resource_id, provider_id, during)
    select b, room1, p_prov, tstzrange(p_start, p_start + interval '60 minutes', '[)') from t_ids;
  return b;
end $$;
-- Ala: 5 minionych i 1 przyszła u Ani; Ola: 1 miniona u Ani; Ewa: 2 minione u Darka
select array_agg(pg_temp.visit(:'ALA', :'ta', pg_temp.at(:'today'::date - n, '12:00'))) as x from generate_series(3, 7) n \gset
select pg_temp.visit(:'ALA', :'ta', pg_temp.at(:'today'::date + 3, '12:00')) as x \gset
select pg_temp.visit(:'OLA', :'ta', pg_temp.at(:'today'::date - 10, '12:00')) as x \gset
select array_agg(pg_temp.visit(:'EWA', :'td', pg_temp.at(:'today'::date - n, '12:00'))) as x from generate_series(8, 9) n \gset

\c - tester
\ir _helpers.sql
set role authenticated;
-- jedna klientka z listy (p jak w therapist_clients) i jeden masażysta z katalogu
create function pg_temp.cl(p_client uuid, p jsonb default '{}') returns jsonb language sql as $$
  select c from jsonb_array_elements(therapist_clients(p)->'clients') c where c->>'clientId' = p_client::text $$;
create function pg_temp.th(p_id uuid) returns jsonb language sql as $$
  select t from jsonb_array_elements(app_catalog()->'therapists') t where t->>'id' = p_id::text $$;

-- ===== (a) Ania widzi swoje klientki
set test.uid = :'ANIA';
select pg_temp.check(jsonb_array_length(therapist_clients()->'clients') = 2 and (therapist_clients()->>'total')::int = 2, 'Ania: 2 klientki (Ewa była u Darka, nie u niej)');
select pg_temp.check(pg_temp.cl(:'ALA')->>'name' = 'Ala Nowak' and (pg_temp.cl(:'ALA')->>'visits')::int = 5 and pg_temp.cl(:'ALA')->>'phone' = '600 100 200', 'Ala: 5 minionych wizyt, imię i telefon');
select pg_temp.check((pg_temp.cl(:'OLA')->>'visits')::int = 1 and pg_temp.cl(:'OLA')->>'nextVisit' is null, 'Ola: 1 wizyta, bez następnej');
select pg_temp.check(((pg_temp.cl(:'ALA')->>'nextVisit')::timestamptz at time zone 'Europe/Warsaw')::date = :'today'::date + 3
  and ((pg_temp.cl(:'ALA')->>'lastVisit')::timestamptz at time zone 'Europe/Warsaw')::date = :'today'::date - 3, 'Ala: następna wizyta za 3 dni, ostatnia 3 dni temu');
select pg_temp.check(pg_temp.cl(:'EWA') is null, 'Ewy nie ma na liście Ani');
select pg_temp.check(therapist_clients()->'settings' = '{"regularFrom": 5, "shareNotes": false}'::jsonb
  and (therapist_clients()->>'canSeeNotes')::boolean and (therapist_clients()->>'canEditShare')::boolean, 'ustawienia domyślne: stały od 5 wizyt, notatki tylko dla Ani');
select pg_temp.check((pg_temp.cl(:'ALA')->>'regular')::boolean and not (pg_temp.cl(:'OLA')->>'regular')::boolean, 'Ala stała klientka (5 wizyt), Ola nie');
select pg_temp.check(therapist_clients()->'clients'->0->>'clientId' = :'ALA', 'stali klienci na górze listy');

-- ===== (b) próg stałego klienta
select pg_temp.check(therapist_save_client_prefs('{"regularFrom": 6}') = '{"regularFrom": 6, "shareNotes": false}'::jsonb, 'Ania: stały klient od 6 wizyt');
select pg_temp.check(not (pg_temp.cl(:'ALA')->>'regular')::boolean and (therapist_clients()->'settings'->>'regularFrom')::int = 6, 'przy progu 6 Ala nie jest jeszcze stała');
select pg_temp.check((therapist_save_client_prefs('{"regularFrom": "5"}')->>'regularFrom')::int = 5, 'liczba jako tekst z pola formularza przechodzi');
select pg_temp.expect_error($q$select therapist_save_client_prefs('{"regularFrom": 0}')$q$, 'od 1 do 100', 'próg 0 odrzucony');
select pg_temp.expect_error($q$select therapist_save_client_prefs('{"regularFrom": 101}')$q$, 'od 1 do 100', 'próg 101 odrzucony');
select pg_temp.expect_error($q$select therapist_save_client_prefs('{"regularFrom": "abc"}')$q$, 'od 1 do 100', 'próg „abc” odrzucony');
select pg_temp.check((pg_temp.cl(:'ALA')->>'regular')::boolean, 'po powrocie do 5 Ala znów stała');

-- ===== (c) notatki
select therapist_client_note(jsonb_build_object('clientId', :'ALA', 'note', '  Woli mocny masaż, uczulenie na lawendę  ')) as r \gset
select pg_temp.check(:'r'::jsonb->>'note' = 'Woli mocny masaż, uczulenie na lawendę' and :'r'::jsonb->>'updatedAt' is not null and :'r'::jsonb->>'clientId' = :'ALA', 'notatka zapisana i przycięta');
select pg_temp.check(pg_temp.cl(:'ALA')->>'note' = 'Woli mocny masaż, uczulenie na lawendę' and pg_temp.cl(:'ALA')->>'noteUpdatedAt' is not null and pg_temp.cl(:'OLA')->>'note' is null, 'notatka na liście przy Ali, Ola bez notatki');
select pg_temp.expect_error(format('select therapist_client_note(%L)', jsonb_build_object('clientId', :'EWA', 'note', 'X')), 'nie miała wizyty', 'notatka o osobie, która nie była u Ani, odrzucona');
select pg_temp.expect_error(format('select therapist_client_note(%L)', jsonb_build_object('clientId', :'ALA', 'note', repeat('a', 2001))), 'najwyżej 2000', 'notatka 2001 znaków odrzucona');
select pg_temp.check(therapist_client_note(jsonb_build_object('clientId', :'ALA', 'note', repeat('a', 2000)))->>'note' = repeat('a', 2000), 'notatka 2000 znaków przechodzi');
select therapist_client_note(jsonb_build_object('clientId', :'ALA', 'note', '   ')) as r2 \gset
select pg_temp.check(:'r2'::jsonb->>'note' is null and pg_temp.cl(:'ALA')->>'note' is null and pg_temp.cl(:'ALA')->>'noteUpdatedAt' is null, 'pusta notatka kasuje wpis');
select therapist_client_note(jsonb_build_object('clientId', :'ALA', 'note', 'Woli mocny masaż')) as r3 \gset

-- ===== (d) właściciel: lista tak, notatki tylko gdy Ania pozwoli
set test.uid = :'OWNER';
select pg_temp.check(jsonb_array_length(therapist_clients(jsonb_build_object('id', :'ta'))->'clients') = 2
  and not (therapist_clients(jsonb_build_object('id', :'ta'))->>'canSeeNotes')::boolean
  and not (therapist_clients(jsonb_build_object('id', :'ta'))->>'canEditShare')::boolean, 'właściciel widzi klientki Ani, bez notatek i bez przełącznika');
select pg_temp.check(pg_temp.cl(:'ALA', jsonb_build_object('id', :'ta'))->>'note' is null and pg_temp.cl(:'ALA', jsonb_build_object('id', :'ta'))->>'noteUpdatedAt' is null, 'notatka Ani ukryta przed właścicielem');
select pg_temp.expect_error(format('select therapist_client_note(%L)', jsonb_build_object('id', :'ta', 'clientId', :'ALA', 'note', 'X')), 'nie udostępnia', 'właściciel nie dopisze notatki bez zgody Ani');
select pg_temp.expect_error(format('select therapist_save_client_prefs(%L)', jsonb_build_object('id', :'ta', 'shareNotes', true)), 'Tylko masażysta', 'właściciel nie włączy sobie notatek Ani');
select pg_temp.check(therapist_save_client_prefs(jsonb_build_object('id', :'ta', 'regularFrom', 4)) = '{"regularFrom": 4, "shareNotes": false}'::jsonb, 'właściciel ustawia próg stałego klienta u Ani');
set test.uid = :'ANIA';
select pg_temp.check(therapist_save_client_prefs('{"shareNotes": true}') = '{"regularFrom": 4, "shareNotes": true}'::jsonb, 'Ania udostępnia notatki właścicielowi (próg zostaje)');
select pg_temp.expect_error($q$select therapist_save_client_prefs('{"shareNotes": "tak"}')$q$, 'tak albo nie', 'przełącznik jako tekst odrzucony');
set test.uid = :'OWNER';
select pg_temp.check((therapist_clients(jsonb_build_object('id', :'ta'))->>'canSeeNotes')::boolean
  and pg_temp.cl(:'ALA', jsonb_build_object('id', :'ta'))->>'note' = 'Woli mocny masaż', 'po zgodzie właściciel czyta notatkę');
select therapist_client_note(jsonb_build_object('id', :'ta', 'clientId', :'OLA', 'note', 'Pierwsza wizyta z polecenia')) as r4 \gset
set test.uid = :'ANIA';
select pg_temp.check(pg_temp.cl(:'OLA')->>'note' = 'Pierwsza wizyta z polecenia', 'notatkę właściciela widzi Ania');
select therapist_save_client_prefs('{"shareNotes": false, "regularFrom": 5}') as r5 \gset
set test.uid = :'OWNER';
select pg_temp.check(pg_temp.cl(:'OLA', jsonb_build_object('id', :'ta'))->>'note' is null, 'po cofnięciu zgody właściciel znów nie widzi notatek');

-- ===== (e) granice
set test.uid = :'DAREK';
select pg_temp.expect_error(format('select therapist_clients(%L)', jsonb_build_object('id', :'ta')), 'tylko swój', 'Darek nie zajrzy do klientek Ani');
select pg_temp.expect_error(format('select therapist_client_note(%L)', jsonb_build_object('id', :'ta', 'clientId', :'ALA', 'note', 'X')), 'tylko swój', 'Darek nie dopisze notatki u Ani');
select pg_temp.expect_error(format('select therapist_save_client_prefs(%L)', jsonb_build_object('id', :'ta', 'regularFrom', 2)), 'tylko swój', 'Darek nie zmieni progu Ani');
select pg_temp.check(jsonb_array_length(therapist_clients()->'clients') = 1 and (pg_temp.cl(:'EWA')->>'visits')::int = 2 and not (pg_temp.cl(:'EWA')->>'regular')::boolean, 'Darek widzi tylko Ewę (2 wizyty, nie stała)');
set test.uid = :'ALA';
select pg_temp.expect_error('select therapist_clients()', 'nie jest kontem masażysty', 'klientka nie ma listy klientów');
select pg_temp.expect_error($q$select therapist_save_client_prefs('{"regularFrom": 1}')$q$, 'nie jest kontem masażysty', 'klientka nie zmieni progu');
select pg_temp.expect_error('select * from provider_client_notes', 'permission denied', 'zalogowany nie czyta tabeli notatek wprost');
select pg_temp.expect_error('select * from provider_client_prefs', 'permission denied', 'zalogowany nie czyta tabeli ustawień wprost');
reset role; reset test.uid; set role anon;
select pg_temp.expect_error('select therapist_clients()', 'permission denied', 'niezalogowany: brak dostępu do listy');
select pg_temp.expect_error($q$select therapist_client_note('{}')$q$, 'permission denied', 'niezalogowany: brak dostępu do notatek');
select pg_temp.expect_error($q$select therapist_save_client_prefs('{}')$q$, 'permission denied', 'niezalogowany: brak dostępu do ustawień');
reset role; set role authenticated;

-- ===== (f) szukanie i filtr stałych
set test.uid = :'ANIA';
select pg_temp.check(jsonb_array_length(therapist_clients('{"q": "ala"}')->'clients') = 1 and therapist_clients('{"q": "ala"}')->'clients'->0->>'clientId' = :'ALA'
  and (therapist_clients('{"q": "ala"}')->>'total')::int = 1, 'szukanie po imieniu bez względu na wielkość liter');
select pg_temp.check(jsonb_array_length(therapist_clients('{"q": "600 100"}')->'clients') = 1 and therapist_clients('{"q": "600 100"}')->'clients'->0->>'clientId' = :'ALA', 'szukanie po telefonie');
select pg_temp.check(jsonb_array_length(therapist_clients('{"q": "kot"}')->'clients') = 1 and therapist_clients('{"q": "kot"}')->'clients'->0->>'clientId' = :'OLA', 'szukanie po nazwisku');
select pg_temp.check(jsonb_array_length(therapist_clients('{"q": "nikt"}')->'clients') = 0 and (therapist_clients('{"q": "nikt"}')->>'total')::int = 0, 'brak trafień: pusta lista');
select pg_temp.check(jsonb_array_length(therapist_clients('{"q": "%"}')->'clients') = 0, 'znak % nie jest wieloznacznikiem');
select pg_temp.check(jsonb_array_length(therapist_clients('{"only": "regular"}')->'clients') = 1 and therapist_clients('{"only": "regular"}')->'clients'->0->>'clientId' = :'ALA'
  and (therapist_clients('{"only": "regular"}')->>'total')::int = 1, 'filtr: tylko stali');
select pg_temp.check(jsonb_array_length(therapist_clients('{"q": " ", "only": "all"}')->'clients') = 2, 'puste szukanie i inny filtr = cała lista');

-- ===== (g) M5: galeria, certyfikaty, specjalizacje, języki
select ('providers/' || :'ta' || '/g-1.jpg') as g1, ('providers/' || :'ta' || '/g-2.jpg') as g2, ('providers/' || :'ta' || '/cert-1.jpg') as c1,
       ('providers/' || :'td' || '/x.jpg') as foreign_photo \gset
select therapist_save_profile(jsonb_build_object('gallery', jsonb_build_array(:'g1', :'g2', :'g1'))) as r6 \gset
select pg_temp.check(:'r6'::jsonb->'gallery' = jsonb_build_array(:'g1', :'g2'), 'galeria: 2 zdjęcia, duplikat pominięty');
select pg_temp.check(pg_temp.th(:'ta')->'gallery' = jsonb_build_array(:'g1', :'g2') and pg_temp.th(:'td')->'gallery' = '[]'::jsonb, 'galeria w katalogu dla klientów, u Darka pusta');
select pg_temp.expect_error(format('select therapist_save_profile(%L)', jsonb_build_object('gallery', jsonb_build_array(:'foreign_photo'))), 'Nieprawidłowe zdjęcie', 'zdjęcie z cudzego folderu w galerii odrzucone');
select pg_temp.expect_error(format('select therapist_save_profile(%L)', jsonb_build_object('gallery', (select jsonb_agg('providers/' || :'ta' || '/f' || i || '.jpg') from generate_series(1, 31) i))), 'Najwyżej 30', '31 zdjęć w galerii odrzucone');
select pg_temp.expect_error($q$select therapist_save_profile('{"gallery": "x"}')$q$, 'lista', 'galeria musi być listą');
-- certyfikaty
select therapist_save_profile(jsonb_build_object('certificates', jsonb_build_array(
  jsonb_build_object('name', ' Masaż tkanek głębokich ', 'year', 2019, 'photo', :'c1'),
  jsonb_build_object('name', 'Kurs lomi lomi', 'year', '2021'),
  jsonb_build_object('name', 'Pierwsza pomoc', 'year', null, 'photo', '')))) as r7 \gset
select pg_temp.check(:'r7'::jsonb->'certificates' = jsonb_build_array(
  jsonb_build_object('name', 'Masaż tkanek głębokich', 'year', 2019, 'photo', :'c1'),
  jsonb_build_object('name', 'Kurs lomi lomi', 'year', 2021, 'photo', null),
  jsonb_build_object('name', 'Pierwsza pomoc', 'year', null, 'photo', null)), 'certyfikaty: nazwa przycięta, rok z tekstu, puste zdjęcie = brak');
select pg_temp.check(jsonb_array_length(pg_temp.th(:'ta')->'certificates') = 3 and pg_temp.th(:'ta')->'certificates'->0->>'photo' = :'c1', 'certyfikaty w katalogu');
select pg_temp.expect_error($q$select therapist_save_profile('{"certificates": [{"name": "Stary", "year": 1900}]}')$q$, 'Rok certyfikatu', 'rok 1900 odrzucony');
select pg_temp.expect_error(format('select therapist_save_profile(%L)', jsonb_build_object('certificates', jsonb_build_array(jsonb_build_object('name', 'Za rok',
  'year', extract(year from now() at time zone 'Europe/Warsaw')::int + 2)))), 'Rok certyfikatu', 'rok za 2 lata odrzucony');
select pg_temp.check(therapist_save_profile(jsonb_build_object('certificates', jsonb_build_array(jsonb_build_object('name', 'Nowy', 'year', extract(year from now() at time zone 'Europe/Warsaw')::int + 1))))
  ->'certificates'->0->>'year' = (extract(year from now() at time zone 'Europe/Warsaw')::int + 1)::text, 'rok przyszły (kurs w toku) przechodzi');
select pg_temp.expect_error($q$select therapist_save_profile('{"certificates": [{"name": "Rok", "year": "abc"}]}')$q$, 'Rok certyfikatu', 'rok „abc” odrzucony');
select pg_temp.expect_error(format('select therapist_save_profile(%L)', jsonb_build_object('certificates', jsonb_build_array(jsonb_build_object('name', repeat('a', 81))))), 'od 1 do 80', 'nazwa 81 znaków odrzucona');
select pg_temp.expect_error($q$select therapist_save_profile('{"certificates": [{"name": "  "}]}')$q$, 'od 1 do 80', 'certyfikat bez nazwy odrzucony');
select pg_temp.expect_error(format('select therapist_save_profile(%L)', jsonb_build_object('certificates', jsonb_build_array(jsonb_build_object('name', 'X', 'photo', :'foreign_photo')))), 'Nieprawidłowe zdjęcie', 'zdjęcie certyfikatu z cudzego folderu odrzucone');
select pg_temp.expect_error($q$select therapist_save_profile('{"certificates": [{"name": "X", "photo": "https://zlo.example.com/a.jpg"}]}')$q$, 'Nieprawidłowe zdjęcie', 'obcy adres zdjęcia certyfikatu odrzucony');
select pg_temp.expect_error(format('select therapist_save_profile(%L)', jsonb_build_object('certificates', (select jsonb_agg(jsonb_build_object('name', 'C' || i)) from generate_series(1, 21) i))), 'Najwyżej 20', '21 certyfikatów odrzucone');
select pg_temp.expect_error($q$select therapist_save_profile('{"certificates": {"name": "X"}}')$q$, 'zły format', 'certyfikaty muszą być listą');
select pg_temp.expect_error($q$select therapist_save_profile('{"certificates": ["X"]}')$q$, 'zły format', 'certyfikat musi być obiektem');
select therapist_save_profile(:'r7'::jsonb - 'id' - 'name' - 'bio' - 'about' - 'color' - 'profileBg' - 'photo' - 'cover' - 'gallery' - 'specialties' - 'languages') as r7b \gset
select pg_temp.check(jsonb_array_length(pg_temp.th(:'ta')->'certificates') = 3, 'zapis tego, co funkcja oddała, odtwarza te same 3 certyfikaty');
-- specjalizacje
select pg_temp.check(therapist_save_profile('{"specialties": [" Relaks ", "relaks", "Sport", "RELAKS", "Kobiety w ciąży"]}')->'specialties' = '["Relaks", "Sport", "Kobiety w ciąży"]'::jsonb, 'specjalizacje: przycięte, duplikaty bez względu na wielkość liter pominięte');
select pg_temp.check(pg_temp.th(:'ta')->'specialties' = '["Relaks", "Sport", "Kobiety w ciąży"]'::jsonb, 'specjalizacje w katalogu');
select pg_temp.expect_error($q$select therapist_save_profile('{"specialties": ["A"]}')$q$, 'od 2 do 40', 'specjalizacja 1 znak odrzucona');
select pg_temp.expect_error(format('select therapist_save_profile(%L)', jsonb_build_object('specialties', jsonb_build_array(repeat('a', 41)))), 'od 2 do 40', 'specjalizacja 41 znaków odrzucona');
select pg_temp.expect_error(format('select therapist_save_profile(%L)', jsonb_build_object('specialties', (select jsonb_agg('Spec ' || i) from generate_series(1, 16) i))), 'Najwyżej 15', '16 specjalizacji odrzucone');
select pg_temp.check(jsonb_array_length(therapist_save_profile(jsonb_build_object('specialties', (select jsonb_agg('Spec ' || i) from generate_series(1, 15) i)))->'specialties') = 15, '15 specjalizacji przechodzi');
select pg_temp.expect_error($q$select therapist_save_profile('{"specialties": "Relaks"}')$q$, 'zły format', 'specjalizacje muszą być listą');
select pg_temp.expect_error($q$select therapist_save_profile('{"specialties": [1]}')$q$, 'zły format', 'specjalizacja musi być tekstem');
-- języki
select pg_temp.check(therapist_save_profile('{"languages": ["pl", "en", "PL"]}')->'languages' = '["pl", "en"]'::jsonb, 'języki: pl i en, duplikat pominięty');
select pg_temp.check(pg_temp.th(:'ta')->'languages' = '["pl", "en"]'::jsonb, 'języki w katalogu');
select pg_temp.expect_error($q$select therapist_save_profile('{"languages": ["pl", "xx"]}')$q$, 'Nieznany język: xx', 'nieznany kod języka odrzucony');
select pg_temp.expect_error($q$select therapist_save_profile('{"languages": "pl"}')$q$, 'zły format', 'języki muszą być listą');
-- zapis bez tych kluczy ich nie rusza; null i pusta lista czyszczą
select therapist_save_profile('{"bio": "Masaż z sercem"}') as r8 \gset
select pg_temp.check(pg_temp.th(:'ta')->'gallery' = jsonb_build_array(:'g1', :'g2') and jsonb_array_length(pg_temp.th(:'ta')->'certificates') = 3
  and jsonb_array_length(pg_temp.th(:'ta')->'specialties') = 15 and pg_temp.th(:'ta')->'languages' = '["pl", "en"]'::jsonb and pg_temp.th(:'ta')->>'bio' = 'Masaż z sercem',
  'zapis ze starszej aplikacji nie rusza galerii, certyfikatów, specjalizacji i języków');
select pg_temp.check(therapist_save_profile('{"specialties": null}')->'specialties' = '[]'::jsonb and pg_temp.th(:'ta')->'specialties' = '[]'::jsonb, 'null czyści specjalizacje');
select pg_temp.check(therapist_save_profile('{"certificates": []}')->'certificates' = '[]'::jsonb, 'pusta lista czyści certyfikaty');
select therapist_save_profile(jsonb_build_object('specialties', '["Relaks", "Sport"]'::jsonb, 'certificates', jsonb_build_array(jsonb_build_object('name', 'Masaż tkanek głębokich', 'year', 2019, 'photo', :'c1')))) as r9 \gset
-- właściciel za masażystę, cudzy profil
set test.uid = :'OWNER';
select pg_temp.check(therapist_save_profile(jsonb_build_object('id', :'td', 'languages', jsonb_build_array('pl', 'ru')))->'languages' = '["pl", "ru"]'::jsonb, 'właściciel ustawia języki Darka');
set test.uid = :'DAREK';
select pg_temp.expect_error(format('select therapist_save_profile(%L)', jsonb_build_object('id', :'ta', 'languages', '["pl"]'::jsonb)), 'tylko swój', 'Darek nie zmieni języków Ani');
reset role; reset test.uid; set role anon;
select pg_temp.check(pg_temp.th(:'ta')->'gallery' = jsonb_build_array(:'g1', :'g2') and jsonb_array_length(pg_temp.th(:'ta')->'certificates') = 1
  and pg_temp.th(:'ta')->'specialties' = '["Relaks", "Sport"]'::jsonb and pg_temp.th(:'ta')->'languages' = '["pl", "en"]'::jsonb
  and pg_temp.th(:'td')->'languages' = '["pl", "ru"]'::jsonb, 'katalog bez logowania pokazuje galerię, certyfikaty, specjalizacje i języki');
select pg_temp.expect_error($q$select therapist_save_profile('{"languages": ["pl"]}')$q$, 'permission denied', 'niezalogowany nie zmieni profilu');
reset role; reset test.uid;

-- ===== (h) sprzątanie zdjęć: galeria i certyfikaty są „w użyciu”
\c - postgres
\ir _helpers.sql
insert into storage.objects (bucket_id, name, created_at) values
  ('media', :'g1', now() - interval '2 days'),
  ('media', :'c1', now() - interval '2 days'),
  ('media', 'providers/' || :'ta' || '/stare.jpg', now() - interval '2 days'),
  ('media', 'providers/' || :'ta' || '/nowe.jpg', now());
\c - tester
\ir _helpers.sql
create function pg_temp.cl(p_client uuid, p jsonb default '{}') returns jsonb language sql as $$
  select c from jsonb_array_elements(therapist_clients(p)->'clients') c where c->>'clientId' = p_client::text $$;
set role authenticated; set test.uid = :'ANIA';
select pg_temp.check(therapist_unused_photos() = jsonb_build_array('providers/' || :'ta' || '/stare.jpg'), 'do skasowania tylko stare zdjęcie bez użycia: galeria, certyfikat i świeży plik zostają');

-- ===== usunięte konto klientki zabiera notatki o niej
set test.uid = :'OLA';
select delete_my_account();
set test.uid = :'ANIA';
select pg_temp.check(jsonb_array_length(therapist_clients()->'clients') = 1 and pg_temp.cl(:'ALA')->>'note' = 'Woli mocny masaż', 'po usunięciu konta Oli lista Ani ma tylko Alę z notatką');
reset role; reset test.uid;

\c - postgres
\ir _helpers.sql
select pg_temp.check(not exists (select 1 from provider_client_notes where client_id = :'OLA') and exists (select 1 from provider_client_notes where client_id = :'ALA'), 'notatka o usuniętym koncie znika, reszta zostaje');
select pg_temp.check(not has_function_privilege('anon', 'therapist_clients(jsonb)', 'execute') and has_function_privilege('authenticated', 'therapist_clients(jsonb)', 'execute')
  and not has_function_privilege('anon', 'therapist_client_note(jsonb)', 'execute') and has_function_privilege('authenticated', 'therapist_save_client_prefs(jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'languages_allowed()', 'execute') and not has_function_privilege('authenticated', 'profile_certificates(jsonb, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'profile_specialties(jsonb)', 'execute') and not has_function_privilege('authenticated', 'profile_languages(jsonb)', 'execute')
  and not has_table_privilege('authenticated', 'provider_client_notes', 'select') and not has_table_privilege('anon', 'provider_client_prefs', 'select'),
  'uprawnienia: funkcje tylko dla zalogowanych, pomocnicze i tabele niedostępne z aplikacji');
