-- 0020: „Zapłać bonem” przy rezerwacji + prośba o opinię w Google po wizycie (02.12.2026).
-- Niczego nie kasuje z danych. Testy: tests/voucher_pay_reviews.sql.

-- =====================================================================================================
-- 1. ZAPŁAĆ BONEM
-- Klient opłaca swoją rezerwację (masaż, wieczór w saunie, wydarzenie) bonem z „Moich bonów”:
--  • bon na kwotę — schodzi cena wizyty (albo tyle, ile zostało na bonie; resztę płaci na miejscu),
--  • bon na usługę — gdy obejmuje tę usługę (i czas masażu, jeśli bon go wskazuje) i liczbę osób; zużywa się w całości.
-- Odwołanie rezerwacji (każdą drogą) oddaje bon — jak przy karnetach.
-- =====================================================================================================

-- Cena rezerwacji (usługa + dodatki, × liczba osób). null = cena nieustalona.
create or replace function booking_price(p_booking uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select case when bool_or(bi.unit_price is null and bi.service_id is not null) then null
              else coalesce(sum(coalesce(bi.unit_price, 0) * bi.seats), 0) end
  from booking_items bi where bi.booking_id = p_booking;
$$;

-- Bon przy rezerwacji (dla „Moich wizyt”): {number, title, amount} albo null.
create or replace function booking_voucher(p_booking uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('number', v.number, 'title', v.title, 'kind', v.kind, 'amount', r.amount)
  from voucher_redemptions r join vouchers v on v.id = r.voucher_id
  where r.booking_id = p_booking and r.undone_at is null
  order by r.id desc limit 1;
$$;

create or replace function pay_booking_with_voucher(p_booking uuid, p_voucher uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  b bookings;
  v vouchers;
  it record;
  v_start timestamptz;
  v_end timestamptz;
  v_price numeric;
  v_amt numeric;
  v_rid bigint;
begin
  if v_uid is null then raise exception 'Zaloguj się.'; end if;
  select * into b from bookings where id = p_booking for update;
  if not found or b.client_id is distinct from v_uid then raise exception 'Nie ma takiej rezerwacji.'; end if;
  if b.status not in ('pending', 'confirmed') then raise exception 'Ta rezerwacja jest odwołana.'; end if;
  if booking_pass(b.id) is not null then raise exception 'Ta wizyta jest już opłacona karnetem.'; end if;
  if exists (select 1 from voucher_redemptions r where r.booking_id = b.id and r.undone_at is null) then
    raise exception 'Ta wizyta jest już opłacona bonem.';
  end if;

  select bi.service_id, bi.variant_id, bi.seats, bi.session_id into it from booking_items bi
    where bi.booking_id = b.id and bi.service_id is not null order by bi.id limit 1;
  select coalesce(min(lower(r.during)), (select se.starts_at from sessions se where se.id = it.session_id)),
         coalesce(max(upper(r.during)), (select se.ends_at from sessions se where se.id = it.session_id))
    into v_start, v_end
    from resource_reservations r where r.booking_id = b.id and r.provider_id is not null;
  if v_end is not null and v_end <= now() then raise exception 'Ta wizyta już się odbyła — bon pokaż w recepcji.'; end if;

  select * into v from vouchers where id = p_voucher and location_id = current_location() for update;
  if not found or not (v.holder_id is not distinct from v_uid or v.buyer_id is not distinct from v_uid) then raise exception 'Nie ma takiego bonu na Twoim koncie.'; end if;
  if v.status = 'pending' then raise exception 'Ten bon nie jest jeszcze opłacony.'; end if;
  if v.status = 'used' then raise exception 'Ten bon został już wykorzystany.'; end if;
  if v.status = 'cancelled' then raise exception 'Ten bon jest anulowany.'; end if;
  if v.valid_until < coalesce((v_start at time zone push_tz())::date, voucher_today()) then
    raise exception 'Bon jest ważny do % — wizyta jest później. Zapłacisz na miejscu.', to_char(v.valid_until, 'DD.MM.YYYY');
  end if;

  if v.kind = 'service' then
    if v.service_id is null then raise exception 'Ten bon wykorzystasz w recepcji — pokaż kod przy wizycie.'; end if;
    if v.service_id is distinct from it.service_id or (v.variant_id is not null and v.variant_id is distinct from it.variant_id) then
      raise exception 'Ten bon jest na: % — nie obejmuje tej wizyty.', v.title;
    end if;
    if it.seats > v.people then
      raise exception 'Bon jest dla % %, a rezerwacja na %.', v.people, pl_plural(v.people, 'osoby', 'osób', 'osób'), it.seats;
    end if;
    insert into voucher_redemptions (voucher_id, amount, booking_id, note, created_by)
      values (v.id, null, b.id, 'Zapłacone w aplikacji przy rezerwacji', v_uid) returning id into v_rid;
    update vouchers set status = 'used', updated_at = now() where id = v.id returning * into v;
    return jsonb_build_object('voucher', voucher_json(v, false), 'paid', null, 'toPay', 0);
  end if;

  v_price := booking_price(b.id);
  if v_price is null or v_price <= 0 then
    raise exception 'Cena tej wizyty nie jest jeszcze ustalona — bon wykorzystasz na miejscu.';
  end if;
  v_amt := least(v.balance, v_price);
  insert into voucher_redemptions (voucher_id, amount, booking_id, note, created_by)
    values (v.id, v_amt, b.id, 'Zapłacone w aplikacji przy rezerwacji', v_uid) returning id into v_rid;
  update vouchers set balance = balance - v_amt, status = case when balance - v_amt = 0 then 'used' else status end, updated_at = now()
    where id = v.id returning * into v;
  return jsonb_build_object('voucher', voucher_json(v, false), 'paid', v_amt, 'toPay', v_price - v_amt);
end;
$$;
revoke execute on function pay_booking_with_voucher(uuid, uuid) from public, anon;
grant execute on function pay_booking_with_voucher(uuid, uuid) to authenticated;

-- Klient rezygnuje z płatności bonem (przed wizytą) — bon wraca.
create or replace function unpay_booking_voucher(p_booking uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Zaloguj się.'; end if;
  if not exists (select 1 from bookings b where b.id = p_booking and b.client_id = auth.uid() and b.status in ('pending', 'confirmed')) then
    raise exception 'Nie ma takiej rezerwacji.';
  end if;
  if exists (select 1 from client_booking_times() t where t.booking_id = p_booking and t.starts_at <= now()) then
    raise exception 'Wizyta już się zaczęła — zmianę płatności załatwisz w recepcji.';
  end if;
  perform booking_return_vouchers(p_booking);
end;
$$;
revoke execute on function unpay_booking_voucher(uuid) from public, anon;
grant execute on function unpay_booking_voucher(uuid) to authenticated;

-- Zwrot bonu z rezerwacji (wewnętrzna).
create or replace function booking_return_vouchers(p_booking uuid) returns int
language plpgsql security definer set search_path = public as $$
declare
  r record;
  n int := 0;
begin
  for r in update voucher_redemptions set undone_at = now()
           where booking_id = p_booking and undone_at is null returning voucher_id, amount loop
    update vouchers set balance = case when kind = 'amount' then balance + r.amount else balance end,
                        status = case when status = 'used' then 'active' else status end, updated_at = now()
      where id = r.voucher_id and status <> 'cancelled';
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke execute on function booking_return_vouchers(uuid) from public, anon, authenticated;

create or replace function bookings_return_vouchers() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform booking_return_vouchers(new.id);
  return null;
end;
$$;
drop trigger if exists bookings_cancel_returns_voucher on bookings;
create trigger bookings_cancel_returns_voucher after update of status on bookings
  for each row when (new.status = 'cancelled' and old.status is distinct from 'cancelled')
  execute function bookings_return_vouchers();
revoke execute on function bookings_return_vouchers() from public, anon, authenticated;

-- Moje wizyty: + bon (z 0017, dopisane pole 'voucher').
create or replace function app_my_bookings() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by x->>'start'), '[]'::jsonb) from (
    select jsonb_build_object(
      'id', b.id, 'status', b.status,
      'kind', case when se.id is null then 'masaz' when se.kind = 'sauna_evening' then 'sauna' else 'wydarzenie' end,
      'service', coalesce(se.title, s.name),
      'serviceId', it.service_id,
      'variantId', it.variant_id,
      'minutes', v.duration_minutes,
      'seats', case when se.id is not null then it.seats end,
      'price', it.unit_price,
      'therapist', rr.therapist,
      'room', rr.room,
      'start', coalesce(rr.st, se.starts_at),
      'end', coalesce(rr.en, se.ends_at),
      'pass', booking_pass(b.id),
      'voucher', booking_voucher(b.id)
    ) as x
    from bookings b
    left join lateral (select bi.* from booking_items bi
                       where bi.booking_id = b.id and bi.service_id is not null order by bi.id limit 1) it on true
    left join services s on s.id = it.service_id
    left join service_variants v on v.id = it.variant_id
    left join sessions se on se.id = it.session_id
    left join lateral (
      select min(lower(r.during)) as st, max(upper(r.during)) filter (where r.provider_id is not null) as en,
             (select pr.display_name from resource_reservations r2 join providers pr on pr.id = r2.provider_id
              where r2.booking_id = b.id limit 1) as therapist,
             (select rs.name from resource_reservations r2 join resources rs on rs.id = r2.resource_id
              where r2.booking_id = b.id and r2.provider_id is not null limit 1) as room
      from resource_reservations r where r.booking_id = b.id) rr on true
    where b.client_id = auth.uid() and b.status in ('pending', 'confirmed')
  ) q where (x->>'start') is null or (x->>'start')::timestamptz > now() - interval '1 day';
$$;

-- =====================================================================================================
-- 2. OPINIE PO WIZYCIE
-- Kilka godzin po wizycie klient dostaje powiadomienie „Jak było?”. Ekran opinii: gwiazdki i komentarz
-- (trafiają do właściciela) oraz przycisk „Wystaw opinię w Google” — pokazywany KAŻDEMU, niezależnie od oceny
-- (zasady Google zabraniają zapraszania do opinii tylko zadowolonych klientów).
-- Raz na 60 dni na klienta, nie w nocy (9–21), tylko gdy właściciel wpisał link do opinii Google.
-- Klient wyłącza to w ustawieniach powiadomień: „Zachęty i przypomnienia” (temat nudges).
-- =====================================================================================================
create or replace function review_settings() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('enabled', true, 'googleUrl', null, 'delayHours', 3)
    || coalesce((select settings->'reviews' from locations where id = current_location()), '{}'::jsonb);
$$;
revoke execute on function review_settings() from public, anon, authenticated;

create or replace function admin_review_settings() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_owner();
  return review_settings();
end;
$$;

create or replace function admin_save_review_settings(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_url text := nullif(btrim(coalesce(p->>'googleUrl', '')), '');
  v_delay int;
  v_enabled boolean;
begin
  perform assert_owner();
  begin
    v_delay := coalesce((p->>'delayHours')::int, 3);
    v_enabled := coalesce((p->>'enabled')::boolean, true);
  exception when others then raise exception 'Nieprawidłowe ustawienia.';
  end;
  if v_delay not between 1 and 48 then raise exception 'Wyślij prośbę od 1 do 48 godzin po wizycie.'; end if;
  if v_url is not null and (length(v_url) > 300 or v_url !~ '^https://[^\s]+$') then
    raise exception 'Wklej pełny link do opinii Google (zaczyna się od https://).';
  end if;
  if v_url is not null and v_url !~* '^https://([a-z0-9-]+\.)*(google\.[a-z.]+|g\.page|goo\.gl|maps\.app\.goo\.gl)(/|$)' then
    raise exception 'To nie wygląda na link Google. Skopiuj go z Profilu Firmy w Google: „Poproś o opinie”.';
  end if;
  update locations set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{reviews}',
      jsonb_build_object('enabled', v_enabled, 'googleUrl', v_url, 'delayHours', v_delay))
    where id = current_location();
  return review_settings();
end;
$$;

-- Wizyty zakończone (koniec) — masaże i wieczory/wydarzenia, dla automatu.
create or replace function client_booking_ends()
returns table (booking_id uuid, client_id uuid, ends_at timestamptz, service text)
language sql stable security definer set search_path = public as $$
  select b.id, b.client_id, coalesce(mr.en, se.ends_at), coalesce(se.title, s.name)
  from bookings b
  left join lateral (select bi.session_id, bi.service_id from booking_items bi
                     where bi.booking_id = b.id and bi.service_id is not null order by bi.id limit 1) it on true
  left join sessions se on se.id = it.session_id
  left join services s on s.id = it.service_id
  left join lateral (select max(upper(r.during)) as en from resource_reservations r
                     where r.booking_id = b.id and r.provider_id is not null) mr on true
  where b.client_id is not null and b.status in ('pending', 'confirmed', 'completed')
    and coalesce(mr.en, se.ends_at) is not null;
$$;
revoke execute on function client_booking_ends() from public, anon, authenticated;

create or replace function review_run_requests() returns int
language plpgsql security definer set search_path = public as $$
declare
  s jsonb := review_settings();
  v_now timestamptz := push_clock();
  v_delay interval;
  r record;
  n int := 0;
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
    perform push_personal(r.client_id, 'info', 'Jak było w Zapiecku? 🌿',
      'Dziękujemy za wizytę' || coalesce(' (' || r.service || ')', '')
        || '! Napisz nam, jak było — a jeśli masz minutę, zostaw opinię w Google. To bardzo pomaga.',
      '/opinia?b=' || r.booking_id, 'review:' || r.booking_id);
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke execute on function review_run_requests() from public, anon, authenticated;

-- Ekran opinii: co oceniamy + link Google.
create or replace function app_review_info(p_booking uuid default null) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'googleUrl', (select nullif(s->>'googleUrl', '') from review_settings() s),
    'booking', (select jsonb_build_object('id', e.booking_id, 'service', e.service, 'end', e.ends_at)
                from client_booking_ends() e where e.booking_id = p_booking and e.client_id = auth.uid()),
    'mine', (select jsonb_build_object('rating', f.rating, 'comment', f.comment) from feedback f
             where f.booking_id = p_booking and f.client_id = auth.uid() and auth.uid() is not null limit 1));
$$;

-- Ocena wizyty (1–5) i komentarz — dla właściciela. Jedna na wizytę (można poprawić).
create or replace function submit_review(p_booking uuid, p_rating int, p_comment text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_comment text := nullif(btrim(coalesce(p_comment, '')), '');
  v_service text;
  v_name text;
  a record;
begin
  if v_uid is null then raise exception 'Zaloguj się.'; end if;
  if p_rating is null or p_rating not between 1 and 5 then raise exception 'Wybierz od 1 do 5 gwiazdek.'; end if;
  if length(v_comment) > 1000 then raise exception 'Komentarz: najwyżej 1000 znaków.'; end if;
  if p_booking is not null then
    select e.service into v_service from client_booking_ends() e where e.booking_id = p_booking and e.client_id = v_uid;
    if not found then raise exception 'Nie ma takiej wizyty.'; end if;
  elsif (select count(*) from feedback where client_id = v_uid and booking_id is null and created_at > now() - interval '1 day') >= 3 then
    raise exception 'Dziękujemy — na dziś wystarczy 🙂';
  end if;
  if p_booking is not null and exists (select 1 from feedback where booking_id = p_booking and client_id = v_uid) then
    update feedback set rating = p_rating, comment = v_comment, created_at = now() where booking_id = p_booking and client_id = v_uid;
    return;
  end if;
  insert into feedback (booking_id, client_id, rating, comment) values (p_booking, v_uid, p_rating, v_comment);
  -- słaba ocena: właściciel dowiaduje się od razu (żeby zadzwonić i wyjaśnić)
  if p_rating <= 3 then
    select coalesce(full_name, email, 'Klient') into v_name from profiles where id = v_uid;
    for a in select id from profiles where role = 'admin' loop
      perform push_personal(a.id, 'info', 'Ocena ' || p_rating || '★ — warto zadzwonić',
        v_name || coalesce(' (' || v_service || ')', '') || coalesce(': „' || left(v_comment, 120) || '”', '') || '.',
        '/admin/opinie', 'fb:' || gen_random_uuid());
    end loop;
  end if;
end;
$$;
revoke execute on function submit_review(uuid, int, text) from public, anon;
grant execute on function submit_review(uuid, int, text) to authenticated;

-- Opinie dla właściciela: średnia, liczby i ostatnie wpisy z kontaktem.
create or replace function admin_reviews() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_owner();
  return jsonb_build_object(
    'settings', review_settings(),
    'avg', (select round(avg(rating)::numeric, 1) from feedback where rating is not null),
    'count', (select count(*) from feedback where rating is not null),
    'asked', (select count(*) from push_messages where dedupe_key like 'review:%' and created_at > now() - interval '30 days'),
    'items', coalesce((select jsonb_agg(x order by x->>'at' desc) from (
      select jsonb_build_object('id', f.id, 'rating', f.rating, 'comment', f.comment, 'at', f.created_at,
        'name', coalesce(p.full_name, p.email, 'Klient (konto usunięte)'), 'phone', p.phone, 'email', p.email,
        'service', (select e.service from client_booking_ends() e where e.booking_id = f.booking_id)) as x
      from feedback f left join profiles p on p.id = f.client_id
      order by f.created_at desc limit 100) q), '[]'::jsonb));
end;
$$;

-- push_tick (z 0017) + prośby o opinię.
create or replace function push_tick() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_auto jsonb;
  c record;
  v_fan int := 0;
  v_sent int;
  v_proc int;
begin
  if not pg_try_advisory_xact_lock(hashtext('zapiecek-push')) then return jsonb_build_object('skipped', true); end if;
  v_auto := push_run_automations() || jsonb_build_object('vouchers', voucher_run_reminders(), 'passes', pass_run_reminders(),
                                                         'reviews', review_run_requests());
  for c in select id, topic from push_campaigns where status = 'scheduled' and scheduled_for <= push_clock() order by scheduled_for loop
    if push_in_window(case when c.topic = 'info' then 'info' else 'campaign' end) then
      v_fan := v_fan + push_fanout(c.id);
    end if;
  end loop;
  v_proc := push_process_responses();
  v_sent := push_dispatch();
  return v_auto || jsonb_build_object('fanout', v_fan, 'dispatched', v_sent, 'processed', v_proc);
end;
$$;

-- Funkcje wewnętrzne niedostępne z API; publiczne tylko te dla aplikacji.
revoke execute on function booking_price(uuid) from public, anon, authenticated;
revoke execute on function booking_voucher(uuid) from public, anon, authenticated;
revoke execute on function app_review_info(uuid) from public, anon;
grant execute on function app_review_info(uuid) to authenticated;
revoke execute on function admin_review_settings() from public, anon;
revoke execute on function admin_save_review_settings(jsonb) from public, anon;
revoke execute on function admin_reviews() from public, anon;
grant execute on function admin_review_settings(), admin_save_review_settings(jsonb), admin_reviews() to authenticated;
