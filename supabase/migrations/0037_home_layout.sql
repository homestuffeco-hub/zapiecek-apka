-- 0037_home_layout.sql
-- Client feedback 12.12.2026 (#1): the owner orders, hides and adds panels on the client's start screen.
-- Layout lives in locations.settings->'home' = {"panels": [{id, hidden, title, text, image, button, to}]}.
-- Built-in panels carry only id + hidden; custom panels (id "wlasny-…") carry their own content.

create or replace function public.app_home_layout()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce((select settings->'home' from locations where id = current_location()), '{}'::jsonb);
$$;
revoke all on function public.app_home_layout() from public;
grant execute on function public.app_home_layout() to anon, authenticated;

create or replace function public.admin_save_home_layout(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_item jsonb;
  v_out jsonb := '[]'::jsonb;
  v_id text; v_title text; v_text text; v_button text; v_image text; v_to text;
begin
  if not is_owner() then raise exception 'Tylko właściciel może układać ekran główny.'; end if;
  if jsonb_typeof(p->'panels') is distinct from 'array' then raise exception 'Brak listy paneli.'; end if;
  if jsonb_array_length(p->'panels') > 30 then raise exception 'Najwyżej 30 paneli.'; end if;

  for v_item in select value from jsonb_array_elements(p->'panels') loop
    v_id := v_item->>'id';
    if v_id is null or v_id !~ '^[a-z0-9-]{1,40}$' then raise exception 'Nieprawidłowy panel.'; end if;
    if v_id not like 'wlasny-%' then
      v_out := v_out || jsonb_build_object('id', v_id, 'hidden', coalesce((v_item->>'hidden')::boolean, false));
      continue;
    end if;
    v_title := btrim(coalesce(v_item->>'title', ''));
    v_text := btrim(coalesce(v_item->>'text', ''));
    v_button := btrim(coalesce(v_item->>'button', ''));
    v_image := nullif(v_item->>'image', '');
    v_to := nullif(v_item->>'to', '');
    if v_title = '' then raise exception 'Własny panel musi mieć tytuł.'; end if;
    if length(v_title) > 80 or length(v_text) > 600 or length(v_button) > 40 then raise exception 'Za długi tekst w panelu.'; end if;
    if v_image is not null and v_image !~ '^site/[A-Za-z0-9._/-]{1,120}$' then raise exception 'Nieprawidłowe zdjęcie.'; end if;
    if v_to is not null and v_to not in ('/masaz', '/sauna', '/wynajem', '/wydarzenia', '/bony', '/karnety', '/lawka', '/wiedza', '/konto') then
      raise exception 'Nieprawidłowy cel przycisku.';
    end if;
    v_out := v_out || jsonb_build_object('id', v_id, 'hidden', coalesce((v_item->>'hidden')::boolean, false),
      'title', v_title, 'text', v_text, 'button', v_button, 'image', v_image, 'to', v_to);
  end loop;

  update locations
     set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{home}', jsonb_build_object('panels', v_out))
   where id = current_location();
  return jsonb_build_object('panels', v_out);
end;
$$;
revoke all on function public.admin_save_home_layout(jsonb) from public, anon;
grant execute on function public.admin_save_home_layout(jsonb) to authenticated;
