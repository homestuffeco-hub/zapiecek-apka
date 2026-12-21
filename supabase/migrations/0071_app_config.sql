-- 0071_app_config.sql - "edycja na maxa", batch 2 (21.12.2026). Rule of the builder: the owner edits everything,
-- every feature has a switch with a sensible default, no templates.
-- Without a new app version the owner changes:
--   * texts of the app (tab names, greeting on Start, headings and short messages): settings->'texts' = {"tab.start": "Dom", ...}
--     (the app decides which keys it uses; the database only keeps the owner's words);
--   * the brand: name, tagline, own logo and photo on Start, background of the logo box: settings->'brand';
--   * whole features on / off: events, rental, blog, forum, vouchers, passes, loyalty, promotions: settings->'features'.
-- The app keeps the defaults; the database keeps only what the owner changed (an empty text = back to the default).
-- app_config() is public (the app needs it before login); admin_save_config(section, p) is for the owner.
-- Older apps ignore unknown keys and keep working.

-- Public: the three sections, each {} while the owner changed nothing.
create or replace function app_config() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'texts', coalesce(l.settings->'texts', '{}'::jsonb),
    'brand', coalesce(l.settings->'brand', '{}'::jsonb),
    'features', coalesce(l.settings->'features', '{}'::jsonb))
  from locations l where l.id = current_location();
$$;
revoke all on function app_config() from public;
grant execute on function app_config() to anon, authenticated;

-- One text field: null or empty = back to the default (the key disappears), otherwise trimmed and limited.
create or replace function config_text(p_cur jsonb, p_key text, p_val jsonb, p_max int, p_label text) returns jsonb
language plpgsql immutable set search_path = public as $$
declare s text;
begin
  if p_val is null or jsonb_typeof(p_val) = 'null' then return p_cur - p_key; end if;
  if jsonb_typeof(p_val) <> 'string' then raise exception '%: wpisz tekst.', p_label; end if;
  s := btrim(p_val #>> '{}');
  if s = '' then return p_cur - p_key; end if;
  if length(s) > p_max then raise exception '%: najwyżej % znaków.', p_label, p_max; end if;
  return p_cur || jsonb_build_object(p_key, s);
end;
$$;

-- A file the owner uploaded to the public "media" bucket under site/ (the same place as photos of events, 0047).
create or replace function config_media_path(p_cur jsonb, p_key text, p_val jsonb, p_label text) returns jsonb
language plpgsql immutable set search_path = public as $$
declare s text;
begin
  if p_val is null or jsonb_typeof(p_val) = 'null' then return p_cur - p_key; end if;
  if jsonb_typeof(p_val) <> 'string' then raise exception '%: nieprawidłowy plik.', p_label; end if;
  s := btrim(p_val #>> '{}');
  if s = '' then return p_cur - p_key; end if;
  if s !~ '^site/[A-Za-z0-9_/.-]{1,200}\.(jpe?g|png|webp)$' or position('..' in s) > 0 then
    raise exception '%: nieprawidłowy plik (%).', p_label, s;
  end if;
  return p_cur || jsonb_build_object(p_key, s);
end;
$$;

-- Texts: keys like tab.start or home.greeting (1-3 dotted parts), values up to 300 characters, at most 300 keys.
create or replace function config_clean_texts(p_cur jsonb, p jsonb) returns jsonb
language plpgsql immutable set search_path = public as $$
declare
  out jsonb := coalesce(p_cur, '{}'::jsonb);
  k text;
  v jsonb;
begin
  for k, v in select * from jsonb_each(p) loop
    if k !~ '^[a-z]+(\.[a-zA-Z0-9]+){1,3}$' then raise exception 'Nieznane pole tekstu: %', k; end if;
    out := config_text(out, k, v, 300, 'Tekst „' || k || '”');
  end loop;
  if (select count(*) from jsonb_object_keys(out)) > 300 then raise exception 'Za dużo własnych tekstów (najwyżej 300).'; end if;
  return out;
end;
$$;

-- Brand: name (<= 60), tagline (<= 80), logoPath / heroPath (files under site/), logoBg: cream | dark | app, logoOn / heroOn.
-- A missing key = no change; null or empty = back to the default.
create or replace function config_clean_brand(p_cur jsonb, p jsonb) returns jsonb
language plpgsql immutable set search_path = public as $$
declare
  out jsonb := coalesce(p_cur, '{}'::jsonb);
  k text;
  v jsonb;
begin
  for k, v in select * from jsonb_each(p) loop
    case k
      when 'name' then out := config_text(out, k, v, 60, 'Nazwa');
      when 'tagline' then out := config_text(out, k, v, 80, 'Hasło pod nazwą');
      when 'logoPath' then out := config_media_path(out, k, v, 'Logo');
      when 'heroPath' then out := config_media_path(out, k, v, 'Zdjęcie na Start');
      when 'logoBg' then
        if jsonb_typeof(v) = 'null' then out := out - k;
        elsif jsonb_typeof(v) <> 'string' or (v #>> '{}') not in ('cream', 'dark', 'app') then
          raise exception 'Tło logo: wybierz krem, ciemne albo jak w aplikacji.';
        else out := out || jsonb_build_object(k, v #>> '{}');
        end if;
      when 'logoOn', 'heroOn' then
        if jsonb_typeof(v) = 'null' then out := out - k;
        elsif jsonb_typeof(v) <> 'boolean' then raise exception 'Przełącznik „%” musi być tak albo nie.', k;
        else out := out || jsonb_build_object(k, v);
        end if;
      else raise exception 'Nieznane pole marki: %', k;
    end case;
  end loop;
  return out;
end;
$$;

-- Features: known switches only, true / false; null = back to the default (on).
create or replace function config_clean_features(p_cur jsonb, p jsonb) returns jsonb
language plpgsql immutable set search_path = public as $$
declare
  out jsonb := coalesce(p_cur, '{}'::jsonb);
  k text;
  v jsonb;
begin
  for k, v in select * from jsonb_each(p) loop
    if k not in ('wydarzenia', 'wynajem', 'blog', 'forum', 'bony', 'karnety', 'dukaty', 'promocje') then raise exception 'Nieznana funkcja: %', k; end if;
    if jsonb_typeof(v) = 'null' then out := out - k;
    elsif jsonb_typeof(v) <> 'boolean' then raise exception 'Funkcja „%”: włączona albo wyłączona.', k;
    else out := out || jsonb_build_object(k, v);
    end if;
  end loop;
  return out;
end;
$$;

revoke all on function config_text(jsonb, text, jsonb, int, text), config_media_path(jsonb, text, jsonb, text),
  config_clean_texts(jsonb, jsonb), config_clean_brand(jsonb, jsonb), config_clean_features(jsonb, jsonb) from public, anon, authenticated;

-- Owner: one section at a time ('texts' | 'brand' | 'features'); p holds only the keys to change. Returns app_config().
create or replace function admin_save_config(p_section text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  cur jsonb;
  nxt jsonb;
begin
  perform assert_owner();
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Nieprawidłowe ustawienia.'; end if;
  if p_section not in ('texts', 'brand', 'features') then raise exception 'Nieznana część ustawień: %', p_section; end if;
  select coalesce(settings->p_section, '{}'::jsonb) into cur from locations where id = current_location() for update;
  nxt := case p_section
    when 'texts' then config_clean_texts(cur, p)
    when 'brand' then config_clean_brand(cur, p)
    else config_clean_features(cur, p) end;
  update locations set settings = jsonb_set(coalesce(settings, '{}'::jsonb), array[p_section], nxt) where id = current_location();
  return app_config();
end;
$$;
revoke all on function admin_save_config(text, jsonb) from public, anon;
grant execute on function admin_save_config(text, jsonb) to authenticated;
