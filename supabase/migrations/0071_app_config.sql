-- 0071_app_config.sql - "edycja na maxa", batch 2 (21.12.2026). Rule of the builder: the owner edits everything,
-- every feature has a switch with a sensible default, no templates.
-- Without a new app version the owner changes:
--   * texts of the app (tab names, greeting on Start, headings and short messages): settings->'texts' = {"tab.start": "Dom", ...}
--     (the app decides which keys it uses; the database only keeps the owner's words);
--   * the brand: name, tagline, own logo and photo on Start, background of the logo box: settings->'brand';
--   * whole features on / off: events, rental, blog, forum, vouchers, passes, loyalty, promotions: settings->'features';
--   * the booking form (batch 3): health statements with own text (massage and events apart) and up to 10 own questions
--     whose answers land in the booking note: settings->'bookingForm';
--   * documents (batch 3): the look of the voucher PDF (logo, headline, footer, accent colour) and the rules of passes: settings->'documents'.
-- The app keeps the defaults; the database keeps only what the owner changed (an empty text = back to the default).
-- app_config() is public (the app needs it before login); admin_save_config(section, p) is for the owner.
-- Older apps ignore unknown keys and keep working.

-- Public: the five sections, each {} while the owner changed nothing.
create or replace function app_config() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'texts', coalesce(l.settings->'texts', '{}'::jsonb),
    'brand', coalesce(l.settings->'brand', '{}'::jsonb),
    'features', coalesce(l.settings->'features', '{}'::jsonb),
    'bookingForm', coalesce(l.settings->'bookingForm', '{}'::jsonb),
    'documents', coalesce(l.settings->'documents', '{}'::jsonb))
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

-- A yes / no switch: null = back to the default.
create or replace function config_bool(p_cur jsonb, p_key text, p_val jsonb) returns jsonb
language plpgsql immutable set search_path = public as $$
begin
  if p_val is null or jsonb_typeof(p_val) = 'null' then return p_cur - p_key; end if;
  if jsonb_typeof(p_val) <> 'boolean' then raise exception 'Przełącznik „%” musi być tak albo nie.', p_key; end if;
  return p_cur || jsonb_build_object(p_key, p_val);
end;
$$;

-- Booking form: health statements (on / off and text, massage and events apart) and up to 10 own questions
-- [{id, label, kind: text | yesno, required, where: masaz | wydarzenia | oba}]; the app puts the answers into the booking note.
create or replace function config_clean_booking_form(p_cur jsonb, p jsonb) returns jsonb
language plpgsql immutable set search_path = public as $$
declare
  out jsonb := coalesce(p_cur, '{}'::jsonb);
  k text;
  v jsonb;
  q jsonb;
  qs jsonb;
  ids text[];
begin
  for k, v in select * from jsonb_each(p) loop
    case k
      when 'massageHealthText' then out := config_text(out, k, v, 300, 'Oświadczenie przy masażu');
      when 'eventHealthText' then out := config_text(out, k, v, 300, 'Oświadczenie przy wydarzeniu');
      when 'massageHealthOn', 'eventHealthOn' then out := config_bool(out, k, v);
      when 'questions' then
        if jsonb_typeof(v) = 'null' then
          out := out - k;
        else
          if jsonb_typeof(v) <> 'array' then raise exception 'Pytania: nieprawidłowa lista.'; end if;
          if jsonb_array_length(v) > 10 then raise exception 'Najwyżej 10 pytań.'; end if;
          qs := '[]'::jsonb;
          ids := '{}';
          for q in select * from jsonb_array_elements(v) loop
            if jsonb_typeof(q) <> 'object' or coalesce(q->>'id', '') !~ '^[a-z0-9-]{1,30}$' then raise exception 'Pytanie bez poprawnego id.'; end if;
            if (q->>'id') = any(ids) then raise exception 'Pytania mają powtórzone id: %', q->>'id'; end if;
            if length(btrim(coalesce(q->>'label', ''))) not between 1 and 120 then raise exception 'Treść pytania: od 1 do 120 znaków.'; end if;
            if coalesce(q->>'kind', 'text') not in ('text', 'yesno') then raise exception 'Nieznany rodzaj pytania: %', q->>'kind'; end if;
            if coalesce(q->>'where', 'masaz') not in ('masaz', 'wydarzenia', 'oba') then raise exception 'Nieznane miejsce pytania: %', q->>'where'; end if;
            if q ? 'required' and jsonb_typeof(q->'required') <> 'boolean' then raise exception 'Pole „wymagane” musi być tak albo nie.'; end if;
            ids := ids || (q->>'id');
            qs := qs || jsonb_build_object('id', q->>'id', 'label', btrim(q->>'label'), 'kind', coalesce(q->>'kind', 'text'),
              'required', coalesce((q->>'required')::boolean, false), 'where', coalesce(q->>'where', 'masaz'));
          end loop;
          out := out || jsonb_build_object('questions', qs);
        end if;
      else raise exception 'Nieznane pole formularza: %', k;
    end case;
  end loop;
  return out;
end;
$$;

-- Documents: the look of the voucher PDF (logo on / off, headline <= 40, footer <= 200, accent colour #RRGGBB) and the rules of passes (<= 2000).
create or replace function config_clean_documents(p_cur jsonb, p jsonb) returns jsonb
language plpgsql immutable set search_path = public as $$
declare
  out jsonb := coalesce(p_cur, '{}'::jsonb);
  k text;
  v jsonb;
begin
  for k, v in select * from jsonb_each(p) loop
    case k
      when 'voucherHeadline' then out := config_text(out, k, v, 40, 'Nagłówek bonu');
      when 'voucherFooter' then out := config_text(out, k, v, 200, 'Stopka bonu');
      when 'passRules' then out := config_text(out, k, v, 2000, 'Regulamin karnetu');
      when 'voucherLogoOn' then out := config_bool(out, k, v);
      when 'voucherAccent' then
        if jsonb_typeof(v) = 'null' or (jsonb_typeof(v) = 'string' and btrim(v #>> '{}') = '') then out := out - k;
        elsif jsonb_typeof(v) <> 'string' or (v #>> '{}') !~ '^#[0-9A-Fa-f]{6}$' then raise exception 'Kolor bonu: podaj w zapisie #RRGGBB.';
        else out := out || jsonb_build_object(k, upper(v #>> '{}'));
        end if;
      else raise exception 'Nieznane pole dokumentów: %', k;
    end case;
  end loop;
  return out;
end;
$$;

revoke all on function config_text(jsonb, text, jsonb, int, text), config_media_path(jsonb, text, jsonb, text), config_bool(jsonb, text, jsonb),
  config_clean_texts(jsonb, jsonb), config_clean_brand(jsonb, jsonb), config_clean_features(jsonb, jsonb),
  config_clean_booking_form(jsonb, jsonb), config_clean_documents(jsonb, jsonb) from public, anon, authenticated;

-- Owner: one section at a time ('texts' | 'brand' | 'features' | 'bookingForm' | 'documents'); p holds only the keys to change. Returns app_config().
create or replace function admin_save_config(p_section text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  cur jsonb;
  nxt jsonb;
begin
  perform assert_owner();
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Nieprawidłowe ustawienia.'; end if;
  if p_section not in ('texts', 'brand', 'features', 'bookingForm', 'documents') then raise exception 'Nieznana część ustawień: %', p_section; end if;
  select coalesce(settings->p_section, '{}'::jsonb) into cur from locations where id = current_location() for update;
  nxt := case p_section
    when 'texts' then config_clean_texts(cur, p)
    when 'brand' then config_clean_brand(cur, p)
    when 'features' then config_clean_features(cur, p)
    when 'bookingForm' then config_clean_booking_form(cur, p)
    else config_clean_documents(cur, p) end;
  update locations set settings = jsonb_set(coalesce(settings, '{}'::jsonb), array[p_section], nxt) where id = current_location();
  return app_config();
end;
$$;
revoke all on function admin_save_config(text, jsonb) from public, anon;
grant execute on function admin_save_config(text, jsonb) to authenticated;
