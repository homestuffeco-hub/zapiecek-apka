-- The rewards program (Dukaty) is gone from the app (user, 24.12.2026), so nothing in the database may switch it on by accident.
-- Why: a new therapist gets the program switched on by default (loyalty_settings_for, 0026), and the new app has no screen to switch it off.
--   The same happens when somebody who was inactive comes back, and the old app can still switch it on with "Przywróć zalecane" + "Zapisz".
-- What: one key in locations.settings, "loyaltyPaused". When it is true, both programs read as switched off, whatever is saved for them.
--   Points, cards and vouchers stay as they are (normal expiry still applies). Refunds of points still work (kind "refund").
-- To bring the program back: remove the key, then switch it on again (rules saved in the meantime are stored as switched off). Undo of the whole file: supabase/rollback/0097_cofnij.sql. Test: supabase/tests/loyalty_pause.sql.
create or replace function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $f$
declare
  d text := replace(pg_get_functiondef(p_fn), E'\r', '');
  v_old text := replace(p_old, E'\r', '');
begin
  if (length(d) - length(replace(d, v_old, ''))) / length(v_old) <> 1 then raise exception 'patch %: text not found exactly once: %', p_fn, p_old; end if;
  execute replace(d, v_old, replace(p_new, E'\r', ''));
end $f$;

create or replace function loyalty_paused() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select (settings->>'loyaltyPaused')::boolean from locations where id = current_location()), false);
$$;
revoke all on function loyalty_paused() from public, anon, authenticated;

-- =====================================================================
-- 1. Rules: "enabled" is false while the program is paused
select pg_temp.patch('loyalty_settings()',
  $x$|| coalesce((select settings->'loyalty' from locations where id = current_location()), '{}'::jsonb)$x$,
  $x$|| coalesce((select settings->'loyalty' from locations where id = current_location()), '{}'::jsonb)
    || case when loyalty_paused() then '{"enabled": false}'::jsonb else '{}'::jsonb end$x$);
select pg_temp.patch('loyalty_settings_for(uuid)',
  $x$'welcomeEnabled', false, 'birthdayEnabled', false, 'referralEnabled', false)$x$,
  $x$'welcomeEnabled', false, 'birthdayEnabled', false, 'referralEnabled', false)
         || case when loyalty_paused() then '{"enabled": false}'::jsonb else '{}'::jsonb end$x$);

-- =====================================================================
-- 2. The old app: a clear message instead of a switch that goes back by itself
select pg_temp.patch('admin_save_loyalty_settings(jsonb)', $x$    perform loyalty_check_bounds(v);$x$,
  $x$    if (v->>'enabled')::boolean and loyalty_paused() then raise exception 'Programu Dukaty już nie ma i nie da się go włączyć.'; end if;
    perform loyalty_check_bounds(v);$x$);
select pg_temp.patch('therapist_save_loyalty(jsonb)', $x$    perform loyalty_check_bounds(v);$x$,
  $x$    if (v->>'enabled')::boolean and loyalty_paused() then raise exception 'Programu Dukaty już nie ma i nie da się go włączyć.'; end if;
    perform loyalty_check_bounds(v);$x$);
select pg_temp.patch('admin_adjust_dukaty(uuid, int, text, uuid)', $x$  if p_points > 0 then$x$,
  $x$  if p_points > 0 and loyalty_paused() then raise exception 'Programu Dukaty już nie ma. Nie da się dodać dukatów.'; end if;
  if p_points > 0 then$x$);
select pg_temp.patch('admin_adjust_stamps(uuid, int, text)', $x$  if p_delta = 1 then$x$,
  $x$  if p_delta = 1 and loyalty_paused() then raise exception 'Programu Dukaty już nie ma. Nie da się dodać pieczątki.'; end if;
  if p_delta = 1 then$x$);

-- =====================================================================
-- 3. No "Dukaty wkrótce przepadną" when there is no way to pay with them
select pg_temp.patch('loyalty_run()',
  $x$remaining > 0 and expires_on between v_today and v_today + 30$x$,
  $x$remaining > 0 and expires_on between v_today and v_today + 30 and not loyalty_paused()$x$);

-- =====================================================================
-- 4. Pause it now
update locations set settings = coalesce(settings, '{}'::jsonb) || '{"loyaltyPaused": true}'::jsonb;