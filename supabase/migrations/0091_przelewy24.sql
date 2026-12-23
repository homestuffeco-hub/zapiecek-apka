-- 0091: Przelewy24 as the second operator of online payments (the user's decision of 23.12.2026: PayU first, then Przelewy24).
-- The table and the rules about money stay as in 0087. What changes:
--   * Settings: locations.settings->'payments': p24 = off | test (owners only) | on, next to payu. Off by default.
--   * The Edge Function gets the time of the start: an attempt at Przelewy24 cannot be cancelled there, it only runs out of time.
--   * Przelewy24 stops repeating its notification once we have confirmed the payment, and may say how a refund ended only once.
--     So an attempt that ran out of time is still asked about for three days, and a refund without news can be closed by the owner.
-- Every function of 0087 keeps its arguments, so the rights given there stay as they are.

-- =====================================================================
-- 1. SETTINGS AND OPERATORS
create or replace function payment_settings() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('payu', 'off', 'p24', 'off', 'expireHours', 48)
    || coalesce((select settings->'payments' from locations where id = current_location()), '{}'::jsonb);
$$;

-- The operators this person may use now, in the order shown to the client: „test” = only the owners see online payments.
create or replace function payment_options() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(o.id order by o.n), '[]'::jsonb)
  from payment_settings() s, unnest(array['payu', 'p24']) with ordinality as o(id, n)
  where s->>o.id = 'on' or (s->>o.id = 'test' and is_admin());
$$;

-- For the Edge Function.
create or replace function payment_row_json(x online_payments) returns jsonb
language sql stable security definer set search_path = public as $$
  select payment_public_json(x) || jsonb_build_object('externalId', x.external_id, 'grosze', round(x.amount * 100)::bigint, 'currency', 'PLN',
    'description', x.label || ' · Sauna Zapiecek', 'sandbox', x.sandbox, 'startedAt', coalesce(x.started_at, x.created_at),
    'refund', case when x.refund_status is not null then jsonb_build_object('status', x.refund_status, 'ref', x.refund_ref,
                                                                            'grosze', round(x.refund_amount * 100)::bigint) end);
$$;

-- =====================================================================
-- 2. ANSWERS THAT GOT LOST
-- „EXPIRED” = we gave up waiting, not the operator: money can still come late, and saving it can fail after the operator has our word.
create or replace function payment_is_due(x online_payments) returns boolean
language sql stable set search_path = public as $$
  select (x.status = 'started'
      or (x.status = 'cancelled' and x.op_status is not distinct from 'EXPIRED' and x.created_at > now() - interval '3 days')
      or (coalesce(x.refund_status, '') in ('requested', 'pending') and x.resolved_at is null))
    and coalesce(x.checked_at, x.started_at, x.created_at) < now() - case
      when x.status = 'cancelled' then interval '2 hours'
      when x.status <> 'started' then interval '30 minutes'
      when x.created_at > now() - interval '1 hour' then interval '4 minutes'
      when x.created_at > now() - interval '1 day' then interval '30 minutes'
      else interval '6 hours' end;
$$;

-- A refund the operator accepted three days ago and has said nothing about since (asking alone does not move updated_at).
create or replace function payment_refund_stuck(x online_payments) returns boolean
language sql stable set search_path = public as $$
  select x.refund_status is not distinct from 'pending' and x.resolved_at is null and x.updated_at < now() - interval '3 days';
$$;
revoke all on function payment_refund_stuck(online_payments) from public, anon, authenticated;

-- „Załatwione”: the owner has sorted it out another way.
create or replace function admin_resolve_payment(p_id uuid, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_owner();
  if length(coalesce(p_note, '')) > 200 then raise exception 'Notatka: najwyżej 200 znaków.'; end if;
  if exists (select 1 from online_payments o where o.id = p_id and o.refund_status in ('requested', 'pending') and not payment_refund_stuck(o)) then
    raise exception 'Zwrot jest w trakcie. Poczekaj, aż się skończy.';
  end if;
  update online_payments set resolved_at = push_clock(), resolved_note = nullif(btrim(p_note), ''), updated_at = now()
    where id = p_id and location_id = current_location() and problem is not null and resolved_at is null;
  if not found then raise exception 'Ta wpłata jest już wyjaśniona.'; end if;
end;
$$;

-- =====================================================================
-- 3. THE OWNER
create or replace function admin_payments(p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_owner();
  if p ? 'itemId' then
    return jsonb_build_object('items', coalesce((select jsonb_agg(payment_admin_json(o) order by o.created_at desc) from online_payments o
      where o.location_id = current_location() and try_uuid(p->>'itemId') in (o.voucher_id, o.pass_id) and o.status in ('started', 'paid')), '[]'::jsonb));
  end if;
  return jsonb_build_object(
    'settings', (select jsonb_build_object('payu', s->>'payu', 'p24', s->>'p24', 'expireHours', (s->>'expireHours')::int) from payment_settings() s),
    'review', coalesce((select jsonb_agg(payment_admin_json(o) || jsonb_build_object('refundStuck', payment_refund_stuck(o)) order by o.paid_at) from online_payments o
      where o.location_id = current_location() and o.problem is not null and o.resolved_at is null), '[]'::jsonb),
    'recent', coalesce((select jsonb_agg(payment_admin_json(o) order by o.created_at desc) from (
      select * from online_payments q where q.location_id = current_location() and q.status in ('started', 'paid') and not (q.problem is not null and q.resolved_at is null)
      order by q.created_at desc limit 50) z join online_payments o on o.id = z.id), '[]'::jsonb));
end;
$$;

-- {payu, p24: off | test | on, expireHours}: only the given keys change.
create or replace function admin_save_payment_settings(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v jsonb := coalesce((select settings->'payments' from locations where id = current_location()), '{}'::jsonb);
  k text;
  n int;
begin
  perform assert_owner();
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Nieprawidłowe ustawienia.'; end if;
  for k in select jsonb_object_keys(p) loop
    if k not in ('payu', 'p24', 'expireHours') then raise exception 'Nieznane ustawienie.'; end if;
    if k <> 'expireHours' then
      if coalesce(p->>k, '') not in ('off', 'test', 'on') then raise exception 'Wybierz: wyłączone, próba albo włączone.'; end if;
      v := v || jsonb_build_object(k, p->>k);
    end if;
  end loop;
  if p ? 'expireHours' then
    n := voucher_int(p, 'expireHours', 'Liczba godzin');
    if n is null or n not between 1 and 720 then raise exception 'Czas na zapłatę: od 1 do 720 godzin (30 dni).'; end if;
    v := v || jsonb_build_object('expireHours', n);
  end if;
  update locations set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{payments}', v) where id = current_location();
  return admin_payments()->'settings';
end;
$$;
