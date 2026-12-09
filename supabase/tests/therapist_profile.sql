-- Testy migracji 0024: profil masażysty (opis, kolor, zdjęcia) i kosz „media” w Storage.
\ir _helpers.sql
insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now());
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Ala Nowak"}'),
  ('00000000-0000-0000-0000-00000000d001', 'ania@example.com', now(), '{"full_name": "Ania"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set A '00000000-0000-0000-0000-00000000c001'
\set ANIA '00000000-0000-0000-0000-00000000d001'
select md5('zapiecek:t-ania')::uuid as tania, md5('zapiecek:t-siergiej')::uuid as tsier \gset
create function public.t_prov(p uuid) returns providers language sql security definer as 'select * from providers where id = p';
create function public.t_objects() returns bigint language sql security definer as 'select count(*) from storage.objects';

\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'OWNER';
select admin_link_therapist_account(:'tania', 'ania@example.com') as x \gset

-- ===== Masażystka opisuje siebie =====
set test.uid = :'ANIA';
select therapist_save_profile(jsonb_build_object('bio', 'Masaż relaksacyjny i gorące kamienie', 'about', 'Pracuję od 10 lat. Lubię ciszę i ciepły olej.',
  'color', '#c97b84', 'photoPath', 'providers/' || :'tania' || '/p-1.jpg', 'coverPath', 'providers/' || :'tania' || '/c-1.jpg')) as r \gset
select pg_temp.check((select about like 'Pracuję od 10 lat%' and color = '#C97B84' and photo_path = 'providers/' || :'tania' || '/p-1.jpg' from t_prov(:'tania')),
  'masażystka zapisuje swój opis, kolor i zdjęcia');
select pg_temp.check((select t->>'about' like 'Pracuję%' and t->>'photo' like 'providers/%/p-1.jpg' and t->>'cover' like '%/c-1.jpg'
  from jsonb_array_elements(app_catalog()->'therapists') t where t->>'id' = :'tania'), 'katalog dla klientów pokazuje opis i zdjęcia');
select therapist_save_profile('{"color": "#3F8C8C"}') as r2 \gset
select pg_temp.check((select color = '#3F8C8C' and about like 'Pracuję%' and bio like 'Masaż relaks%' from t_prov(:'tania')), 'zapis jednego pola nie kasuje reszty');
select therapist_save_profile('{"photoPath": null}') as r3 \gset
select pg_temp.check((select photo_path is null and cover_path is not null from t_prov(:'tania')), 'usunięcie zdjęcia');
select pg_temp.expect_error(format('select therapist_save_profile(%L)', jsonb_build_object('id', :'tsier', 'bio', 'X')), 'tylko swój profil', 'cudzego profilu nie zmieni');
select pg_temp.expect_error(format('select therapist_save_profile(%L)', jsonb_build_object('photoPath', 'providers/' || :'tsier' || '/p.jpg')), 'Nieprawidłowe zdjęcie', 'zdjęcie z cudzego folderu odrzucone');
select pg_temp.expect_error($q$select therapist_save_profile('{"photoPath": "https://zlo.example.com/x.jpg"}')$q$, 'Nieprawidłowe zdjęcie', 'obcy adres zdjęcia odrzucony');
select pg_temp.expect_error(format('select therapist_save_profile(%L)', jsonb_build_object('about', repeat('x', 2001))), 'za długi', 'opis „o mnie” max 2000 znaków');
select pg_temp.expect_error($q$select therapist_save_profile('{"color": "red"}')$q$, 'Wybierz kolor', 'kolor tylko w formacie #RRGGBB');
select pg_temp.expect_error($q$select therapist_save_profile('{"name": "A"}')$q$, 'od 2 do 40', 'imię za krótkie');

-- ===== Klient i właściciel =====
set test.uid = :'A';
select pg_temp.expect_error($q$select therapist_save_profile('{"bio": "X"}')$q$, 'nie jest kontem masażysty', 'klient nie ma profilu masażysty');
set test.uid = :'OWNER';
select therapist_save_profile(jsonb_build_object('id', :'tsier', 'name', 'Sergiej', 'about', 'Masaż sportowy.')) as r4 \gset
select pg_temp.check((select display_name = 'Sergiej' and about = 'Masaż sportowy.' from t_prov(:'tsier')), 'właściciel poprawia imię i opis masażysty');

-- ===== Storage: kosz „media” =====
reset role; reset test.uid;
select pg_temp.check((select public and 'image/jpeg' = any(allowed_mime_types) from storage.buckets where id = 'media'), 'kosz „media”: publiczny odczyt, tylko zdjęcia');
set role authenticated; set test.uid = :'ANIA';
insert into storage.objects (bucket_id, name) values ('media', 'providers/' || :'tania' || '/p-2.jpg');
select pg_temp.check((select count(*) from storage.objects) = 1, 'masażystka wgrywa zdjęcie do swojego folderu');
select pg_temp.expect_error(format($q$insert into storage.objects (bucket_id, name) values ('media', %L)$q$, 'providers/' || :'tsier' || '/x.jpg'),
  'row-level security', 'do cudzego folderu nie wgra');
select pg_temp.expect_error($q$insert into storage.objects (bucket_id, name) values ('media', 'site/a.jpg')$q$, 'row-level security', 'do zdjęć Zapiecka nie wgra');
set test.uid = :'A';
select pg_temp.expect_error(format($q$insert into storage.objects (bucket_id, name) values ('media', %L)$q$, 'providers/' || :'tania' || '/y.jpg'),
  'row-level security', 'klient nie wgra zdjęcia masażystce');
select pg_temp.check((select count(*) from storage.objects) = 0, 'klient nie widzi cudzych plików przez API');
set test.uid = :'OWNER';
insert into storage.objects (bucket_id, name) values ('media', 'providers/' || :'tsier' || '/p-1.jpg'), ('media', 'site/wpis-1.jpg');
select pg_temp.check((select count(*) from storage.objects) = 3, 'właściciel wgrywa do każdego folderu i do site/');
set test.uid = :'ANIA';
delete from storage.objects where name like 'providers/%';
reset role; reset test.uid;
select pg_temp.check(t_objects() = 2, 'masażystka usuwa tylko swoje pliki');
set role anon;
select pg_temp.expect_error($q$insert into storage.objects (bucket_id, name) values ('media', 'site/b.jpg')$q$, 'row-level security', 'niezalogowany nic nie wgra');
select pg_temp.expect_error($q$select therapist_save_profile('{"bio": "X"}')$q$, 'permission denied', 'niezalogowany nie zmieni profilu');
reset role;
