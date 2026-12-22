-- Testy migracji 0076: teksty automatycznych wiadomości (właściciel), własne teksty masażysty, potwierdzenie rezerwacji, nazwy dukatów.
\ir _helpers.sql
create function public.t_msg(p_key text) returns text language sql security definer as
  $f$ select title || ' | ' || body from push_messages where dedupe_key = p_key $f$;
create function public.t_cf(p_user uuid) returns int language sql security definer as
  $f$ select count(*)::int from push_messages where user_id = p_user and dedupe_key like 'cf:%' $f$;
create function public.t_all(p_user uuid) returns int language sql security definer as
  $f$ select count(*)::int from push_messages where user_id = p_user $f$;
create function public.t_visit(p_user uuid) returns text language sql security definer as
  $f$ select title || ' | ' || body from push_messages where user_id = p_user and dedupe_key like 'visit:%' order by id desc limit 1 $f$;
create function public.t_like(p_key text) returns text language sql security definer as
  $f$ select title || ' | ' || body from push_messages where dedupe_key like p_key order by id desc limit 1 $f$;
create function public.t_auto() returns jsonb language sql security definer as $f$ select settings->'automations' from locations limit 1 $f$;
create function public.t_until(p uuid) returns date language sql security definer as $f$ select valid_until from vouchers where id = p $f$;
grant execute on function push_tick() to tester;

insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now(), '{}'),
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Ala Nowak"}'),
  ('00000000-0000-0000-0000-00000000c002', 'bartek@example.com', now(), '{"full_name": "Bartek"}'),
  ('00000000-0000-0000-0000-00000000d001', 'ania@example.com', now(), '{"full_name": "Ania Masażystka"}'),
  ('00000000-0000-0000-0000-00000000d002', 'darek@example.com', now(), '{"full_name": "Darek Masażysta"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set A '00000000-0000-0000-0000-00000000c001'
\set B '00000000-0000-0000-0000-00000000c002'
\set ANIA '00000000-0000-0000-0000-00000000d001'
\set DAREK '00000000-0000-0000-0000-00000000d002'
select md5('zapiecek:t-ania')::uuid as ta, md5('zapiecek:t-darek')::uuid as td, md5('zapiecek:g1')::uuid as g1,
       md5('zapiecek:s-relaks')::uuid as relaks, md5('zapiecek:v-relaks-60')::uuid as v60,
       (now() at time zone 'Europe/Warsaw')::date as today \gset
select :'today'::date + 1 as d1, :'today'::date + 2 as d2, :'today'::date + 3 as d3, :'today'::date + 4 as d4, :'today'::date + 5 as d5,
       :'today'::date + 6 as d6, :'today'::date + 7 as d7, :'today'::date + 8 as d8 \gset
select id as g2 from resources where kind = 'massage_room' and id <> :'g1' order by name limit 1 \gset
select admin_link_therapist_account(:'ta', 'ania@example.com') as x \gset
select admin_link_therapist_account(:'td', 'darek@example.com') as x \gset
-- stałe okno pracy obojga przez 8 dni, niezależnie od dnia tygodnia
delete from availability_rules where provider_id in (:'ta', :'td');
update providers set all_services = true where id in (:'ta', :'td');
insert into provider_shifts (provider_id, during)
  select x, tstzrange(pg_temp.at(:'today'::date + i, '10:00'), pg_temp.at(:'today'::date + i, '20:00'), '[)')
  from unnest(array[:'ta', :'td']::uuid[]) x, generate_series(1, 8) i;

\c - tester
\ir _helpers.sql
create function pg_temp.clock(p_date date, p_time time) returns text language sql as $$
  select set_config('push.test_now', ((p_date + p_time) at time zone 'Europe/Warsaw')::text, false) $$;
-- jeden tekst z listy właściciela
create function pg_temp.item(p_key text) returns jsonb language sql as $$
  select x from jsonb_array_elements(admin_automation_texts()->'items') x where x->>'key' = p_key $$;
set role authenticated;
set test.uid = :'OWNER';
select admin_set_push_automation('last_minute', false) is null as x \gset
select admin_set_push_automation('nudge', false) is null as x \gset

-- ===== (a) Bez zmian właściciela: teksty identyczne jak dotąd =====
set test.uid = :'A';
select book_appointment(:'relaks', :'g1', :'ta', pg_temp.at(:'d1'::date, '14:00'), '{}', null, :'v60') as m1 \gset
select pg_temp.check(t_all(:'A') = 0, 'potwierdzenie domyślnie wyłączone: klientka nic nie dostaje po rezerwacji');
select pg_temp.check(t_all(:'ANIA') = 1 and t_all(:'OWNER') = 1, 'masażystka i właściciel dalej dostają swoje powiadomienia');
select pg_temp.clock(:'today'::date, '14:30') as x \gset
reset role; select push_tick() as x \gset
set role authenticated;
select pg_temp.check(t_msg('r24:' || :'m1') = 'Masaż jutro 🙂 | Czekamy na Ciebie jutro o 14:00 — Masaż relaksacyjny, prowadzi Ania. Gdyby coś wypadło, odwołaj w aplikacji — ktoś inny skorzysta.',
  'przypomnienie dzień przed: co do znaku jak dotąd');
select pg_temp.clock(:'d1'::date, '12:30') as x \gset
reset role; select push_tick() as x \gset
set role authenticated;
select pg_temp.check(t_msg('r2:' || :'m1') = 'Za 2 godziny masaż | Masaż relaksacyjny o 14:00, prowadzi Ania. Zjedz coś lekkiego i przyjdź 10 minut wcześniej 🙂',
  'przypomnienie 2 h przed: co do znaku jak dotąd');

-- ===== Lista tekstów w panelu =====
set test.uid = :'OWNER';
select pg_temp.check((select array_agg(x->>'key' order by o) = array['booking_confirm_massage', 'booking_confirm_session', 'visit_changed', 'visit_cancelled',
    'reminder_24h_evening', 'reminder_24h_event', 'reminder_24h_massage', 'reminder_2h', 'waitlist', 'last_minute', 'nudge', 'voucher_expiry_soon', 'voucher_waiting',
    'pass_expiry_soon', 'pass_waiting', 'review_request', 'dukaty_expiry', 'birthday']
  from jsonb_array_elements(admin_automation_texts()->'items') with ordinality t(x, o)), '18 tekstów w ustalonej kolejności');
select pg_temp.check((select bool_and(x->>'title' = x->>'defaultTitle' and x->>'body' = x->>'defaultBody' and x->>'label' is not null and x->>'group' is not null
    and jsonb_typeof(x->'fields') = 'array' and (x->>'maxTitle')::int > 0 and (x->>'maxBody')::int > 0) from jsonb_array_elements(admin_automation_texts()->'items') x),
  'na starcie wszystkie teksty domyślne, z limitami i polami');
select pg_temp.check((pg_temp.item('booking_confirm_massage')->>'enabled')::boolean = false and (pg_temp.item('reminder_24h_massage')->>'enabled')::boolean
  and (pg_temp.item('visit_changed')->>'enabled')::boolean and not (pg_temp.item('nudge')->>'enabled')::boolean
  and (pg_temp.item('review_request')->>'enabled')::boolean and (pg_temp.item('birthday')->>'enabled')::boolean, 'przełączniki przy tekstach: stan automatów');
select pg_temp.check(pg_temp.item('reminder_2h')->'fields'->1 = '{"tag": "godzina", "label": "Godzina", "sample": "14:00"}', 'pole: znacznik, nazwa i przykład');
select pg_temp.check((select x->>'sample' = ' (zostało 120 zł)' from jsonb_array_elements(pg_temp.item('voucher_waiting')->'fields') x where x->>'tag' = 'zostalo')
  and (select x->>'sample' = 'zostały 3 wejścia' from jsonb_array_elements(pg_temp.item('pass_waiting')->'fields') x where x->>'tag' = 'zostalo'), '„zostało” ma przykład pasujący do bonu i karnetu');

-- ===== (b) Własny tekst właściciela =====
select admin_save_automation_texts('{"reminder_24h_massage": {"title": "  Do zobaczenia {dzien}!  ", "body": "Hej {imie}! {masaz} {kiedy}{prowadzi}."}}') as saved \gset
select pg_temp.check((select x->>'title' = 'Do zobaczenia {dzien}!' and x->>'defaultTitle' = 'Masaż {dzien} 🙂' from jsonb_array_elements(:'saved'::jsonb->'items') x
  where x->>'key' = 'reminder_24h_massage'), 'zapis zwraca listę z nowym tekstem i domyślnym obok');
select pg_temp.check(t_auto() = '{"reminder_24h_massage": {"title": "Do zobaczenia {dzien}!", "body": "Hej {imie}! {masaz} {kiedy}{prowadzi}."}}', 'w ustawieniach tylko różnica, bez zbędnych spacji');
set test.uid = :'A';
select book_appointment(:'relaks', :'g1', :'ta', pg_temp.at(:'d2'::date, '14:00'), '{}', null, :'v60') as m2 \gset
select pg_temp.clock(:'d1'::date, '14:30') as x \gset
reset role; select push_tick() as x \gset
set role authenticated;
select pg_temp.check(t_msg('r24:' || :'m2') = 'Do zobaczenia jutro! | Hej Ala! Masaż relaksacyjny jutro o 14:00, prowadzi Ania.', 'przypomnienie z tekstem właściciela i wypełnionymi polami');

-- ===== (c) Sprawdzanie tekstów =====
set test.uid = :'OWNER';
select pg_temp.expect_error($q$select admin_save_automation_texts('{"inny": {"title": "x"}}')$q$, 'Nieznany tekst: inny', 'nieznany tekst odrzucony');
select pg_temp.expect_error($q$select admin_save_automation_texts('{"reminder_2h": {"body": "Hej {foo}"}}')$q$,
  'Nieznane pole {foo} w tekście „2 godziny przed masażem”. Dostępne: {imie}, {godzina}, {masaz}, {masazysta}, {prowadzi}.', 'nieznane pole odrzucone z listą dostępnych');
select pg_temp.expect_error($q$select admin_save_automation_texts('{"reminder_2h": {"title": "Hej {wydarzenie}"}}')$q$, 'Nieznane pole {wydarzenie}', 'pole z innego tekstu odrzucone');
select pg_temp.expect_error($q$select admin_save_automation_texts('{"nudge": {"body": "Hej {imie}"}}')$q$, 'nie ma pól', 'wiadomość do wszystkich nie ma imienia');
select pg_temp.expect_error($q$select admin_save_automation_texts('{"nudge": {"body": "Hej {imie}"}}')$q$, 'w tekście „Dawno Cię nie było (dla wszystkich)”', 'nazwa tekstu w błędzie bez podwójnych cudzysłowów');
select pg_temp.expect_error($q$select admin_save_automation_texts('{"reminder_2h": {"title": "Hej {imie"}}')$q$, 'pojedynczy nawias { albo }', 'niezamknięte pole odrzucone');
select pg_temp.expect_error($q$select admin_save_automation_texts('{"reminder_2h": {"body": "{imie}} {masaz}"}}')$q$, 'W tekście „2 godziny przed masażem” został pojedynczy nawias', 'zbędny nawias odrzucony');
select pg_temp.expect_error(format('select admin_save_automation_texts(%L)', jsonb_build_object('reminder_2h', jsonb_build_object('title', repeat('x', 81)))),
  'Tytuł „2 godziny przed masażem” może mieć najwyżej 80 znaków.', 'tytuł 81 znaków odrzucony');
select pg_temp.expect_error(format('select admin_save_automation_texts(%L)', jsonb_build_object('reminder_2h', jsonb_build_object('body', repeat('x', 401)))),
  'Treść „2 godziny przed masażem” może mieć najwyżej 400 znaków.', 'treść 401 znaków odrzucona');
select pg_temp.expect_error(format('select admin_save_automation_texts(%L)', jsonb_build_object('nudge', jsonb_build_object('title', repeat('x', 66)))),
  'najwyżej 65 znaków', 'wiadomość do wszystkich: tytuł 66 znaków odrzucony');
select pg_temp.expect_error($q$select admin_save_automation_texts('{"reminder_2h": {"title": 5}}')$q$, 'Nieprawidłowe dane', 'tytuł musi być tekstem');
select pg_temp.expect_error($q$select admin_save_automation_texts('[]')$q$, 'Nieprawidłowe dane', 'lista zamiast obiektu odrzucona');
select pg_temp.expect_error($q$select admin_save_automation_texts(null)$q$, 'Nieprawidłowe dane', 'brak danych odrzucony');
select pg_temp.check(t_auto() = '{"reminder_24h_massage": {"title": "Do zobaczenia {dzien}!", "body": "Hej {imie}! {masaz} {kiedy}{prowadzi}."}}', 'odrzucone zapisy nic nie zmieniły');
select admin_save_automation_texts(jsonb_build_object('reminder_2h', jsonb_build_object('title', repeat('x', 80) || '   ', 'body', 'Hej {imię}!'))) is not null as x \gset
select pg_temp.check(t_auto()->'reminder_2h'->>'body' = 'Hej {imię}!' and length(t_auto()->'reminder_2h'->>'title') = 80, '{imię} przyjęte, limit liczony bez spacji na końcu');
select admin_save_automation_texts('{"reminder_2h": {"title": "Za 2 godziny masaż"}}') is not null as x \gset
select pg_temp.check(t_auto()->'reminder_2h' = '{"body": "Hej {imię}!"}', 'tekst taki jak domyślny nie zostaje w ustawieniach');
select pg_temp.clock(:'d2'::date, '12:30') as x \gset
reset role; select push_tick() as x \gset
set role authenticated;
select pg_temp.check(t_msg('r2:' || :'m2') = 'Za 2 godziny masaż | Hej Ala!', '{imię} działa jak {imie}, tytuł z powrotem domyślny');
select admin_save_automation_texts('{"reminder_2h": {"body": null}}') is not null as x \gset
select pg_temp.check(not t_auto() ? 'reminder_2h' and pg_temp.item('reminder_2h')->>'body' = pg_temp.item('reminder_2h')->>'defaultBody', 'puste = znowu tekst domyślny');
set test.uid = :'A';
select pg_temp.expect_error($q$select admin_automation_texts()$q$, 'Tylko właściciel', 'klientka nie czyta ustawień tekstów');
select pg_temp.expect_error($q$select admin_save_automation_texts('{}')$q$, 'Tylko właściciel', 'klientka nie zmienia tekstów');
select pg_temp.expect_error($q$select automation_texts()$q$, 'permission denied', 'funkcje pomocnicze niedostępne z aplikacji');

-- ===== (e) Teksty masażystki =====
set test.uid = :'ANIA';
select pg_temp.check((select not (x->>'on')::boolean and x->'texts' = '{}' and jsonb_array_length(x->'items') = 5
  and x->'items'->1->>'key' = 'reminder_24h_massage' and x->'items'->1->>'title' = 'Do zobaczenia {dzien}!' from therapist_messages('{}') x),
  'Ania: 5 tekstów, na start teksty Zapiecka (już zmienione przez właściciela)');
select pg_temp.check((select (i->>'enabled')::boolean = false from jsonb_array_elements(therapist_messages('{}')->'items') i where i->>'key' = 'booking_confirm_massage'),
  'Ania widzi, że potwierdzenie rezerwacji jest wyłączone w Zapiecku');
select pg_temp.check((select (i->>'enabled')::boolean from jsonb_array_elements(therapist_messages('{}')->'items') i where i->>'key' = 'visit_changed'),
  'Ania: zmiana wizyty nie ma przełącznika, więc jest włączona');
select therapist_save_messages('{"on": true, "texts": {"reminder_24h_massage": {"title": "Do jutra u Ani 🙂"}}}') as am \gset
select pg_temp.check((:'am'::jsonb->>'on')::boolean and :'am'::jsonb->'texts' = '{"reminder_24h_massage": {"title": "Do jutra u Ani 🙂"}}'
  and :'am'::jsonb->'items'->1->>'title' = 'Do zobaczenia {dzien}!', 'Ania zapisuje swój tytuł, obok widzi tekst Zapiecka');
set test.uid = :'A';
select book_appointment(:'relaks', :'g1', :'ta', pg_temp.at(:'d3'::date, '14:00'), '{}', null, :'v60') as m3a \gset
set test.uid = :'B';
select book_appointment(:'relaks', :'g2', :'td', pg_temp.at(:'d3'::date, '14:00'), '{}', null, :'v60') as m3d \gset
select pg_temp.clock(:'d2'::date, '14:30') as x \gset
reset role; select push_tick() as x \gset
set role authenticated;
select pg_temp.check(t_msg('r24:' || :'m3a') = 'Do jutra u Ani 🙂 | Hej Ala! Masaż relaksacyjny jutro o 14:00, prowadzi Ania.', 'wizyta u Ani: jej tytuł, treść Zapiecka');
select pg_temp.check(t_msg('r24:' || :'m3d') = 'Do zobaczenia jutro! | Hej Bartek! Masaż relaksacyjny jutro o 14:00, prowadzi Darek.', 'wizyta u Darka: teksty Zapiecka');
set test.uid = :'ANIA';
select therapist_save_messages('{"on": false}') as am \gset
select pg_temp.check(not (:'am'::jsonb->>'on')::boolean and :'am'::jsonb->'texts' ? 'reminder_24h_massage', 'wyłączenie nie kasuje tekstów Ani');
set test.uid = :'A';
select book_appointment(:'relaks', :'g1', :'ta', pg_temp.at(:'d4'::date, '14:00'), '{}', null, :'v60') as m4 \gset
select pg_temp.clock(:'d3'::date, '14:30') as x \gset
reset role; select push_tick() as x \gset
set role authenticated;
select pg_temp.check(t_msg('r24:' || :'m4') like 'Do zobaczenia jutro! | %', 'wyłączone teksty Ani: idzie tekst Zapiecka');
set test.uid = :'ANIA';
select pg_temp.expect_error($q$select therapist_save_messages('{"texts": {"nudge": {"title": "x"}}}')$q$, 'Masażysta może zmienić tylko teksty o masażach.', 'Ania nie zmieni wiadomości do wszystkich');
select pg_temp.expect_error($q$select therapist_save_messages('{"texts": {"cos": {"title": "x"}}}')$q$, 'Nieznany tekst: cos', 'nieznany tekst odrzucony');
select pg_temp.expect_error($q$select therapist_save_messages('{"on": "tak"}')$q$, 'Przełącznik „Używaj moich tekstów”: tak albo nie.', 'przełącznik to tak albo nie');
select pg_temp.expect_error($q$select therapist_save_messages('{"texts": {"reminder_2h": {"body": "{kwota}"}}}')$q$, 'Nieznane pole {kwota}', 'te same zasady pól co u właściciela');
select pg_temp.expect_error(format('select therapist_save_messages(%L)', jsonb_build_object('texts', jsonb_build_object('visit_changed', jsonb_build_object('title', repeat('x', 81))))),
  'najwyżej 80 znaków', 'te same limity co u właściciela');
select therapist_save_messages('{"texts": {"reminder_24h_massage": {"title": "Do zobaczenia {dzien}!"}}}') as am \gset
select pg_temp.check(:'am'::jsonb->'texts' = '{}', 'tekst taki jak w Zapiecku znika z różnic Ani');
set test.uid = :'DAREK';
select pg_temp.expect_error(format('select therapist_save_messages(%L)', jsonb_build_object('id', :'ta', 'on', true)), 'tylko swój', 'Darek nie zmieni tekstów Ani');
select pg_temp.expect_error(format('select therapist_messages(%L)', jsonb_build_object('id', :'ta')), 'tylko swój', 'Darek nie czyta tekstów Ani');
set test.uid = :'A';
select pg_temp.expect_error($q$select therapist_messages('{}')$q$, 'nie jest kontem masażysty', 'klientka nie ma tekstów masażysty');
set test.uid = :'OWNER';
select therapist_save_messages(jsonb_build_object('id', :'ta', 'on', true, 'texts', '{"booking_confirm_massage": {"title": "Do zobaczenia u Ani"}}'::jsonb)) as am \gset
select pg_temp.check((therapist_messages(jsonb_build_object('id', :'ta'))->>'on')::boolean
  and therapist_messages(jsonb_build_object('id', :'ta'))->'texts'->'booking_confirm_massage'->>'title' = 'Do zobaczenia u Ani', 'właściciel zmienia teksty Ani (id)');
select therapist_save_messages(jsonb_build_object('id', :'ta', 'on', false, 'texts', '{"booking_confirm_massage": null}'::jsonb)) as am \gset
select pg_temp.check(:'am'::jsonb->'texts' = '{}', 'null przy całym tekście: wraca tekst Zapiecka');
reset role; reset test.uid;
set role anon;
select pg_temp.expect_error($q$select therapist_messages('{}')$q$, 'permission denied', 'bez logowania: brak tekstów masażysty');
select pg_temp.expect_error($q$select therapist_save_messages('{}')$q$, 'permission denied', 'bez logowania: brak zapisu masażysty');
select pg_temp.expect_error($q$select admin_automation_texts()$q$, 'permission denied', 'bez logowania: brak tekstów właściciela');
select pg_temp.expect_error($q$select admin_save_automation_texts('{}')$q$, 'permission denied', 'bez logowania: brak zapisu właściciela');
reset role;

-- ===== (f) Odwołanie i zmiana wizyty przez masażystkę =====
set role authenticated;
set test.uid = :'OWNER';
select admin_save_automation_texts('{"visit_cancelled": {"title": "{imie}, musimy odwołać wizytę"}}') is not null as x \gset
select set_config('push.test_now', '', false) as x \gset
set test.uid = :'ANIA';
select therapist_edit_visit(:'m4', jsonb_build_object('start', pg_temp.at(:'d4'::date, '15:00'), 'clientNote', 'Przepraszam {imie}')) is null as x \gset
select pg_temp.check(t_visit(:'A') = 'Zmiana w Twojej wizycie | Masaż relaksacyjny, ' || to_char(:'d4'::date, 'DD.MM') || ', 15:00, Ania. Zmienione: termin. Wiadomość: Przepraszam {imie}',
  'zmiana wizyty: tekst jak dotąd, dopisek masażystki bez zmian');
select therapist_cancel_visit(:'m4', 'Choroba') is null as x \gset
select pg_temp.check(t_visit(:'A') = 'Ala, musimy odwołać wizytę | Masaż relaksacyjny, ' || to_char(:'d4'::date, 'DD.MM') || ', 15:00, Ania. Wiadomość: Choroba',
  'odwołanie: tytuł właściciela, treść domyślna z dopiskiem');

-- dopisek masażystki dochodzi także wtedy, gdy tekst właściciela nie ma pola {wiadomosc}
set test.uid = :'A';
select book_appointment(:'relaks', :'g1', :'ta', pg_temp.at(:'d4'::date, '17:00'), '{}', null, :'v60') as m4b \gset
set test.uid = :'OWNER';
select admin_save_automation_texts('{"visit_changed": {"body": "Zmiana: {szczegoly}"}, "visit_cancelled": {"body": "Przykro nam, wizyta odwołana."}}') is not null as x \gset
set test.uid = :'ANIA';
select therapist_edit_visit(:'m4b', jsonb_build_object('start', pg_temp.at(:'d4'::date, '18:00'), 'clientNote', 'Do zobaczenia')) is null as x \gset
select pg_temp.check(t_visit(:'A') like 'Zmiana w Twojej wizycie | Zmiana: Masaż relaksacyjny, %. Zmienione: termin. Wiadomość: Do zobaczenia', 'zmiana: dopisek dołączony do tekstu bez {wiadomosc}');
select therapist_cancel_visit(:'m4b', 'Zadzwoń do mnie') is null as x \gset
select pg_temp.check(t_visit(:'A') = 'Ala, musimy odwołać wizytę | Przykro nam, wizyta odwołana. Wiadomość: Zadzwoń do mnie', 'odwołanie: dopisek dołączony do tekstu bez {wiadomosc}');
set test.uid = :'A';
select book_appointment(:'relaks', :'g1', :'ta', pg_temp.at(:'d4'::date, '17:00'), '{}', null, :'v60') as m4c \gset
set test.uid = :'ANIA';
select therapist_cancel_visit(:'m4c', null) is null as x \gset
select pg_temp.check(t_visit(:'A') = 'Ala, musimy odwołać wizytę | Przykro nam, wizyta odwołana.', 'odwołanie bez dopisku: sam tekst właściciela');

-- ===== (d) Potwierdzenie rezerwacji =====
set test.uid = :'OWNER';
select pg_temp.check(not (admin_push_overview()->'automations'->'booking_confirm'->>'enabled')::boolean, 'potwierdzenie widoczne w automatach jako wyłączone');
select pg_temp.check(t_cf(:'A') = 0 and t_cf(:'B') = 0, 'do tej pory żadnych potwierdzeń');
select admin_set_push_automation('booking_confirm', true) is null as x \gset
select pg_temp.check((admin_push_overview()->'automations'->'booking_confirm'->>'enabled')::boolean and (pg_temp.item('booking_confirm_session')->>'enabled')::boolean, 'właściciel włącza potwierdzenia');
select pg_temp.clock(:'d4'::date, '10:00') as x \gset
set test.uid = :'A';
select book_appointment(:'relaks', :'g1', :'ta', pg_temp.at(:'d5'::date, '14:00'), '{}', null, :'v60') as m5 \gset
select pg_temp.check(t_cf(:'A') = 1 and t_msg('cf:' || :'m5') = 'Rezerwacja przyjęta 🙂 | Cześć Ala! Czekamy na Ciebie jutro o 14:00 — Masaż relaksacyjny, prowadzi Ania. Gdyby coś wypadło, odwołaj w aplikacji.',
  'masaż: dokładnie jedno potwierdzenie z imieniem, terminem i masażystką');
set test.uid = :'OWNER';
select admin_save_event(jsonb_build_object('typeId', md5('zapiecek:e-ceremonia')::uuid, 'title', 'Ceremonia ognia',
  'start', pg_temp.at(:'d5'::date, '19:00'), 'end', pg_temp.at(:'d5'::date, '22:00'), 'capacity', 20, 'price', 80)) as ev \gset
set test.uid = :'B';
select book_session(:'ev', 2) as be \gset
select pg_temp.check(t_cf(:'B') = 1 and t_msg('cf:' || :'be') = 'Rezerwacja przyjęta 🙂 | Cześć Bartek! Masz 2 miejsca na Ceremonia ognia — jutro o 19:00. Do zobaczenia w Zapiecku!',
  'bilet: potwierdzenie z liczbą miejsc i wydarzeniem');
-- pakiet: masaż + wieczór = dwie rezerwacje, jedno potwierdzenie
set test.uid = :'OWNER';
select admin_save_promotion(jsonb_build_object('title', 'Masaż + wieczór', 'serviceId', :'relaks', 'variantId', :'v60', 'eveningMode', 'any', 'eveningSeats', 2,
  'price', 199, 'validFrom', :'today', 'validTo', (:'today'::date + 30)::text)) as promo \gset
set test.uid = :'B';
select book_promotion(:'promo', :'g2', :'td', pg_temp.at(:'d6'::date, '14:00'), :'d6'::date)->>'bookingId' as bp \gset
select pg_temp.check(t_cf(:'B') = 2 and t_msg('cf:' || :'bp') like '%Masaż relaksacyjny, prowadzi Darek%', 'pakiet promocyjny: jedno potwierdzenie (o masażu), nie dwa');
-- własny tekst Ani w potwierdzeniu
set test.uid = :'ANIA';
select therapist_save_messages('{"on": true, "texts": {"booking_confirm_massage": {"body": "{masazysta} czeka {dzien}, {data}, {godzina}"}}}') is not null as x \gset
set test.uid = :'A';
select book_appointment(:'relaks', :'g1', :'ta', pg_temp.at(:'d5'::date, '16:00'), '{}', null, :'v60') as m5b \gset
select pg_temp.check(t_msg('cf:' || :'m5b') = 'Rezerwacja przyjęta 🙂 | Ania czeka jutro, ' || to_char(:'d5'::date, 'DD.MM.YYYY') || ', 16:00', 'potwierdzenie z tekstem Ani');
-- właściciel wyłącza Ani samodzielne zmiany
set test.uid = :'OWNER';
select admin_set_therapist_self(:'ta', false) is null as x \gset
set test.uid = :'ANIA';
select pg_temp.expect_error($q$select therapist_save_messages('{"on": false}')$q$, 'Samodzielna zmiana oferty jest teraz wyłączona', 'bez zgody właściciela Ania nie zmienia tekstów');
set test.uid = :'OWNER';
select admin_set_therapist_self(:'ta', true) is null as x \gset
-- rezerwacja późnym wieczorem: wiadomość wyjdzie dopiero rano, więc zamiast „jutro” konkretny dzień
select (array['nd', 'pon', 'wt', 'śr', 'czw', 'pt', 'sob'])[extract(dow from :'d5'::date)::int + 1] || ', ' || extract(day from :'d5'::date)::int || ' '
  || (array['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru'])[extract(month from :'d5'::date)::int] as d5pl \gset
select pg_temp.clock(:'d4'::date, '23:30') as x \gset
set test.uid = :'B';
select book_appointment(:'relaks', :'g2', :'td', pg_temp.at(:'d5'::date, '12:00'), '{}', null, :'v60') as mn \gset
select pg_temp.check(t_msg('cf:' || :'mn') = 'Rezerwacja przyjęta 🙂 | Cześć Bartek! Czekamy na Ciebie ' || :'d5pl' || ' o 12:00 — Masaż relaksacyjny, prowadzi Darek. Gdyby coś wypadło, odwołaj w aplikacji.',
  'rezerwacja o 23:30: konkretny dzień zamiast „jutro”');
select pg_temp.clock(:'d4'::date, '21:49') as x \gset
select book_appointment(:'relaks', :'g2', :'td', pg_temp.at(:'d5'::date, '14:00'), '{}', null, :'v60') as mn2 \gset
select pg_temp.check(t_msg('cf:' || :'mn2') like '%Czekamy na Ciebie jutro o 14:00%', 'rezerwacja o 21:49: wyjdzie od razu, więc „jutro”');
select pg_temp.clock(:'d5'::date, '00:30') as x \gset
select book_appointment(:'relaks', :'g2', :'td', pg_temp.at(:'d5'::date, '16:00'), '{}', null, :'v60') as mn3 \gset
select pg_temp.check(t_msg('cf:' || :'mn3') like '%Czekamy na Ciebie dziś o 16:00%', 'rezerwacja po północy: rano to dalej „dziś”');
-- sam wieczór w saunie (z promocji)
set test.uid = :'OWNER';
select admin_save_promotion(jsonb_build_object('title', 'Wieczór we dwoje', 'eveningMode', 'any', 'eveningSeats', 2,
  'price', 99, 'validFrom', :'today', 'validTo', (:'today'::date + 30)::text)) as promo2 \gset
select pg_temp.clock(:'d6'::date, '10:00') as x \gset
set test.uid = :'B';
select book_promotion(:'promo2', null, null, null, :'d7'::date)->>'bookingId' as bw \gset
select pg_temp.check(t_msg('cf:' || :'bw') like 'Rezerwacja przyjęta 🙂 | Cześć Bartek! Masz 2 miejsca na % — jutro o 17:00. Do zobaczenia w Zapiecku!', 'wieczór w saunie: potwierdzenie biletu');
-- przypomnienia dzień przed i lista oczekujących z tekstami właściciela
set test.uid = :'OWNER';
select admin_save_automation_texts('{"reminder_24h_evening": {"title": "Sauna {dzien}", "body": "{imie}, od {godzina}"}, "reminder_24h_event": {"title": "Już {dzien}: {wydarzenie}", "body": "Start {godzina}"},
  "waitlist": {"title": "Jest miejsce", "body": "{imie}: {wydarzenie}, {data}"}}') is not null as x \gset
select pg_temp.clock(:'d4'::date, '20:30') as x \gset
reset role; reset test.uid;
\c - postgres
\ir _helpers.sql
insert into waitlist (session_id, client_id, seats) values (:'ev', :'A', 1);
\c - tester
\ir _helpers.sql
create function pg_temp.clock(p_date date, p_time time) returns text language sql as $$
  select set_config('push.test_now', ((p_date + p_time) at time zone 'Europe/Warsaw')::text, false) $$;
select pg_temp.clock(:'d4'::date, '20:30') as x \gset
select push_tick() as x \gset
select pg_temp.check(t_msg('r24:' || :'be') = 'Już jutro: Ceremonia ognia | Start 19:00', 'dzień przed wydarzeniem: tekst właściciela');
select pg_temp.check(t_like('wl:%') = 'Jest miejsce | Ala: Ceremonia ognia, ' || to_char(:'d5'::date, 'DD.MM.YYYY'), 'lista oczekujących: tekst właściciela');
reset role; reset test.uid;

-- ===== (g) Prośba o opinię =====
set role authenticated;
set test.uid = :'OWNER';
select admin_save_review_settings('{"googleUrl": "https://g.page/r/CzapiecekABC/review", "delayHours": 3}') is not null as x \gset
select admin_save_automation_texts('{"review_request": {"body": "{imie}, jak minęła wizyta{usluga}?"}}') is not null as x \gset
reset role; reset test.uid;
select pg_temp.clock(:'d5'::date, '20:10') as x \gset
select push_tick() as x \gset
select pg_temp.check(t_msg('review:' || :'m5b') = 'Jak było w Zapiecku? 🌿 | Ala, jak minęła wizyta (Masaż relaksacyjny)?', 'prośba o opinię z tekstem właściciela');
select pg_temp.clock(:'d6'::date, '20:30') as x \gset
select push_tick() as x \gset
select pg_temp.check(t_msg('r24:' || :'bw') = 'Sauna jutro | Bartek, od 17:00', 'dzień przed wieczorem w saunie: tekst właściciela');

-- ===== (h) Bon wygasa =====
set role authenticated;
set test.uid = :'OWNER';
select x->>'id' as va, x->>'code' as ca from (select admin_sell_voucher('{"value": 200, "paidWith": "cash"}') x) t \gset
select admin_save_automation_texts('{"voucher_expiry_soon": {"title": "{wygasa} — nie przegap"}}') is not null as x \gset
set test.uid = :'A';
select claim_voucher(:'ca')->>'ok' as x \gset
reset role; reset test.uid;
select t_until(:'va') as vu \gset
select pg_temp.clock(:'vu'::date - 5, '10:00') as x \gset
select push_tick() as x \gset
select pg_temp.check(t_msg('vx7:' || :'va') = 'Bon wygasa za 5 dni — nie przegap | Bon 200 zł (zostało 200 zł) jest ważny do ' || to_char(:'vu'::date, 'DD.MM.YYYY')
  || '. Szkoda, żeby przepadł — zarezerwuj termin w aplikacji 🙂', 'bon wygasa: tytuł właściciela, treść domyślna');

-- ===== Wizyta wpisana wstecz, (i) nazwy dukatów, wypełnianie pól =====
\c - postgres
\ir _helpers.sql
select t_cf(:'A') as cf_before \gset
begin;
insert into bookings (id, location_id, client_id, status) values ('80000000-0000-0000-0000-000000000001', md5('zapiecek:location')::uuid, :'A', 'confirmed');
insert into booking_items (booking_id, service_id, unit_price) values ('80000000-0000-0000-0000-000000000001', :'relaks', 170);
insert into resource_reservations (booking_id, resource_id, provider_id, during) values ('80000000-0000-0000-0000-000000000001', :'g1', :'ta',
  tstzrange(now() - interval '3 days', now() - interval '3 days' + interval '1 hour'));
commit;
select pg_temp.check(t_cf(:'A') = :cf_before, 'wizyta wpisana wstecz: bez potwierdzenia');
begin;
insert into bookings (id, location_id, client_id, status) values ('80000000-0000-0000-0000-000000000002', md5('zapiecek:location')::uuid, :'A', 'confirmed');
insert into booking_items (booking_id, service_id, unit_price) values ('80000000-0000-0000-0000-000000000002', :'relaks', 170);
insert into resource_reservations (booking_id, resource_id, provider_id, during) values ('80000000-0000-0000-0000-000000000002', :'g1', :'ta',
  tstzrange(now() + interval '20 days', now() + interval '20 days' + interval '1 hour'));
commit;
select pg_temp.check(t_cf(:'A') = :cf_before + 1, 'taka sama wizyta w przyszłości: potwierdzenie jest (kontrola testu)');
begin;
insert into bookings (id, location_id, client_id, status) values
  ('80000000-0000-0000-0000-000000000003', md5('zapiecek:location')::uuid, :'A', 'pending'),
  ('80000000-0000-0000-0000-000000000004', md5('zapiecek:location')::uuid, null, 'confirmed');
insert into booking_items (booking_id, service_id, unit_price) values
  ('80000000-0000-0000-0000-000000000003', :'relaks', 170), ('80000000-0000-0000-0000-000000000004', :'relaks', 170);
insert into resource_reservations (booking_id, resource_id, provider_id, during) values
  ('80000000-0000-0000-0000-000000000003', :'g1', :'ta', tstzrange(now() + interval '21 days', now() + interval '21 days 1 hour')),
  ('80000000-0000-0000-0000-000000000004', :'g1', :'ta', tstzrange(now() + interval '22 days', now() + interval '22 days 1 hour'));
commit;
select pg_temp.check((select count(*) from bookings where id in ('80000000-0000-0000-0000-000000000003', '80000000-0000-0000-0000-000000000004')) = 2
  and t_msg('cf:80000000-0000-0000-0000-000000000003') is null and t_msg('cf:80000000-0000-0000-0000-000000000004') is null, 'niepotwierdzona i bez konta: bez potwierdzenia');
-- awaria wiadomości nie blokuje rezerwacji
set client_min_messages = error;
alter function automation_message(text, jsonb, uuid) rename to automation_message_off;
begin;
insert into bookings (id, location_id, client_id, status) values ('80000000-0000-0000-0000-000000000005', md5('zapiecek:location')::uuid, :'A', 'confirmed');
insert into booking_items (booking_id, service_id, unit_price) values ('80000000-0000-0000-0000-000000000005', :'relaks', 170);
insert into resource_reservations (booking_id, resource_id, provider_id, during) values ('80000000-0000-0000-0000-000000000005', :'g1', :'ta',
  tstzrange(now() + interval '23 days', now() + interval '23 days 1 hour'));
commit;
alter function automation_message_off(text, jsonb, uuid) rename to automation_message;
set client_min_messages = warning;
select pg_temp.check(exists (select 1 from bookings where id = '80000000-0000-0000-0000-000000000005') and t_msg('cf:80000000-0000-0000-0000-000000000005') is null,
  'błąd przy wiadomości: rezerwacja zostaje');
-- wiadomości do wszystkich: po wypełnieniu pól najwyżej 65 / 240 znaków
begin;
select admin_save_automation_texts(jsonb_build_object('last_minute', jsonb_build_object('title', '{zostalo} ' || repeat('x', 50), 'body', repeat('y', 225) || ' {zostalo}'),
  'nudge', jsonb_build_object('title', 'Wpadnij'))) is not null as x \gset
select admin_set_push_automation('last_minute', true, '{"hour": 13, "minFree": 1}') is null as x \gset
select admin_set_push_automation('nudge', true, jsonb_build_object('hour', 11, 'weekday', extract(isodow from :'d8'::date)::int)) is null as x \gset
select set_config('push.test_now', pg_temp.at(:'d8'::date, '14:00')::text, true) as x \gset
select push_run_automations() is not null as x \gset
select pg_temp.check((select length(title) = 65 and length(body) = 240 and title like 'Został% x%' from push_campaigns where automation = 'last_minute' order by scheduled_for desc limit 1), 'wolne miejsca: tekst przycięty do 65 / 240');
select pg_temp.check((select title from push_campaigns where automation = 'nudge' order by scheduled_for desc limit 1) = 'Wpadnij', '„dawno Cię nie było”: tytuł właściciela');
rollback;
-- urodziny, dukaty i karnet z tekstami właściciela
select admin_save_automation_texts('{"birthday": {"title": "Sto lat, {imie}!", "body": "Masz {dukaty}"}, "dukaty_expiry": {"title": "{imie}, zerknij", "body": "{dukaty} do {data}"},
  "pass_expiry_soon": {"title": "{imie}: {traci}", "body": "{karnet}, {zostalo}"}}') is not null as x \gset
select admin_save_loyalty_settings('{"birthdayEnabled": true, "birthdayPoints": 50}') is not null as x \gset
update profiles set birth_date = make_date(1980, extract(month from :'d8'::date)::int, extract(day from :'d8'::date)::int) where id = :'A';
select set_config('push.test_now', pg_temp.at(:'d8'::date, '12:00')::text, false) as x \gset
select loyalty_run() as x \gset
select pg_temp.check(t_like('bday:%') = 'Sto lat, Ala! | Masz 50 dukatów', 'urodziny: tekst właściciela');
update dukat_entries set expires_on = :'d8'::date + 10 where client_id = :'A' and kind = 'birthday';
select loyalty_run() as x \gset
select pg_temp.check(t_like('dx:%') like 'Ala, zerknij | % dukatów do ' || to_char(:'d8'::date + 10, 'DD.MM.YYYY'), 'dukaty tracą ważność: tekst właściciela');
select admin_sell_pass(jsonb_build_object('offerId', (select id from pass_offers limit 1), 'clientId', :'A', 'paidWith', 'cash'))->>'id' as pid \gset
select set_config('push.test_now', pg_temp.at((select valid_until from passes where id = :'pid') - 2, '12:00')::text, false) as x \gset
select pass_run_reminders() as x \gset
select pg_temp.check(t_msg('px3:' || :'pid') like 'Ala: Karnet traci ważność za 2 dni | %, zostało 5 wejść', 'karnet: tekst właściciela');
select admin_save_automation_texts('{"dukaty_expiry": null}') is not null as x \gset
select set_config('push.test_now', '', false) as x \gset
select pg_temp.check(pl_dukaty(1) = '1 dukat' and pl_dukaty(3) = '3 dukaty' and pl_dukaty(120) = '120 dukatów', 'dukaty: nazwy domyślne');
select admin_save_config('texts', '{"dukaty.one": "listek", "dukaty.few": "listki", "dukaty.many": "listków"}') is not null as x \gset
select pg_temp.check(pl_dukaty(1) = '1 listek' and pl_dukaty(3) = '3 listki', 'dukaty: nazwy właściciela');
select pg_temp.check(fill_text(automation_text('dukaty_expiry')->>'body', jsonb_build_object('dukaty', pl_dukaty(120), 'kwota', '12 zł', 'data', '23.12.2026'))
  = 'Masz 120 listków (12 zł), które tracą ważność 23.12.2026. Wykorzystaj je przy najbliższej wizycie — zapłacisz nimi w aplikacji.', 'wiadomość o dukatach z nazwą właściciela');
select pg_temp.check(fill_text('{ {a} {brak}{b}', '{"a": "{b}", "b": "x"}') = '{ {b} x', 'wartość pola nie jest czytana jak szablon, brakujące pole znika');
select pg_temp.check(fill_text('Hej {imie}!', null) = 'Hej !' and fill_text(null, '{}') = '' and fill_text('Hej {imie}!', '{"imie": null}') = 'Hej !', 'brak danych: pole znika, bez błędu');
select pg_temp.check(automation_message('reminder_2h', '{}'::jsonb)->>'title' = 'Za 2 godziny masaż' and client_text_vars(null) = '{"imie": "", "czesc": "Cześć!"}', 'bez imienia: samo „Cześć!”');
select admin_save_automation_texts('{"visit_cancelled": {"title": "{imie}"}}') is not null as x \gset
select pg_temp.check(automation_message('visit_cancelled', client_text_vars(null))->>'title' = 'Wizyta odwołana', 'pusty tytuł po wypełnieniu: wraca domyślny');
select pg_temp.check((select array_agg(k order by k) from jsonb_object_keys(automation_text_defaults()->'texts') k) = (select array_agg(k order by k) from unnest(automation_text_keys()) k),
  'kolejność tekstów obejmuje dokładnie wszystkie domyślne');
select pg_temp.check(not exists (select 1 from jsonb_each(automation_text_defaults()->'texts') t cross join jsonb_array_elements_text(t.value->'fields') f
  where not automation_text_defaults()->'fields' ? f), 'każde pole tekstu ma nazwę i przykład');
select pg_temp.check((select count(automation_validate(t.key, t.value->>'title', t.value->>'body', t.value->>'label')::text) >= 0
  from jsonb_each(automation_text_defaults()->'texts') t), 'teksty domyślne same mieszczą się w zasadach');
select pg_temp.check(not (select bool_or(has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute')) from pg_proc p
  where p.proname in ('automation_text_defaults', 'automation_text_keys', 'therapist_text_keys', 'automation_texts', 'automation_text', 'fill_text', 'automation_message',
    'client_text_vars', 'time_text_vars', 'automation_validate', 'automation_merge', 'automation_fields', 'client_booking_confirm', 'pl_dukaty', 'push_automation_on',
    'push_run_automations', 'voucher_run_reminders', 'pass_run_reminders', 'review_run_requests', 'loyalty_run', 'visit_tell')), 'pomocnicze i automaty niedostępne z aplikacji');
