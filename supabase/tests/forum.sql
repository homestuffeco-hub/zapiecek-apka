-- Testy migracji 0029: forum „Ławka” — czytanie bez logowania, pisanie, podpisy, filtr, linki, limity,
-- zgłoszenia (3 = ukryte), wyciszenie, moderacja, blokada, powiadomienia, usunięcie konta, uprawnienia.
\ir _helpers.sql
\i seed_forum.sql
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now(), '{}'),
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Alicja Nowak"}'),
  ('00000000-0000-0000-0000-00000000c002', 'ola@example.com', now(), '{"full_name": "Ola"}'),
  ('00000000-0000-0000-0000-00000000c003', 'ewa@example.com', now(), '{"full_name": "Ewa Zielińska"}'),
  ('00000000-0000-0000-0000-00000000c004', 'jan@example.com', now(), '{"full_name": "Jan Kowalski"}');
update profiles set full_name = 'Alicja Nowak' where id = '00000000-0000-0000-0000-00000000c001';
update profiles set full_name = 'Ola' where id = '00000000-0000-0000-0000-00000000c002';
update profiles set full_name = 'Ewa Zielińska' where id = '00000000-0000-0000-0000-00000000c003';
update profiles set full_name = 'Jan Kowalski' where id = '00000000-0000-0000-0000-00000000c004';
-- Ania (masażystka) ma konto Ewy
update providers set profile_id = '00000000-0000-0000-0000-00000000c003' where id = md5('zapiecek:t-ania')::uuid;
create function public.t_msgs(p_user uuid, p_like text) returns int language sql security definer as
  'select count(*)::int from push_messages where user_id = p_user and (title || '' | '' || body) like p_like';
grant execute on function public.t_msgs(uuid, text) to public;
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set A '00000000-0000-0000-0000-00000000c001'
\set B '00000000-0000-0000-0000-00000000c002'
\set E '00000000-0000-0000-0000-00000000c003'
\set J '00000000-0000-0000-0000-00000000c004'

\c - tester
\ir _helpers.sql
-- ---------- bez logowania ----------
set role anon;
select pg_temp.check(jsonb_array_length(app_forum()->'sections') = 8 and app_forum()->>'rules' like 'Forum to miejsce%', '8 działów i zasady widoczne bez logowania');
select pg_temp.check(jsonb_array_length(app_forum_topics()) = 8 and app_forum_topics()->0->>'author' = 'Sauna Zapiecek', '8 tematów na start od „Sauna Zapiecek”');
select pg_temp.check(app_forum_topics('luzne')->0->>'pinned' = 'true', 'powitanie przypięte w „Luźnych rozmowach”');
select pg_temp.expect_error($q$select forum_new_topic('{"section": "luzne", "title": "Test", "body": "x"}')$q$, 'permission denied', 'niezalogowany nie pisze');
select pg_temp.expect_error($q$select forum_check_text('x', false)$q$, 'permission denied', 'funkcje wewnętrzne niedostępne');
reset role;

-- ---------- klientka ----------
set role authenticated;
set test.uid = :'A';
select pg_temp.expect_error($q$select forum_new_topic('{"section": "nie-ma", "title": "Temat", "body": "Treść"}')$q$, 'Wybierz dział', 'nieistniejący dział');
select pg_temp.expect_error($q$select forum_new_topic('{"section": "luzne", "title": "Ty kurwa", "body": "Treść"}')$q$, 'nie publikujemy', 'filtr wulgaryzmów');
select pg_temp.expect_error($q$select forum_new_topic('{"section": "luzne", "title": "Promocja", "body": "Wejdź na www.tanio.pl"}')$q$, 'Linki', 'linki tylko od Zapiecka');
select (forum_new_topic('{"section": "masaze", "title": "Masaż gorącymi kamieniami — warto?", "body": "Ktoś próbował? Jak wrażenia?"}')::text) as t1 \gset
select pg_temp.check(app_forum_topic(:'t1')->>'author' = 'Alicja N.' and (app_forum_topic(:'t1')->>'mine')::boolean, 'podpis „Alicja N.” — bez e-maila i nazwiska');
select pg_temp.check(position('ala@example.com' in app_forum_topic(:'t1')::text) = 0, 'e-mail nigdzie w odpowiedzi');
select forum_new_topic('{"section": "luzne", "title": "Drugi temat", "body": "Treść"}') is not null as ok \gset
select forum_new_topic('{"section": "luzne", "title": "Trzeci temat", "body": "Treść"}') is not null as ok \gset
select pg_temp.expect_error($q$select forum_new_topic('{"section": "luzne", "title": "Czwarty temat", "body": "Treść"}')$q$, 'Najwyżej 3', 'limit 3 tematy na dobę');
-- ---------- masażystka odpowiada ----------
set test.uid = :'E';
select (forum_reply(:'t1', 'Polecam! Kamienie pięknie rozgrzewają mięśnie.')::text) as p1 \gset
select pg_temp.check(app_forum_topic(:'t1')->'posts'->0->>'author' = 'Ania' and app_forum_topic(:'t1')->'posts'->0->>'badge' = 'masazysta',
  'masażystka podpisana imieniem z profilu i oznaczeniem „masażysta”');
-- ---------- Ola odpowiada, potem wycisza Jana ----------
set test.uid = :'B';
select forum_reply(:'t1', 'Też chcę spróbować!') is not null as ok \gset
select forum_mute(:'J', true);
set test.uid = :'J';
select (forum_reply(:'t1', 'Głupie pytanie.')::text) as pj \gset
set test.uid = :'B';
select pg_temp.check(not exists (select 1 from jsonb_array_elements(app_forum_topic(:'t1')->'posts') x where x->>'author' = 'Jan K.'), 'wyciszona osoba znika z widoku Oli');
set test.uid = :'A';
select pg_temp.check(exists (select 1 from jsonb_array_elements(app_forum_topic(:'t1')->'posts') x where x->>'author' = 'Jan K.'), 'inni dalej widzą wpis Jana');
-- ---------- zgłoszenia: 3 osoby = ukryte ----------
select pg_temp.check(forum_report('post', :'pj', 'nieuprzejme') = 'reported', 'zgłoszenie 1');
select pg_temp.check(forum_report('post', :'pj', 'nieuprzejme') = 'reported', 'drugie zgłoszenie tej samej osoby się nie liczy');
set test.uid = :'B';
select forum_report('post', :'pj', null) as ok \gset
set test.uid = :'E';
select pg_temp.check(forum_report('post', :'pj', 'obraża') = 'hidden', '3 różne osoby — wpis ukryty');
select pg_temp.check(not exists (select 1 from jsonb_array_elements(app_forum_topic(:'t1')->'posts') x where x->>'author' = 'Jan K.'), 'ukryty wpis znika dla innych');
set test.uid = :'J';
select pg_temp.check(exists (select 1 from jsonb_array_elements(app_forum_topic(:'t1')->'posts') x where (x->>'mine')::boolean and (x->>'hidden')::boolean), 'autor widzi swój ukryty wpis');
select pg_temp.expect_error(format('select forum_report(%L, %L)', 'post', :'pj'), 'Twój wpis', 'nie zgłosisz własnego wpisu');
select pg_temp.expect_error(format('select admin_forum_moderate(%L, %L, %L)', 'post', :'pj', 'unhide'), 'Tylko właściciel', 'klient nie moderuje');
-- ---------- właściciel ----------
set test.uid = :'OWNER';
select pg_temp.check(jsonb_array_length(admin_forum_reports()) = 1 and (admin_forum_reports()->0->>'count')::int = 3, 'właściciel widzi zgłoszenie (3 osoby)');
select pg_temp.check((app_forum()->>'reports')::int = 1, 'licznik zgłoszeń w panelu');
select admin_forum_ban('post', :'pj', 7, 'obrażanie');
select pg_temp.check(jsonb_array_length(admin_forum_bans()) = 1 and admin_forum_bans()->0->>'nick' = 'Jan K.', 'Jan zablokowany na 7 dni');
select pg_temp.check(jsonb_array_length(admin_forum_reports()) = 0, 'zgłoszenie zamknięte');
select (forum_reply(:'t1', 'Zapraszamy na masaż kamieniami — szczegóły: zapiecek.pl', true)::text) as ps \gset
select pg_temp.check(app_forum_topic(:'t1')->'posts'->-1->>'author' = 'Sauna Zapiecek' and app_forum_topic(:'t1')->'posts'->-1->>'badge' = 'zapiecek',
  'właściciel pisze jako „Sauna Zapiecek” (z linkiem)');
select admin_forum_moderate('topic', :'t1', 'lock');
select admin_forum_moderate('topic', :'t1', 'pin');
set test.uid = :'J';
select pg_temp.expect_error(format('select forum_reply(%L, %L)', :'t1', 'Jeszcze raz'), 'blokadę', 'zablokowany nie pisze');
set test.uid = :'A';
select pg_temp.expect_error(format('select forum_reply(%L, %L)', :'t1', 'Dzięki'), 'zamknięty', 'zamknięty temat — bez odpowiedzi');
select pg_temp.check(app_forum_topics('masaze')->0->>'id' = :'t1', 'przypięty temat na górze działu');
select forum_delete_mine('topic', (select (x->>'id')::uuid from jsonb_array_elements(app_forum_topics('luzne')) x where x->>'title' = 'Drugi temat'));
set test.uid = :'B';
select pg_temp.check(not exists (select 1 from jsonb_array_elements(app_forum_topics('luzne')) x where x->>'title' = 'Drugi temat'), 'autorka usuwa swój temat');
select pg_temp.expect_error(format('select forum_delete_mine(%L, %L)', 'topic', :'t1'), 'nie jest Twój', 'cudzego tematu nie usuniesz');
set test.uid = :'OWNER';
select pg_temp.check(admin_save_forum_settings('{"bannedWords": ["promocja2026"], "sections": [{"key": "luzne", "name": "Luźne rozmowy"}, {"name": "Sauna nocą"}]}')->'sections'->1->>'key' like 'd2-%',
  'właściciel zmienia działy (nowy dostaje klucz)');
select pg_temp.expect_error($q$select admin_save_forum_settings('{"sections": []}')$q$, 'od 1 do 12', 'bez działów — odrzucone');
set test.uid = :'A';
select pg_temp.expect_error($q$select forum_new_topic('{"section": "luzne", "title": "Hej", "body": "PROMOCJA2026 tylko dziś"}')$q$, 'nie publikujemy', 'słowa właściciela w filtrze');
reset role; reset test.uid;

\c - postgres
\ir _helpers.sql
select pg_temp.check(t_msgs(:'A', 'Nowa odpowiedź na forum%Ania%') = 1, 'Ala dostała powiadomienie o odpowiedzi Ani');
select pg_temp.check(t_msgs(:'B', 'Nowa odpowiedź na forum%Ktoś odpowiedział%') = 0 and t_msgs(:'A', 'Nowa odpowiedź na forum%Ktoś odpowiedział%') = 2 and t_msgs(:'B', 'Nowa odpowiedź na forum%Sauna Zapiecek%') = 1,
  'Ola: bez powiadomień od wyciszonego Jana, jest od Zapiecka');
select pg_temp.check(t_msgs(:'OWNER', 'Zgłoszenie na forum%') >= 1, 'właściciel dostał powiadomienie o zgłoszeniu');
-- usunięcie konta Ali: jej temat z odpowiedziami innych zostaje bez treści, jej puste tematy znikają
delete from auth.users where id = :'A';
select pg_temp.check((select body from forum_topics where id = :'t1') like '(Wpis usunięty%' and (select author_id from forum_topics where id = :'t1') is null,
  'usunięte konto: treść tematu usunięta, odpowiedzi innych zostają');
select pg_temp.check(not exists (select 1 from forum_topics where title = 'Trzeci temat'), 'usunięte konto: tematy bez odpowiedzi znikają');
select pg_temp.check(not has_table_privilege('authenticated', 'forum_posts', 'select') and not has_table_privilege('anon', 'forum_topics', 'select'),
  'tabele forum tylko przez funkcje');
