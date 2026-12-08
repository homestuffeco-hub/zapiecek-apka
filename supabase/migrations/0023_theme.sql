-- 0023: wygląd aplikacji — paleta kolorów wybrana przez właściciela (feedback klienta 08.12.2026:
-- „ustawienia kolorów dla całej apki”). Paleta jest domyślna dla wszystkich; każdy klient może na swoim
-- telefonie wybrać inną (zapis tylko na urządzeniu, bez bazy). Gotowe palety są w aplikacji (mobile/src/theme.ts),
-- w bazie tylko wybór: {"palette": "<id>"} albo {"palette": "custom", "accent": "#RRGGBB", "dark": true|false}.

create or replace function theme_settings() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select settings->'theme' from locations where id = current_location()), '{"palette": "drewno"}'::jsonb);
$$;

-- Każdy (także bez logowania): aplikacja ustawia kolory przy starcie.
create or replace function app_theme() returns jsonb
language sql stable security definer set search_path = public as $$
  select theme_settings();
$$;

create or replace function admin_save_theme(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_palette text := p->>'palette';
  v_accent text := upper(nullif(btrim(coalesce(p->>'accent', '')), ''));
  v_dark boolean;
  v jsonb;
begin
  perform assert_owner();
  if v_palette is null or v_palette not in ('drewno', 'las', 'noc', 'kamien', 'roz', 'lawenda', 'len', 'custom') then
    raise exception 'Nieznana paleta kolorów.';
  end if;
  if v_palette = 'custom' then
    if v_accent is null or v_accent !~ '^#[0-9A-F]{6}$' then raise exception 'Wybierz kolor przewodni (np. #C97B84).'; end if;
    begin
      v_dark := coalesce((p->>'dark')::boolean, true);
    exception when others then raise exception 'Nieprawidłowe ustawienia.';
    end;
    v := jsonb_build_object('palette', 'custom', 'accent', v_accent, 'dark', v_dark);
  else
    v := jsonb_build_object('palette', v_palette);
  end if;
  update locations set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{theme}', v) where id = current_location();
  return v;
end;
$$;

revoke execute on function theme_settings() from public, anon, authenticated;
revoke execute on function app_theme() from public;
grant execute on function app_theme() to anon, authenticated;
revoke execute on function admin_save_theme(jsonb) from public, anon;
grant execute on function admin_save_theme(jsonb) to authenticated;
