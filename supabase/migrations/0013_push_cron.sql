-- 0013: harmonogram powiadomień na serwerze Supabase.
-- pg_net — wysyłka HTTP z bazy (do Expo Push), pg_cron — co 2 minuty krok push_tick()
-- (automaty → kampanie → wysyłka partiami → odpowiedzi Expo). Lokalnie (testy) dodatków nie ma — wtedy nic się nie dzieje.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net')
     and exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_net with schema extensions;
    create extension if not exists pg_cron;
    perform cron.schedule('zapiecek-push', '*/2 * * * *', 'select public.push_tick()');
  end if;
end $$;
