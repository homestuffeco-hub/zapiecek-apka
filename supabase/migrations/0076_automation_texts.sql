-- 0076_automation_texts.sql - "edycja na maxa", batch 7 (22.12.2026): W1a + M2. Rule of the builder: the owner edits everything.
--   * W1a - the owner edits the texts of all automatic messages to clients (reminders, waitlist, free places tonight, "we miss you",
--     vouchers, passes, review request, points, birthday, visit changed / cancelled by the therapist). The defaults live in one JSON
--     block below (the app keeps the same copy); locations.settings->'automations' keeps only the differences.
--     Texts contain placeholders like {kiedy}; with no changes every message is identical to the one sent before this migration.
--   * New automation booking_confirm: the client gets a confirmation right after booking. OFF by default.
--   * M2 - a therapist may have own texts of the messages about their massages: providers.messages = {on, texts}.
--     Order for a massage: the therapist's text (when switched on) -> the owner's text -> the default.
--   * The names of the points saved by the owner (0071: settings->'texts' keys dukaty.one / dukaty.few / dukaty.many)
--     are now used in messages from the database too (pl_dukaty).
-- Older apps keep working: the existing functions keep their names, arguments and the shape of results.

-- =====================================================================
-- 1. Default texts and helpers
-- AUTOMATION_TEXT_DEFAULTS_BEGIN
create or replace function automation_text_defaults() returns jsonb language sql immutable set search_path = public as $json$ select '{
  "texts": {
    "booking_confirm_massage": {"group": "Rezerwacje", "label": "Potwierdzenie rezerwacji masażu", "switch": "booking_confirm",
      "title": "Rezerwacja przyjęta 🙂",
      "body": "{czesc} Czekamy na Ciebie {kiedy} — {masaz}{prowadzi}. Gdyby coś wypadło, odwołaj w aplikacji.",
      "fields": ["czesc", "imie", "kiedy", "dzien", "data", "godzina", "masaz", "masazysta", "prowadzi"], "maxTitle": 80, "maxBody": 400},
    "booking_confirm_session": {"group": "Rezerwacje", "label": "Potwierdzenie biletu (wieczór, wydarzenie)", "switch": "booking_confirm",
      "title": "Rezerwacja przyjęta 🙂",
      "body": "{czesc} Masz {miejsca} na {wydarzenie} — {kiedy}. Do zobaczenia w Zapiecku!",
      "fields": ["czesc", "imie", "kiedy", "dzien", "data", "godzina", "wydarzenie", "miejsca"], "maxTitle": 80, "maxBody": 400},
    "visit_changed": {"group": "Rezerwacje", "label": "Zmiana wizyty przez masażystę", "switch": null,
      "title": "Zmiana w Twojej wizycie",
      "body": "{szczegoly}{wiadomosc}",
      "fields": ["imie", "szczegoly", "wiadomosc"], "maxTitle": 80, "maxBody": 400},
    "visit_cancelled": {"group": "Rezerwacje", "label": "Odwołanie wizyty przez masażystę", "switch": null,
      "title": "Wizyta odwołana",
      "body": "{szczegoly}{wiadomosc}",
      "fields": ["imie", "szczegoly", "wiadomosc"], "maxTitle": 80, "maxBody": 400},
    "reminder_24h_evening": {"group": "Przypomnienia", "label": "Dzień przed: wieczór w saunie", "switch": "reminder_24h",
      "title": "Wieczór w saunie — {dzien} 🔥",
      "body": "Czekamy na Ciebie {kiedy}. Zabierz klapki, ręcznik i dobry humor — resztę mamy na miejscu.",
      "fields": ["imie", "kiedy", "dzien", "data", "godzina"], "maxTitle": 80, "maxBody": 400},
    "reminder_24h_event": {"group": "Przypomnienia", "label": "Dzień przed: wydarzenie", "switch": "reminder_24h",
      "title": "{wydarzenie} — {dzien}",
      "body": "Widzimy się {kiedy}. Przyjdź kilka minut wcześniej — będzie pięknie!",
      "fields": ["imie", "kiedy", "dzien", "data", "godzina", "wydarzenie"], "maxTitle": 80, "maxBody": 400},
    "reminder_24h_massage": {"group": "Przypomnienia", "label": "Dzień przed: masaż", "switch": "reminder_24h",
      "title": "Masaż {dzien} 🙂",
      "body": "Czekamy na Ciebie {kiedy} — {masaz}{prowadzi}. Gdyby coś wypadło, odwołaj w aplikacji — ktoś inny skorzysta.",
      "fields": ["imie", "kiedy", "dzien", "data", "godzina", "masaz", "masazysta", "prowadzi"], "maxTitle": 80, "maxBody": 400},
    "reminder_2h": {"group": "Przypomnienia", "label": "2 godziny przed masażem", "switch": "reminder_2h",
      "title": "Za 2 godziny masaż",
      "body": "{masaz} o {godzina}{prowadzi}. Zjedz coś lekkiego i przyjdź 10 minut wcześniej 🙂",
      "fields": ["imie", "godzina", "masaz", "masazysta", "prowadzi"], "maxTitle": 80, "maxBody": 400},
    "waitlist": {"group": "Przypomnienia", "label": "Zwolnione miejsce z listy oczekujących", "switch": "waitlist",
      "title": "Zwolniło się miejsce! 🎉",
      "body": "{wydarzenie} — {kiedy}. Kto pierwszy, ten lepszy: zarezerwuj w aplikacji.",
      "fields": ["imie", "kiedy", "dzien", "data", "godzina", "wydarzenie"], "maxTitle": 80, "maxBody": 400},
    "last_minute": {"group": "Wolne miejsca i powroty", "label": "Wolne miejsca dziś wieczorem (dla wszystkich)", "switch": "last_minute",
      "title": "Dziś wieczorem jest jeszcze miejsce 🔥",
      "body": "{zostalo} w saunie ({godziny}). Wpadnij odsapnąć po pracy — rezerwacja zajmie minutę.",
      "fields": ["zostalo", "godziny"], "maxTitle": 65, "maxBody": 240},
    "nudge": {"group": "Wolne miejsca i powroty", "label": "Dawno Cię nie było (dla wszystkich)", "switch": "nudge",
      "title": "Dawno Cię nie było 🌿",
      "body": "Tydzień w biegu? Daj sobie wieczór w saunie albo masaż — odpoczynek też jest w planie dnia. Czekamy na Ciebie!",
      "fields": [], "maxTitle": 65, "maxBody": 240},
    "voucher_expiry_soon": {"group": "Bony i karnety", "label": "Bon wygasa (do 7 dni)", "switch": "voucher_expiry",
      "title": "{wygasa} ⏳",
      "body": "{bon}{zostalo} jest ważny do {data}. Szkoda, żeby przepadł — zarezerwuj termin w aplikacji 🙂",
      "fields": ["imie", "wygasa", "bon", "zostalo", "data"], "maxTitle": 80, "maxBody": 400},
    "voucher_waiting": {"group": "Bony i karnety", "label": "Bon czeka (do 30 dni)", "switch": "voucher_expiry",
      "title": "Twój bon czeka 🎁",
      "body": "{bon}{zostalo} jest ważny do {data}. Umów masaż albo wieczór w saunie — należy Ci się odpoczynek.",
      "fields": ["imie", "bon", "zostalo", "data"], "maxTitle": 80, "maxBody": 400},
    "pass_expiry_soon": {"group": "Bony i karnety", "label": "Karnet traci ważność (do 3 dni)", "switch": "pass_expiry",
      "title": "{traci} ⏳",
      "body": "{karnet}: {zostalo}, ważny do {data}. Zarezerwuj termin w aplikacji — szkoda, żeby przepadły.",
      "fields": ["imie", "traci", "karnet", "zostalo", "data"], "maxTitle": 80, "maxBody": 400},
    "pass_waiting": {"group": "Bony i karnety", "label": "Na karnecie czekają wejścia (do 14 dni)", "switch": "pass_expiry",
      "title": "{czeka} 🎟️",
      "body": "{karnet}: {zostalo}, ważny do {data}. Zarezerwuj termin w aplikacji — szkoda, żeby przepadły.",
      "fields": ["imie", "czeka", "karnet", "zostalo", "data"], "maxTitle": 80, "maxBody": 400},
    "review_request": {"group": "Opinie i lojalność", "label": "Prośba o opinię po wizycie", "switch": "reviews",
      "title": "Jak było w Zapiecku? 🌿",
      "body": "Dziękujemy za wizytę{usluga}! Napisz nam, jak było — a jeśli masz minutę, zostaw opinię w Google. To bardzo pomaga.",
      "fields": ["imie", "usluga"], "maxTitle": 80, "maxBody": 400},
    "dukaty_expiry": {"group": "Opinie i lojalność", "label": "Dukaty wkrótce przepadną", "switch": null,
      "title": "Dukaty wkrótce przepadną ⏳",
      "body": "Masz {dukaty} ({kwota}), które tracą ważność {data}. Wykorzystaj je przy najbliższej wizycie — zapłacisz nimi w aplikacji.",
      "fields": ["imie", "dukaty", "kwota", "data"], "maxTitle": 80, "maxBody": 400},
    "birthday": {"group": "Opinie i lojalność", "label": "Urodziny", "switch": "birthday",
      "title": "Wszystkiego najlepszego! 🎂",
      "body": "Z okazji urodzin dostajesz {dukaty} ({kwota}) do wykorzystania w Zapiecku. Zrób sobie prezent — masaż albo wieczór w saunie!",
      "fields": ["imie", "dukaty", "kwota"], "maxTitle": 80, "maxBody": 400}
  },
  "fields": {
    "czesc": {"label": "Powitanie", "sample": "Cześć Ala!"},
    "imie": {"label": "Imię klienta", "sample": "Ala"},
    "kiedy": {"label": "Kiedy (słownie)", "sample": "jutro o 14:00"},
    "dzien": {"label": "Dzień (słownie)", "sample": "jutro"},
    "data": {"label": "Data", "sample": "23.12.2026"},
    "godzina": {"label": "Godzina", "sample": "14:00"},
    "godziny": {"label": "Godziny wieczoru", "sample": "17:00–23:00"},
    "masaz": {"label": "Masaż", "sample": "Masaż relaksacyjny"},
    "masazysta": {"label": "Masażysta", "sample": "Ania"},
    "prowadzi": {"label": "Kto prowadzi (z przecinkiem)", "sample": ", prowadzi Ania"},
    "wydarzenie": {"label": "Wydarzenie", "sample": "Noc saunowa"},
    "miejsca": {"label": "Liczba miejsc", "sample": "2 miejsca"},
    "zostalo": {"label": "Ile zostało", "sample": "Zostały 3 wolne miejsca"},
    "bon": {"label": "Nazwa bonu", "sample": "Bon na 200 zł"},
    "karnet": {"label": "Nazwa karnetu", "sample": "Karnet 5 masaży"},
    "wygasa": {"label": "Kiedy bon wygasa", "sample": "Bon wygasa za 3 dni"},
    "traci": {"label": "Kiedy karnet traci ważność", "sample": "Karnet traci ważność za 2 dni"},
    "czeka": {"label": "Ile wejść czeka", "sample": "Na karnecie czekają 3 wejścia"},
    "usluga": {"label": "Usługa w nawiasie", "sample": " (Masaż relaksacyjny)"},
    "dukaty": {"label": "Dukaty", "sample": "120 dukatów"},
    "kwota": {"label": "Wartość w złotych", "sample": "12 zł"},
    "szczegoly": {"label": "Szczegóły wizyty", "sample": "Masaż, 23.12, 14:00, Ania. Zmienione: godzina."},
    "wiadomosc": {"label": "Wiadomość masażysty", "sample": " Wiadomość: przepraszam za zmianę."}
  }
}'::jsonb $json$;
-- AUTOMATION_TEXT_DEFAULTS_END

-- jsonb does not keep the order of keys, so the order of the list (the same as above) is written down here.
create or replace function automation_text_keys() returns text[]
language sql immutable set search_path = public as $$
  select array['booking_confirm_massage', 'booking_confirm_session', 'visit_changed', 'visit_cancelled',
               'reminder_24h_evening', 'reminder_24h_event', 'reminder_24h_massage', 'reminder_2h', 'waitlist',
               'last_minute', 'nudge', 'voucher_expiry_soon', 'voucher_waiting', 'pass_expiry_soon', 'pass_waiting',
               'review_request', 'dukaty_expiry', 'birthday'];
$$;

-- The texts a therapist may change for their own massages.
create or replace function therapist_text_keys() returns text[]
language sql immutable set search_path = public as $$
  select array['booking_confirm_massage', 'reminder_24h_massage', 'reminder_2h', 'visit_changed', 'visit_cancelled'];
$$;

-- Defaults with the owner's changes: {key: {group, label, switch, title, body, fields, maxTitle, maxBody}}.
create or replace function automation_texts() returns jsonb
language sql stable security definer set search_path = public as $$
  with o as (select coalesce((select settings->'automations' from locations where id = current_location()), '{}'::jsonb) as j)
  select jsonb_object_agg(d.key, d.value
           || jsonb_strip_nulls(jsonb_build_object('title', o.j->d.key->>'title', 'body', o.j->d.key->>'body')))
  from o cross join jsonb_each(automation_text_defaults()->'texts') d;
$$;

-- The therapist's own texts (section 6); here because automation_text reads the column.
alter table providers add column if not exists messages jsonb not null default '{}'::jsonb;
comment on column providers.messages is 'Own texts of client messages (0076): {on, texts: {key: {title?, body?}}}, only the keys from therapist_text_keys()';

-- The text to send: the therapist's own (switched on, only their five texts) -> the owner's -> the default. Each part on its own.
create or replace function automation_text(p_key text, p_provider uuid default null) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('title', coalesce(t.j->>'title', o.j->>'title'), 'body', coalesce(t.j->>'body', o.j->>'body'))
  from (select automation_texts()->p_key as j) o
  left join (select messages->'texts'->p_key as j from providers
             where id = p_provider and messages->'on' = 'true'::jsonb and p_key = any (therapist_text_keys())) t on true;
$$;

-- Puts values into placeholders in one pass (a value is never treated as a template); an unknown or missing one disappears.
create or replace function fill_text(p_text text, p_vars jsonb) returns text
language sql immutable set search_path = public as $$
  select coalesce(string_agg(case when r.m[1] ~ '^\{[a-z_]+\}$' then coalesce(p_vars->>btrim(r.m[1], '{}'), '') else r.m[1] end, '' order by r.ord), '')
  from regexp_matches(replace(p_text, '{imię}', '{imie}'), '\{[a-z_]+\}|[^{]+|\{', 'g') with ordinality r(m, ord);
$$;

-- A ready message {title, body}. A part that would be blank (for example only {imie} for a client without a name) falls back to the default.
create or replace function automation_message(p_key text, p_vars jsonb, p_provider uuid default null) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'title', case when btrim(fill_text(t.j->>'title', p_vars)) = '' then fill_text(d.j->>'title', p_vars) else fill_text(t.j->>'title', p_vars) end,
    'body', case when btrim(fill_text(t.j->>'body', p_vars)) = '' then fill_text(d.j->>'body', p_vars) else fill_text(t.j->>'body', p_vars) end)
  from (select automation_text(p_key, p_provider) as j) t, (select automation_text_defaults()->'texts'->p_key as j) d;
$$;

-- {imie} and {czesc} of a client; an empty name when unknown.
create or replace function client_text_vars(p_client uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('imie', x.n, 'czesc', case when x.n = '' then 'Cześć!' else 'Cześć ' || x.n || '!' end)
  from (select coalesce((select substring(full_name from '\S+') from profiles where id = p_client), '') as n) x;
$$;

-- {kiedy}, {dzien}, {data} and {godzina} of a visit. p_absolute: never "dziś" / "jutro", always the day itself ("śr, 23 gru", as in pl_when).
create or replace function time_text_vars(p_ts timestamptz, p_absolute boolean default false) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('kiedy', x.d || ' o ' || to_char(x.t, 'HH24:MI'), 'dzien', x.d,
    'data', to_char(x.t, 'DD.MM.YYYY'), 'godzina', to_char(x.t, 'HH24:MI'))
  from (select l.t, case when p_absolute
          then (array['nd', 'pon', 'wt', 'śr', 'czw', 'pt', 'sob'])[extract(dow from l.t)::int + 1] || ', ' || extract(day from l.t)::int || ' '
               || (array['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru'])[extract(month from l.t)::int]
          else split_part(pl_when(p_ts), ' o ', 1) end as d
        from (select p_ts at time zone push_tz() as t) l) x;
$$;

-- Limits and placeholders of one text (null = this part is not changed). Used for the owner and for the therapist.
create or replace function automation_validate(p_key text, p_title text, p_body text, p_label text) returns void
language plpgsql stable set search_path = public as $$
declare
  d jsonb := automation_text_defaults()->'texts'->p_key;
  v_text text;
  v_tag text;
begin
  if d is null then raise exception 'Nieznany tekst: %', p_key; end if;
  if length(btrim(p_title)) > (d->>'maxTitle')::int then raise exception 'Tytuł „%” może mieć najwyżej % znaków.', p_label, d->>'maxTitle'; end if;
  if length(btrim(p_body)) > (d->>'maxBody')::int then raise exception 'Treść „%” może mieć najwyżej % znaków.', p_label, d->>'maxBody'; end if;
  foreach v_text in array array[p_title, p_body] loop
    for v_tag in select m[1] from regexp_matches(replace(v_text, '{imię}', '{imie}'), '\{([^{}]*)\}', 'g') m loop
      if not d->'fields' ? v_tag then
        if jsonb_array_length(d->'fields') = 0 then raise exception 'Nieznane pole {%} w tekście „%”. Ten tekst nie ma pól do wstawienia.', v_tag, p_label; end if;
        raise exception 'Nieznane pole {%} w tekście „%”. Dostępne: %.', v_tag, p_label,
          (select string_agg('{' || f.v || '}', ', ' order by f.ord) from jsonb_array_elements_text(d->'fields') with ordinality f(v, ord));
      end if;
    end loop;
    -- a brace left without its pair would reach the client literally
    if regexp_replace(v_text, '\{[^{}]*\}', '', 'g') ~ '[{}]' then
      raise exception 'W tekście „%” został pojedynczy nawias { albo }. Usuń go albo wpisz całe pole, np. {imie}.', p_label;
    end if;
  end loop;
end;
$$;

-- Merges changes {key: {title?, body?}} into the saved differences. Null, empty or the same as p_base = the difference disappears.
create or replace function automation_merge(p_cur jsonb, p_new jsonb, p_base jsonb, p_allowed text[] default null) returns jsonb
language plpgsql stable set search_path = public as $$
declare
  v_out jsonb := coalesce(p_cur, '{}'::jsonb);
  v_one jsonb;
  k text;
  v jsonb;
  f text;
  s text;
begin
  if jsonb_typeof(p_new) is distinct from 'object' then raise exception 'Nieprawidłowe dane.'; end if;
  for k, v in select * from jsonb_each(p_new) loop
    if not p_base ? k then raise exception 'Nieznany tekst: %', k; end if;
    if p_allowed is not null and not (k = any (p_allowed)) then raise exception 'Masażysta może zmienić tylko teksty o masażach.'; end if;
    if jsonb_typeof(v) = 'null' then v_out := v_out - k; continue; end if;
    if jsonb_typeof(v) <> 'object' then raise exception 'Nieprawidłowe dane.'; end if;
    v_one := coalesce(v_out->k, '{}'::jsonb);
    for f in select jsonb_object_keys(v) loop
      if f not in ('title', 'body') or jsonb_typeof(v->f) not in ('string', 'null') then raise exception 'Nieprawidłowe dane.'; end if;
      s := btrim(coalesce(v->>f, ''), E' \t\r\n');
      if s = '' or s = p_base->k->>f then v_one := v_one - f; else v_one := v_one || jsonb_build_object(f, s); end if;
    end loop;
    perform automation_validate(k, v_one->>'title', v_one->>'body', p_base->k->>'label');
    v_out := case when v_one = '{}'::jsonb then v_out - k else v_out || jsonb_build_object(k, v_one) end;
  end loop;
  return v_out;
end;
$$;

-- Placeholders of one text for the editor: [{tag, label, sample}]. {zostalo} means something else for vouchers and passes, so its sample differs.
create or replace function automation_fields(p_key text) returns jsonb
language sql immutable set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('tag', f.v, 'label', d.j->'fields'->f.v->>'label',
           'sample', case when f.v = 'zostalo' and p_key like 'voucher%' then ' (zostało 120 zł)'
                          when f.v = 'zostalo' and p_key like 'pass%' then 'zostały 3 wejścia'
                          else d.j->'fields'->f.v->>'sample' end) order by f.ord), '[]'::jsonb)
  from (select automation_text_defaults() as j) d
  cross join lateral jsonb_array_elements_text(d.j->'texts'->p_key->'fields') with ordinality f(v, ord);
$$;

revoke all on function automation_text_defaults(), automation_text_keys(), therapist_text_keys(), automation_texts(), automation_text(text, uuid),
  fill_text(text, jsonb), automation_message(text, jsonb, uuid), client_text_vars(uuid), time_text_vars(timestamptz, boolean),
  automation_validate(text, text, text, text), automation_merge(jsonb, jsonb, jsonb, text[]), automation_fields(text) from public, anon, authenticated;

-- "1 dukat / 2 dukaty / 5 dukatów" with the owner's own names (Panel -> texts of the app, 0071). Last definition: 0021.
create or replace function pl_dukaty(n int) returns text
language sql stable security definer set search_path = public as $$
  select n || ' ' || pl_plural(abs(n), coalesce(t.j->>'dukaty.one', 'dukat'), coalesce(t.j->>'dukaty.few', 'dukaty'), coalesce(t.j->>'dukaty.many', 'dukatów'))
  from (select (select settings->'texts' from locations where id = current_location()) as j) t;
$$;
revoke all on function pl_dukaty(int) from public, anon, authenticated;

-- =====================================================================
-- 2. The switch booking_confirm: off until the owner turns it on, also in a location without a row.
alter table push_automations drop constraint if exists push_automations_key_check;
alter table push_automations add constraint push_automations_key_check
  check (key in ('reminder_24h', 'reminder_2h', 'waitlist', 'last_minute', 'nudge', 'voucher_expiry', 'pass_expiry',
                 'staff_massage', 'staff_sauna', 'staff_event', 'staff_therapist', 'booking_confirm'));
insert into push_automations (location_id, key, enabled)
  select id, 'booking_confirm', false from locations
  on conflict (location_id, key) do nothing;

-- Last definition: 0012. A missing row still means "on", except for booking_confirm.
create or replace function push_automation_on(p_key text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select enabled from push_automations where location_id = current_location() and key = p_key), p_key <> 'booking_confirm');
$$;
revoke all on function push_automation_on(text) from public, anon, authenticated;

-- Last definition: 0050. New key: booking_confirm.
create or replace function admin_set_push_automation(p_key text, p_enabled boolean, p_params jsonb default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  k text;
begin
  perform assert_owner();
  if p_key not in ('reminder_24h', 'reminder_2h', 'waitlist', 'last_minute', 'nudge', 'voucher_expiry', 'pass_expiry',
                   'staff_massage', 'staff_sauna', 'staff_event', 'staff_therapist', 'booking_confirm') then raise exception 'Nieznany automat.'; end if;
  if p_enabled is null then raise exception 'Brak wartości.'; end if;
  if p_params is not null then
    if jsonb_typeof(p_params) <> 'object' then raise exception 'Nieprawidłowe ustawienia.'; end if;
    for k in select jsonb_object_keys(p_params) loop
      if jsonb_typeof(p_params->k) <> 'number' then raise exception 'Nieprawidłowe ustawienia.'; end if;
    end loop;
    if (p_params ? 'hour' and (p_params->>'hour')::int not between 9 and 19)
       or (p_params ? 'minFree' and (p_params->>'minFree')::int not between 1 and 100)
       or (p_params ? 'weekday' and (p_params->>'weekday')::int not between 1 and 7)
       or (p_params ? 'afterDays' and (p_params->>'afterDays')::int not between 7 and 365) then
      raise exception 'Ustawienie poza zakresem.';
    end if;
  end if;
  insert into push_automations (location_id, key, enabled, params)
    values (current_location(), p_key, p_enabled, coalesce(p_params, '{}'::jsonb))
  on conflict (location_id, key) do update set enabled = excluded.enabled,
    params = case when p_params is null then push_automations.params else push_automations.params || p_params end;
end;
$$;
revoke all on function admin_set_push_automation(text, boolean, jsonb) from public, anon;
grant execute on function admin_set_push_automation(text, boolean, jsonb) to authenticated;

-- Last definition: 0050. New key: booking_confirm.
create or replace function admin_push_overview() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_owner();
  return jsonb_build_object(
    'devices', (select count(*) from push_tokens where disabled_at is null),
    'people', (select count(distinct user_id) from push_tokens where disabled_at is null),
    'accounts', (select count(*) from profiles),
    'topics', jsonb_build_object(
      'events', (select count(*) from profiles p left join notification_preferences np on np.user_id = p.id where coalesce(np.events, true)),
      'promotions', (select count(*) from profiles p left join notification_preferences np on np.user_id = p.id where coalesce(np.promotions, true)),
      'articles', (select count(*) from profiles p left join notification_preferences np on np.user_id = p.id where coalesce(np.articles, true)),
      'recaps', (select count(*) from profiles p left join notification_preferences np on np.user_id = p.id where coalesce(np.recaps, true)),
      'last_minute', (select count(*) from profiles p left join notification_preferences np on np.user_id = p.id where coalesce(np.last_minute, true)),
      'nudges', (select count(*) from profiles p left join notification_preferences np on np.user_id = p.id where coalesce(np.nudges, true))),
    'automations', (select jsonb_object_agg(k, jsonb_build_object(
        'enabled', push_automation_on(k),
        'params', coalesce(a.params, '{}'::jsonb)))
      from unnest(array['reminder_24h', 'reminder_2h', 'waitlist', 'last_minute', 'nudge', 'voucher_expiry', 'pass_expiry',
                        'staff_massage', 'staff_sauna', 'staff_event', 'staff_therapist', 'booking_confirm']) k
      left join push_automations a on a.location_id = current_location() and a.key = k));
end;
$$;
revoke all on function admin_push_overview() from public, anon;
grant execute on function admin_push_overview() to authenticated;

-- =====================================================================
-- 3. Confirmation for the client right after booking. Deferred to the end of the transaction (like 0022): the items, the room and
-- the promotion package are there only then, so the current row is read again (NEW is the row from the moment of the insert).
create or replace function client_booking_confirm() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  b bookings;
  v_kind text;
  v_start timestamptz;
  v_prov uuid;
  v_name text;
  v_seats int;
  v_vars jsonb;
  m jsonb;
begin
  begin
    if new.client_id is null or not push_automation_on('booking_confirm') then return null; end if;
    select * into b from bookings where id = new.id;
    if not found or b.client_id is null or b.status <> 'confirmed' then return null; end if;
    if b.promotion_group is not null and not b.promotion_main then return null; end if; -- a package = one confirmation
    v_kind := booking_kind(b.id);
    v_start := booking_start(b.id);
    if v_kind not in ('masaz', 'sauna', 'wydarzenie') or v_start is null or v_start <= push_clock() then return null; end if;
    -- Late in the evening the message may leave only at 7:00 the next day (push_in_window), when "jutro" would mean the wrong day.
    -- 21:50 and not 22:00, because the queue is sent every 2 minutes.
    v_vars := client_text_vars(b.client_id) || time_text_vars(v_start, (push_clock() at time zone push_tz())::time >= time '21:50');
    if v_kind = 'masaz' then
      v_prov := booking_provider(b.id);
      v_name := (select display_name from providers where id = v_prov);
      m := automation_message('booking_confirm_massage', v_vars || jsonb_build_object('masaz', coalesce(booking_title(b.id), 'masaż'),
        'masazysta', v_name, 'prowadzi', ', prowadzi ' || v_name), v_prov);
    else
      select coalesce(sum(bi.seats), 0)::int into v_seats from booking_items bi where bi.booking_id = b.id and bi.session_id is not null;
      m := automation_message('booking_confirm_session', v_vars || jsonb_build_object('wydarzenie', coalesce(booking_title(b.id), 'Wieczór w saunie'),
        'miejsca', v_seats || ' ' || pl_plural(v_seats, 'miejsce', 'miejsca', 'miejsc')));
    end if;
    perform push_personal(b.client_id, 'info', m->>'title', m->>'body', '/konto', 'cf:' || b.id);
  exception when others then
    raise warning 'client_booking_confirm: %', sqlerrm; -- a message never blocks a booking
  end;
  return null;
end;
$$;
revoke all on function client_booking_confirm() from public, anon, authenticated;
drop trigger if exists bookings_client_confirm on bookings;
create constraint trigger bookings_client_confirm after insert on bookings
  deferrable initially deferred for each row execute function client_booking_confirm();

-- =====================================================================
-- 4. The automations use the texts from above. Only the composition of titles and bodies changes.
-- Last definition: 0012.
create or replace function push_run_automations() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_now timestamptz := push_clock();
  v_tz text := push_tz();
  v_local timestamp := v_now at time zone v_tz;
  r record;
  n_rem int := 0;
  n_wait int := 0;
  v_ev jsonb;
  v_left int;
  v_campaigns int := 0;
  v_vars jsonb;
  m jsonb;
begin
  -- przypomnienie dzień przed (wizyty umówione co najmniej 6 h wcześniej)
  if push_automation_on('reminder_24h') then
    for r in
      select t.booking_id, t.client_id, t.starts_at, se.kind as skind, coalesce(se.title, s.name) as what,
             (select pr.display_name from resource_reservations rr join providers pr on pr.id = rr.provider_id
              where rr.booking_id = t.booking_id limit 1) as therapist
      from client_booking_times() t
      left join sessions se on se.id = t.session_id
      left join lateral (select bi.service_id from booking_items bi where bi.booking_id = t.booking_id and bi.service_id is not null
                         order by bi.id limit 1) it on true
      left join services s on s.id = it.service_id
      where t.status in ('pending', 'confirmed') and t.starts_at > v_now and t.starts_at <= v_now + interval '24 hours'
        and t.starts_at - t.created_at >= interval '6 hours'
        and not exists (select 1 from push_messages m where m.dedupe_key = 'r24:' || t.booking_id)
    loop
      v_vars := client_text_vars(r.client_id) || time_text_vars(r.starts_at);
      if r.skind = 'sauna_evening' then
        m := automation_message('reminder_24h_evening', v_vars);
      elsif r.skind = 'event' then
        m := automation_message('reminder_24h_event', v_vars || jsonb_build_object('wydarzenie', left(r.what, 50)));
      else
        m := automation_message('reminder_24h_massage', v_vars || jsonb_build_object('masaz', coalesce(r.what, 'masaż'),
          'masazysta', r.therapist, 'prowadzi', ', prowadzi ' || r.therapist), booking_provider(r.booking_id));
      end if;
      perform push_personal(r.client_id, 'reminder', m->>'title', m->>'body', '/konto', 'r24:' || r.booking_id);
      n_rem := n_rem + 1;
    end loop;
  end if;

  -- 2 godziny przed masażem
  if push_automation_on('reminder_2h') then
    for r in
      select t.booking_id, t.client_id, t.starts_at, s.name as what,
             (select pr.display_name from resource_reservations rr join providers pr on pr.id = rr.provider_id
              where rr.booking_id = t.booking_id limit 1) as therapist
      from client_booking_times() t
      left join lateral (select bi.service_id from booking_items bi where bi.booking_id = t.booking_id and bi.service_id is not null
                         order by bi.id limit 1) it on true
      left join services s on s.id = it.service_id
      where t.session_id is null and t.status in ('pending', 'confirmed')
        and t.starts_at > v_now and t.starts_at <= v_now + interval '2 hours'
        and t.starts_at - t.created_at >= interval '3 hours'
        and not exists (select 1 from push_messages m where m.dedupe_key = 'r2:' || t.booking_id)
    loop
      m := automation_message('reminder_2h', client_text_vars(r.client_id) || time_text_vars(r.starts_at)
        || jsonb_build_object('masaz', coalesce(r.what, 'Masaż'), 'masazysta', r.therapist, 'prowadzi', ', prowadzi ' || r.therapist),
        booking_provider(r.booking_id));
      perform push_personal(r.client_id, 'reminder', m->>'title', m->>'body', '/konto', 'r2:' || r.booking_id);
      n_rem := n_rem + 1;
    end loop;
  end if;

  -- zwolniło się miejsce (lista oczekujących)
  if push_automation_on('waitlist') then
    for r in
      select w.id, w.client_id, w.seats, s.id as sid, s.kind as skind, coalesce(s.title, sv.name) as what, s.starts_at, s.ends_at
      from waitlist w
      join sessions s on s.id = w.session_id
      join services sv on sv.id = s.service_id
      where w.notified_at is null and not s.cancelled
        and case when s.kind = 'sauna_evening' then s.ends_at - interval '2 hours' else s.starts_at end > v_now
        and s.capacity - session_taken(s.id) >= w.seats
    loop
      m := automation_message('waitlist', client_text_vars(r.client_id) || time_text_vars(r.starts_at)
        || jsonb_build_object('wydarzenie', coalesce(r.what, 'Wieczór w saunie')));
      perform push_personal(r.client_id, 'waitlist', m->>'title', m->>'body',
        case when r.skind = 'sauna_evening' then '/sauna' else '/wydarzenia' end, 'wl:' || r.id);
      update waitlist set notified_at = v_now where id = r.id;
      n_wait := n_wait + 1;
    end loop;
  end if;

  -- wolne miejsca dziś wieczorem (raz dziennie, od godziny z ustawień)
  if push_automation_on('last_minute')
     and extract(hour from v_local) >= push_automation_param('last_minute', 'hour', 13)
     and extract(hour from v_local) < 20
     and not exists (select 1 from push_campaigns c where c.automation = 'last_minute' and c.location_id = current_location()
                       and (c.scheduled_for at time zone v_tz)::date = v_local::date) then
    v_ev := app_sauna_evenings(v_local::date, 1)->'evenings'->0;
    v_left := coalesce((v_ev->>'left')::int, 0);
    if v_ev->>'status' = 'open' and v_left >= push_automation_param('last_minute', 'minFree', 5) then
      m := automation_message('last_minute', jsonb_build_object(
        'zostalo', pl_plural(v_left, 'Zostało', 'Zostały', 'Zostało') || ' ' || v_left || ' ' || pl_plural(v_left, 'wolne miejsce', 'wolne miejsca', 'wolnych miejsc'),
        'godziny', to_char((v_ev->>'start')::timestamptz at time zone v_tz, 'HH24:MI') || '–' || to_char((v_ev->>'end')::timestamptz at time zone v_tz, 'HH24:MI')));
      insert into push_campaigns (location_id, topic, title, body, route, audience, scheduled_for, automation)
        values (current_location(), 'last_minute', left(m->>'title', 65), left(m->>'body', 240),
                '/sauna', 'free_tonight:' || v_local::date, v_now, 'last_minute');
      v_campaigns := v_campaigns + 1;
    end if;
  end if;

  -- „dawno Cię nie było” (raz w tygodniu, w ustawiony dzień i godzinę)
  if push_automation_on('nudge')
     and extract(isodow from v_local) = push_automation_param('nudge', 'weekday', 4)
     and extract(hour from v_local) >= push_automation_param('nudge', 'hour', 11)
     and not exists (select 1 from push_campaigns c where c.automation = 'nudge' and c.location_id = current_location()
                       and c.scheduled_for > v_now - interval '6 days') then
    m := automation_message('nudge', '{}'::jsonb);
    insert into push_campaigns (location_id, topic, title, body, route, audience, scheduled_for, automation)
      values (current_location(), 'nudges', left(m->>'title', 65), left(m->>'body', 240),
              '/sauna', 'lapsed:' || push_automation_param('nudge', 'afterDays', 30), v_now, 'nudge');
    v_campaigns := v_campaigns + 1;
  end if;

  return jsonb_build_object('reminders', n_rem, 'waitlist', n_wait, 'campaigns', v_campaigns);
end;
$$;
revoke all on function push_run_automations() from public, anon, authenticated;

-- Last definition: 0015.
create or replace function voucher_run_reminders() returns int
language plpgsql security definer set search_path = public as $$
declare
  v_today date := voucher_today();
  r record;
  n int := 0;
  v_vars jsonb;
  m jsonb;
begin
  if not push_automation_on('voucher_expiry') then return 0; end if;
  for r in
    select v.id, v.title, v.kind, v.balance, v.valid_until, coalesce(v.holder_id, v.buyer_id) as to_user, v.valid_until - v_today as days
    from vouchers v
    where v.location_id = current_location() and v.status = 'active' and coalesce(v.holder_id, v.buyer_id) is not null
      and v.valid_until >= v_today and v.valid_until - v_today <= 30
  loop
    v_vars := client_text_vars(r.to_user) || jsonb_build_object('bon', r.title, 'data', to_char(r.valid_until, 'DD.MM.YYYY'),
      'zostalo', case when r.kind = 'amount' then ' (zostało ' || pl_money(r.balance) || ')' else '' end,
      'wygasa', case when r.days = 0 then 'Ostatni dzień ważności bonu' else 'Bon wygasa za ' || r.days || ' ' || pl_plural(r.days, 'dzień', 'dni', 'dni') end);
    if r.days <= 7 then
      if not exists (select 1 from push_messages where dedupe_key = 'vx7:' || r.id) then
        m := automation_message('voucher_expiry_soon', v_vars);
        perform push_personal(r.to_user, 'reminder', m->>'title', m->>'body', '/bony', 'vx7:' || r.id);
        n := n + 1;
      end if;
    elsif not exists (select 1 from push_messages where dedupe_key = 'vx30:' || r.id)
          and exists (select 1 from vouchers x where x.id = r.id and x.paid_at < push_clock() - interval '14 days') then
      m := automation_message('voucher_waiting', v_vars);
      perform push_personal(r.to_user, 'reminder', m->>'title', m->>'body', '/bony', 'vx30:' || r.id);
      n := n + 1;
    end if;
  end loop;
  return n;
end;
$$;
revoke all on function voucher_run_reminders() from public, anon, authenticated;

-- Last definition: 0017.
create or replace function pass_run_reminders() returns int
language plpgsql security definer set search_path = public as $$
declare
  v_today date := voucher_today();
  r record;
  n int := 0;
  v_key text;
  v_entries text;
  m jsonb;
begin
  if not push_automation_on('pass_expiry') then return 0; end if;
  for r in
    select x.id, x.title, x.client_id, x.valid_until, x.valid_until - v_today as days, pass_left(x.id) as left_n
    from passes x
    where x.location_id = current_location() and x.status = 'active' and x.client_id is not null
      and x.valid_until >= v_today and x.valid_until - v_today <= 14
  loop
    continue when r.left_n <= 0;
    v_key := case when r.days <= 3 then 'px3:' else 'px14:' end || r.id;
    continue when exists (select 1 from push_messages where dedupe_key = v_key);
    v_entries := r.left_n || ' ' || pl_plural(r.left_n, 'wejście', 'wejścia', 'wejść');
    m := automation_message(case when r.days <= 3 then 'pass_expiry_soon' else 'pass_waiting' end,
      client_text_vars(r.client_id) || jsonb_build_object('karnet', r.title, 'data', to_char(r.valid_until, 'DD.MM.YYYY'),
        'traci', 'Karnet traci ważność ' || case r.days when 0 then 'dziś' when 1 then 'jutro' else 'za ' || r.days || ' dni' end,
        'czeka', 'Na karnecie ' || pl_plural(r.left_n, 'czeka', 'czekają', 'czeka') || ' ' || v_entries,
        'zostalo', pl_plural(r.left_n, 'zostało', 'zostały', 'zostało') || ' ' || v_entries));
    perform push_personal(r.client_id, 'reminder', m->>'title', m->>'body', '/karnety', v_key);
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke all on function pass_run_reminders() from public, anon, authenticated;

-- Last definition: 0020.
create or replace function review_run_requests() returns int
language plpgsql security definer set search_path = public as $$
declare
  s jsonb := review_settings();
  v_now timestamptz := push_clock();
  v_delay interval;
  r record;
  n int := 0;
  m jsonb;
begin
  if not coalesce((s->>'enabled')::boolean, true) or nullif(s->>'googleUrl', '') is null then return 0; end if;
  if not push_in_window('campaign') then return 0; end if;
  v_delay := make_interval(hours => coalesce((s->>'delayHours')::int, 3));
  for r in
    select distinct on (e.client_id) e.booking_id, e.client_id, e.service
    from client_booking_ends() e
    left join notification_preferences np on np.user_id = e.client_id
    where e.ends_at <= v_now - v_delay and e.ends_at > v_now - v_delay - interval '2 days'
      and coalesce(np.nudges, true)
      and not exists (select 1 from feedback f where f.booking_id = e.booking_id)
      and not exists (select 1 from push_messages m where m.user_id = e.client_id and m.dedupe_key like 'review:%'
                      and m.created_at > v_now - interval '60 days')
    order by e.client_id, e.ends_at desc
  loop
    m := automation_message('review_request', client_text_vars(r.client_id) || jsonb_build_object('usluga', ' (' || r.service || ')'));
    perform push_personal(r.client_id, 'info', m->>'title', m->>'body', '/opinia?b=' || r.booking_id, 'review:' || r.booking_id);
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke all on function review_run_requests() from public, anon, authenticated;

-- Last definition: 0026.
create or replace function loyalty_run() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  s jsonb := loyalty_settings();
  v_today date := voucher_today();
  v_leap boolean := extract(day from (date_trunc('year', v_today) + interval '2 months' - interval '1 day')) = 29;
  r record;
  v_id bigint;
  n_exp int := 0;
  n_rem int := 0;
  n_bday int := 0;
  n_card int := 0;
  v_key text;
  m jsonb;
begin
  -- 1. przepadłe dukaty (każdy portfel)
  for r in select id, client_id, location_id, remaining, provider_id from dukat_entries
           where points > 0 and undone_at is null and remaining > 0 and expires_on < v_today for update skip locked loop
    insert into dukat_entries (location_id, client_id, kind, points, ref, note, provider_id)
      values (r.location_id, r.client_id, 'expire', -r.remaining, 'expire:' || r.id, 'Minęła ważność', r.provider_id);
    update dukat_entries set remaining = 0 where id = r.id;
    n_exp := n_exp + 1;
  end loop;
  if not push_in_window('campaign') then
    return jsonb_build_object('expired', n_exp, 'reminders', 0, 'birthdays', 0, 'cards', 0);
  end if;
  -- 2. przypomnienie: dukaty (z wszystkich portfeli) tracą ważność w ciągu 30 dni — raz na 30 dni
  for r in select client_id, sum(remaining)::int as pts, sum(dukat_value(remaining, provider_id)) as val, min(expires_on) as d
           from dukat_entries
           where points > 0 and undone_at is null and remaining > 0 and expires_on between v_today and v_today + 30
           group by client_id loop
    v_key := 'dx:' || r.client_id || ':' || ((v_today - date '2000-01-01') / 30);
    continue when exists (select 1 from push_messages m where m.dedupe_key = v_key);
    m := automation_message('dukaty_expiry', client_text_vars(r.client_id)
      || jsonb_build_object('dukaty', pl_dukaty(r.pts), 'kwota', pl_money(r.val), 'data', to_char(r.d, 'DD.MM.YYYY')));
    perform push_personal(r.client_id, 'reminder', m->>'title', m->>'body', '/portfel', v_key);
    n_rem := n_rem + 1;
  end loop;
  -- 3. urodziny (tylko program Zapiecka; 29 lutego → 28 lutego w roku nieprzestępnym)
  if (s->>'enabled')::boolean and (s->>'birthdayEnabled')::boolean and (s->>'birthdayPoints')::int > 0 then
    for r in select p.id from profiles p
             where p.birth_date is not null
               and (to_char(p.birth_date, 'MM-DD') = to_char(v_today, 'MM-DD')
                    or (not v_leap and to_char(p.birth_date, 'MM-DD') = '02-29' and to_char(v_today, 'MM-DD') = '02-28')) loop
      v_id := dukat_earn(r.id, 'birthday', (s->>'birthdayPoints')::int, null, 'birthday:' || extract(year from v_today), 'Prezent urodzinowy 🎂');
      continue when v_id is null;
      m := automation_message('birthday', client_text_vars(r.id)
        || jsonb_build_object('dukaty', pl_dukaty((s->>'birthdayPoints')::int), 'kwota', pl_money(dukat_value((s->>'birthdayPoints')::int))));
      perform push_personal(r.id, 'info', m->>'title', m->>'body', '/portfel', 'bday:' || r.id || ':' || extract(year from v_today));
      n_bday := n_bday + 1;
    end loop;
  end if;
  -- 4. karta zmniejszona (kampania / zmiana zasad) — w każdym portfelu, kto ma komplet, dostaje nagrodę
  for r in select client_id, provider_id from loyalty_stamps where undone_at is null and rewarded_at is null
           group by client_id, provider_id having count(*) >= loyalty_card_size(v_today, provider_id) loop
    n_card := n_card + loyalty_check_card(r.client_id, r.provider_id);
  end loop;
  return jsonb_build_object('expired', n_exp, 'reminders', n_rem, 'birthdays', n_bday, 'cards', n_card);
end;
$$;
revoke all on function loyalty_run() from public, anon, authenticated;

-- Last definition: 0061. The client's message uses the editable text; the title given by the caller says which one.
create or replace function visit_tell(p_booking uuid, p_title text, p_what text, p_note text, p_send boolean, p_staff boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  b bookings;
  v_prov uuid := booking_provider(p_booking);
  v_name text := (select display_name from providers where id = booking_provider(p_booking));
  v_key text := ':' || p_booking || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint;
  v_when text := to_char(booking_start(p_booking) at time zone 'Europe/Warsaw', 'DD.MM, HH24:MI');
  v_text text := case p_title when 'Zmiana w Twojej wizycie' then 'visit_changed' when 'Wizyta odwołana' then 'visit_cancelled' end;
  v_body text;
  m jsonb;
begin
  if booking_end(p_booking) < push_clock() then return; end if;
  select * into b from bookings where id = p_booking;
  v_body := coalesce(booking_title(p_booking), 'Masaż') || ', ' || v_when || ', ' || v_name || coalesce('. ' || p_what, '') || '.';
  if b.client_id is not null and coalesce(p_send, true) then
    if v_text is null then
      m := jsonb_build_object('title', p_title, 'body', v_body || coalesce(' Wiadomość: ' || p_note, ''));
    else
      m := automation_message(v_text, client_text_vars(b.client_id)
        || jsonb_build_object('szczegoly', v_body, 'wiadomosc', ' Wiadomość: ' || p_note), v_prov);
      -- The therapist's note always reaches the client, also when the edited text has no {wiadomosc}.
      if position(' Wiadomość: ' || p_note in m->>'body') = 0 then
        m := m || jsonb_build_object('body', (m->>'body') || ' Wiadomość: ' || p_note);
      end if;
    end if;
    perform push_personal(b.client_id, 'info', m->>'title', m->>'body', '/konto', 'visit' || v_key);
  end if;
  if not p_staff then return; end if;
  if is_owner() then
    perform staff_change_notice(v_prov, p_booking, 'Zmiana wizyty', v_body);
  elsif push_automation_on('staff_massage') then
    perform notify_owners('Zmiana wizyty: ' || v_name, v_body || coalesce(' Klient: ' || b.booked_for_name || '.', ''), '/plan', 'visitown' || v_key);
  end if;
end;
$$;
revoke all on function visit_tell(uuid, text, text, text, boolean, boolean) from public, anon, authenticated;

-- =====================================================================
-- 5. Owner: all texts with their switches; saving keeps only the differences.
create or replace function admin_automation_texts() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  d jsonb := automation_text_defaults()->'texts';
  c jsonb := automation_texts();
begin
  perform assert_owner();
  return jsonb_build_object('items', (
    select jsonb_agg(jsonb_build_object(
      'key', k.v, 'group', d->k.v->>'group', 'label', d->k.v->>'label', 'switch', d->k.v->>'switch',
      'enabled', case d->k.v->>'switch'
        when 'reviews' then coalesce((review_settings()->>'enabled')::boolean, true)
        when 'birthday' then coalesce((loyalty_settings()->>'birthdayEnabled')::boolean, true)
        else coalesce(push_automation_on(d->k.v->>'switch'), true) end,
      'title', c->k.v->>'title', 'body', c->k.v->>'body',
      'defaultTitle', d->k.v->>'title', 'defaultBody', d->k.v->>'body',
      'fields', automation_fields(k.v), 'maxTitle', d->k.v->'maxTitle', 'maxBody', d->k.v->'maxBody') order by k.ord)
    from unnest(automation_text_keys()) with ordinality k(v, ord)));
end;
$$;

-- p: {key: {title?, body?}}. A missing key or part = no change; null, empty or the default = back to the default.
create or replace function admin_save_automation_texts(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_cur jsonb;
begin
  perform assert_owner();
  select settings->'automations' into v_cur from locations where id = current_location() for update;
  update locations set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{automations}',
      automation_merge(v_cur, p, automation_text_defaults()->'texts'))
    where id = current_location();
  return admin_automation_texts();
end;
$$;
revoke all on function admin_automation_texts(), admin_save_automation_texts(jsonb) from public, anon;
grant execute on function admin_automation_texts(), admin_save_automation_texts(jsonb) to authenticated;

-- =====================================================================
-- 6. Therapist (M2): own texts of the messages about own massages.
-- p: {id?} - id only for the owner. items = the texts used without the therapist's changes (default and preview).
create or replace function therapist_messages(p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_id uuid := provider_target(p);
  v_msg jsonb := (select messages from providers where id = v_id);
  c jsonb := automation_texts();
begin
  return jsonb_build_object('on', coalesce((v_msg->>'on')::boolean, false), 'texts', coalesce(v_msg->'texts', '{}'::jsonb),
    'items', (select jsonb_agg(jsonb_build_object('key', k.v, 'label', c->k.v->>'label', 'title', c->k.v->>'title', 'body', c->k.v->>'body',
                                                  'enabled', coalesce(push_automation_on(automation_text_defaults()->'texts'->k.v->>'switch'), true),
                                                  'fields', automation_fields(k.v), 'maxTitle', c->k.v->'maxTitle', 'maxBody', c->k.v->'maxBody') order by k.ord)
              from unnest(therapist_text_keys()) with ordinality k(v, ord)));
end;
$$;

-- p: {id?, on?, texts?: {key: {title?, body?}}}. A missing key = no change; null, empty or the salon's text = back to the salon's text.
create or replace function therapist_save_messages(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_msg jsonb;
begin
  if jsonb_typeof(p) is distinct from 'object' then raise exception 'Nieprawidłowe dane.'; end if;
  v_id := provider_can_manage(p);
  select messages into v_msg from providers where id = v_id for update;
  if p ? 'on' then
    if jsonb_typeof(p->'on') <> 'boolean' then raise exception 'Przełącznik „Używaj moich tekstów”: tak albo nie.'; end if;
    v_msg := v_msg || jsonb_build_object('on', p->'on');
  end if;
  if p ? 'texts' then
    v_msg := v_msg || jsonb_build_object('texts', automation_merge(v_msg->'texts', p->'texts', automation_texts(), therapist_text_keys()));
  end if;
  update providers set messages = v_msg where id = v_id;
  return therapist_messages(jsonb_build_object('id', v_id));
end;
$$;
revoke all on function therapist_messages(jsonb), therapist_save_messages(jsonb) from public, anon;
grant execute on function therapist_messages(jsonb), therapist_save_messages(jsonb) to authenticated;
