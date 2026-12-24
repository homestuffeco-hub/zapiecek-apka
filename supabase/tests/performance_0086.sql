-- Test migracji 0086: polityki RLS wołają auth.uid() raz na zapytanie ((select auth.uid())) i każdy klucz obcy ma indeks.
-- Bez 0086 pada: 13 polityk z gołym auth.uid() i 67 kluczy obcych bez indeksu.
\ir _helpers.sql

-- 1. polityki: auth.uid() tylko w postaci (select auth.uid()) — pg_policies pokazuje ją jako "( SELECT auth.uid() AS uid)"
select pg_temp.check((select count(*) from pg_policies
  where schemaname = 'public'
    and (coalesce(qual, '') || coalesce(with_check, '')) ~ 'auth\.uid\(\)'
    and (coalesce(qual, '') || coalesce(with_check, '')) !~ 'SELECT auth\.uid\(\)') = 0,
  'polityki RLS: auth.uid() tylko w (select …)');
select pg_temp.check((select count(*) from pg_policies where schemaname = 'public' and policyname in
  ('own_items', 'own_bookings', 'own_consents', 'own_consents_ins', 'own_feedback', 'own_loyalty',
   'own_prefs', 'own_notifications', 'own_profile', 'own_inbox', 'own_push', 'own_waitlist')) = 12,
  '12 polityk własnych danych jest na miejscu (own_health zniknęła z tabelą w 0097)');
select pg_temp.check((select cmd from pg_policies where schemaname = 'public' and policyname = 'own_consents_ins') = 'INSERT'
  and (select cmd from pg_policies where schemaname = 'public' and policyname = 'own_bookings') = 'SELECT'
  and (select cmd from pg_policies where schemaname = 'public' and policyname = 'own_push') = 'ALL',
  'alter policy nie zmienił rodzaju polecenia');

-- 2. każdy jednokolumnowy klucz obcy w public ma indeks zaczynający się od tej kolumny
select pg_temp.check((select count(*) from pg_constraint c
  where c.contype = 'f' and c.connamespace = 'public'::regnamespace and array_length(c.conkey, 1) = 1
    and not exists (select 1 from pg_index i where i.indrelid = c.conrelid and i.indkey[0] = c.conkey[1])) = 0,
  'każdy klucz obcy ma indeks');
select pg_temp.check((select count(*) from pg_indexes where schemaname = 'public' and indexname in
  ('bookings_settled_by_idx', 'consents_user_id_idx', 'notifications_user_id_idx', 'passes_offer_id_idx', 'vouchers_offer_id_idx')) = 5,
  'indeksy z 0086 istnieją');

-- 3. zachowanie bez zmian: klient widzi tylko własne rezerwacje
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-000000000861', 'a0086@example.com', now()),
  ('00000000-0000-0000-0000-000000000862', 'b0086@example.com', now());
insert into bookings (location_id, client_id, status) values (current_location(), '00000000-0000-0000-0000-000000000861', 'confirmed');
set role authenticated;
set test.uid = '00000000-0000-0000-0000-000000000861';
select pg_temp.check((select count(*) from bookings) = 1, 'klient A widzi tylko swoją rezerwację');
select pg_temp.check((select count(*) from profiles) = 1 and (select id from profiles) = '00000000-0000-0000-0000-000000000861', 'klient A widzi tylko swój profil');
set test.uid = '00000000-0000-0000-0000-000000000862';
select pg_temp.check((select count(*) from bookings) = 0, 'klient B nie widzi cudzej rezerwacji');
reset role;
