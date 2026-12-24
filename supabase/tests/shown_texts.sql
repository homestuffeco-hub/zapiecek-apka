-- Testy migracji 0099: zdania z bazy, które zobaczy osoba z aplikacją 1.2: bez słów „bon” i „Dukaty” i bez porad o zdrowiu. Bez 0099 pada prawie wszystko.
\ir _helpers.sql
-- słowo „bon” w każdej odmianie (nie „bonus”) i wszystko o programie Dukaty
create function public.t_clean(p text) returns boolean language sql immutable as
  $$ select p !~* '\m(bon|bony|bonu|bonów|bonowi|bonom|bonem|bonie|bonach|bonami)\M|dukat|pieczątk' $$;
-- porady, choroby i słowa jak z gabinetu lekarskiego
create function public.t_no_health(p text) returns boolean language sql immutable as
  $$ select p !~* 'zdrow|chor(ob|uj|y)|ciąż|lekar|leczy|leczen|terap|rehabil|diagno|pacjent|przeciwwsk|\mból|migren|bezsenn|odporn|krążen|kręgosł|regener|toksyn' $$;
create function public.t_last(p_user uuid) returns text language sql security definer set search_path = public as
  $$ select title || ' | ' || body from push_messages where user_id = p_user order by id desc limit 1 $$;
create function public.t_visit(p_client uuid, p_start timestamptz, p_promo boolean) returns uuid language plpgsql security definer set search_path = public as $$
declare b uuid;
begin
  insert into bookings (location_id, client_id, status) values (current_location(), p_client, 'confirmed') returning id into b;
  insert into booking_items (booking_id, service_id, variant_id, unit_price) values (b, md5('zapiecek:s-relaks')::uuid, md5('zapiecek:v-relaks-60')::uuid, 170);
  insert into resource_reservations (booking_id, resource_id, provider_id, during)
    values (b, md5('zapiecek:g1')::uuid, md5('zapiecek:t-ania')::uuid, tstzrange(p_start, p_start + interval '1 hour', '[)'));
  if p_promo then update bookings set promotion_group = b, promotion_main = true where id = b; end if;
  return b;
end $$;
create function public.t_payment(p_user uuid) returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid; x uuid;
begin
  insert into passes (location_id, client_id, title, service_id, entries_total, price, status, source, valid_months, paid_at, valid_until)
    values (current_location(), p_user, 'Karnet 5 wejść', md5('zapiecek:s-sauna-wieczor')::uuid, 5, 300, 'active', 'app', 3, now(), current_date + 90) returning id into x;
  insert into online_payments (location_id, provider, kind, pass_id, user_id, label, amount, status, paid_at)
    values (current_location(), 'payu', 'pass', x, p_user, 'Karnet', 300, 'paid', now()) returning id into v;
  return v;
end $$;
create function public.t_part() returns text language sql security definer set search_path = public as 'select package_part_choice()';
-- co odpowiada funkcja, gdy odmawia
create function public.t_says(q text) returns text language plpgsql as $$ begin execute q; return 'bez odmowy'; exception when others then return sqlerrm; end $$;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, raw_app_meta_data) values
  ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now(), '{}', '{"provider": "google"}'),
  ('00000000-0000-0000-0000-00000000b001', 'recepcja@example.com', now(), '{"full_name": "Renata Recepcja"}', '{"provider": "google"}'),
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Ala Nowak"}', '{"provider": "email"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set REC '00000000-0000-0000-0000-00000000b001'
\set ALA '00000000-0000-0000-0000-00000000c001'
select (now() at time zone 'Europe/Warsaw')::date + 5 as d5 \gset
select t_visit(:'ALA', pg_temp.at(:'d5'::date, '12:00'), true) as promo, t_visit(:'REC', pg_temp.at(:'d5'::date, '15:00'), false) as own, t_payment(:'ALA') as pay \gset

-- ===== 1. Siedem sytuacji osoby, która nie ma żadnego bonu =====
\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'ALA';
select forum_accept_rules() as x \gset
select (forum_new_topic('{"section": "luzne", "title": "Temat Ali", "body": "Treść"}')::text) as topic \gset
select t_says('select confirm_early_use(gen_random_uuid())') as s \gset
select pg_temp.check(:'s' like 'Nie ma takiego opłaconego%' and t_clean(:'s'), 'zgoda na wcześniejszą wizytę: ' || :'s');
set test.uid = :'OWNER';
select admin_invite_desk('recepcja@example.com') as x \gset
select admin_forum_decide('topic', :'topic', 'ban', 'Nękanie innej osoby', 7) as x \gset
select pg_temp.check(t_last(:'ALA') like 'Blokada na forum%rezerwacje i karnety działają jak dotąd.%' and t_clean(t_last(:'ALA')), 'blokada na forum: ' || t_last(:'ALA'));
select admin_block_client(:'ALA', 'Trzy odwołania w ostatniej chwili') as x \gset
select pg_temp.check(t_last(:'ALA') like 'Rezerwacje online zablokowane%opłacone karnety pozostają ważne.%' and t_clean(t_last(:'ALA')), 'blokada rezerwacji: ' || t_last(:'ALA'));
select t_says(format('select admin_refund_begin(%L)', :'pay')) as s \gset
select pg_temp.check(:'s' like '%„Do wyjaśnienia”. Najpierw anuluj %' and t_clean(:'s'), 'zwrot wpłaty za ważny karnet: ' || :'s');
set test.uid = :'REC';
select t_says(format('select admin_edit_massage(%L, %L)', :'promo', jsonb_build_object('serviceId', md5('zapiecek:s-relaks')::uuid, 'variantId', md5('zapiecek:v-relaks-60')::uuid))) as s \gset
select pg_temp.check(:'s' like '%zmieni w niej tylko właściciel.' and t_clean(:'s'), 'recepcja zmienia masaż z promocji: ' || :'s');
select t_says(format('select admin_settle_booking(%L, 170, ''cash'')', :'own')) as s \gset
select pg_temp.check(:'s' like 'To Twoje własne konto.%' and t_clean(:'s'), 'recepcja przy własnej wizycie: ' || :'s');
reset role;
select pg_temp.check(t_part() like 'Możesz ją zostawić%Za odwołaną część nie płacisz, a opłaconą rozliczymy.%' and t_clean(t_part()), 'odwołana część pakietu: ' || t_part());

-- ===== 2. Forum, na którym właściciel niczego jeszcze nie zmienił =====
select set_config('test.uid', :'ALA', false) as x \gset
select app_forum() as f \gset
select pg_temp.check(:'f'::jsonb->>'rules' like '%Nie pisz o zdrowiu, swoim ani cudzym. Po poradę idź do lekarza.%'
  and t_no_health(replace(:'f'::jsonb->>'rules', 'Nie pisz o zdrowiu, swoim ani cudzym. Po poradę idź do lekarza.', '')), 'zasady forum: prosimy, żeby nie pisać o zdrowiu, i nic więcej o nim nie ma');
select pg_temp.check((select x->>'name' = 'Bezpieczne saunowanie' from jsonb_array_elements(:'f'::jsonb->'sections') x where x->>'key' = 'zdrowie')
  and (select bool_and(t_no_health(concat_ws(' ', x->>'name', x->>'description'))) from jsonb_array_elements(:'f'::jsonb->'sections') x), 'działy forum bez obietnic i chorób; klucz działu ten sam, więc stare tematy zostają na miejscu');

-- ===== 3. Strażnik: „bon” i „Dukaty” tylko w funkcjach, do których dochodzi ktoś, kto ma bon albo Dukaty (aplikacja 1.1.0) =====
-- Funkcja spoza listy z takim słowem w cudzysłowie daje FAIL. Gdy bony wrócą, dopisz ją tutaj.
\c - postgres
\ir _helpers.sql
\set LEFT 'admin_adjust_dukaty admin_adjust_stamps admin_cancel_voucher admin_change_log admin_delete_voucher_offer admin_extend_voucher admin_move_voucher_offer admin_save_campaign admin_save_loyalty_settings admin_save_voucher_settings admin_set_voucher_offer_visible admin_settle_booking admin_update_voucher admin_voucher app_my_vouchers assert_no_future_visits automation_text_defaults booking_kept_text bookings_cancel_package claim_voucher config_clean_documents desk_check_edit desk_check_sale dukat_spend dukat_unspend loyalty_check_bounds loyalty_check_card loyalty_undo_booking order_pay_onsite order_voucher pay_booking_with_dukaty pay_booking_with_voucher payment_lock_item payment_settle pl_dukaty post_cta_label therapist_cancel_voucher therapist_find_voucher therapist_mark_voucher_paid therapist_redeem_voucher therapist_save_loyalty therapist_save_voucher_offer therapist_voucher_offer_action unpay_booking_voucher voucher_assert_provider voucher_check_massage voucher_not_for_package voucher_offer_save voucher_order_json voucher_paid_core voucher_redeem_core voucher_release_evening voucher_run_reminders voucher_sell_core voucher_seller voucher_settings voucher_undo_core vouchers_loyalty vouchers_notify_provider'
create temp table t_words as
  select distinct p.proname::text as fn
  from pg_proc p join pg_language l on l.oid = p.prolang and l.lanname in ('sql', 'plpgsql'),
       regexp_matches(regexp_replace(replace(p.prosrc, chr(13), ''), '--[^\n]*', '', 'g'), '''((?:[^'']|'''')*)''', 'g') m
  where p.pronamespace = 'public'::regnamespace and p.proname !~ '^t_' and not t_clean(m[1])
    and m[1] !~ '^[a-z/][A-Za-z_:/-]*$'; -- klucze i adresy ekranów w kodzie ('dukaty', '/bony'), nie zdania
select pg_temp.check(not exists (select 1 from t_words where fn <> all (string_to_array(:'LEFT', ' '))),
  'żadna inna funkcja nie mówi o bonach ani Dukatach: ' || coalesce((select string_agg(fn, ' ' order by fn) from t_words where fn <> all (string_to_array(:'LEFT', ' '))), 'czysto'));
select pg_temp.check(not exists (select 1 from unnest(string_to_array(:'LEFT', ' ')) x where not exists (select 1 from t_words where fn = x)),
  'lista jest aktualna: ' || coalesce((select string_agg(x, ' ') || ' już bez tych słów' from unnest(string_to_array(:'LEFT', ' ')) x where not exists (select 1 from t_words where fn = x)), (select count(*) from t_words) || ' funkcji'));

-- ===== 4. Strażnik: żadne zdanie w bazie nie radzi w sprawach zdrowia =====
create temp table t_health as
  select distinct p.proname::text as fn, m[1] as txt
  from pg_proc p join pg_language l on l.oid = p.prolang and l.lanname in ('sql', 'plpgsql'),
       regexp_matches(regexp_replace(replace(p.prosrc, chr(13), ''), '--[^\n]*', '', 'g'), '''((?:[^'']|'''')*)''', 'g') m
  where p.pronamespace = 'public'::regnamespace and p.proname !~ '^t_'
    and not t_no_health(replace(m[1], 'Nie pisz o zdrowiu, swoim ani cudzym. Po poradę idź do lekarza.', '')) and m[1] !~ '^[a-z/][A-Za-z_:/-]*$';
select pg_temp.check(not exists (select 1 from t_health), 'funkcje bazy bez porad zdrowotnych: ' || coalesce((select string_agg(fn || ': ' || left(btrim(txt), 90), ' · ' order by fn) from t_health), 'czysto'));
