-- 0092: a visit paid with a voucher or a pass before the 14 days for withdrawal are over (docs/22-platnosci-online.md, condition 7).
-- The published rules (site/bony-i-karnety, point 6) promise: when somebody books such a visit, the app asks them to confirm. The sentence is:
--   „Chcę skorzystać przed końcem tych 14 dni i wiem, że po pełnym wykonaniu usługi nie można już odstąpić od umowy.”
-- Without a recorded answer the buyer could use the whole voucher or pass and still ask for all the money back.
--   * The answer belongs to the purchase, so it is kept once on the voucher or the pass (early_consent_at) and not at every visit.
--     The booking and paying functions stay as they are: the app saves the answer first and only then books or pays.
--   * The client's list gets earlyUntil: the last day of that period, only while there is something to ask about. An old app ignores it,
--     and a new app with an old database does not see it and asks nothing.
--   * The owner gets earlyAt: when the client confirmed.
-- It concerns what was ordered in the app (source = 'app') and paid for in any way. What was sold at the desk has no such right, rewards cost nothing.
-- Not covered: a visit that the owner writes down or pays for at the desk (admin_use_pass, admin_redeem_voucher).
--
-- pass_json and voucher_json are changed in place, like in 0090: each text must occur exactly once, otherwise the migration stops.
create or replace function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $f$
declare
  d text := replace(pg_get_functiondef(p_fn), E'\r', '');
  v_old text := replace(p_old, E'\r', '');
begin
  if (length(d) - length(replace(d, v_old, ''))) / length(v_old) <> 1 then raise exception 'patch %: text not found exactly once: %', p_fn, p_old; end if;
  execute replace(d, v_old, replace(p_new, E'\r', ''));
end $f$;

-- =====================================================================
-- 0090 changes the same two functions by their text, so it has to come first.
do $$ begin
  if to_regprocedure('public.item_refund_info(uuid, numeric)') is null then raise exception 'Najpierw wgraj 0088, 0089 i 0090, dopiero potem 0092.'; end if;
  if to_regprocedure('public.confirm_early_use(uuid)') is not null then raise exception 'Migracja 0092 jest już wgrana.'; end if;
end $$;
-- Both locks at once and without waiting in the queue, like in 0090.
do $$ begin
  for i in 1..200 loop
    begin lock table vouchers, passes in access exclusive mode nowait; return; exception when lock_not_available then perform pg_sleep(0.05); end;
  end loop;
  raise exception 'Baza jest zajęta. Spróbuj wgrać tę część jeszcze raz.';
end $$;
-- "if not exists": after a rollback a column with recorded answers stays (rollback/0092_cofnij.sql).
alter table vouchers add column if not exists early_consent_at timestamptz;
alter table passes add column if not exists early_consent_at timestamptz;

-- A Saturday, a Sunday or a statutory holiday in Poland (act of 18.01.1951; Christmas Eve since 2025). A new holiday has to be added here.
-- Easter by Gauss's rule, correct for 1900-2099. Easter itself and Pentecost are Sundays, so only Easter Monday and Corpus Christi are counted from it.
create or replace function is_day_off(p_day date) returns boolean
language sql immutable set search_path = public as $$
  select extract(isodow from p_day) > 5
      or to_char(p_day, 'MM-DD') in ('01-01', '01-06', '05-01', '05-03', '08-15', '11-01', '11-11', '12-24', '12-25', '12-26')
      or p_day - (make_date(y, 3, 22) + d + e - case when e = 6 and (d = 29 or (d = 28 and y % 19 > 10)) then 7 else 0 end) in (1, 60)
  from (select extract(year from p_day)::int as y) a,
       lateral (select (19 * (y % 19) + 24) % 30 as d) b,
       lateral (select (2 * (y % 4) + 4 * (y % 7) + 6 * d + 5) % 7 as e) c;
$$;
revoke all on function is_day_off(date) from public, anon, authenticated;

-- The last day of the 14 days, or null when there is nothing to ask about: not ordered in the app, not paid, already confirmed or already over.
-- The day of the payment does not count. When the last day is a day off, the period ends on the next working day (Civil Code, art. 115).
create or replace function early_until(p_source text, p_paid timestamptz, p_consent timestamptz) returns date
language sql stable security definer set search_path = public as $$
  select x.last
  from (select min(d) as last
        from (select (p_paid at time zone push_tz())::date + n as d from generate_series(14, 24) n) y
        where not is_day_off(d)) x
  where p_source = 'app' and p_consent is null and x.last >= voucher_today();
$$;
revoke all on function early_until(text, timestamptz, timestamptz) from public, anon, authenticated;

select pg_temp.patch('pass_json(passes, boolean)', $a$'createdAt', p.created_at,$a$,
  $b$'earlyUntil', case when not p_owner then early_until(p.source, p.paid_at, p.early_consent_at) end, 'earlyAt', case when p_owner then p.early_consent_at end,
    'createdAt', p.created_at,$b$);
select pg_temp.patch('voucher_json(vouchers, boolean)', $a$'createdAt', v.created_at,$a$,
  $b$'earlyUntil', case when not p_owner then early_until(v.source, v.paid_at, v.early_consent_at) end, 'earlyAt', case when p_owner then v.early_consent_at end,
    'createdAt', v.created_at,$b$);

-- The client confirmed. Said again (also after an answer lost on the way), it keeps the first time.
create or replace function confirm_early_use(p_item uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Zaloguj się.'; end if;
  update passes set early_consent_at = coalesce(early_consent_at, now())
   where id = p_item and client_id = v_uid and paid_at is not null;
  if found then return; end if;
  -- the same people who may pay with it (pay_booking_with_voucher)
  update vouchers set early_consent_at = coalesce(early_consent_at, now())
   where id = p_item and location_id = current_location() and (holder_id = v_uid or buyer_id = v_uid) and paid_at is not null;
  if not found then raise exception 'Nie ma takiego opłaconego bonu ani karnetu na Twoim koncie.'; end if;
end;
$$;
revoke all on function confirm_early_use(uuid) from public, anon;
grant execute on function confirm_early_use(uuid) to authenticated;
