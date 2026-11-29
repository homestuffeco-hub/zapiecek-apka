-- Testy migracji 0010: aktualności i promocje (ekran Start) oraz artykuły (Wiedza). Baza z seed_content.sql.
\ir _helpers.sql
insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now());
insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000c001', 'klientka@example.com', now());
-- wpis, który już się skończył (pokazywany do wczoraj)
insert into posts (id, location_id, kind, title, published_at, expires_at)
  values ('70000000-0000-0000-0000-000000000001', current_location(), 'news', 'Stara aktualność', now() - interval '10 days', now() - interval '1 hour');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set CL '00000000-0000-0000-0000-00000000c001'

\c - tester
\ir _helpers.sql

-- ===== Niezalogowany =====
set role anon;
select pg_temp.check((select array_agg(x->>'title') from jsonb_array_elements(app_articles()) x) = array['5 zasad dobrego saunowania',
  'Kiedy nie korzystać z sauny — przeciwwskazania', 'Czym jest ceremonia zapachowa (Aufguss)?', 'Jak przygotować się do masażu'],
  'Wiedza: 4 artykuły po kolei');
select pg_temp.check(app_articles()->1->>'body' like '%nie porada medyczna%', 'artykuł ma pełną treść');
select pg_temp.check(jsonb_array_length(app_posts()) = 0, 'Start: szkic i zakończony wpis niewidoczne');
select pg_temp.expect_error($q$select admin_posts()$q$, 'permission denied', 'niezalogowany nie widzi panelu wpisów');
select pg_temp.expect_error($q$select admin_save_article('{}')$q$, 'permission denied', 'niezalogowany nie doda artykułu');
reset role;

-- ===== Klientka =====
set role authenticated;
set test.uid = :'CL';
select pg_temp.expect_error($q$select admin_save_post('{"title": "x"}')$q$, 'Tylko właściciel', 'klientka nie doda wpisu');
select pg_temp.expect_error($q$select admin_articles()$q$, 'Tylko właściciel', 'klientka nie widzi szkiców artykułów');

-- ===== Właściciel: wpisy =====
set test.uid = :'OWNER';
select pg_temp.check((select array_agg(x->>'state' order by x->>'title') from jsonb_array_elements(admin_posts()) x) = array['draft', 'expired'],
  'panel: szkic i zakończony wpis');
select id::text as voucher from posts where title like 'Masaż + wieczór%' \gset
select admin_save_post(jsonb_build_object('id', :'voucher', 'kind', 'promo', 'title', 'Masaż + wieczór w saunie we dwoje', 'body', 'Prezent',
  'ctaTarget', '/masaz', 'published', true));
select pg_temp.check(jsonb_array_length(app_posts()) = 1 and app_posts()->0->>'ctaLabel' = 'Zarezerwuj masaż', 'opublikowany wpis na Start, przycisk z domyślnym napisem');
select pg_temp.expect_error($q$select admin_save_post('{"title": "  "}')$q$, 'Wpisz tytuł', 'wpis bez tytułu');
select pg_temp.expect_error($q$select admin_save_post('{"title": "x", "ctaTarget": "https://obca-strona.pl"}')$q$, 'tylko do ekranów aplikacji', 'obcy link odrzucony');
select pg_temp.expect_error(format('select admin_save_post(%L)', jsonb_build_object('title', repeat('x', 81))), 'najwyżej 80', 'za długi tytuł');
select pg_temp.expect_error(format('select admin_save_post(%L)', jsonb_build_object('title', 'x', 'showUntil', current_date - 2)), 'w przeszłości', 'data końca w przeszłości');
select pg_temp.expect_error($q$select admin_save_post('{"title": "x", "kind": "reklama"}')$q$, 'rodzaj wpisu', 'zły rodzaj');
select admin_save_post(jsonb_build_object('kind', 'news', 'title', ' Nowe godziny w święta ', 'body', '24.12 nieczynne',
  'published', true, 'showUntil', (now() at time zone 'Europe/Warsaw')::date)) as news \gset
select pg_temp.check(jsonb_array_length(app_posts()) = 2 and app_posts()->0->>'title' = 'Nowe godziny w święta' and app_posts()->0->'ctaLabel' = 'null'::jsonb,
  'aktualność bez przycisku, najnowsza na górze, pokazywana do dziś');
select pg_temp.check((select x->>'showUntil' = ((now() at time zone 'Europe/Warsaw')::date)::text from jsonb_array_elements(admin_posts()) x where x->>'id' = :'news'),
  'panel pamięta „pokazuj do”');
select admin_save_post(jsonb_build_object('id', :'news', 'kind', 'news', 'title', 'Nowe godziny w święta', 'published', false));
select pg_temp.check(jsonb_array_length(app_posts()) = 1, 'wycofanie publikacji chowa wpis');
select admin_delete_post(:'news');
select pg_temp.check(not exists (select 1 from jsonb_array_elements(admin_posts()) x where x->>'id' = :'news'), 'usunięty wpis znika');

-- ===== Właściciel: artykuły =====
select pg_temp.expect_error($q$select admin_save_article('{"title": "Bez treści", "body": " "}')$q$, 'Wpisz treść', 'artykuł bez treści');
select admin_save_article('{"title": "Jak dbać o skórę po saunie", "topic": "Pielęgnacja", "body": "Balsam i woda.", "published": false}') as art \gset
select pg_temp.check(jsonb_array_length(app_articles()) = 4 and jsonb_array_length(admin_articles()) = 5, 'szkic artykułu niewidoczny dla klientów');
select admin_save_article(jsonb_build_object('id', :'art', 'title', 'Jak dbać o skórę po saunie', 'topic', 'Pielęgnacja', 'body', 'Balsam i woda.', 'published', true));
select pg_temp.check(app_articles()->4->>'title' = 'Jak dbać o skórę po saunie', 'opublikowany artykuł na końcu listy');
select admin_move_article(:'art', -1);
select pg_temp.check(app_articles()->3->>'title' = 'Jak dbać o skórę po saunie', 'przesunięcie artykułu w górę');
select admin_delete_article(:'art');
select pg_temp.check(jsonb_array_length(app_articles()) = 4, 'usunięty artykuł znika');
reset role;
reset test.uid;
