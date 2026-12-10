-- 0031 (10.12.2026): ZAKŁADANIE KONTA E-MAILEM Z HASŁEM — od razu aktywne, bez maila potwierdzającego,
-- bez zmiany ustawień w panelu Supabase (decyzja właściciela: „klient sam sobie robi wszystko, żadnych potwierdzeń”).
-- Konto zakłada baza: wiersz w auth.users (hasło jako bcrypt — ten sam format, którego używa Supabase Auth)
-- i tożsamość „email” w auth.identities. Potem aplikacja loguje się zwykłym signInWithPassword.
-- Ochrona: limit 5 kont na godzinę z jednego adresu IP i 60 na godzinę łącznie; adres e-mail tylko raz.

create extension if not exists pgcrypto with schema extensions;

create table if not exists signup_attempts (
  id bigint generated always as identity primary key,
  source_key text,
  created_at timestamptz not null default now()
);
create index if not exists signup_attempts_source on signup_attempts (source_key, created_at);
alter table signup_attempts enable row level security;
revoke all on signup_attempts from anon, authenticated;

-- {email, password, name, consents: {marketing_push…}, ref}
create or replace function register_with_password(p jsonb) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_email text := lower(btrim(coalesce(p->>'email', '')));
  v_pw text := coalesce(p->>'password', '');
  v_name text := btrim(regexp_replace(coalesce(p->>'name', ''), '\s+', ' ', 'g'));
  v_ref text := nullif(upper(regexp_replace(coalesce(p->>'ref', ''), '[^0-9A-Za-z]', '', 'g')), '');
  v_consents jsonb := case when jsonb_typeof(p->'consents') = 'object' then p->'consents' end;
  v_source text := request_source_key();
  v_id uuid := gen_random_uuid();
begin
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 254 then raise exception 'Sprawdź adres e-mail.'; end if;
  if length(v_name) < 2 or length(v_name) > 80 then raise exception 'Wpisz imię i nazwisko.'; end if;
  if length(v_pw) < 8 then raise exception 'Hasło musi mieć co najmniej 8 znaków.'; end if;
  if octet_length(v_pw) > 72 then raise exception 'Hasło może mieć najwyżej 72 znaki.'; end if;
  if exists (select 1 from auth.users where lower(email) = v_email) then
    raise exception 'Konto z tym adresem już istnieje — zaloguj się.';
  end if;
  if v_source is not null and (select count(*) from signup_attempts
                               where source_key = v_source and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'Za dużo nowych kont w krótkim czasie. Spróbuj za godzinę.';
  end if;
  if (select count(*) from signup_attempts where created_at > now() - interval '1 hour') >= 60 then
    raise exception 'Za dużo nowych kont w krótkim czasie. Spróbuj za kilka minut.';
  end if;
  insert into signup_attempts (source_key) values (v_source);

  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                          confirmation_token, recovery_token, email_change_token_new, email_change)
  values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_email,
          crypt(v_pw, gen_salt('bf', 10)), now(),
          '{"provider": "email", "providers": ["email"]}'::jsonb,
          jsonb_strip_nulls(jsonb_build_object('full_name', v_name, 'consents', v_consents, 'ref', v_ref)),
          now(), now(), '', '', '', '');
  insert into auth.identities (id, user_id, provider_id, provider, identity_data, created_at, updated_at)
  values (gen_random_uuid(), v_id, v_id::text, 'email',
          jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true, 'phone_verified', false),
          now(), now());
  return 'ok';
end;
$$;

revoke execute on function register_with_password(jsonb) from public;
grant execute on function register_with_password(jsonb) to anon, authenticated;
