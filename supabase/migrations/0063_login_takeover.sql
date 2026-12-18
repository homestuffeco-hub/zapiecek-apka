-- 0063 (2026-12-18): security audit, finding Z1 (docs/AUDYT-BEZPIECZENSTWA-2026-12-18.md).
-- register_with_password activates an account without proving who owns the e-mail address. Supabase then links a later
-- Google/Facebook login with the same address to that account, so whoever registered first kept a working password.
--   * The first Google/Facebook login that proves the address removes every way in that was set up before it.
--   * A therapist can be linked by e-mail only when Google/Facebook has proved the address.
-- Signing up with e-mail and password, without a confirmation message, works as before.

-- =====================================================================
create or replace function drop_unproven_access() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(btrim(coalesce(new.identity_data->>'email', '')));
  t text;
begin
  if v_email = '' then return null; end if;
  perform 1 from auth.users u
   where u.id = new.user_id and lower(u.email) = v_email and coalesce(u.encrypted_password, '') <> '' for update;
  if not found then return null; end if;
  -- the address was proved earlier: the password was set by its owner, keep it
  if exists (select 1 from auth.identities i where i.user_id = new.user_id and i.id <> new.id
               and i.provider in ('google', 'facebook') and lower(btrim(coalesce(i.identity_data->>'email', ''))) = v_email) then
    return null;
  end if;

  update auth.users set encrypted_password = null, phone = null, email_change = '', email_change_token_new = ''
   where id = new.user_id;
  -- The 'email' identity stays on purpose: owner_promote looks at the first login method, so an account
  -- taken this way can never become the owner.
  delete from auth.identities where user_id = new.user_id and provider = 'phone';
  foreach t in array array['sessions', 'one_time_tokens', 'mfa_factors', 'webauthn_credentials'] loop
    if to_regclass('auth.' || t) is not null then
      execute format('delete from auth.%I where user_id::text = $1', t) using new.user_id::text;
    end if;
  end loop;
  -- phones registered before the proof stop getting this person's notifications (their own phone registers again)
  delete from push_tokens where user_id = new.user_id;
  return null;
end;
$$;
-- No exception handler: a failed clean-up must stop the login instead of leaving the old password in place.
drop trigger if exists on_auth_identity_proves_email on auth.identities;
create trigger on_auth_identity_proves_email after insert on auth.identities
  for each row when (new.provider in ('google', 'facebook')) execute function drop_unproven_access();

-- =====================================================================
-- From 0030, plus the proof of the address. A phone number needs no extra check: only an SMS code opens that account.
create or replace function admin_link_therapist_account(p_therapist uuid, p_email text) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_login text := btrim(coalesce(p_email, ''));
  v_digits text := regexp_replace(coalesce(p_email, ''), '\D', '', 'g');
  v_profile uuid;
  v_other text;
  v_external boolean;
begin
  perform assert_owner();
  select is_external into v_external from providers where id = p_therapist;
  if v_external is null then raise exception 'Nie ma takiego masażysty.'; end if;
  if v_login = '' then
    update providers set profile_id = null where id = p_therapist;
    return 'unlinked';
  end if;
  if position('@' in v_login) > 0 then
    select u.id into v_profile from auth.users u where lower(u.email) = lower(v_login) order by u.created_at limit 1;
    if v_profile is null then
      raise exception 'Nie ma konta z adresem %. Poproś masażystę, żeby najpierw zalogował się w aplikacji.', v_login;
    end if;
    if not exists (select 1 from auth.identities i where i.user_id = v_profile and i.provider in ('google', 'facebook')
                     and lower(btrim(coalesce(i.identity_data->>'email', ''))) = lower(v_login)) then
      raise exception 'Nie wiadomo jeszcze, czy konto % należy do tej osoby. Poproś masażystę, żeby raz wszedł przez „Kontynuuj z Google” na ten sam adres, i powiąż ponownie.', v_login;
    end if;
  else
    if length(v_digits) = 9 then v_digits := '48' || v_digits; end if;
    if length(v_digits) < 9 then raise exception 'Wpisz e-mail albo numer telefonu masażysty.'; end if;
    select u.id into v_profile from auth.users u where regexp_replace(coalesce(u.phone, ''), '\D', '', 'g') = v_digits
      order by u.created_at limit 1;
    if v_profile is null then
      raise exception 'Nie ma konta z numerem %. Poproś masażystę, żeby najpierw zalogował się przez WhatsApp.', v_login;
    end if;
  end if;
  select display_name into v_other from providers where profile_id = v_profile and id <> p_therapist;
  if v_other is not null then raise exception 'To konto jest już powiązane z: %.', v_other; end if;
  update providers set profile_id = v_profile where id = p_therapist;
  update profiles set role = case when v_external then 'external_therapist'::user_role else 'staff'::user_role end
   where id = v_profile and role = 'client';
  return 'linked';
end;
$$;

-- =====================================================================
revoke all on function drop_unproven_access() from public, anon, authenticated;
revoke all on function admin_link_therapist_account(uuid, text) from public, anon;
grant execute on function admin_link_therapist_account(uuid, text) to authenticated;
