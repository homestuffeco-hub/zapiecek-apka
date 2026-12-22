-- 0079_owners_reports.sql - "edycja na maxa", batch 10 (22.12.2026): W10a, co-owners, and W12, report for a range of dates.
--   * admin_owners - who has the owner's access and which invitations still wait. An invitation is 'blocked' when an account with
--     that address was started with e-mail and password: owner_promote (0030) never promotes such an account.
--   * admin_cancel_owner_invite - takes back an invitation nobody has used yet.
--   * admin_revoke_owner - takes the owner's access away (never your own, never the last owner's). It also deletes the invitation:
--     owner_promote runs at every login and would give the access back. Inviting stays in admin_invite_owner (0030), unchanged.
--   * admin_report - one read for the "Raporty" screen: takings (the same revenue_json as admin_revenue, 0026), days, rentals,
--     vouchers, passes, new and returning clients, promotions and how full the therapists' working hours were.
-- Only new functions: no table and no existing function changes, so older apps are not affected.

-- =====================================================================
-- Owners

-- E-mail of the login method the account was started with - the same choice as in owner_promote (0030).
create or replace function first_identity_email(p_user uuid) returns text
language sql stable security definer set search_path = public as $$
  select nullif(lower(btrim(coalesce(i.identity_data->>'email', ''))), '')
    from auth.identities i where i.user_id = p_user
   order by i.created_at nulls last, i.id limit 1;
$$;

create or replace function admin_owners() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_owner();
  return (
    with owners as (
      select p.id, p.full_name, p.email, p.created_at, first_identity_email(p.id) as login_email
      from profiles p where p.role = 'admin'
    )
    select jsonb_build_object(
      'me', auth.uid(),
      'owners', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'id', o.id, 'name', o.full_name, 'email', o.email, 'createdAt', o.created_at,
          -- greatest skips nulls: no phone registered or no login yet
          'lastSeen', greatest((select max(t.last_seen_at) from push_tokens t where t.user_id = o.id),
                               (select u.last_sign_in_at from auth.users u where u.id = o.id)),
          'isMe', coalesce(o.id = auth.uid(), false),
          'therapist', (select pr.display_name from providers pr where pr.profile_id = o.id)
        ) order by o.created_at, o.id), '[]'::jsonb)
        from owners o),
      'invites', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'email', v.email, 'createdAt', v.created_at,
          'state', case when exists (
              select 1 from (select distinct on (i.user_id) i.provider, i.identity_data from auth.identities i
                             order by i.user_id, i.created_at nulls last, i.id) f
               where f.provider not in ('google', 'facebook')
                 and lower(btrim(coalesce(f.identity_data->>'email', ''))) = v.email) then 'blocked' else 'waiting' end
        ) order by v.created_at, v.email), '[]'::jsonb)
        from owner_invites v
        where not exists (select 1 from owners o where o.login_email = v.email or lower(btrim(o.email)) = v.email))));
end;
$$;

create or replace function admin_cancel_owner_invite(p_email text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  perform assert_owner();
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Sprawdź adres e-mail.'; end if;
  if exists (select 1 from profiles p where p.role = 'admin'
               and (lower(btrim(p.email)) = v_email or first_identity_email(p.id) = v_email)) then
    raise exception 'Ta osoba jest już właścicielem — użyj „Odbierz dostęp”.';
  end if;
  delete from owner_invites where email = v_email;
  return admin_owners();
end;
$$;

create or replace function admin_revoke_owner(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_email text;
begin
  perform assert_owner();
  perform pg_advisory_xact_lock(hashtext('zapiecek_owners'));
  -- once more after waiting: two owners may take the access from each other at the same moment
  perform assert_owner();
  select lower(btrim(p.email)) into v_email from profiles p where p.id = p_user and p.role = 'admin' for update;
  if not found then raise exception 'Ta osoba nie jest właścicielem.'; end if;
  if auth.uid() = p_user then raise exception 'Nie możesz odebrać dostępu sobie.'; end if; -- null (database session) passes
  if (select count(*) from profiles where role = 'admin') <= 1 then
    raise exception 'Musi zostać przynajmniej jeden właściciel.';
  end if;
  -- the invitation goes first: owner_promote would give the access back at the next login
  delete from owner_invites where email in (v_email, first_identity_email(p_user));
  update profiles set role = coalesce(
      (select case when pr.is_external then 'external_therapist'::user_role else 'staff'::user_role end
         from providers pr where pr.profile_id = p_user), 'client'::user_role)
   where id = p_user;
  return admin_owners();
end;
$$;

-- =====================================================================
-- Report

-- Length of all pieces together, in whole minutes.
create or replace function report_minutes(p tstzmultirange) returns int
language sql immutable security definer set search_path = public as $$
  select coalesce(round(sum(extract(epoch from upper(r) - lower(r))) / 60), 0)::int from unnest(p) r;
$$;

-- Working time inside a range: shifts and weekly hours together, as provider_works (0018) counts them.
-- Days are taken in local time, so the hours survive the change to summer and winter time.
create or replace function provider_work_spans(p_provider uuid, p_during tstzrange) returns tstzmultirange
language sql stable security definer set search_path = public as $$
  with tz as (
    select coalesce((select l.timezone from providers p join locations l on l.id = p.location_id where p.id = p_provider),
                    'Europe/Warsaw') as name
  ), spans as (
    select s.during from provider_shifts s
     where s.provider_id = p_provider and s.during && p_during
    union all
    select tstzrange((g.d::date + r.start_time) at time zone tz.name, (g.d::date + r.end_time) at time zone tz.name, '[)')
      from tz
      cross join generate_series(((lower(p_during) at time zone tz.name)::date - 1)::timestamp,
                                 ((upper(p_during) at time zone tz.name)::date)::timestamp, interval '1 day') as g(d)
      join availability_rules r on r.provider_id = p_provider and r.weekday = extract(isodow from g.d)::int
  )
  select coalesce((select range_agg(during) from spans), '{}'::tstzmultirange) * tstzmultirange(p_during);
$$;

create or replace function admin_report(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_loc uuid := current_location();
  v_tz text := push_tz();
  v_start timestamptz;
  v_end timestamptz;
  v_window tstzrange;
begin
  perform assert_owner();
  if p_from is null or p_to is null or p_from > p_to then raise exception 'Wybierz zakres dat.'; end if;
  if p_to - p_from > 366 then raise exception 'Najwyżej rok naraz.'; end if;
  -- working hours are counted only up to this moment: hours still to come are not "empty"
  v_start := p_from::timestamp at time zone v_tz;
  v_end := least((p_to + 1)::timestamp at time zone v_tz, now());
  v_window := case when v_end > v_start then tstzrange(v_start, v_end, '[)') else 'empty'::tstzrange end;

  return jsonb_build_object(
    'from', p_from, 'to', p_to,
    'revenue', revenue_json(p_from, p_to, null, true),

    'days', (
      select coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'total', d.total, 'count', d.n) order by d.day), '[]'::jsonb)
      from (select (b.settled_at at time zone v_tz)::date as day, coalesce(sum(b.paid_amount), 0) as total, count(*) as n
            from bookings b
            where b.location_id = v_loc and b.settled_at is not null and b.status <> 'cancelled'
              and (b.settled_at at time zone v_tz)::date between p_from and p_to
            group by 1) d),

    -- by the date of the rental: rentals are agreed with the owner, not settled in the app
    'rentals', (
      select jsonb_build_object('count', count(*), 'total', coalesce(sum(coalesce(q.price, q.quote)), 0))
      from venue_inquiries q
      where q.location_id = v_loc and q.status = 'accepted'
        and (lower(q.wanted) at time zone v_tz)::date between p_from and p_to),

    'vouchers', (
      select jsonb_build_object('sold', s.n, 'soldValue', s.total, 'redeemed', r.n, 'redeemedValue', r.total)
      from (select count(*) as n, coalesce(sum(v.value), 0) as total from vouchers v
            where v.location_id = v_loc and v.paid_at is not null and v.source <> 'reward' and v.status <> 'cancelled'
              and (v.paid_at at time zone v_tz)::date between p_from and p_to) s,
           -- a voucher for a service is used as a whole and has no amount of its own
           (select count(*) as n, coalesce(sum(coalesce(x.amount, v.value)), 0) as total
            from voucher_redemptions x join vouchers v on v.id = x.voucher_id
            where v.location_id = v_loc and x.undone_at is null
              and (x.created_at at time zone v_tz)::date between p_from and p_to) r),

    'passes', (
      select jsonb_build_object('sold', s.n, 'soldValue', s.total, 'used', u.n, 'usedValue', u.total)
      from (select count(*) as n, coalesce(sum(p.price), 0) as total from passes p
            where p.location_id = v_loc and p.paid_at is not null and p.status <> 'cancelled'
              and (p.paid_at at time zone v_tz)::date between p_from and p_to) s,
           (select coalesce(sum(x.entries), 0) as n, coalesce(round(sum(x.entries * p.price / p.entries_total), 2), 0) as total
            from pass_uses x join passes p on p.id = x.pass_id
            where p.location_id = v_loc and x.undone_at is null
              and (x.created_at at time zone v_tz)::date between p_from and p_to) u),

    'clients', (
      with settled as (
        select b.client_id, (b.settled_at at time zone v_tz)::date as day from bookings b
        where b.location_id = v_loc and b.settled_at is not null and b.status <> 'cancelled'
      ), people as (
        select s.client_id, min(s.day) as first_day from settled s
        where s.client_id is not null group by s.client_id
        having bool_or(s.day between p_from and p_to)
      )
      select jsonb_build_object(
        'new', (select count(*) from people where first_day >= p_from),
        'returning', (select count(*) from people where first_day < p_from),
        'unknown', (select count(*) from settled where client_id is null and day between p_from and p_to))),

    -- bookings by the date of the visit (one per package), money by the date of settling (all parts of a package)
    'promotions', (
      select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'bookings', t.n, 'revenue', t.revenue,
                                                   'archived', t.archived) order by t.n desc, t.title, t.id), '[]'::jsonb)
      from (select pr.id, pr.title, pr.archived_at is not null as archived,
                   (select count(*) from bookings b
                     where b.promotion_id = pr.id and b.promotion_main and b.status <> 'cancelled'
                       and (booking_start(b.id) at time zone v_tz)::date between p_from and p_to) as n,
                   (select coalesce(sum(b.paid_amount), 0) from bookings b
                     where b.promotion_id = pr.id and b.settled_at is not null and b.status <> 'cancelled'
                       and (b.settled_at at time zone v_tz)::date between p_from and p_to) as revenue
            from promotions pr where pr.location_id = v_loc) t
      where t.n > 0 or t.revenue > 0),

    'occupancy', (
      with closed as (
        select coalesce(range_agg(c.during), '{}'::tstzmultirange) as spans from closures c
        where c.location_id = v_loc and c.scope in ('all', 'massage') and c.during && v_window
      ), spans as (
        select p.id, p.display_name, p.color, p.sort,
               provider_work_spans(p.id, v_window)
                 - coalesce((select range_agg(e.during) from availability_exceptions e
                              where e.provider_id = p.id and e.during && v_window), '{}'::tstzmultirange)
                 - closed.spans as work,
               coalesce((select range_agg(r.during) from resource_reservations r
                          where r.provider_id = p.id and r.active and r.during && v_window), '{}'::tstzmultirange)
                 * tstzmultirange(v_window) as booked
        from providers p cross join closed where p.location_id = v_loc
      ), minutes as (
        select s.id, s.display_name, s.color, s.sort, report_minutes(s.work) as work_min,
               report_minutes(s.booked * s.work) as booked_min, report_minutes(s.booked - s.work) as outside_min
        from spans s
      )
      -- a therapist who only had visits outside the working hours stays in the list, with pct null
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', m.id, 'name', m.display_name, 'color', m.color, 'workMin', m.work_min, 'bookedMin', m.booked_min,
        'emptyMin', greatest(m.work_min - m.booked_min, 0), 'outsideMin', m.outside_min,
        'pct', case when m.work_min > 0 then round(100.0 * m.booked_min / m.work_min)::int end
      ) order by m.sort, m.display_name, m.id), '[]'::jsonb)
      from minutes m where m.work_min > 0 or m.booked_min > 0 or m.outside_min > 0));
end;
$$;

-- =====================================================================
revoke all on function first_identity_email(uuid) from public, anon, authenticated;
revoke all on function report_minutes(tstzmultirange) from public, anon, authenticated;
revoke all on function provider_work_spans(uuid, tstzrange) from public, anon, authenticated;
revoke all on function admin_owners() from public, anon;
revoke all on function admin_cancel_owner_invite(text) from public, anon;
revoke all on function admin_revoke_owner(uuid) from public, anon;
revoke all on function admin_report(date, date) from public, anon;
grant execute on function admin_owners() to authenticated;
grant execute on function admin_cancel_owner_invite(text) to authenticated;
grant execute on function admin_revoke_owner(uuid) to authenticated;
grant execute on function admin_report(date, date) to authenticated;
