-- 0011: ustawienia klienta zapisane w bazie — przełączniki promocji (push / SMS / e-mail) z historią zmian i datą
-- oraz powiadomienia o nowych wydarzeniach. Przy zakładaniu konta zapisujemy to, co klient zostawił w formularzu.

-- Profil przy rejestracji + ustawienia z formularza (metadane konta: {"consents": {"marketing_push": true, …}}).
create or replace function handle_auth_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, email, full_name)
  values (new.id, new.email, nullif(btrim(coalesce(new.raw_user_meta_data->>'full_name', '')), ''))
  on conflict (id) do update set email = excluded.email;
  if tg_op = 'INSERT' and jsonb_typeof(new.raw_user_meta_data->'consents') = 'object' then
    insert into consents (user_id, kind, granted, document_version)
    select new.id, k::consent_kind, (new.raw_user_meta_data->'consents'->>k)::boolean, 'v1-rejestracja'
    from jsonb_object_keys(new.raw_user_meta_data->'consents') as k
    where k in ('marketing_push', 'marketing_sms', 'marketing_email')
      and jsonb_typeof(new.raw_user_meta_data->'consents'->k) = 'boolean';
  end if;
  -- Start aplikacji: pierwsze konto z potwierdzonym e-mailem zostaje właścicielem (admin).
  -- Przy sprzedaży innym salonom zastąpić zaproszeniami właścicieli (wielodostępność).
  if new.email_confirmed_at is not null and not exists (select 1 from profiles where role = 'admin') then
    update profiles set role = 'admin' where id = new.id;
  end if;
  return new;
end;
$$;

-- Moje ustawienia: ostatnia decyzja dla każdej zgody (brak wpisu = null) i powiadomienia o wydarzeniach.
create or replace function app_my_settings() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when auth.uid() is null then null else jsonb_build_object(
    'consents', (
      select coalesce(jsonb_object_agg(x.kind, x.granted), '{}'::jsonb) from (
        select distinct on (c.kind) c.kind::text as kind, c.granted
        from consents c
        where c.user_id = auth.uid() and c.kind in ('marketing_push', 'marketing_sms', 'marketing_email')
        order by c.kind, c.created_at desc, c.id desc) x),
    'notify', (
      select jsonb_build_object('events', coalesce(np.events, true))
      from (select 1) one left join notification_preferences np on np.user_id = auth.uid())
  ) end;
$$;

-- Każda zmiana to nowy wpis z datą (historia decyzji).
create or replace function set_my_consent(p_kind text, p_granted boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Zaloguj się'; end if;
  if p_kind is null or p_kind not in ('marketing_push', 'marketing_sms', 'marketing_email') then raise exception 'Nieznane ustawienie.'; end if;
  if p_granted is null then raise exception 'Brak wartości.'; end if;
  insert into consents (user_id, kind, granted, document_version) values (auth.uid(), p_kind::consent_kind, p_granted, 'v1');
end;
$$;

create or replace function set_my_notification(p_key text, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Zaloguj się'; end if;
  if p_key is distinct from 'events' then raise exception 'Nieznane ustawienie.'; end if;
  if p_on is null then raise exception 'Brak wartości.'; end if;
  insert into notification_preferences (user_id, events) values (auth.uid(), p_on)
  on conflict (user_id) do update set events = excluded.events;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array['app_my_settings()', 'set_my_consent(text, boolean)', 'set_my_notification(text, boolean)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
-- handle_auth_user: create or replace zachowuje uprawnienia z 0005 (niedostępna z API).
