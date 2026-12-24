-- Cofa 0097 (blokadę programu Dukaty). Wszystko albo nic. Puszczać przez apply_migration pod nazwą 0097_cofnij.
-- UWAGA: po cofnięciu nowy masażysta znowu dostaje włączony program, a aplikacja 1.2 nie ma ekranu, żeby go wyłączyć.
-- Gdy chcesz tylko przywrócić program: puść samo ostatnie polecenie z tego pliku, a potem włącz program od nowa (zasady zapisane
-- w czasie blokady mają w bazie „wyłączony”). Niczego nie kasuje poza samym znacznikiem.
create or replace function pg_temp.cofnij_0097(p_fn regprocedure, p_now text, p_before text) returns void language plpgsql as $f$
declare
  d text := replace(pg_get_functiondef(p_fn), E'\r', '');
  v_now text := replace(p_now, E'\r', '');
begin
  if (length(d) - length(replace(d, v_now, ''))) / length(v_now) <> 1 then raise exception 'Funkcja % wygląda inaczej niż po 0097. Nic nie zmieniono.', p_fn; end if;
  execute replace(d, v_now, replace(p_before, E'\r', ''));
end $f$;
select pg_temp.cofnij_0097('loyalty_settings()', $x$
    || case when loyalty_paused() then '{"enabled": false}'::jsonb else '{}'::jsonb end$x$, '');
select pg_temp.cofnij_0097('loyalty_settings_for(uuid)', $x$
         || case when loyalty_paused() then '{"enabled": false}'::jsonb else '{}'::jsonb end$x$, '');
select pg_temp.cofnij_0097('admin_save_loyalty_settings(jsonb)',
  $x$    if (v->>'enabled')::boolean and loyalty_paused() then raise exception 'Programu Dukaty już nie ma i nie da się go włączyć.'; end if;
$x$, '');
select pg_temp.cofnij_0097('therapist_save_loyalty(jsonb)',
  $x$    if (v->>'enabled')::boolean and loyalty_paused() then raise exception 'Programu Dukaty już nie ma i nie da się go włączyć.'; end if;
$x$, '');
select pg_temp.cofnij_0097('admin_adjust_dukaty(uuid, int, text, uuid)',
  $x$  if p_points > 0 and loyalty_paused() then raise exception 'Programu Dukaty już nie ma. Nie da się dodać dukatów.'; end if;
$x$, '');
select pg_temp.cofnij_0097('admin_adjust_stamps(uuid, int, text)',
  $x$  if p_delta = 1 and loyalty_paused() then raise exception 'Programu Dukaty już nie ma. Nie da się dodać pieczątki.'; end if;
$x$, '');
select pg_temp.cofnij_0097('loyalty_run()', $x$ and not loyalty_paused()$x$, '');
drop function loyalty_paused();
update locations set settings = settings - 'loyaltyPaused';