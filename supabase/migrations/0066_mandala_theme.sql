-- 0066: two more ready-made palettes, "mandala" and "mandala-jasna" (Pawel's request of 19.12.2026, feedback no. 30).
-- Only the list of accepted palettes changes compared with 0023; nobody's current colours change.

create or replace function admin_save_theme(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_palette text := p->>'palette';
  v_accent text := upper(nullif(btrim(coalesce(p->>'accent', '')), ''));
  v_dark boolean;
  v jsonb;
begin
  perform assert_owner();
  if v_palette is null or v_palette not in ('drewno', 'las', 'noc', 'kamien', 'roz', 'lawenda', 'len', 'mandala', 'mandala-jasna', 'custom') then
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

revoke execute on function admin_save_theme(jsonb) from public, anon;
grant execute on function admin_save_theme(jsonb) to authenticated;
