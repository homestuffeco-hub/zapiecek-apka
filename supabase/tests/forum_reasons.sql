-- Testy migracji 0095, część 1: autor dostaje powód ukrycia wpisu i blokady, a osoba zgłaszająca odpowiedź.
\ir _helpers.sql
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now(), '{}'),
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Alicja Nowak"}'),
  ('00000000-0000-0000-0000-00000000c002', 'ola@example.com', now(), '{"full_name": "Ola Bąk"}'),
  ('00000000-0000-0000-0000-00000000c003', 'ewa@example.com', now(), '{"full_name": "Ewa Zielińska"}'),
  ('00000000-0000-0000-0000-00000000c004', 'jan@example.com', now(), '{"full_name": "Jan Kowalski"}');
create function public.t_msgs(p_user uuid, p_like text) returns int language sql security definer as
  'select count(*)::int from push_messages where user_id = p_user and (title || '' | '' || body) like p_like';
create function public.t_last(p_user uuid) returns text language sql security definer as
  'select title || '' | '' || body || '' | '' || coalesce(route, '''') from push_messages where user_id = p_user order by id desc limit 1';
create function public.t_count(p_user uuid) returns int language sql security definer as
  'select count(*)::int from push_messages where user_id = p_user';
create function public.t_why(p_topic uuid) returns text language sql security definer as
  'select case when hidden_at is not null then hidden_reason end from forum_topics where id = p_topic';
grant execute on function public.t_msgs(uuid, text), public.t_last(uuid), public.t_count(uuid), public.t_why(uuid) to public;
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set A '00000000-0000-0000-0000-00000000c001'
\set B '00000000-0000-0000-0000-00000000c002'
\set E '00000000-0000-0000-0000-00000000c003'
\set J '00000000-0000-0000-0000-00000000c004'

\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'A';
select forum_accept_rules();
select (forum_new_topic('{"section": "luzne", "title": "Pierwszy temat Ali", "body": "Treść tematu"}')::text) as t1 \gset
select (forum_new_topic('{"section": "luzne", "title": "Drugi temat Ali", "body": "Treść tematu"}')::text) as t2 \gset
select (forum_reply(:'t1', 'Moja odpowiedź, która komuś się nie spodoba.')::text) as p1 \gset
select (forum_reply(:'t1', 'Druga odpowiedź Ali.')::text) as p2 \gset

-- ---------- właściciel ukrywa wpis i podaje powód ----------
select pg_temp.expect_error($q$select admin_forum_decide('post', '$q$ || :'p1' || $q$', 'hide', 'Obraża kogoś')$q$, 'właściciel', 'klient nie decyduje o wpisach');
set test.uid = :'B';
select forum_report('post', :'p1', 'Obraża kogoś') as ok \gset
set test.uid = :'OWNER';
select pg_temp.expect_error($q$select admin_forum_decide('post', '$q$ || :'p1' || $q$', 'hide', '  ')$q$, 'powód', 'ukrycie bez powodu odrzucone');
select pg_temp.expect_error($q$select admin_forum_decide('post', '$q$ || :'p1' || $q$', 'delete', 'Powód')$q$, 'Nieznana', 'nieznana decyzja odrzucona');
select admin_forum_decide('post', :'p1', 'hide', 'Obraża kogoś.') as ok \gset
select pg_temp.check(t_last(:'A') like '%ukryt%Moja odpowiedź, która%Powód: Obraża kogoś. %6 miesięcy%saunazapiecek@gmail.com%/lawka-temat?id=' || :'t1',
  'autor dostaje: jaki wpis, jaki powód, jak się odwołać: ' || coalesce(t_last(:'A'), '—'));
select pg_temp.check(t_last(:'B') like 'Twoje zgłoszenie%Nie ma go już na forum%saunazapiecek@gmail.com%', 'zgłaszająca dostaje odpowiedź: ' || coalesce(t_last(:'B'), '—'));
select pg_temp.check(t_last(:'B') not like '%Moja odpowiedź%' and t_last(:'A') not like '%Ola%', 'odpowiedź nie cytuje wpisu, a autor nie wie, kto zgłosił');
set test.uid = :'A';
select pg_temp.check((select x->>'hiddenReason' = 'Obraża kogoś.' from jsonb_array_elements(app_forum_topic(:'t1')->'posts') x where x->>'id' = :'p1'),
  'autor widzi powód także przy swoim wpisie');
set test.uid = :'B';
select pg_temp.check(not exists (select 1 from jsonb_array_elements(app_forum_topic(:'t1')->'posts') x where x->>'id' = :'p1'), 'inni nadal nie widzą ukrytego wpisu');

-- ---------- powrót wpisu ----------
set test.uid = :'OWNER';
select admin_forum_moderate('post', :'p1', 'unhide') as ok \gset
select pg_temp.check(t_last(:'A') like '%wrócił%Moja odpowiedź%', 'autor wie, że wpis wrócił');

-- ---------- stara aplikacja: ukrycie bez powodu ----------
select admin_forum_moderate('post', :'p2', 'hide') as ok \gset
select pg_temp.check(t_last(:'A') like '%Druga odpowiedź Ali.%łamie zasady forum%', 'stara aplikacja: powód ogólny');
select t_count(:'A') as n \gset
select admin_forum_moderate('post', :'p2', 'hide') as ok \gset
select pg_temp.check(t_count(:'A') = :n, 'drugie kliknięcie nie wysyła tego samego jeszcze raz');

-- ---------- zgłoszenie bez ukrycia ----------
set test.uid = :'E';
select forum_report('topic', :'t2', 'Inne') as ok \gset
set test.uid = :'OWNER';
select admin_forum_moderate('topic', :'t2', 'keep') as ok \gset
select pg_temp.check(t_last(:'E') like 'Twoje zgłoszenie%zostaje na forum%/lawka-temat?id=' || :'t2', 'zgłaszająca wie, że wpis zostaje: ' || coalesce(t_last(:'E'), '—'));
select pg_temp.check(t_msgs(:'A', '%Drugi temat Ali%') = 0, 'autor nie dostaje nic, gdy wpis zostaje');

-- ---------- wpis Zapiecka: zgłosić może każdy, a w odpowiedzi nie ma przycisku, którego przy takim wpisie brakuje ----------
select (forum_new_topic('{"section": "luzne", "title": "Temat Zapiecka", "body": "Witamy", "asStaff": true}')::text) as tz \gset
select (forum_reply(:'tz', 'Odpowiedź Zapiecka', true)::text) as pz \gset
set test.uid = :'E';
select pg_temp.check((select t->>'badge' = 'zapiecek' and t->>'authorId' is null and not (t->>'mine')::boolean from app_forum_topic(:'tz') t), 'temat Zapiecka: bez autora do zablokowania');
select pg_temp.check(forum_report('topic', :'tz', 'Inne') = 'reported' and forum_report('post', :'pz', 'Szkodliwe porady') = 'reported', 'baza przyjmuje zgłoszenie tematu i odpowiedzi Zapiecka');
set test.uid = :'OWNER';
select pg_temp.check((select count(*) from jsonb_array_elements(admin_forum_reports()) r where r->>'id' in (:'tz', :'pz')) = 2, 'właściciel widzi oba zgłoszenia');
select admin_forum_moderate('topic', :'tz', 'keep') as ok \gset
select pg_temp.check(t_last(:'E') like 'Twoje zgłoszenie%zostaje na forum. Nie zgadzasz się?%/lawka-temat?id=' || :'tz', 'odpowiedź o wpisie Zapiecka nie każe szukać „Zablokuj u mnie tę osobę”: ' || coalesce(t_last(:'E'), '—'));
select admin_forum_moderate('post', :'pz', 'keep') as ok \gset
select pg_temp.check(t_msgs(:'E', '%Zablokuj u mnie%') = 1, 'przy wpisie gościa ta rada zostaje');

-- ---------- trzy zgłoszenia ukrywają automatycznie ----------
set test.uid = :'B';
select forum_report('topic', :'t1', 'Reklama / spam') as ok \gset
set test.uid = :'E';
select forum_report('topic', :'t1', 'Reklama / spam') as ok \gset
set test.uid = :'J';
select forum_report('topic', :'t1', 'Reklama / spam') as ok \gset
select pg_temp.check(t_last(:'A') like '%aplikacja%Pierwszy temat Ali%sprawdzi%', 'autor wie, że zadziałał automat: ' || coalesce(t_last(:'A'), '—'));
set test.uid = :'OWNER';
select admin_forum_decide('topic', :'t1', 'hide', 'Reklama') as ok \gset
select pg_temp.check(t_last(:'A') like '%Pierwszy temat Ali%Powód: Reklama.%', 'po automacie przychodzi jeszcze decyzja człowieka');
select pg_temp.check(t_msgs(:'B', 'Twoje zgłoszenie%') = 2 and t_msgs(:'E', 'Twoje zgłoszenie%') = 4 and t_msgs(:'J', 'Twoje zgłoszenie%') = 1, 'każda osoba dostaje jedną odpowiedź na każde zgłoszenie');

-- ---------- blokada ----------
set test.uid = :'J';
select forum_accept_rules();
select (forum_new_topic('{"section": "luzne", "title": "Temat Jana", "body": "Treść"}')::text) as tj \gset
select (forum_new_topic('{"section": "luzne", "title": "Drugi temat Jana", "body": "Treść"}')::text) as tj2 \gset
set test.uid = :'OWNER';
select t_count(:'J') as n \gset
select pg_temp.expect_error($q$select admin_forum_decide('topic', '$q$ || :'tj' || $q$', 'ban', '', 7)$q$, 'powód', 'blokada bez powodu odrzucona');
select admin_forum_decide('topic', :'tj', 'ban', 'Nękanie innej osoby', 7) as ok \gset
select pg_temp.check(t_count(:'J') = :n + 1, 'blokada z ukryciem wpisu to jedna wiadomość');
select pg_temp.check(t_last(:'J') like '%nie możesz pisać%do ' || to_char(now() at time zone 'Europe/Warsaw' + interval '7 days', 'DD.MM.YYYY') || '%Nękanie innej osoby.%Temat Jana%rezerwacje i karnety%6 miesięcy%',
  'blokada: na jak długo, za co, jaki wpis, odwołanie: ' || coalesce(t_last(:'J'), '—'));
select pg_temp.check(admin_forum_bans()->0->>'reason' = 'Nękanie innej osoby', 'powód widać też na liście zablokowanych');
select admin_forum_decide('topic', :'tj2', 'ban', 'Nękanie innej osoby') as ok \gset
select pg_temp.check(t_last(:'J') like '%bez daty końca%Drugi temat Jana%', 'blokada na stałe powiedziana wprost');
select pg_temp.expect_error($q$select admin_forum_decide('topic', '$q$ || :'tj2' || $q$', 'ban', 'Powód', 0)$q$, 'od 1 do 365', 'dni blokady sprawdzane');

-- ---------- bez wiadomości: własne usunięcie, wpis Zapiecka, usunięcie konta ----------
set test.uid = :'A';
select t_count(:'A') as n \gset
select forum_delete_mine('topic', :'t2') as ok \gset
select pg_temp.check(t_count(:'A') = :n, 'własne usunięcie nie wysyła wiadomości');
-- wpis usunięty przez autora nie wraca na forum, gdy obsługa zamyka stare zgłoszenie
select (forum_new_topic('{"section": "luzne", "title": "Temat do usunięcia", "body": "Treść"}')::text) as t5 \gset
set test.uid = :'B';
select forum_report('topic', :'t5', 'Inne') as ok \gset
set test.uid = :'A';
select forum_delete_mine('topic', :'t5') as ok \gset
set test.uid = :'OWNER';
select admin_forum_moderate('topic', :'t5', 'keep') as ok \gset
select pg_temp.check(t_why(:'t5') = 'Usunięte przez autora', '„Zostaw” nie przywraca wpisu, który autor usunął');
select pg_temp.check(t_last(:'B') like 'Twoje zgłoszenie%Nie ma go już na forum%', 'osoba zgłaszająca dowiaduje się, że wpisu nie ma: ' || coalesce(t_last(:'B'), '—'));
select admin_forum_moderate('topic', :'t5', 'unhide') as ok \gset
select pg_temp.check(t_why(:'t5') = 'Usunięte przez autora' and t_count(:'A') = :n, '„Przywróć” też go nie przywraca, autor nic nie dostaje');
reset role;
select pg_temp.expect_error($q$select forum_tell_author()$q$, 'denied', 'funkcja wewnętrzna niedostępna');
set role anon;
select pg_temp.expect_error($q$select admin_forum_decide('post', gen_random_uuid(), 'hide', 'Powód')$q$, 'permission denied', 'niezalogowany nie decyduje');
reset role;
\c - postgres
\ir _helpers.sql
delete from auth.users where id = :'J';
select pg_temp.check(not exists (select 1 from profiles where id = :'J') and not exists (select 1 from push_messages where user_id = :'J'), 'usunięcie konta zablokowanej osoby przechodzi');
