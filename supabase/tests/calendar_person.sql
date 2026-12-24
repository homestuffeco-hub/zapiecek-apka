-- Testy migracji 0095, część 7: po usunięciu konta miniona wizyta zostaje w kalendarzu Google bez imienia i telefonu.
\ir _helpers.sql
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now(), '{}'),
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Alicja Nowak"}'),
  ('00000000-0000-0000-0000-00000000c002', 'ola@example.com', now(), '{"full_name": "Ola Bąk"}');
update profiles set phone = '+48600100200' where id = '00000000-0000-0000-0000-00000000c001';
update profiles set phone = '+48600100300' where id = '00000000-0000-0000-0000-00000000c002';
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set ALA '00000000-0000-0000-0000-00000000c001'
\set OLA '00000000-0000-0000-0000-00000000c002'
select md5('zapiecek:t-ania')::uuid as ta \gset
update locations set settings = jsonb_set(coalesce(settings, '{}'), '{massage}', '{"breakMin": 0}');
select pg_temp.next_dow(3) + 7 as d \gset
delete from availability_rules where provider_id = :'ta';
insert into provider_shifts (provider_id, during) values (:'ta', tstzrange(pg_temp.at(:'d'::date, '08:00'), pg_temp.at(:'d'::date, '20:00'), '[)'));
select s.id as sv, v.id as v1 from services s join service_variants v on v.service_id = s.id where s.category = 'masaz' and s.active and v.active order by s.sort, v.duration_minutes limit 1 \gset
select (array_agg(id order by name))[1] as room1 from resources where kind = 'massage_room' \gset
update providers set all_services = true where id = :'ta';
-- przesuwa wizytę o tyle dni wstecz
create function public.t_back(p uuid, p_days int) returns void language sql security definer as $f$
  update resource_reservations set active = false, during = tstzrange(now() - make_interval(days => p_days, hours => 1), now() - make_interval(days => p_days), '[)') where booking_id = p $f$;
-- zapisuje w pamięci wpisów wszystko, co kolejka wysłałaby do Google, i czyści kolejkę
create function public.t_synced() returns int language plpgsql security definer as $f$
declare o jsonb; n int := 0;
begin
  for o in select x from jsonb_array_elements(calendar_claim(100)->'ops') x loop
    if o->>'op' = 'upsert' then
      insert into calendar_events (calendar_id, event_id, kind, ref, hash) values (o->>'calendarId', o->>'eventId', o->>'kind', (o->>'ref')::uuid, o->>'hash')
        on conflict (calendar_id, event_id) do update set hash = excluded.hash;
      n := n + 1;
    end if;
  end loop;
  delete from calendar_jobs;
  return n;
end $f$;
create function public.t_job(p uuid) returns boolean language sql security definer as 'select exists (select 1 from calendar_jobs where kind = ''booking'' and ref = p)';
-- co kolejka wysłałaby teraz do Google dla tej wizyty
create function public.t_op(p uuid) returns jsonb language sql security definer as $f$
  update calendar_jobs set run_after = now();
  select coalesce((select x from jsonb_array_elements(calendar_claim(100)->'ops') x where (x->>'ref')::uuid = p limit 1), '{}') $f$;
-- to samo dla wszystkich kalendarzy tej wizyty: [ile, ile z imieniem albo telefonem]
create function public.t_left(p uuid, p_like text) returns int[] language sql security definer as $f$
  update calendar_jobs set run_after = now();
  select array[count(*), count(*) filter (where x::text ~ p_like)]::int[] from jsonb_array_elements(calendar_claim(100)->'ops') x where (x->>'ref')::uuid = p $f$;
create function public.t_forget(p uuid) returns void language sql security definer as 'delete from calendar_events where ref = p';
create function public.t_set(p uuid, p_name text) returns void language sql security definer as 'update bookings set booked_for_name = p_name where id = p';
create function public.t_note(p uuid) returns void language sql security definer as 'update bookings set staff_note = ''Dzwonić po 17'', client_id = client_id where id = p';
grant execute on function public.t_back(uuid, int), public.t_synced(), public.t_job(uuid), public.t_op(uuid), public.t_left(uuid, text), public.t_forget(uuid), public.t_set(uuid, text), public.t_note(uuid) to public;

\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'OWNER';
select admin_save_calendar('{"calendarId": "zapiecek@example.com"}') is not null as x \gset
select admin_set_therapist_calendar(:'ta', 'ania.kalendarz@example.com') is not null as x \gset
set test.uid = :'ALA';
select book_appointment(:'sv', :'room1', :'ta', pg_temp.at(:'d'::date, '09:00'), '{}', null, :'v1') as b1 \gset
select book_appointment(:'sv', :'room1', :'ta', pg_temp.at(:'d'::date, '11:00'), '{}', null, :'v1') as b2 \gset
select book_appointment(:'sv', :'room1', :'ta', pg_temp.at(:'d'::date, '13:00'), '{}', null, :'v1') as b3 \gset
set test.uid = :'OLA';
select book_appointment(:'sv', :'room1', :'ta', pg_temp.at(:'d'::date, '15:00'), '{}', null, :'v1') as b4 \gset
select t_back(:'b1', 40), t_back(:'b2', 41), t_back(:'b4', 42) \gset
select t_synced() as n \gset
select pg_temp.check(:n = 8, 'na start: cztery wizyty w kalendarzu Zapiecka i masażystki (' || :n || ')');
select t_forget(:'b2') is null as x \gset

-- ---------- zwykłe zmiany nie dokładają pracy ----------
select t_note(:'b1') is null as x \gset
select pg_temp.check(not t_job(:'b1'), 'notatka obsługi nie odświeża kalendarza');
select t_set(:'b1', 'Alicja Nowak-Lis') is null as x \gset
select pg_temp.check(t_op(:'b1')->'event'->>'description' like '%Alicja Nowak-Lis%', 'poprawione nazwisko trafia do wpisu, który już jest w kalendarzu');
select t_synced() is null as x \gset

-- ---------- klientka sama usuwa konto ----------
set test.uid = :'ALA';
select delete_my_account();
select pg_temp.check(t_job(:'b1'), 'usunięcie konta: miniona wizyta czeka na poprawienie w kalendarzu');
select t_op(:'b1') as op1 \gset
select pg_temp.check((:'op1'::jsonb)->>'op' = 'upsert' and (:'op1'::jsonb)->>'eventId' = 'kb' || replace(:'b1', '-', ''), 'ten sam wpis, poprawiony, a nie nowy');
select pg_temp.check((:'op1'::jsonb)::text not like '%Alicja%' and (:'op1'::jsonb)::text not like '%Nowak%' and (:'op1'::jsonb)::text not like '%600100200%'
  and (:'op1'::jsonb)->'event'->>'description' like 'Klient: Gość%', 'we wpisie nie ma już imienia ani telefonu');
select pg_temp.check(t_left(:'b1', '(Alicja|Nowak|Lis|600100200)') = array[2, 0], 'oba kalendarze, Zapiecka i masażystki: bez imienia i telefonu');
select pg_temp.check(not t_job(:'b2'), 'stara wizyta, której nie ma w kalendarzu, nie dostaje nowego wpisu');
select pg_temp.check(t_op(:'b3')->>'op' = 'delete', 'przyszła wizyta znika z kalendarza, jak dotąd');

-- ---------- konto usunięte poza aplikacją (np. na prośbę) ----------
\c - postgres
\ir _helpers.sql
delete from auth.users where id = :'OLA';
select t_op(:'b4') as op4 \gset
select pg_temp.check((:'op4'::jsonb)->>'op' = 'upsert' and (:'op4'::jsonb)::text not like '%Ola%' and (:'op4'::jsonb)::text not like '%600100300%', 'drugi sposób usunięcia konta też czyści wpis');

-- ---------- błąd kalendarza nie zatrzymuje usuwania konta ----------
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ('00000000-0000-0000-0000-00000000c003', 'ewa@example.com', now(), '{"full_name": "Ewa Zielińska"}');
update bookings set client_id = '00000000-0000-0000-0000-00000000c003' where id = :'b4';
alter table calendar_jobs rename to calendar_jobs_off;
delete from auth.users where id = '00000000-0000-0000-0000-00000000c003';
select pg_temp.check((select client_id is null from bookings where id = :'b4'), 'zepsuta kolejka kalendarza nie blokuje usunięcia konta');
alter table calendar_jobs_off rename to calendar_jobs;
set role authenticated;
select pg_temp.expect_error($q$select calendar_on_booking_person()$q$, 'denied', 'funkcja wewnętrzna niedostępna');
