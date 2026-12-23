-- 0087: online payments for Zapiecek's own vouchers and passes (the user's decision of 23.12.2026: BLIK first, Google Pay, card;
-- PayU now, Przelewy24 next). The therapists' vouchers and passes stay "pay on site".
--   * online_payments: one row = one attempt at the operator. No API access to the table, only the functions below.
--   * The amount always comes from the database. An order becomes paid only in payment_settle(), called by the Edge Function
--     `payments` (service_role) after it has asked the operator, never by the phone.
--   * Money that does not fit an order (paid twice, paid after cancelling, a different amount) goes to the owner's list
--     "do wyjaśnienia", from which it can be refunded.
--   * Settings: locations.settings->'payments': payu = off | test (owners only) | on, expireHours. Everything is off by default.
--   * The keys of the operator live only in Supabase (Edge Functions -> Secrets), never here.
--   * The client accepts the terms at every payment (version and time saved) and gets a confirmation of the purchase by e-mail:
--     the Edge Function sends it, this file says to whom and when (consumer law: a durable medium, a link is not enough).
--   * Every section takes the rights to its own functions away at its end: uploaded in parts, nothing is open even for a minute.
-- Lock order everywhere: the voucher/pass row first, then online_payments (otherwise cancelling and settling could deadlock).

-- =====================================================================
-- 1. TABLE
create table if not exists online_payments (
  id uuid primary key default gen_random_uuid(),   -- also the order number at the operator (extOrderId)
  location_id uuid not null references locations(id) on delete cascade,
  provider text not null check (provider in ('payu', 'p24')),
  kind text not null check (kind in ('voucher', 'pass')),
  voucher_id uuid references vouchers(id) on delete set null,
  pass_id uuid references passes(id) on delete set null,
  user_id uuid references profiles(id) on delete set null,
  label text not null,                              -- „Bon podarunkowy nr 1023”: for the payer and for the Panel
  amount numeric(10,2) not null check (amount > 0),
  method text not null default 'any' check (method in ('blik', 'gpay', 'card', 'any')), -- what the client tapped
  terms_version text,                               -- the terms the client accepted: the date printed on them
  terms_accepted_at timestamptz,
  status text not null default 'new' check (status in ('new', 'started', 'paid', 'cancelled', 'failed')),
  sandbox boolean not null default false,           -- the operator's test environment: owners only
  external_id text,
  redirect_url text,                                -- only while the payment is open
  op_status text,                                   -- the operator's own words
  op_method text,
  error text,
  problem text check (problem in ('amount', 'missing', 'double', 'cancelled', 'activation', 'item_cancelled')),
  resolved_at timestamptz,
  resolved_note text check (resolved_note is null or length(resolved_note) <= 200),
  refund_status text check (refund_status in ('requested', 'pending', 'done', 'failed')),
  refund_amount numeric(10,2) check (refund_amount is null or refund_amount > 0),
  refund_ref text,                                  -- the same number on every retry: the operator refunds once
  refund_try int not null default 0,
  refund_error text,
  refund_at timestamptz,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  checked_at timestamptz,
  paid_at timestamptz,
  receipt_sent_at timestamptz,                      -- the confirmation of the purchase by e-mail
  receipt_next_at timestamptz,                      -- when to try (again); null = nothing planned
  receipt_tries int not null default 0,
  receipt_error text,
  updated_at timestamptz not null default now()
);
create unique index if not exists online_payments_external on online_payments (provider, external_id) where external_id is not null;
create index if not exists online_payments_location on online_payments (location_id, created_at desc);
create index if not exists online_payments_voucher on online_payments (voucher_id);
create index if not exists online_payments_pass on online_payments (pass_id);
create index if not exists online_payments_user on online_payments (user_id, created_at desc);
create index if not exists online_payments_open on online_payments (status) where status in ('new', 'started');
create index if not exists online_payments_receipt on online_payments (receipt_next_at) where receipt_next_at is not null;

alter table online_payments enable row level security;
revoke all on online_payments from public, anon, authenticated; -- no policies: only through functions

-- „online” is a new way of ordering; the installed app shows an unknown value as „płatność na miejscu”.
alter table vouchers drop constraint if exists vouchers_pay_choice_check;
alter table vouchers add constraint vouchers_pay_choice_check check (pay_choice in ('onsite', 'transfer', 'online'));
alter table passes drop constraint if exists passes_pay_choice_check;
alter table passes add constraint passes_pay_choice_check check (pay_choice in ('onsite', 'transfer', 'online'));

-- =====================================================================
-- 2. HELPERS (internal)
create or replace function payment_settings() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('payu', 'off', 'expireHours', 48)
    || coalesce((select settings->'payments' from locations where id = current_location()), '{}'::jsonb);
$$;

-- The operators this person may use now: „test” = only the owners see online payments.
create or replace function payment_options() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(o.id order by o.n), '[]'::jsonb)
  from payment_settings() s, unnest(array['payu']) with ordinality as o(id, n)
  where s->>o.id = 'on' or (s->>o.id = 'test' and is_admin());
$$;

create or replace function payment_function_url() returns text
language sql stable security definer set search_path = public as $$
  select coalesce(payment_settings()->>'functionUrl', 'https://giqiqimtvrnkifsvnvrv.supabase.co/functions/v1/payments');
$$;

-- What is being paid for, with the row locked until the end of the transaction.
create or replace function payment_lock_item(p_kind text, p_id uuid,
  out o_found boolean, out o_user uuid, out o_amount numeric, out o_status text, out o_therapist uuid, out o_label text)
language plpgsql security definer set search_path = public as $$
begin
  if p_kind = 'voucher' then
    select buyer_id, value, status, provider_id, 'Bon podarunkowy nr ' || number
      into o_user, o_amount, o_status, o_therapist, o_label from vouchers where id = p_id and location_id = current_location() for update;
    o_found := found;
  elsif p_kind = 'pass' then
    select client_id, price, status, provider_id, 'Karnet nr ' || number
      into o_user, o_amount, o_status, o_therapist, o_label from passes where id = p_id and location_id = current_location() for update;
    o_found := found;
  else
    o_found := false;
  end if;
end;
$$;

-- For the client's phone: no operator's data.
create or replace function payment_public_json(x online_payments) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', x.id, 'kind', x.kind, 'itemId', coalesce(x.voucher_id, x.pass_id), 'provider', x.provider, 'method', x.method,
    'amount', x.amount, 'status', x.status, 'problem', x.problem is not null and x.problem <> 'item_cancelled',
    'waiting', x.status = 'started' and coalesce(x.op_status, 'NEW') <> 'NEW', 'createdAt', x.created_at);
$$;

-- For the Edge Function.
create or replace function payment_row_json(x online_payments) returns jsonb
language sql stable security definer set search_path = public as $$
  select payment_public_json(x) || jsonb_build_object('externalId', x.external_id, 'grosze', round(x.amount * 100)::bigint, 'currency', 'PLN',
    'description', x.label || ' · Sauna Zapiecek', 'sandbox', x.sandbox,
    'refund', case when x.refund_status is not null then jsonb_build_object('status', x.refund_status, 'ref', x.refund_ref,
                                                                            'grosze', round(x.refund_amount * 100)::bigint) end);
$$;

-- Is there a purchase to confirm: money for a voucher or a pass that works, nothing given back, an account to write to.
create or replace function payment_receipt_ok(x online_payments) returns boolean
language sql stable security definer set search_path = public as $$
  select x.status = 'paid' and x.refund_status is null and x.user_id is not null and coalesce(x.problem, 'activation') = 'activation'
    and coalesce((select v.status from vouchers v where v.id = x.voucher_id), (select ps.status from passes ps where ps.id = x.pass_id), '') in ('active', 'used');
$$;

-- For the owner.
create or replace function payment_admin_json(x online_payments) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', x.id, 'kind', x.kind, 'itemId', coalesce(x.voucher_id, x.pass_id), 'label', x.label, 'provider', x.provider,
    'client', (select coalesce(nullif(pr.full_name, ''), pr.email) from profiles pr where pr.id = x.user_id),
    'clientPhone', (select pr.phone from profiles pr where pr.id = x.user_id),
    'amount', x.amount, 'method', x.method, 'opMethod', x.op_method, 'opStatus', x.op_status, 'status', x.status, 'sandbox', x.sandbox,
    'externalId', x.external_id, 'error', x.error, 'problem', x.problem, 'resolvedAt', x.resolved_at, 'resolvedNote', x.resolved_note,
    'refundStatus', x.refund_status, 'refundAmount', x.refund_amount, 'refundError', x.refund_error, 'refundAt', x.refund_at,
    'createdAt', x.created_at, 'paidAt', x.paid_at, 'termsVersion', x.terms_version, 'termsAt', x.terms_accepted_at,
    'receipt', case when x.receipt_sent_at is not null then 'sent' when not payment_receipt_ok(x) then null
                    when x.receipt_next_at is not null then 'waiting' else 'failed' end,
    'receiptAt', x.receipt_sent_at, 'receiptError', x.receipt_error,
    'itemStatus', coalesce((select v.status from vouchers v where v.id = x.voucher_id), (select ps.status from passes ps where ps.id = x.pass_id)),
    -- what is still unused (money on a voucher, the value of the entries left on a pass): a hint for the refund
    'balance', coalesce((select v.balance from vouchers v where v.id = x.voucher_id and v.kind = 'amount'),
                        (select round(ps.price * pass_left(ps.id) / ps.entries_total, 2) from passes ps where ps.id = x.pass_id)),
    'entries', (select ps.entries_total from passes ps where ps.id = x.pass_id), 'left', pass_left(x.pass_id)));
$$;

-- The one place where a pass becomes paid by the owner or online (the therapist's own function stays as in 0027).
create or replace function pass_paid_core(p_id uuid, p_with text, p_actor uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  x passes;
begin
  if p_with is null or p_with not in ('cash', 'card', 'transfer', 'blik', 'other') then raise exception 'Zaznacz, jak klient zapłacił.'; end if;
  update passes set status = 'active', paid_with = p_with, paid_at = push_clock(),
         valid_until = voucher_valid_until(push_clock(), valid_months), updated_at = now()
    where id = p_id and location_id = current_location() and status = 'pending'
    returning * into x;
  if not found then raise exception 'Ten karnet nie czeka na płatność.'; end if;
  if x.client_id is not null then
    perform push_personal(x.client_id, 'info', 'Karnet gotowy 🎟️',
      x.title || ' — opłacony, ważny do ' || to_char(x.valid_until, 'DD.MM.YYYY') || '. Czeka w aplikacji: Moje karnety.',
      '/karnety', 'ppaid:' || x.id);
  end if;
  return pass_json(x, true);
end;
$$;

create or replace function admin_mark_pass_paid(p_id uuid, p_with text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform assert_owner();
  return pass_paid_core(p_id, p_with, auth.uid());
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'payment_settings()', 'payment_options()', 'payment_function_url()', 'payment_lock_item(text, uuid)', 'payment_public_json(online_payments)',
    'payment_row_json(online_payments)', 'payment_receipt_ok(online_payments)', 'payment_admin_json(online_payments)', 'pass_paid_core(uuid, text, uuid)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  revoke all on function admin_mark_pass_paid(uuid, text) from public, anon;
  grant execute on function admin_mark_pass_paid(uuid, text) to authenticated;
end $$;

-- =====================================================================
-- 3. THE CLIENT: starting a payment and asking about it
-- {kind: voucher | pass, id, provider, method: blik | gpay | card | any, terms: the date of the accepted terms}.
-- The Edge Function calls it with the client's own token.
-- „close” = earlier attempts for the same order that are still open: the function cancels them at the operator first,
-- so that one order cannot be paid twice.
create or replace function start_online_payment(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_kind text := p->>'kind';
  v_item uuid := try_uuid(p->>'id');
  v_method text := coalesce(nullif(p->>'method', ''), 'any');
  i record;
  x online_payments;
  v_close jsonb;
begin
  if v_uid is null then raise exception 'Zaloguj się, żeby zapłacić.'; end if;
  if not payment_options() ? coalesce(p->>'provider', '') then
    raise exception 'Płatność online jest chwilowo niedostępna — zapłać na miejscu.';
  end if;
  if v_method not in ('blik', 'gpay', 'card', 'any') then raise exception 'Wybierz sposób płatności.'; end if;
  select * into i from payment_lock_item(v_kind, v_item);
  if not i.o_found or i.o_user is distinct from v_uid then raise exception 'Nie ma takiego zamówienia.'; end if;
  if i.o_therapist is not null then raise exception 'To zamówienie opłacisz na miejscu u masażysty.'; end if;
  if i.o_status = 'cancelled' then raise exception 'To zamówienie jest anulowane. Złóż nowe.'; end if;
  if i.o_status <> 'pending' then raise exception 'To zamówienie jest już opłacone.'; end if;
  -- the money is here, only the order did not start (a different amount, a failure): the owner is sorting it out
  if exists (select 1 from online_payments o where v_item in (o.voucher_id, o.pass_id) and o.status = 'paid' and o.problem is not null and o.resolved_at is null) then
    raise exception 'Mamy już Twoją wpłatę za to zamówienie i ją wyjaśniamy. Nie płać drugi raz.';
  end if;
  if (select count(*) from online_payments where user_id = v_uid and created_at > now() - interval '1 hour') >= 20 then
    raise exception 'Za dużo prób płatności. Spróbuj ponownie za godzinę albo zapłać na miejscu.';
  end if;
  if coalesce(p->>'terms', '') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Zaznacz zgodę na regulamin i spróbuj jeszcze raz.'; end if;
  select coalesce(jsonb_agg(payment_row_json(o) order by o.created_at), '[]'::jsonb) into v_close
    from online_payments o where o.status = 'started' and v_item in (o.voucher_id, o.pass_id);
  insert into online_payments (location_id, provider, kind, voucher_id, pass_id, user_id, label, amount, method, terms_version, terms_accepted_at)
    values (current_location(), p->>'provider', v_kind, case when v_kind = 'voucher' then v_item end, case when v_kind = 'pass' then v_item end,
            v_uid, i.o_label, i.o_amount, v_method, p->>'terms', now())
    returning * into x;
  return payment_row_json(x) || jsonb_build_object('close', v_close, 'email', (select email from profiles where id = v_uid));
end;
$$;

-- The state of my payment (the phone asks after coming back from the operator's page).
create or replace function app_payment(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  x online_payments;
begin
  if auth.uid() is null then raise exception 'Zaloguj się'; end if;
  select * into x from online_payments where id = p_id and user_id = auth.uid();
  if not found then raise exception 'Nie ma takiej płatności.'; end if;
  return payment_public_json(x);
end;
$$;

-- The last open attempt for an order that the operator is already working on („czekamy na bank”).
create or replace function payment_waiting_json(p_item uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select jsonb_build_object('payment', payment_public_json(o)) from online_payments o
                   where p_item in (o.voucher_id, o.pass_id) and o.status = 'started' and coalesce(o.op_status, 'NEW') <> 'NEW'
                   order by o.created_at desc limit 1), '{}'::jsonb);
$$;

do $$
declare f text;
begin
  foreach f in array array['payment_waiting_json(uuid)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['start_online_payment(jsonb)', 'app_payment(uuid)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- =====================================================================
-- 4. THE EDGE FUNCTION (service_role only)
create or replace function payment_find(p jsonb) returns jsonb
language sql stable security definer set search_path = public as $$
  select payment_row_json(o) from online_payments o
  where o.id = try_uuid(p->>'id') or (o.provider = p->>'provider' and o.external_id = p->>'externalId')
  order by (o.id = try_uuid(p->>'id')) desc nulls last limit 1;
$$;

-- The operator has opened an order. ok = false: the function must cancel it there and must not send the client to it.
create or replace function payment_started(p_id uuid, p_external text, p_url text, p_sandbox boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  x online_payments;
  i record;
  v_why text;
begin
  select * into x from online_payments where id = p_id;
  if not found then raise exception 'payment_not_found'; end if;
  select * into i from payment_lock_item(x.kind, coalesce(x.voucher_id, x.pass_id));
  select * into x from online_payments where id = p_id for update;
  v_why := case
    when x.status <> 'new' then 'state'
    when i.o_found is not true or i.o_status <> 'pending' then 'item'
    when coalesce(p_sandbox, true) and not exists (select 1 from profiles where id = x.user_id and role = 'admin') then 'sandbox'
    when exists (select 1 from online_payments o where coalesce(x.voucher_id, x.pass_id) in (o.voucher_id, o.pass_id) and o.id <> x.id
                 and (o.created_at, o.id) > (x.created_at, x.id) and o.status in ('new', 'started', 'paid')) then 'newer' end;
  if v_why is not null then
    update online_payments set status = case when status in ('new', 'started') then 'cancelled' else status end,
           external_id = coalesce(external_id, p_external), sandbox = coalesce(p_sandbox, true), error = v_why, redirect_url = null, updated_at = now()
      where id = p_id;
    return jsonb_build_object('ok', false, 'reason', v_why);
  end if;
  update online_payments set status = 'started', external_id = p_external, redirect_url = p_url, sandbox = coalesce(p_sandbox, true),
         started_at = now(), updated_at = now() where id = p_id;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function payment_failed(p_id uuid, p_error text) returns void
language sql security definer set search_path = public as $$
  update online_payments set status = 'failed', error = left(p_error, 300), updated_at = now() where id = p_id and status = 'new';
$$;

-- What the operator says about a payment: {state: open | cancelled | paid, externalId, grosze, currency, with, opStatus, opMethod}.
-- Safe to call many times and at the same moment: the order becomes paid once.
create or replace function payment_settle(p_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  x online_payments;
  i record;
  v_item uuid;
  v_with text := coalesce(p->>'with', 'other');
  v_problem text;
  v_err text;
  v_route text;
begin
  select * into x from online_payments where id = p_id;
  if not found then raise exception 'payment_not_found'; end if;
  v_item := coalesce(x.voucher_id, x.pass_id);
  select * into i from payment_lock_item(x.kind, v_item);
  select * into x from online_payments where id = p_id for update;
  if x.status = 'paid' then return payment_public_json(x); end if;
  if p->>'state' = 'open' then
    update online_payments set op_status = left(p->>'opStatus', 60), op_method = coalesce(left(p->>'opMethod', 60), op_method),
           checked_at = now(), updated_at = now() where id = p_id returning * into x;
    return payment_public_json(x);
  elsif p->>'state' = 'cancelled' then
    update online_payments set status = case when status in ('new', 'started') then 'cancelled' else status end, op_status = left(p->>'opStatus', 60),
           redirect_url = null, checked_at = now(), updated_at = now() where id = p_id returning * into x;
    return payment_public_json(x);
  elsif p->>'state' is distinct from 'paid' then
    raise exception 'payment_bad_state';
  end if;

  v_problem := case
    when (p->>'grosze')::bigint is distinct from round(x.amount * 100)::bigint or p->>'currency' is distinct from 'PLN' then 'amount'
    when i.o_found is not true then 'missing'
    when i.o_status = 'cancelled' then 'cancelled'
    when i.o_status <> 'pending' then 'double' end;
  if v_problem is null then
    begin
      if x.kind = 'voucher' then perform voucher_paid_core(v_item, v_with, null); else perform pass_paid_core(v_item, v_with, null); end if;
    exception
      when deadlock_detected or serialization_failure or lock_not_available or query_canceled then raise; -- worth another try
      when others then v_problem := 'activation'; v_err := sqlerrm; -- the money is here: the owner must see it
    end;
  end if;
  update online_payments set status = 'paid', paid_at = push_clock(), op_status = left(p->>'opStatus', 60), op_method = left(p->>'opMethod', 60),
         external_id = coalesce(external_id, left(p->>'externalId', 100)), -- a notification faster than payment_started()
         redirect_url = null, checked_at = now(), problem = v_problem, error = left(v_err, 300), updated_at = now(),
         receipt_next_at = case when coalesce(v_problem, 'activation') = 'activation' then now() end -- waits until the order really works
    where id = p_id returning * into x;

  v_route := case x.kind when 'voucher' then '/admin/bony' else '/admin/karnety' end;
  if v_problem is null then
    perform notify_owners(case x.kind when 'voucher' then 'Bon opłacony online 🎁' else 'Karnet opłacony online 🎟️' end,
      x.label || ' · ' || pl_money(x.amount) || ' · ' || case v_with when 'blik' then 'BLIK' when 'card' then 'karta' when 'transfer' then 'przelew online' else 'online' end
        || coalesce(' · ' || (select coalesce(nullif(full_name, ''), email) from profiles where id = x.user_id), ''), v_route, 'pay:' || x.id);
  else
    perform notify_owners('Wpłata do wyjaśnienia ⚠️',
      x.label || ' · ' || pl_money(x.amount) || ' · ' || case v_problem
        when 'double' then 'zamówienie było już opłacone' when 'cancelled' then 'zamówienie było już anulowane'
        when 'missing' then 'nie ma już tego zamówienia' when 'amount' then 'przyszła inna kwota niż w zamówieniu'
        else 'pieniądze są, ale zamówienie się nie uruchomiło' end || '. Zajrzyj: Panel → Płatności online.', '/admin/platnosci', 'pay:' || x.id);
    if x.user_id is not null then
      perform push_personal(x.user_id, 'info', 'Sprawdzamy Twoją wpłatę',
        'Dostaliśmy ' || pl_money(x.amount) || ' za: ' || x.label || case v_problem
          when 'double' then ', ale to zamówienie było już opłacone. Oddamy nadpłatę.'
          when 'cancelled' then ', ale to zamówienie było już anulowane. Odezwiemy się w sprawie zwrotu.'
          else '. Wyjaśniamy ją i odezwiemy się do Ciebie.' end,
        case x.kind when 'voucher' then '/bony' else '/karnety' end, 'payq:' || x.id);
    end if;
  end if;
  return payment_public_json(x);
end;
$$;

-- What the operator says about a refund: {state: pending | done | failed, grosze, error}. For „done” grosze = everything given back
-- so far, together with refunds made in the operator's own panel.
create or replace function payment_refund_result(p_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  x online_payments;
  v_back numeric := (p->>'grosze')::numeric / 100;
  v_more boolean;
  v_outside boolean;
begin
  select * into x from online_payments where id = p_id for update;
  if not found then raise exception 'payment_not_found'; end if;
  v_more := x.refund_status is not distinct from 'done'; -- after a finished refund only a further one counts
  if x.status <> 'paid' or (v_more and (p->>'state' is distinct from 'done' or coalesce(v_back <= x.refund_amount, true))) then return payment_row_json(x); end if;
  v_outside := v_more or x.refund_status is null; -- somebody refunded in the operator's own panel
  if p->>'state' = 'pending' and not v_outside then
    update online_payments set refund_status = 'pending', refund_error = null, checked_at = now(), updated_at = now() where id = p_id returning * into x;
  elsif p->>'state' = 'failed' and not v_outside then
    update online_payments set refund_status = 'failed', refund_error = left(coalesce(p->>'error', 'Operator odrzucił zwrot.'), 300), checked_at = now(), updated_at = now()
      where id = p_id returning * into x;
    perform notify_owners('Zwrot się nie udał ⚠️', x.label || ' · ' || pl_money(x.refund_amount) || '. ' || x.refund_error || ' Zajrzyj: Panel → Płatności online.',
      '/admin/platnosci', 'payrf:' || x.id || ':' || x.refund_try);
  elsif p->>'state' = 'done' then
    -- the operator's amount first: after a rejected refund the owner may have given back a different one in the operator's panel
    update online_payments set refund_status = 'done', refund_amount = coalesce(v_back, refund_amount, amount), refund_at = push_clock(),
           refund_error = null, checked_at = now(), updated_at = now(),
           resolved_at = case when problem is not null then coalesce(resolved_at, push_clock()) else resolved_at end,
           resolved_note = case when problem is not null and resolved_at is null then 'Zwrot pieniędzy' else resolved_note end
      where id = p_id returning * into x;
    if x.user_id is not null then
      perform push_personal(x.user_id, 'info', 'Zwrot pieniędzy wysłany',
        case when v_more then 'Oddaliśmy już razem ' else 'Oddaliśmy ' end || pl_money(x.refund_amount) || ' za: ' || x.label || '. Pieniądze zwykle wracają w kilka dni roboczych.',
        case x.kind when 'voucher' then '/bony' else '/karnety' end, 'payr:' || x.id || case when v_more then ':' || x.refund_amount else '' end);
    end if;
    if v_outside and x.problem is null then
      perform notify_owners('Zwrot zrobiony poza aplikacją', x.label || ' · ' || pl_money(x.refund_amount)
          || '. Zamówienie dalej jest ważne. Jeśli to zwrot całości, anuluj je w Panelu.',
        case x.kind when 'voucher' then '/admin/bony' else '/admin/karnety' end, 'payro:' || x.id || ':' || x.refund_amount);
    end if;
  end if;
  return payment_row_json(x);
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'payment_find(jsonb)', 'payment_started(uuid, text, text, boolean)', 'payment_failed(uuid, text)', 'payment_settle(uuid, jsonb)',
    'payment_refund_result(uuid, jsonb)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- =====================================================================
-- 5. LOST CONFIRMATIONS AND E-MAILS (pg_cron, every 5 minutes)
create or replace function payment_is_due(x online_payments) returns boolean
language sql stable set search_path = public as $$
  select (x.status = 'started' or x.refund_status in ('requested', 'pending'))
    and coalesce(x.checked_at, x.started_at, x.created_at) < now() - case
      when x.status <> 'started' then interval '30 minutes'
      when x.created_at > now() - interval '1 hour' then interval '4 minutes'
      when x.created_at > now() - interval '1 day' then interval '30 minutes'
      else interval '6 hours' end;
$$;

-- The Edge Function takes the payments to ask the operator about. close = the order no longer waits, or there is a newer attempt.
create or replace function payments_due(p_limit int default 20) returns jsonb
language sql security definer set search_path = public as $$
  with due as (
    select o.id from online_payments o where payment_is_due(o)
    order by coalesce(o.checked_at, o.created_at) limit greatest(1, least(coalesce(p_limit, 20), 50)) for update skip locked
  ), upd as (
    update online_payments o set checked_at = now() from due where o.id = due.id returning o.*
  )
  select coalesce(jsonb_agg(payment_row_json(u::online_payments) || jsonb_build_object('close', u.status = 'started' and (
      coalesce((select v.status from vouchers v where v.id = u.voucher_id), (select ps.status from passes ps where ps.id = u.pass_id), 'missing') <> 'pending'
      or exists (select 1 from online_payments n where coalesce(u.voucher_id, u.pass_id) in (n.voucher_id, n.pass_id)
                 and (n.created_at, n.id) > (u.created_at, u.id) and n.status in ('started', 'paid'))))), '[]'::jsonb)
  from upd u;
$$;

-- The confirmations to send now. Taking one is already an attempt with the next one planned, so a crash of the function
-- neither sends an e-mail twice in a row nor loses it. No code of the voucher here: it stays in the app.
create or replace function payment_receipts_due(p_limit int default 10) returns jsonb
language sql security definer set search_path = public as $$
  with due as (
    select o.id from online_payments o where o.receipt_next_at <= now() and o.receipt_sent_at is null and o.receipt_tries < 5 and payment_receipt_ok(o)
    order by o.receipt_next_at limit greatest(1, least(coalesce(p_limit, 10), 50)) for update skip locked
  ), upd as (
    update online_payments o set receipt_tries = o.receipt_tries + 1,
           receipt_next_at = now() + case o.receipt_tries when 0 then interval '5 minutes' when 1 then interval '15 minutes'
                                                          when 2 then interval '1 hour' when 3 then interval '6 hours' else interval '10 minutes' end
      from due where o.id = due.id returning o.*
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'kind', u.kind, 'provider', u.provider, 'sandbox', u.sandbox, 'amount', u.amount, 'paidAt', u.paid_at,
      'terms', u.terms_version, 'email', nullif(btrim(pr.email), ''), 'name', nullif(btrim(pr.full_name), ''))
    || coalesce((select jsonb_build_object('number', v.number, 'title', v.title, 'validUntil', v.valid_until, 'paidWith', v.paid_with, 'people', v.people, 'evening', v.evening,
                   'minutes', (select sv.duration_minutes from service_variants sv where sv.id = v.variant_id),
                   'service', case when v.kind = 'service' then coalesce((select s.name from services s where s.id = v.service_id), v.title) end)
                 from vouchers v where v.id = u.voucher_id), '{}'::jsonb)
    || coalesce((select jsonb_build_object('number', ps.number, 'title', ps.title, 'validUntil', ps.valid_until, 'paidWith', ps.paid_with, 'entries', ps.entries_total,
                   'minutes', (select sv.duration_minutes from service_variants sv where sv.id = ps.variant_id),
                   'service', (select s.name from services s where s.id = ps.service_id))
                 from passes ps where ps.id = u.pass_id), '{}'::jsonb)), '[]'::jsonb)
  from upd u left join profiles pr on pr.id = u.user_id;
$$;

-- What happened to the e-mail. stop = no use in trying again (no address). After the last attempt the owner has to send it.
create or replace function payment_receipt_result(p_id uuid, p_ok boolean, p_error text default null, p_stop boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare
  x online_payments;
begin
  update online_payments set receipt_sent_at = case when p_ok then now() end,
         receipt_error = case when not p_ok then left(coalesce(nullif(btrim(p_error), ''), receipt_error, 'Brak odpowiedzi serwera poczty.'), 300) end,
         receipt_next_at = case when not p_ok and not p_stop and receipt_tries < 5 then receipt_next_at end, updated_at = now()
    where id = p_id and receipt_sent_at is null and (p_ok or receipt_next_at is not null)
    returning * into x;
  if found and not p_ok and x.receipt_next_at is null then
    perform notify_owners('Potwierdzenie zakupu nie wyszło ✉️', x.label || ' · ' || pl_money(x.amount) || '. ' || x.receipt_error
        || ' Wyślij je klientowi ze swojej poczty albo spróbuj ponownie: Panel → Płatności online.',
      '/admin/platnosci', 'payrc:' || x.id || ':' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS'));
  end if;
end;
$$;

create or replace function payments_tick() returns text
language plpgsql security definer set search_path = public as $$
declare
  v_hours int := (payment_settings()->>'expireHours')::int;
  v_secret text;
  r record;
begin
  update online_payments set status = 'failed', error = 'no-answer', updated_at = now()
    where status = 'new' and created_at < now() - interval '15 minutes';
  -- the operators close unpaid orders within 10 days themselves
  update online_payments set status = 'cancelled', op_status = 'TIMEOUT', redirect_url = null, updated_at = now()
    where status = 'started' and created_at < now() - interval '15 days';
  -- attempts without money are kept for a year (the privacy policy says so); payments stay with the accounts
  delete from online_payments where status in ('failed', 'cancelled') and created_at < now() - interval '12 months';
  -- „Zapłać teraz” orders that nobody has paid; one that is still being paid is left alone
  for r in select id, 'voucher' as kind from vouchers where status = 'pending' and pay_choice = 'online' and created_at < now() - make_interval(hours => v_hours)
           union all
           select id, 'pass' from passes where status = 'pending' and pay_choice = 'online' and created_at < now() - make_interval(hours => v_hours) loop
    perform payment_lock_item(r.kind, r.id);
    if exists (select 1 from online_payments where r.id in (voucher_id, pass_id) and (status in ('new', 'started') or (status = 'paid' and resolved_at is null))) then continue; end if;
    if r.kind = 'voucher' then
      update vouchers set status = 'cancelled', cancelled_at = now(), cancel_reason = 'Nieopłacone w terminie', updated_at = now()
        where id = r.id and status = 'pending' and pay_choice = 'online'; -- once more: „zapłacę na miejscu” could have come a moment ago
    else
      update passes set status = 'cancelled', cancelled_at = now(), cancel_reason = 'Nieopłacone w terminie', updated_at = now()
        where id = r.id and status = 'pending' and pay_choice = 'online';
    end if;
  end loop;
  -- the last attempt to send a confirmation got no answer
  for r in select id from online_payments where receipt_next_at <= now() and receipt_sent_at is null and receipt_tries >= 5 loop
    perform payment_receipt_result(r.id, false, null, true);
  end loop;
  if not exists (select 1 from online_payments o where payment_is_due(o))
     and not exists (select 1 from online_payments o where o.receipt_next_at <= now() and o.receipt_sent_at is null and payment_receipt_ok(o)) then return 'idle'; end if;
  v_secret := calendar_secret(); -- the one shared secret of the database and the Edge Functions (Vault)
  if v_secret is null then return 'no-secret'; end if;
  perform net.http_post(url := payment_function_url() || '/tick', body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-sync-secret', v_secret), timeout_milliseconds := 60000);
  return 'sent';
end;
$$;

-- An order paid online and cancelled later: the money waits for the owner's decision. This also takes a payment given back only
-- in part (in the operator's panel) and one sorted out earlier, unless another payment paid for the order: then the sorted-out one
-- was the surplus, and showing it again could make the owner give it back twice (a payment given back in full pays for nothing).
create or replace function payments_item_cancelled() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update online_payments o set problem = 'item_cancelled', resolved_at = null, updated_at = now(),
      resolved_note = case when o.resolved_at is not null then coalesce(o.resolved_note, 'Wcześniej oznaczona jako załatwiona') end
    where new.id in (o.voucher_id, o.pass_id) and o.status = 'paid'
      and (o.refund_status is null or o.refund_status = 'failed' or (o.refund_status = 'done' and o.problem is null and o.refund_amount < o.amount))
      and (o.problem is null or (o.resolved_at is not null and not exists (
        select 1 from online_payments n where new.id in (n.voucher_id, n.pass_id) and n.status = 'paid' and n.problem is null
          and not (n.refund_status is not distinct from 'done' and n.refund_amount >= n.amount))));
  return null;
end;
$$;
drop trigger if exists vouchers_payment_review on vouchers;
create trigger vouchers_payment_review after update of status on vouchers for each row
  when (new.status = 'cancelled' and old.status in ('active', 'used')) execute function payments_item_cancelled();
drop trigger if exists passes_payment_review on passes;
create trigger passes_payment_review after update of status on passes for each row
  when (new.status = 'cancelled' and old.status in ('active', 'used')) execute function payments_item_cancelled();

do $$
declare f text;
begin
  foreach f in array array['payment_is_due(online_payments)', 'payments_tick()', 'payments_item_cancelled()'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'payments_due(int)', 'payment_receipts_due(int)', 'payment_receipt_result(uuid, boolean, text, boolean)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- =====================================================================
-- 6. THE OWNER
-- {} = the screen „Płatności online”; {itemId} = the payments of one voucher or pass.
create or replace function admin_payments(p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_owner();
  if p ? 'itemId' then
    return jsonb_build_object('items', coalesce((select jsonb_agg(payment_admin_json(o) order by o.created_at desc) from online_payments o
      where o.location_id = current_location() and try_uuid(p->>'itemId') in (o.voucher_id, o.pass_id) and o.status in ('started', 'paid')), '[]'::jsonb));
  end if;
  return jsonb_build_object(
    'settings', (select jsonb_build_object('payu', s->>'payu', 'expireHours', (s->>'expireHours')::int) from payment_settings() s),
    'review', coalesce((select jsonb_agg(payment_admin_json(o) order by o.paid_at) from online_payments o
      where o.location_id = current_location() and o.problem is not null and o.resolved_at is null), '[]'::jsonb),
    'recent', coalesce((select jsonb_agg(payment_admin_json(o) order by o.created_at desc) from (
      select * from online_payments q where q.location_id = current_location() and q.status in ('started', 'paid') and not (q.problem is not null and q.resolved_at is null)
      order by q.created_at desc limit 50) z join online_payments o on o.id = z.id), '[]'::jsonb));
end;
$$;

create or replace function admin_payments_waiting() returns int
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_owner();
  return (select count(*) from online_payments where location_id = current_location() and problem is not null and resolved_at is null);
end;
$$;

-- {payu: off | test | on, expireHours}: only the given keys change.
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
    if k not in ('payu', 'expireHours') then raise exception 'Nieznane ustawienie.'; end if;
  end loop;
  if p ? 'payu' then
    if coalesce(p->>'payu', '') not in ('off', 'test', 'on') then raise exception 'Wybierz: wyłączone, próba albo włączone.'; end if;
    v := v || jsonb_build_object('payu', p->>'payu');
  end if;
  if p ? 'expireHours' then
    n := voucher_int(p, 'expireHours', 'Liczba godzin');
    if n is null or n not between 1 and 720 then raise exception 'Czas na zapłatę: od 1 do 720 godzin (30 dni).'; end if;
    v := v || jsonb_build_object('expireHours', n);
  end if;
  update locations set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{payments}', v) where id = current_location();
  return admin_payments()->'settings';
end;
$$;

-- „Załatwione”: the owner has sorted it out another way.
create or replace function admin_resolve_payment(p_id uuid, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_owner();
  if length(coalesce(p_note, '')) > 200 then raise exception 'Notatka: najwyżej 200 znaków.'; end if;
  if exists (select 1 from online_payments where id = p_id and refund_status in ('requested', 'pending')) then raise exception 'Zwrot jest w trakcie. Poczekaj, aż się skończy.'; end if;
  update online_payments set resolved_at = push_clock(), resolved_note = nullif(btrim(p_note), ''), updated_at = now()
    where id = p_id and location_id = current_location() and problem is not null and resolved_at is null;
  if not found then raise exception 'Ta wpłata jest już wyjaśniona.'; end if;
end;
$$;

-- The owner asks for a refund (the Edge Function calls it with the owner's token, then sends the refund to the operator).
-- A refund without an answer keeps its number and amount, so asking again cannot pay twice.
create or replace function admin_refund_begin(p_id uuid, p_amount numeric default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  x online_payments;
  v_amt numeric := round(p_amount, 2);
begin
  perform assert_owner();
  select * into x from online_payments where id = p_id and location_id = current_location() for update;
  if not found then raise exception 'Nie ma takiej płatności.'; end if;
  if x.refund_status = 'done' and x.refund_amount < x.amount and x.resolved_at is null then
    raise exception 'Z tej wpłaty oddano już %. Resztę oddaj w panelu operatora płatności, a tutaj wybierz „Załatwione inaczej”.', pl_money(x.refund_amount);
  end if;
  if x.refund_status in ('pending', 'done') then raise exception 'Zwrot jest już zlecony.'; end if;
  if x.refund_status = 'requested' then
    if v_amt <> x.refund_amount then raise exception 'Zwrot % jest już zlecony. Poczekaj na wynik.', pl_money(x.refund_amount); end if;
    return payment_row_json(x);
  end if;
  if x.status <> 'paid' or x.problem is null or x.resolved_at is not null then
    raise exception 'Zwrócić można tylko wpłatę z listy „Do wyjaśnienia”. Najpierw anuluj bon albo karnet.';
  end if;
  v_amt := coalesce(v_amt, x.amount);
  if v_amt <= 0 or v_amt > x.amount then raise exception 'Zwrot: od 0,01 zł do %.', pl_money(x.amount); end if;
  update online_payments set refund_status = 'requested', refund_amount = v_amt, refund_try = refund_try + 1, refund_error = null,
         refund_ref = replace(id::text, '-', '') || '-' || (refund_try + 1), checked_at = now(), updated_at = now()
    where id = p_id returning * into x;
  return payment_row_json(x);
end;
$$;

-- „Wyślij jeszcze raz”: the confirmation goes out with the next tick.
create or replace function admin_resend_receipt(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  x online_payments;
begin
  perform assert_owner();
  select * into x from online_payments where id = p_id and location_id = current_location() for update;
  if not found then raise exception 'Nie ma takiej płatności.'; end if;
  if not payment_receipt_ok(x) then raise exception 'Ten zakup nie jest już ważny albo klient usunął konto, więc potwierdzenia nie wyślemy.'; end if;
  update online_payments set receipt_sent_at = null, receipt_error = null, receipt_tries = 0, receipt_next_at = now(), updated_at = now() where id = p_id;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'admin_payments(jsonb)', 'admin_payments_waiting()', 'admin_save_payment_settings(jsonb)', 'admin_resolve_payment(uuid, text)',
    'admin_refund_begin(uuid, numeric)', 'admin_resend_receipt(uuid)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- =====================================================================
-- 7. THE SHOP AND ORDERS (0082, 0017 + payOnline and payChoice = online)
-- The default terms of a voucher said „cannot be exchanged for cash” and „sauna evenings”: neither is true
-- (14 days to withdraw, evenings are sold only in promotions). The owner's own terms, if any, still win.
create or replace function voucher_settings() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
      'validMonths', 6, 'onlineOrders', true, 'customAmount', true, 'minAmount', 50, 'maxAmount', 2000,
      'transferName', null, 'transferAccount', null, 'codePrefix', 'ZAP',
      'terms', 'Bon można wykorzystać na masaże, wydarzenia i promocje w Saunie Zapiecek. '
            || 'Termin wizyty ustal wcześniej w aplikacji albo telefonicznie. '
            || 'Bon na kwotę można wykorzystywać w częściach aż do końca ważności. '
            || 'Bon na usługę obejmuje wskazaną usługę bez dopłat. '
            || 'Zwroty opisują zasady bonów i karnetów na naszej stronie.')
    || coalesce((select settings->'vouchers' from locations where id = current_location()), '{}'::jsonb);
$$;
-- The settings screen used to send the default text back with every save, so it could have been stored as the owner's own.
update locations set settings = settings #- '{vouchers,terms}'
  where settings #>> '{vouchers,terms}' = 'Bon można wykorzystać na masaże, wieczory w saunie i wydarzenia w Saunie Zapiecek. '
    || 'Termin wizyty ustal wcześniej w aplikacji albo telefonicznie. '
    || 'Bon na kwotę można wykorzystywać w częściach aż do końca ważności. '
    || 'Bon na usługę obejmuje wskazaną usługę bez dopłat. Bonu nie można wymienić na gotówkę.';

create or replace function app_voucher_shop() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'offers', coalesce((select jsonb_agg(voucher_offer_json(o) order by o.sort, o.created_at) from voucher_offers o
                        where o.location_id = current_location() and o.visible and o.archived_at is null and voucher_offer_open(o)), '[]'::jsonb),
    'settings', (select jsonb_build_object(
        'onlineOrders', (s->>'onlineOrders')::boolean, 'customAmount', (s->>'customAmount')::boolean,
        'minAmount', (s->>'minAmount')::int, 'maxAmount', (s->>'maxAmount')::int, 'validMonths', (s->>'validMonths')::int,
        'transfer', (s->>'transferAccount') is not null, 'terms', s->>'terms', 'payOnline', payment_options(),
        'payHours', (payment_settings()->>'expireHours')::int)
      from voucher_settings() s));
$$;

create or replace function app_pass_shop() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'offers', coalesce((select jsonb_agg(pass_offer_json(o) order by o.sort, o.created_at) from pass_offers o
                        where o.location_id = current_location() and o.visible and o.archived_at is null), '[]'::jsonb),
    'settings', (select jsonb_build_object('onlineOrders', (s->>'onlineOrders')::boolean, 'transfer', (s->>'transferAccount') is not null,
                                           'payOnline', payment_options(), 'payHours', (payment_settings()->>'expireHours')::int)
                 from voucher_settings() s));
$$;

-- An order „Zapłać teraz” does not wake the owner up: the message comes when the money is there.
create or replace function order_voucher(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  s jsonb := voucher_settings();
  o voucher_offers;
  v_choice text := coalesce(nullif(p->>'payChoice', ''), 'onsite');
  v_amount numeric;
  v_months int;
  v vouchers;
  v_who text;
begin
  if v_uid is null then raise exception 'Zaloguj się, żeby zamówić bon.'; end if;
  if not (s->>'onlineOrders')::boolean then raise exception 'Bony kupisz teraz na miejscu w Zapiecku albo telefonicznie.'; end if;
  if v_choice not in ('onsite', 'transfer', 'online') then raise exception 'Wybierz sposób płatności.'; end if;
  -- before the check of the bank account, so that the client gets the real reason
  if v_choice <> 'onsite' and exists (select 1 from voucher_offers x where x.id = try_uuid(p->>'offerId') and x.provider_id is not null) then
    raise exception 'Bon u masażysty opłacisz na miejscu.';
  end if;
  if v_choice = 'transfer' and (s->>'transferAccount') is null then raise exception 'Płatność przelewem jest chwilowo niedostępna — zapłać na miejscu.'; end if;
  if v_choice = 'online' and jsonb_array_length(payment_options()) = 0 then raise exception 'Płatność online jest chwilowo niedostępna — zapłać na miejscu.'; end if;
  if (select count(*) from vouchers where buyer_id = v_uid and status = 'pending') >= 5 then
    raise exception 'Masz już 5 zamówień czekających na płatność. Opłać je albo anuluj, zanim zamówisz kolejne.';
  end if;
  if (select count(*) from vouchers where buyer_id = v_uid and source = 'app' and created_at > now() - interval '1 day') >= 10 then
    raise exception 'Za dużo zamówień jednego dnia — zadzwoń do nas, pomożemy.';
  end if;
  if try_uuid(p->>'offerId') is not null then
    select * into o from voucher_offers
      where id = try_uuid(p->>'offerId') and location_id = current_location() and visible and archived_at is null
        and voucher_offer_open(voucher_offers);
    if not found then raise exception 'Tego bonu nie ma już w ofercie.'; end if;
    v_months := coalesce(o.valid_months, (s->>'validMonths')::int);
    insert into vouchers (location_id, offer_id, kind, title, description, value, balance, people, service_id, variant_id, code,
                          status, source, pay_choice, valid_months, recipient_name, from_name, message, buyer_id, created_by)
      values (current_location(), o.id, o.kind, o.title, o.description, o.price, case when o.kind = 'amount' then o.price end, o.people,
              o.service_id, o.variant_id, voucher_code(), 'pending', 'app', v_choice, v_months,
              voucher_text(p, 'recipientName', 60, 'Dla kogo'), voucher_text(p, 'fromName', 60, 'Od kogo'),
              voucher_text(p, 'message', 200, 'Życzenia'), v_uid, v_uid)
      returning * into v;
  else
    if not (s->>'customAmount')::boolean then raise exception 'Wybierz bon z listy.'; end if;
    v_amount := voucher_amount(p, 'amount');
    if v_amount is null then raise exception 'Wpisz kwotę bonu.'; end if;
    if v_amount <> trunc(v_amount) then raise exception 'Kwota bonu w pełnych złotych.'; end if;
    if v_amount < (s->>'minAmount')::numeric or v_amount > (s->>'maxAmount')::numeric then
      raise exception 'Kwota bonu: od % do % zł.', s->>'minAmount', s->>'maxAmount';
    end if;
    insert into vouchers (location_id, kind, title, value, balance, code, status, source, pay_choice, valid_months,
                          recipient_name, from_name, message, buyer_id, created_by)
      values (current_location(), 'amount', 'Bon ' || pl_money(v_amount), v_amount, v_amount, voucher_code(), 'pending', 'app', v_choice,
              (s->>'validMonths')::int, voucher_text(p, 'recipientName', 60, 'Dla kogo'), voucher_text(p, 'fromName', 60, 'Od kogo'),
              voucher_text(p, 'message', 200, 'Życzenia'), v_uid, v_uid)
      returning * into v;
  end if;
  if v_choice <> 'online' then
    select coalesce(nullif(full_name, ''), email, 'Klient') into v_who from profiles where id = v_uid;
    perform notify_owners('Nowe zamówienie bonu 🎁',
      v.title || ' · ' || coalesce(v_who, 'Klient') || ' · ' || case v_choice when 'transfer' then 'przelew' else 'płatność na miejscu' end
        || ' (nr ' || v.number || ')', '/admin/bony', 'vord:' || v.id);
  end if;
  return voucher_json(v, false) || case when v_choice = 'transfer' then jsonb_build_object('transfer', jsonb_build_object(
      'name', s->>'transferName', 'account', s->>'transferAccount', 'title', 'Bon nr ' || v.number, 'amount', v.value)) else '{}'::jsonb end;
end;
$$;

-- {offerId, payChoice: onsite | transfer | online}
create or replace function order_pass(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  s jsonb := voucher_settings();
  o pass_offers;
  v_choice text := coalesce(nullif(p->>'payChoice', ''), 'onsite');
  x passes;
  v_who text;
begin
  if v_uid is null then raise exception 'Zaloguj się, żeby kupić karnet.'; end if;
  if not (s->>'onlineOrders')::boolean then raise exception 'Karnety kupisz teraz na miejscu w Zapiecku.'; end if;
  if v_choice not in ('onsite', 'transfer', 'online') then raise exception 'Wybierz sposób płatności.'; end if;
  if v_choice <> 'onsite' and exists (select 1 from pass_offers x2 where x2.id = try_uuid(p->>'offerId') and x2.provider_id is not null) then
    raise exception 'Karnet u masażysty opłacisz na miejscu.';
  end if;
  if v_choice = 'transfer' and (s->>'transferAccount') is null then raise exception 'Płatność przelewem jest chwilowo niedostępna — zapłać na miejscu.'; end if;
  if v_choice = 'online' and jsonb_array_length(payment_options()) = 0 then raise exception 'Płatność online jest chwilowo niedostępna — zapłać na miejscu.'; end if;
  if (select count(*) from passes where client_id = v_uid and status = 'pending') >= 3 then
    raise exception 'Masz już 3 karnety czekające na płatność. Opłać je albo anuluj, zanim zamówisz kolejny.';
  end if;
  select * into o from pass_offers where id = try_uuid(p->>'offerId') and location_id = current_location() and visible and archived_at is null;
  if not found then raise exception 'Tego karnetu nie ma już w ofercie.'; end if;
  insert into passes (location_id, offer_id, client_id, title, description, service_id, variant_id, entries_total, price,
                      status, source, pay_choice, valid_months, created_by)
    values (current_location(), o.id, v_uid, o.title, o.description, o.service_id, o.variant_id, o.entries, o.price,
            'pending', 'app', v_choice, o.valid_months, v_uid)
    returning * into x;
  if v_choice <> 'online' then
    select coalesce(nullif(full_name, ''), email, 'Klient') into v_who from profiles where id = v_uid;
    perform notify_owners('Nowe zamówienie karnetu 🎟️',
      x.title || ' · ' || coalesce(v_who, 'Klient') || ' · ' || case v_choice when 'transfer' then 'przelew' else 'płatność na miejscu' end
        || ' (nr ' || x.number || ')', '/admin/karnety', 'pord:' || x.id);
  end if;
  return pass_json(x, false) || case when v_choice = 'transfer' then jsonb_build_object('transfer', jsonb_build_object(
      'name', s->>'transferName', 'account', s->>'transferAccount', 'title', 'Karnet nr ' || x.number, 'amount', x.price)) else '{}'::jsonb end;
end;
$$;

-- „Zapłacę jednak na miejscu”: the order no longer disappears after the set number of hours and the owner hears about it,
-- the same way as about every order paid on site. {kind, id}
create or replace function order_pay_onsite(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_kind text := p->>'kind';
  v_item uuid := try_uuid(p->>'id');
  i record;
  v_who text;
  v_title text;
  v_no int;
begin
  if v_uid is null then raise exception 'Zaloguj się, żeby zmienić zamówienie.'; end if;
  select * into i from payment_lock_item(v_kind, v_item);
  if not i.o_found or i.o_user is distinct from v_uid then raise exception 'Nie ma takiego zamówienia.'; end if;
  if i.o_status <> 'pending' then raise exception 'To zamówienie nie czeka już na zapłatę.'; end if;
  if exists (select 1 from online_payments where v_item in (voucher_id, pass_id) and status = 'started' and coalesce(op_status, 'NEW') <> 'NEW') then
    raise exception 'Płatność jest w toku. Poczekaj na wynik, zanim zmienisz sposób zapłaty.';
  end if;
  if v_kind = 'voucher' then
    update vouchers set pay_choice = 'onsite', updated_at = now() where id = v_item and pay_choice = 'online' returning title, number into v_title, v_no;
  else
    update passes set pay_choice = 'onsite', updated_at = now() where id = v_item and pay_choice = 'online' returning title, number into v_title, v_no;
  end if;
  if not found then return; end if; -- a second tap, or the order was not „Zapłać teraz”
  select coalesce(nullif(full_name, ''), email, 'Klient') into v_who from profiles where id = v_uid;
  perform notify_owners(case v_kind when 'voucher' then 'Nowe zamówienie bonu 🎁' else 'Nowe zamówienie karnetu 🎟️' end,
    v_title || ' · ' || coalesce(v_who, 'Klient') || ' · płatność na miejscu (nr ' || v_no || ')',
    case v_kind when 'voucher' then '/admin/bony' else '/admin/karnety' end, case v_kind when 'voucher' then 'vord:' else 'pord:' end || v_item);
end;
$$;

do $$
declare f text;
begin
  foreach f in array array['order_voucher(jsonb)', 'order_pass(jsonb)', 'order_pay_onsite(jsonb)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- =====================================================================
-- 8. LISTS (0015, 0017, 0021 + the payment in progress; orders „Zapłać teraz” are not the owner's „do opłacenia”)
create or replace function app_my_vouchers() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(voucher_json(v, false)
      || case when v.status = 'pending' and v.pay_choice = 'transfer' and v.buyer_id = auth.uid() then
           (select jsonb_build_object('transfer', jsonb_build_object('name', s->>'transferName', 'account', s->>'transferAccount',
                    'title', 'Bon nr ' || v.number, 'amount', v.value)) from voucher_settings() s)
         else '{}'::jsonb end
      || case when v.status = 'pending' and v.buyer_id = auth.uid() then payment_waiting_json(v.id) else '{}'::jsonb end
      order by (voucher_state(v.status, v.valid_until) in ('pending', 'active')) desc, v.created_at desc), '[]'::jsonb)
  from vouchers v
  where auth.uid() is not null and (v.buyer_id = auth.uid() or v.holder_id = auth.uid())
    and not (v.status = 'cancelled' and v.cancelled_at < now() - interval '30 days');
$$;

create or replace function app_my_passes() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(pass_json(x, false)
      || case when x.status = 'pending' and x.pay_choice = 'transfer' then
           (select jsonb_build_object('transfer', jsonb_build_object('name', s->>'transferName', 'account', s->>'transferAccount',
                    'title', 'Karnet nr ' || x.number, 'amount', x.price)) from voucher_settings() s)
         else '{}'::jsonb end
      || case when x.status = 'pending' then payment_waiting_json(x.id) else '{}'::jsonb end
      order by (x.status in ('pending', 'active') and coalesce(x.valid_until, voucher_today()) >= voucher_today()) desc, x.created_at desc), '[]'::jsonb)
  from passes x
  where auth.uid() is not null and x.client_id = auth.uid()
    and (x.status in ('pending', 'active') or x.updated_at > now() - interval '90 days');
$$;

create or replace function admin_voucher_overview() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_month timestamptz := date_trunc('month', push_clock() at time zone push_tz()) at time zone push_tz();
begin
  perform assert_owner();
  return (
    select jsonb_build_object(
      'pending', count(*) filter (where v.status = 'pending' and v.pay_choice is distinct from 'online'),
      'active', count(*) filter (where voucher_state(v.status, v.valid_until) = 'active'),
      'activeValue', coalesce(sum(case when v.kind = 'amount' then v.balance else v.value end)
                              filter (where voucher_state(v.status, v.valid_until) = 'active'), 0),
      'expiringSoon', count(*) filter (where voucher_state(v.status, v.valid_until) = 'active' and v.valid_until <= voucher_today() + 30),
      'soldMonth', count(*) filter (where v.paid_at >= v_month and v.status <> 'cancelled' and v.source <> 'reward'),
      'soldMonthValue', coalesce(sum(v.value) filter (where v.paid_at >= v_month and v.status <> 'cancelled' and v.source <> 'reward'), 0),
      'redeemedMonthValue', coalesce((
        select sum(coalesce(r.amount, x.value)) from voucher_redemptions r join vouchers x on x.id = r.voucher_id
        where x.location_id = current_location() and r.undone_at is null and r.created_at >= v_month), 0))
    from vouchers v where v.location_id = current_location());
end;
$$;

create or replace function admin_pass_overview() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_month timestamptz := date_trunc('month', push_clock() at time zone push_tz()) at time zone push_tz();
begin
  perform assert_owner();
  return (
    select jsonb_build_object(
      'pending', count(*) filter (where x.status = 'pending' and x.pay_choice is distinct from 'online'),
      'active', count(*) filter (where x.status = 'active' and x.valid_until >= voucher_today()),
      'entriesLeft', coalesce(sum(pass_left(x.id)) filter (where x.status = 'active' and x.valid_until >= voucher_today()), 0),
      'expiringSoon', count(*) filter (where x.status = 'active' and x.valid_until between voucher_today() and voucher_today() + 14),
      'soldMonth', count(*) filter (where x.paid_at >= v_month and x.status <> 'cancelled'),
      'soldMonthValue', coalesce(sum(x.price) filter (where x.paid_at >= v_month and x.status <> 'cancelled'), 0),
      'usedMonth', coalesce((select sum(u.entries) from pass_uses u join passes y on y.id = u.pass_id
                             where y.location_id = current_location() and u.undone_at is null and u.created_at >= v_month), 0))
    from passes x where x.location_id = current_location());
end;
$$;

-- =====================================================================
do $$
declare f text;
begin
  foreach f in array array['app_my_vouchers()', 'app_my_passes()', 'admin_voucher_overview()', 'admin_pass_overview()'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- =====================================================================
-- 9. CRON
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('zapiecek-payments') where exists (select 1 from cron.job where jobname = 'zapiecek-payments');
    perform cron.schedule('zapiecek-payments', '*/5 * * * *', 'select public.payments_tick()');
  end if;
end $$;
