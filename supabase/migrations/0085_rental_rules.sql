-- 0085_rental_rules.sql - client feedback (Paweł, notes no. 46-47, 22.12.2026 21:08):
--   "Before events I used to be able to rent the big sauna, the jacuzzi and the small one. There is no need to block the whole day
--    before an event. The sauna can be rented until 22:00 for the next day. Example: it is 22.12, 21:30. I can rent the sauna
--    on 23.12 at any hour, if it is free and I have not blocked it myself that day."
--   46 The working hours for guests (weekly and own hours of a day, 0075) no longer limit private rental. A client can rent inside
--      the rental hours (openFrom-openTo and hoursByDay, 0073). Blocked only by: an event in its own time, a confirmed rental,
--      closures (0073) and a day the owner closed by hand (0067). A weekday closed only in the weekly hours stays available.
--   47 Requests for a day are accepted until cutoffTime (default 22:00, Polish time) of the previous day; never for the same day.
--      Every rental hour of that day is available. The old "24 h ahead" rule is gone.
-- Older apps keep working: app_rental still returns minHoursAhead, now computed as the hours left to the start of the first
-- allowed day. The stored minHoursAhead stays in the settings but means nothing here. sauna_open_hours (0075) stays, unused.

-- =====================================================================
-- Last definition: 0073. Only change: cutoffTime.
create or replace function rental_defaults() returns jsonb
language sql immutable set search_path = public as $$
  select jsonb_build_object(
    'enabled', true,
    'intro', 'Sauna tylko dla Twojej grupy — urodziny, wieczór panieński, spotkanie z przyjaciółmi. Wybierz, co chcesz wynająć, policz cenę i wyślij prośbę o termin. Potwierdzimy go telefonicznie albo w aplikacji.',
    'openFrom', '10:00', 'openTo', '23:00', 'minHoursAhead', 24, 'maxDaysAhead', 180, 'cutoffTime', '22:00',
    'hoursByDay', '{}'::jsonb,
    'packages', jsonb_build_array(
      jsonb_build_object('key', 'dry', 'name', 'Duża sauna sucha', 'visible', true,
        'description', 'Rozpalona specjalnie dla Was. Witki zawsze gratis.',
        'price', 240, 'hours', 3, 'includedPeople', 4, 'extraPerson', 60, 'freeEvery', 11, 'maxPeople', 15,
        'whisks', 'free', 'whiskSetPrice', 0, 'whiskSetCount', 2, 'whiskExtra', 0, 'fullPeople', null, 'fullHours', null),
      jsonb_build_object('key', 'wet', 'name', 'Mała sauna mokra', 'visible', true,
        'description', 'Parowa sauna do 6 osób. W komplecie (6 osób) macie 4 godziny i witki bez limitu gratis.',
        'price', 250, 'hours', 3, 'includedPeople', 6, 'extraPerson', 0, 'freeEvery', null, 'maxPeople', 6,
        'whisks', 'paid', 'whiskSetPrice', 50, 'whiskSetCount', 2, 'whiskExtra', 10, 'fullPeople', 6, 'fullHours', 4),
      jsonb_build_object('key', 'jacuzzi', 'name', 'Jacuzzi', 'visible', true,
        'description', 'Gorąca kąpiel pod gołym niebem — jedna cena bez względu na liczbę osób.',
        'price', 300, 'hours', 3, 'includedPeople', null, 'extraPerson', 0, 'freeEvery', null, 'maxPeople', null,
        'whisks', 'none', 'whiskSetPrice', 0, 'whiskSetCount', 2, 'whiskExtra', 0, 'fullPeople', null, 'fullHours', null)));
$$;
revoke all on function rental_defaults() from public, anon, authenticated;

-- Last definition: 0081. Only change: cutoffTime ("HH:MM"); no key (an older app) = the saved one stays.
create or replace function admin_save_rental_settings(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  cur jsonb := rental_settings();
  e jsonb;
  v_pk jsonb := '[]'::jsonb;
  v_keys text[] := '{}';
  v_key text; v_name text; v_desc text; v_mode text;
  v_price int; v_hours int; v_full int; v_fullh int;
  v_from time; v_to time;
  v_intro text := btrim(coalesce(p->>'intro', cur->>'intro'));
  v_hb jsonb;
  v_day text; v_val jsonb; v_f time; v_t time;
  v_days text[] := array['poniedziałek', 'wtorek', 'środa', 'czwartek', 'piątek', 'sobota', 'niedziela'];
  v jsonb;
  v_res jsonb; v_link jsonb; v_rid uuid;
  v_cutoff text := coalesce(p->>'cutoffTime', cur->>'cutoffTime', '22:00');
begin
  perform assert_owner();
  if length(v_intro) > 600 then raise exception 'Opis może mieć najwyżej 600 znaków.'; end if;
  begin
    v_from := coalesce(p->>'openFrom', cur->>'openFrom')::time;
    v_to := coalesce(p->>'openTo', cur->>'openTo')::time;
  exception when others then
    raise exception 'Godziny wynajmu wpisz jak 10:00.';
  end;
  if v_to <= v_from then raise exception 'Koniec godzin wynajmu musi być później niż początek.'; end if;
  if v_cutoff !~ '^([01]?[0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'Godzinę przyjmowania próśb wpisz jak 22:00.'; end if;
  if p ? 'packages' then
    if jsonb_typeof(p->'packages') <> 'array' or jsonb_array_length(p->'packages') > 10 then raise exception 'Najwyżej 10 pozycji w cenniku.'; end if;
    -- 0081: linked saunas stay as they are until this save ends (the same order as in admin_archive_resource)
    perform 1 from resources where location_id = current_location() and kind in ('sauna', 'other') order by id for share;
    for e in select x from jsonb_array_elements(p->'packages') x loop
      v_key := coalesce(nullif(btrim(e->>'key'), ''), 'p' || (cardinality(v_keys) + 1));
      if v_key !~ '^[a-z0-9-]{1,20}$' then raise exception 'Nieprawidłowy klucz pozycji.'; end if;
      if v_key = any(v_keys) then raise exception 'Dwie pozycje mają ten sam klucz.'; end if;
      v_keys := v_keys || v_key;
      v_name := btrim(coalesce(e->>'name', ''));
      if length(v_name) < 2 or length(v_name) > 60 then raise exception 'Nazwa pozycji: od 2 do 60 znaków.'; end if;
      v_desc := btrim(coalesce(e->>'description', ''));
      if length(v_desc) > 300 then raise exception '%: opis może mieć najwyżej 300 znaków.', v_name; end if;
      v_mode := coalesce(e->>'whisks', 'none');
      if v_mode not in ('none', 'free', 'paid') then raise exception '%: witki — brak, gratis albo płatne.', v_name; end if;
      v_price := rental_int(e, 'price', v_name || ' — cena', 0, 20000, false);
      v_hours := rental_int(e, 'hours', v_name || ' — godziny', 1, 12, false);
      v_full := rental_int(e, 'fullPeople', v_name || ' — komplet osób', 1, 100);
      v_fullh := rental_int(e, 'fullHours', v_name || ' — godziny w komplecie', 1, 12);
      -- 0081: resourceId - the sauna this item is about (information only); no key (an older app) = the saved link of the item stays
      v_link := '{}'::jsonb;
      if e ? 'resourceId' then
        v_res := e->'resourceId';
      else
        v_res := (select o->'resourceId' from jsonb_array_elements(cur->'packages') o where o->>'key' = nullif(btrim(e->>'key'), '') limit 1);
      end if;
      if v_res is not null then
        v_rid := (select r.id from resources r
          where r.id = try_uuid(v_res #>> '{}') and r.location_id = current_location() and r.active and r.kind in ('sauna', 'other'));
        if v_rid is null and e ? 'resourceId' and jsonb_typeof(v_res) <> 'null' then raise exception 'Wybierz saunę albo jacuzzi z listy zasobów.'; end if;
        v_link := jsonb_build_object('resourceId', v_rid);
      end if;
      v_pk := v_pk || (jsonb_build_object('key', v_key, 'name', v_name, 'description', v_desc,
        'visible', coalesce((e->>'visible')::boolean, true), 'price', v_price, 'hours', v_hours,
        'includedPeople', rental_int(e, 'includedPeople', v_name || ' — osób w cenie', 1, 100),
        'extraPerson', coalesce(rental_int(e, 'extraPerson', v_name || ' — dopłata za osobę', 0, 2000), 0),
        'freeEvery', rental_int(e, 'freeEvery', v_name || ' — co która osoba gratis', 2, 100),
        'maxPeople', rental_int(e, 'maxPeople', v_name || ' — najwięcej osób', 1, 100),
        'whisks', v_mode,
        'whiskSetPrice', coalesce(rental_int(e, 'whiskSetPrice', v_name || ' — cena zestawu witek', 0, 1000), 0),
        'whiskSetCount', coalesce(rental_int(e, 'whiskSetCount', v_name || ' — witek w zestawie', 1, 20), 2),
        'whiskExtra', coalesce(rental_int(e, 'whiskExtra', v_name || ' — każda kolejna witka', 0, 200), 0),
        'fullPeople', v_full, 'fullHours', case when v_full is null then null else v_fullh end) || v_link);
    end loop;
  else
    v_pk := cur->'packages';
  end if;
  -- 0073: hours per weekday
  if p ? 'hoursByDay' then
    if jsonb_typeof(p->'hoursByDay') <> 'object' then raise exception 'Godziny na dni tygodnia mają zły format.'; end if;
    v_hb := '{}'::jsonb;
    for v_day, v_val in select key, value from jsonb_each(p->'hoursByDay') loop
      if v_day !~ '^[1-7]$' then raise exception 'Godziny na dni tygodnia mają zły format.'; end if;
      if jsonb_typeof(v_val) = 'null' then
        v_hb := v_hb || jsonb_build_object(v_day, 'null'::jsonb);
        continue;
      end if;
      if jsonb_typeof(v_val) <> 'array' or jsonb_array_length(v_val) <> 2
         or jsonb_typeof(v_val->0) <> 'string' or jsonb_typeof(v_val->1) <> 'string' then
        raise exception 'Godziny dla dnia „%” są nieprawidłowe.', v_days[v_day::int];
      end if;
      begin
        v_f := (v_val->>0)::time;
        v_t := (v_val->>1)::time;
      exception when others then
        raise exception 'Godziny dla dnia „%” są nieprawidłowe.', v_days[v_day::int];
      end;
      if v_f >= v_t then raise exception 'Godziny dla dnia „%” są nieprawidłowe.', v_days[v_day::int]; end if;
      if v_f < v_from or v_t > v_to then
        raise exception 'Godziny dla dnia „%” muszą mieścić się w ogólnych godzinach wynajmu %–%.',
          v_days[v_day::int], to_char(v_from, 'HH24:MI'), to_char(v_to, 'HH24:MI');
      end if;
      v_hb := v_hb || jsonb_build_object(v_day, jsonb_build_array(to_char(v_f, 'HH24:MI'), to_char(v_t, 'HH24:MI')));
    end loop;
  else
    -- No key (an older app, or only the general hours changed): the saved days stay, trimmed to the general hours being
    -- saved, so app_rental never advertises hours that submit_private_sauna refuses. A day left with no time inside them
    -- drops back to the general hours; null (no rental that day) stays.
    v_hb := '{}'::jsonb;
    for v_day, v_val in select key, value from jsonb_each(case when jsonb_typeof(cur->'hoursByDay') = 'object' then cur->'hoursByDay' else '{}'::jsonb end) loop
      if jsonb_typeof(v_val) <> 'array' then
        v_hb := v_hb || jsonb_build_object(v_day, v_val);
        continue;
      end if;
      v_f := greatest((v_val->>0)::time, v_from);
      v_t := least((v_val->>1)::time, v_to);
      if v_f < v_t then
        v_hb := v_hb || jsonb_build_object(v_day, jsonb_build_array(to_char(v_f, 'HH24:MI'), to_char(v_t, 'HH24:MI')));
      end if;
    end loop;
  end if;
  v := jsonb_build_object(
    'enabled', coalesce((p->>'enabled')::boolean, (cur->>'enabled')::boolean, true),
    'intro', v_intro, 'openFrom', to_char(v_from, 'HH24:MI'), 'openTo', to_char(v_to, 'HH24:MI'),
    'minHoursAhead', coalesce(rental_int(p, 'minHoursAhead', 'Najpóźniej przed terminem (h)', 0, 168), (cur->>'minHoursAhead')::int),
    'maxDaysAhead', coalesce(rental_int(p, 'maxDaysAhead', 'Najdalej do przodu (dni)', 7, 365), (cur->>'maxDaysAhead')::int),
    'cutoffTime', to_char(v_cutoff::time, 'HH24:MI'),
    'hoursByDay', v_hb,
    'packages', v_pk);
  update locations set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{rental}', v) where id = current_location();
  return v;
end;
$$;
revoke all on function admin_save_rental_settings(jsonb) from public, anon;
grant execute on function admin_save_rental_settings(jsonb) to authenticated;

-- =====================================================================
-- Last definition: 0028. Only change: the lead time - until cutoffTime of the previous day instead of minHoursAhead.
create or replace function submit_private_sauna(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  s jsonb := rental_settings();
  v_name text := btrim(coalesce(p->>'name', ''));
  v_phone text := nullif(btrim(coalesce(p->>'phone', '')), '');
  v_email text := nullif(lower(btrim(coalesce(p->>'email', ''))), '');
  v_msg text := nullif(btrim(coalesce(p->>'message', '')), '');
  v_source text := request_source_key();
  v_keys text[];
  v_people int := rental_int(p, 'people', 'Liczba osób', 1, 100, false);
  v_whisks int := coalesce(rental_int(p, 'whisks', 'Witki', 0, 100), 0);
  v_date date;
  v_time time;
  v_tz text := coalesce((select tz from sauna_config()), 'Europe/Warsaw');
  v_zone uuid := (select zone_id from sauna_config());
  q jsonb;
  v_start timestamptz;
  v_end timestamptz;
  v_id uuid;
  v_now timestamp := push_clock() at time zone v_tz;
  v_first date := v_now::date + case when v_now::time < (s->>'cutoffTime')::time then 1 else 2 end; -- first day still open for requests
begin
  if not coalesce((s->>'enabled')::boolean, true) then raise exception 'Wynajem sauny na wyłączność jest teraz wyłączony — zadzwoń do nas.'; end if;
  if length(v_name) < 2 then raise exception 'Wpisz imię i nazwisko.'; end if;
  if length(v_name) > 80 then raise exception 'Za długie imię — skróć, proszę.'; end if;
  if length(v_msg) > 1000 then raise exception 'Wiadomość może mieć najwyżej 1000 znaków.'; end if;
  if v_phone is null then raise exception 'Podaj numer telefonu — potwierdzimy termin.'; end if;
  if v_phone !~ '^\+?[0-9 ()-]{7,20}$' then raise exception 'Sprawdź numer telefonu.'; end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Sprawdź adres e-mail.'; end if;
  if jsonb_typeof(p->'packages') <> 'array' then raise exception 'Wybierz, co chcesz wynająć.'; end if;
  select array_agg(x) into v_keys from jsonb_array_elements_text(p->'packages') x;
  begin
    v_date := (p->>'date')::date;
    v_time := (p->>'time')::time;
  exception when others then
    raise exception 'Wybierz dzień i godzinę.';
  end;
  if v_date is null or v_time is null then raise exception 'Wybierz dzień i godzinę.'; end if;
  q := rental_quote(v_keys, v_people, v_whisks);
  v_start := (v_date + v_time) at time zone v_tz;
  v_end := v_start + make_interval(hours => (q->>'hours')::int);
  if v_time < (s->>'openFrom')::time or (v_date + v_time + make_interval(hours => (q->>'hours')::int)) > (v_date + (s->>'openTo')::time) then
    raise exception 'Wynajem jest możliwy w godzinach %–% — przy % h zacznij najpóźniej o %.', s->>'openFrom', s->>'openTo', q->>'hours',
      to_char((s->>'openTo')::time - make_interval(hours => (q->>'hours')::int), 'HH24:MI');
  end if;
  if v_date < v_first then
    raise exception 'Prośby o wynajem przyjmujemy najpóźniej dzień wcześniej, do %. Na ten dzień jest już za późno — wybierz inny dzień.', s->>'cutoffTime';
  end if;
  if v_start > push_clock() + make_interval(days => (s->>'maxDaysAhead')::int) then
    raise exception 'Przyjmujemy prośby najwyżej % dni do przodu.', s->>'maxDaysAhead';
  end if;
  if zone_rented(v_zone, v_start, v_end) then raise exception 'Ten termin jest już zajęty — wybierz inny dzień albo godzinę.'; end if;
  -- ochrona przed zalewem (jak formularz zapytań, 0019)
  if v_source is not null and (select count(*) from venue_inquiries
                               where source_key = v_source and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'Za dużo próśb w krótkim czasie. Zadzwoń do nas albo spróbuj za godzinę.';
  end if;
  if (select count(*) from venue_inquiries where created_at > now() - interval '1 hour') >= 120 then
    raise exception 'Za dużo próśb w krótkim czasie. Zadzwoń do nas albo spróbuj za godzinę.';
  end if;
  insert into venue_inquiries (location_id, client_id, kind, contact_name, phone, email, people, whisks, wanted, wanted_text,
                               message, packages, quote, source_key)
    values (current_location(), auth.uid(), 'sauna', v_name, v_phone, v_email, v_people, nullif((q->>'whisks')::int, 0),
            tstzrange(v_start, v_end, '[)'),
            to_char(v_date, 'DD.MM.YYYY') || ', ' || to_char(v_time, 'HH24:MI') || '–' || to_char(v_time + make_interval(hours => (q->>'hours')::int), 'HH24:MI'),
            v_msg, q->'items', (q->>'total')::numeric, v_source)
    returning id into v_id;
  perform notify_owners('Sauna na wyłączność — nowa prośba 🔥',
    v_name || ' · ' || to_char(v_date, 'DD.MM') || ' ' || to_char(v_time, 'HH24:MI') || ' · ' || v_people || ' os. · '
      || (select string_agg(e->>'name', ' + ') from jsonb_array_elements(q->'items') e) || ' · ' || (q->>'total')::numeric || ' zł',
    '/admin/zapytania', 'rent:' || v_id);
  return jsonb_build_object('id', v_id, 'total', (q->>'total')::numeric, 'start', v_start, 'end', v_end);
end;
$$;
revoke all on function submit_private_sauna(jsonb) from public;
grant execute on function submit_private_sauna(jsonb) to anon, authenticated;

-- Last definition: 0075. Only change: the working hours for guests are not checked any more.
create or replace function block_rental_on_event() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  c closures;
begin
  if event_overlaps(lower(new.wanted), upper(new.wanted)) then
    raise exception 'W tym terminie jest wydarzenie — wybierz inny dzień albo godzinę.';
  end if;
  if not is_owner() then
    if exists (select 1 from rental_closed_days() d where d && new.wanted) then
      raise exception 'Tego dnia sauna jest zamknięta — wybierz inny dzień.';
    end if;
    c := closure_hit('sauna', new.wanted);
    if c.id is not null then raise exception '%', closure_text(c); end if;
    perform rental_check_day_hours(new.wanted);
  end if;
  return new;
end;
$$;
revoke all on function block_rental_on_event() from public, anon, authenticated;

-- Last definition: 0075. Changes: the time outside the working hours is not busy any more, cutoffTime, computed minHoursAhead.
create or replace function app_rental() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  s jsonb := rental_settings();
  v_zone uuid := (select zone_id from sauna_config());
  v_tz text := coalesce((select x.tz from sauna_config() x), 'Europe/Warsaw');
  v_now timestamp := push_clock() at time zone v_tz;
  v_first date := v_now::date + case when v_now::time < (s->>'cutoffTime')::time then 1 else 2 end; -- as in submit_private_sauna
begin
  return jsonb_build_object(
    'enabled', coalesce((s->>'enabled')::boolean, true), 'intro', s->>'intro',
    'openFrom', s->>'openFrom', 'openTo', s->>'openTo', 'maxDaysAhead', (s->>'maxDaysAhead')::int,
    'cutoffTime', s->>'cutoffTime',
    -- older apps count the first hour as now + minHoursAhead: the hours left to the start of the first allowed day
    'minHoursAhead', ceil(extract(epoch from (v_first::timestamp at time zone v_tz) - push_clock()) / 3600)::int,
    'hoursByDay', coalesce(s->'hoursByDay', '{}'::jsonb),
    'packages', coalesce((select jsonb_agg(e) from jsonb_array_elements(s->'packages') e where coalesce((e->>'visible')::boolean, true)), '[]'::jsonb),
    -- potwierdzone wynajmy, wydarzenia (0055), dni zamknięte ręcznie (0067) i zamknięcia sauny (0073); same godziny, bez nazw i nazwisk
    'busy', coalesce((select jsonb_agg(jsonb_build_object('start', lower(b.during), 'end', upper(b.during)) order by lower(b.during))
                      from (select rr.during from resource_reservations rr where rr.resource_id = v_zone and rr.active
                            union all
                            select tstzrange(e.starts_at, e.ends_at, '[)') from sessions e where e.kind = 'event' and not e.cancelled
                            union all
                            select d from rental_closed_days() d
                            union all
                            select c.during from closures c where c.scope in ('all', 'sauna')) b
                      where b.during && tstzrange(now(), now() + make_interval(days => (s->>'maxDaysAhead')::int + 1), '[)')), '[]'::jsonb));
end;
$$;
revoke all on function app_rental() from public;
grant execute on function app_rental() to anon, authenticated;
