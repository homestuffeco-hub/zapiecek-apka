-- Reception / manager: one shared role for people who help the owner at the desk (batch 13, docs/21, approved on 23.12.2026).
-- The rule: only the functions listed below are opened, everything else stays closed as before. is_admin(), is_owner() and assert_owner()
-- are NOT changed, so every present and future function of the owner refuses this role by itself.
--
-- * The role is a row in desk_staff, not profiles.role: the person stays a 'client' there, so an app without this update shows them only
--   the client's part, and row level security gives them nothing new. Taking the role away deletes the row and works from the next call.
-- * The owner invites by e-mail (desk_invites), like co-owners in 0079. Only the first login method Google gives the role.
-- * Three switches for every person, all off at first: phones (phones and e-mails of clients), undo (take back a settlement, a use of
--   a voucher or a pass), reports (the owner's reports and sums).
-- * Phones are hidden here, not on the screen: desk_view() empties phone and e-mail fields and covers numbers typed into names and notes.
-- * The reception does not change prices: it settles exactly what is due and rents for what the price list says. It cannot serve its own
--   visits, vouchers and passes, nor take over a voucher or a client, and sees codes only of vouchers it sold.
-- * change_log: who changed a booking, a settlement, a voucher, a pass or a rental. Written by triggers, read only by the owner.
--
-- Opened (assert_desk instead of assert_owner): app_day_agenda, admin_session_guests, admin_add_guest, admin_edit_booking,
--   admin_edit_massage, admin_move_evening_booking, cancel_booking, visit_cancel_until, booking_package_info, therapist_add_visit,
--   admin_settle_booking, admin_find_clients, admin_vouchers, admin_voucher, admin_find_voucher, admin_voucher_overview,
--   admin_voucher_offers, admin_sell_voucher, admin_mark_voucher_paid, admin_redeem_voucher, admin_passes, admin_pass,
--   admin_pass_overview, admin_pass_offers, admin_sell_pass, admin_mark_pass_paid, admin_use_pass, admin_inquiries, admin_update_inquiry,
--   admin_accept_inquiry, admin_add_rental, admin_edit_rental, admin_cancel_rental, admin_rental_settings, admin_rental_messages.
-- Narrowed for this role: claim_voucher (codes seen at the desk).
-- With a switch: undo - admin_unsettle_booking, admin_undo_voucher_redemption, admin_undo_pass_use; reports - admin_report.
-- New: desk_client, desk_events (reception and owner), admin_desk, admin_invite_desk, admin_save_desk, admin_revoke_desk,
--   admin_cancel_desk_invite, admin_change_log (owner). app_me gets the key 'desk'.
-- Undo: supabase/rollback/0094_cofnij.sql. Test: supabase/tests/reception_role.sql.
--
-- Functions are changed in place, like in 0089: each text must occur exactly once, otherwise the migration stops.
create or replace function pg_temp.patch(p_fn regprocedure, variadic p text[]) returns void language plpgsql as $f$
declare
  d text := replace(pg_get_functiondef(p_fn), E'\r', '');
  v_old text;
begin
  for i in 1..cardinality(p) by 2 loop -- pairs: the text now, the text after
    v_old := replace(p[i], E'\r', '');
    if (length(d) - length(replace(d, v_old, ''))) / length(v_old) <> 1 then raise exception 'patch %: text not found exactly once: %', p_fn, p[i]; end if;
    d := replace(d, v_old, replace(p[i + 1], E'\r', ''));
  end loop;
  execute d;
end $f$;

-- =====================================================================
-- 1. Tables: people, invitations, history of changes. No access from the API at all, only through the functions below.
create table desk_staff (
  user_id uuid primary key references profiles(id) on delete cascade,
  phones boolean not null default false,
  undo boolean not null default false,
  reports boolean not null default false,
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index desk_staff_created_by_idx on desk_staff (created_by);

create table desk_invites (
  email text primary key check (email = lower(btrim(email)) and length(email) <= 254),
  phones boolean not null default false,
  undo boolean not null default false,
  reports boolean not null default false,
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index desk_invites_created_by_idx on desk_invites (created_by);

create table change_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor uuid references profiles(id) on delete set null, -- null: a client, the database itself or a deleted account (see role)
  role text not null check (role in ('owner', 'desk', 'therapist', 'client', 'system')),
  kind text not null check (kind in ('booking', 'voucher', 'pass', 'rental')),
  item_id uuid not null,
  action text not null,
  detail jsonb not null default '{}'::jsonb -- times, amounts, names of changed fields; never a name, a phone or a note of a client
);
create index change_log_item_idx on change_log (kind, item_id, id desc);
create index change_log_actor_idx on change_log (actor, id desc);

alter table desk_staff enable row level security;
alter table desk_invites enable row level security;
alter table change_log enable row level security;
revoke all on desk_staff, desk_invites, change_log from public, anon, authenticated;
revoke all on sequence change_log_id_seq from public, anon, authenticated;

-- =====================================================================
-- 2. Who is asking. The reception is never is_owner().
create or replace function desk_can(p_what text default 'desk') returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from desk_staff d where d.user_id = auth.uid()
                   and case p_what when 'desk' then true when 'phones' then d.phones when 'undo' then d.undo when 'reports' then d.reports else false end);
$$;
revoke all on function desk_can(text) from public, anon, authenticated;

-- true only for somebody who gets through as the reception, not as the owner
create or replace function desk_only() returns boolean
language sql stable security definer set search_path = public as $$
  select not is_owner() and desk_can('desk');
$$;
revoke all on function desk_only() from public, anon, authenticated;

create or replace function assert_desk(p_what text default 'desk') returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if is_owner() or desk_can(p_what) then return; end if;
  if desk_can('desk') then raise exception 'Właściciel nie włączył Ci tego uprawnienia.' using errcode = '42501'; end if;
  raise exception 'Tylko właściciel może to zmienić' using errcode = '42501'; -- the same words as assert_owner()
end;
$$;
revoke all on function assert_desk(text) from public, anon, authenticated;

-- The reception does not serve itself: no settling of own visits (dukaty), no "paid" on own voucher or pass.
create or replace function desk_not_own(variadic p_people uuid[]) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if desk_only() and auth.uid() = any (p_people) then
    raise exception 'To Twoje własne konto. Swoje wizyty, bony i karnety załatw z właścicielem.' using errcode = '42501';
  end if;
end;
$$;
revoke all on function desk_not_own(uuid[]) from public, anon, authenticated;

-- true: this booking is served as the reception (somebody else's visit)
create or replace function desk_over_booking(p_booking uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select desk_only() and exists (select 1 from bookings b where b.id = p_booking and b.location_id = current_location() and b.client_id is distinct from auth.uid());
$$;
revoke all on function desk_over_booking(uuid) from public, anon, authenticated;

-- true when the visit is over (also a visit without a therapist, which booking_end() does not know)
create or replace function desk_ended(p_booking uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(coalesce(booking_end(p_booking), (select max(upper(r.during)) from resource_reservations r where r.booking_id = p_booking)) <= now(), false);
$$;
revoke all on function desk_ended(uuid) from public, anon, authenticated;

-- What the app may show: null for everybody without the role. The owner has everything anyway.
create or replace function desk_rights() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('phones', d.phones, 'undo', d.undo, 'reports', d.reports) from desk_staff d where d.user_id = auth.uid() and not is_admin();
$$;
revoke all on function desk_rights() from public, anon, authenticated;

-- =====================================================================
-- 3. Hiding phones and e-mails
-- In a text: an e-mail address (also "jan [at] wp.pl", "jan małpa wp.pl"), and 7 or more digits with at most three other signs between them,
-- whatever the signs are: spaces of any kind, dots, dashes, slashes, bullets. Letters end a number. Dates and hours are not counted.
create or replace function desk_hide_text(p text) returns text
language plpgsql immutable set search_path = public as $$
declare
  v text := p;
  m text;
begin
  if p is null or p ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or p ~ '^\d{4}-(0\d|1[0-2])-[0-3]\d([T ]\d\d:\d\d(:\d\d(\.\d+)?)?([+-]\d\d(:?\d\d)?|Z)?)?$' then
    return p;
  end if;
  v := regexp_replace(v, '[^\s@<>(),;:"\[\]]+(@|\s+@\s+|\s*[\[(]\s*(at|małpa|malpa|@)\s*[\])]\s*|\s+(małpa|malpa)\s+)[^\s@<>(),;:"\[\]]+\.[[:alnum:]]{2,}', '(e-mail ukryty)', 'gi');
  for m in select x[1] from regexp_matches(v, '(\+?\(?\d(?:[^0-9A-Za-zÀ-ž]{0,3}\d)+)', 'g') x loop
    if length(regexp_replace(regexp_replace(m, '(?<!\d)(0?[1-9]|[12]\d|3[01])[./-](0?[1-9]|1[0-2])[./-](19|20)\d\d(?!\d)|(?<!\d)(19|20)\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(?!\d)|(?<![\d:])([01]?\d|2[0-3]):[0-5]\d(?![\d:])', ' ', 'g'),
                             '\D', '', 'g')) >= 7 then
      v := replace(v, m, '(telefon ukryty)');
    end if;
  end loop;
  return v;
end;
$$;
revoke all on function desk_hide_text(text) from public, anon, authenticated;

-- For searching: a phone typed into a name must not be found by its digits
create or replace function desk_name(p text, p_hide boolean) returns text
language sql immutable set search_path = public as $$
  select case when p_hide then desk_hide_text(p) else p end;
$$;
revoke all on function desk_name(text, boolean) from public, anon, authenticated;

-- In a whole answer: fields with a phone or an e-mail are emptied, every other text goes through desk_hide_text.
-- A new field added one day is covered without any change here. "code" is the code of a voucher, made by the database.
create or replace function desk_hide(p jsonb) returns jsonb
language plpgsql immutable set search_path = public as $$
begin
  case jsonb_typeof(p)
    when 'object' then
      return (select coalesce(jsonb_object_agg(e.key, case when e.key ~* '(phone|email|tel)$' then 'null'::jsonb
                                                           when e.key = 'code' then e.value else desk_hide(e.value) end), '{}'::jsonb) from jsonb_each(p) e);
    when 'array' then
      return (select coalesce(jsonb_agg(desk_hide(x.value) order by x.ordinality), '[]'::jsonb) from jsonb_array_elements(p) with ordinality x);
    when 'string' then
      return to_jsonb(desk_hide_text(p #>> '{}'));
    else return p;
  end case;
end;
$$;
revoke all on function desk_hide(jsonb) from public, anon, authenticated;

-- p_mine: a visit of the person asking, who is also a therapist and sees the phones of own clients as before
create or replace function desk_view(p jsonb, p_mine boolean default false) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when p is null or p_mine or not desk_only() or desk_can('phones') then p else desk_hide(p) end;
$$;
revoke all on function desk_view(jsonb, boolean) from public, anon, authenticated;

-- A covered text sent back must not replace the real one: unchanged = the old text stays, changed = the person is told why not.
create or replace function desk_keep(p_new text, p_old text) returns text
language plpgsql stable security definer set search_path = public as $$
begin
  if position('(telefon ukryty)' in coalesce(p_new, '')) = 0 and position('(e-mail ukryty)' in coalesce(p_new, '')) = 0 then return p_new; end if;
  if not desk_only() then return p_new; end if;
  if p_old is null or p_new = desk_hide_text(p_old) then return p_old; end if;
  raise exception 'W tym tekście jest ukryty telefon albo e-mail klienta. Zostaw go bez zmian albo poproś właściciela o poprawkę.';
end;
$$;
revoke all on function desk_keep(text, text) from public, anon, authenticated;

-- One voucher or pass for the reception: without the note, the split of a package, refunds and online payments (tylko właściciel).
-- The note belongs to the owner also on a voucher this person sold: the owner writes there later. A note about one use: only one's own.
-- The code only of a voucher this person sold, or when it was just typed in (p_code): whoever has the code can take the voucher.
create or replace function desk_item(p jsonb, p_code boolean default false) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_own boolean;
begin
  if p is null or not desk_only() then return p; end if;
  v_own := exists (select 1 from vouchers v where v.id = (p->>'id')::uuid and v.created_by = auth.uid())
        or exists (select 1 from passes x where x.id = (p->>'id')::uuid and x.created_by = auth.uid());
  p := p - array['note', 'massagePart', 'saunaPart', 'refundAmount', 'futureVisits', 'paidOnline'];
  if p ? 'redemptions' then
    p := p || jsonb_build_object('redemptions', (select coalesce(jsonb_agg(case when exists (select 1 from voucher_redemptions r where r.id = (e.value->>'id')::bigint and r.created_by = auth.uid())
      then e.value else e.value - 'note' end order by e.ordinality), '[]'::jsonb) from jsonb_array_elements(p->'redemptions') with ordinality e));
  end if;
  if p ? 'uses' then
    p := p || jsonb_build_object('uses', (select coalesce(jsonb_agg(case when exists (select 1 from pass_uses u where u.id = (e.value->>'id')::bigint and u.created_by = auth.uid())
      then e.value else e.value - 'note' end order by e.ordinality), '[]'::jsonb) from jsonb_array_elements(p->'uses') with ordinality e));
  end if;
  if p ? 'code' and not v_own and not p_code then
    p := p || jsonb_build_object('code', '••••-' || right(p->>'code', 4), 'codeHidden', true);
  end if;
  return desk_view(p);
end;
$$;
revoke all on function desk_item(jsonb, boolean) from public, anon, authenticated;

-- Counters on the lists of vouchers and passes: sums and sales are a report
create or replace function desk_money(p jsonb) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not desk_only() or desk_can('reports') then p
              else p - array['activeValue', 'soldMonth', 'soldMonthValue', 'redeemedMonthValue', 'usedMonth'] end;
$$;
revoke all on function desk_money(jsonb) from public, anon, authenticated;

-- =====================================================================
-- 4. History of changes
create or replace function change_write(p_kind text, p_item uuid, p_client uuid, p_action text, p_detail jsonb default '{}'::jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
begin
  v_role := case when v_uid is null then 'system' when is_admin() then 'owner' when v_uid = p_client then 'client'
                 when desk_can('desk') then 'desk' when my_provider_id() is not null then 'therapist' else 'client' end;
  -- a client's own corrections and the clean-up of personal data are not work of the staff
  if p_action = 'edited' and v_role in ('client', 'system') then return; end if;
  -- the database completes a new row in a second step (a rental and its booking): that is still one entry
  if p_action = 'edited' and exists (select 1 from change_log where kind = p_kind and item_id = p_item and action = 'created' and at = now()) then return; end if;
  insert into change_log (actor, role, kind, item_id, action, detail)
    values (case when v_role <> 'client' then v_uid end, v_role, p_kind, p_item, p_action, jsonb_strip_nulls(coalesce(p_detail, '{}'::jsonb)));
end;
$$;
revoke all on function change_write(text, uuid, uuid, text, jsonb) from public, anon, authenticated;

create or replace function change_on_booking() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_fields text[];
begin
  if tg_op = 'INSERT' then
    perform change_write('booking', new.id, new.client_id, 'created');
    return null;
  end if;
  if new.status is distinct from old.status then
    perform change_write('booking', new.id, coalesce(new.client_id, old.client_id),
      case new.status::text when 'cancelled' then 'cancelled' when 'no_show' then 'no_show' else case when old.status::text in ('cancelled', 'no_show') then 'restored' else 'status' end end);
  end if;
  if old.settled_at is null and new.settled_at is not null then
    perform change_write('booking', new.id, new.client_id, 'settled', jsonb_build_object('amount', new.paid_amount, 'with', new.paid_with));
  elsif old.settled_at is not null and new.settled_at is null then
    perform change_write('booking', new.id, new.client_id, 'unsettled', jsonb_build_object('amount', old.paid_amount, 'with', old.paid_with));
  end if;
  v_fields := array_remove(array[case when new.booked_for_name is distinct from old.booked_for_name then 'name' end, case when new.notes is distinct from old.notes then 'note' end,
                                 case when new.contact_phone is distinct from old.contact_phone then 'phone' end], null);
  if cardinality(v_fields) > 0 then
    perform change_write('booking', new.id, coalesce(new.client_id, old.client_id), 'edited', jsonb_build_object('fields', v_fields));
  end if;
  return null;
end;
$$;
revoke all on function change_on_booking() from public, anon, authenticated;
create trigger change_log_booking after insert or update of status, settled_at, booked_for_name, notes, contact_phone on bookings
  for each row execute function change_on_booking();

-- a massage moved in time, to another therapist or another room
create or replace function change_on_reservation() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.provider_id is null and new.provider_id is null then return null; end if; -- the break after a massage, a rental
  if lower(new.during) = lower(old.during) and new.provider_id is not distinct from old.provider_id and new.resource_id = old.resource_id then return null; end if;
  perform change_write('booking', new.booking_id, (select client_id from bookings where id = new.booking_id), 'moved', jsonb_build_object(
    'from', case when lower(new.during) <> lower(old.during) then lower(old.during) end, 'to', case when lower(new.during) <> lower(old.during) then lower(new.during) end,
    'therapistFrom', case when new.provider_id is distinct from old.provider_id then (select display_name from providers where id = old.provider_id) end,
    'therapistTo', case when new.provider_id is distinct from old.provider_id then (select display_name from providers where id = new.provider_id) end,
    'roomFrom', case when new.resource_id <> old.resource_id then (select name from resources where id = old.resource_id) end,
    'roomTo', case when new.resource_id <> old.resource_id then (select name from resources where id = new.resource_id) end));
  return null;
end;
$$;
revoke all on function change_on_reservation() from public, anon, authenticated;
create trigger change_log_reservation after update of during, provider_id, resource_id on resource_reservations
  for each row execute function change_on_reservation();

-- another evening or event, number of people, another massage, another price
create or replace function change_on_item() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_client uuid := (select client_id from bookings where id = new.booking_id);
  v_price jsonb := case when new.unit_price is distinct from old.unit_price then jsonb_build_object('priceFrom', old.unit_price, 'priceTo', new.unit_price) else '{}'::jsonb end;
begin
  if new.session_id is distinct from old.session_id then
    perform change_write('booking', new.booking_id, v_client, 'moved', v_price || jsonb_build_object(
      'from', (select starts_at from sessions where id = old.session_id), 'to', (select starts_at from sessions where id = new.session_id)));
  elsif new.service_id is distinct from old.service_id or new.variant_id is distinct from old.variant_id then
    perform change_write('booking', new.booking_id, v_client, 'service', v_price || jsonb_build_object(
      'serviceFrom', (select s.name || coalesce(' ' || (select duration_minutes from service_variants where id = old.variant_id) || ' min', '') from services s where s.id = old.service_id),
      'serviceTo', (select s.name || coalesce(' ' || (select duration_minutes from service_variants where id = new.variant_id) || ' min', '') from services s where s.id = new.service_id)));
  elsif v_price <> '{}'::jsonb then
    perform change_write('booking', new.booking_id, v_client, 'price', v_price);
  end if;
  if new.seats is distinct from old.seats then
    perform change_write('booking', new.booking_id, v_client, 'seats', jsonb_build_object('seatsFrom', old.seats, 'seatsTo', new.seats));
  end if;
  return null;
end;
$$;
revoke all on function change_on_item() from public, anon, authenticated;
create trigger change_log_item after update of session_id, service_id, variant_id, unit_price, seats on booking_items
  for each row execute function change_on_item();

create or replace function change_on_voucher() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_client uuid := coalesce(new.buyer_id, new.holder_id);
  v_fields text[];
begin
  if tg_op = 'INSERT' then
    perform change_write('voucher', new.id, v_client, 'created', jsonb_build_object('amount', new.value, 'with', new.paid_with, 'unpaid', case when new.status = 'pending' then true end));
    return null;
  end if;
  if old.status = 'pending' and new.status = 'active' then
    perform change_write('voucher', new.id, v_client, 'paid', jsonb_build_object('amount', new.value, 'with', new.paid_with));
  elsif new.status = 'cancelled' and old.status <> 'cancelled' then
    perform change_write('voucher', new.id, coalesce(old.buyer_id, old.holder_id), 'cancelled');
  elsif new.valid_until is distinct from old.valid_until then
    perform change_write('voucher', new.id, v_client, 'extended', jsonb_build_object('dayFrom', old.valid_until, 'dayTo', new.valid_until));
  end if;
  v_fields := array_remove(array[case when (new.recipient_name, new.from_name, new.message) is distinct from (old.recipient_name, old.from_name, old.message) then 'text' end,
    case when (new.buyer_name, new.buyer_phone) is distinct from (old.buyer_name, old.buyer_phone) then 'buyer' end, case when new.note is distinct from old.note then 'note' end], null);
  if cardinality(v_fields) > 0 then perform change_write('voucher', new.id, coalesce(old.buyer_id, old.holder_id), 'edited', jsonb_build_object('fields', v_fields)); end if;
  return null;
end;
$$;
revoke all on function change_on_voucher() from public, anon, authenticated;
create trigger change_log_voucher after insert or update of status, valid_until, recipient_name, from_name, message, buyer_name, buyer_phone, note on vouchers
  for each row execute function change_on_voucher();

create or replace function change_on_pass() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_fields text[];
begin
  if tg_op = 'INSERT' then
    perform change_write('pass', new.id, new.client_id, 'created', jsonb_build_object('amount', new.price, 'with', new.paid_with, 'unpaid', case when new.status = 'pending' then true end));
    return null;
  end if;
  if old.status = 'pending' and new.status = 'active' then
    perform change_write('pass', new.id, new.client_id, 'paid', jsonb_build_object('amount', new.price, 'with', new.paid_with));
  elsif new.status = 'cancelled' and old.status <> 'cancelled' then
    perform change_write('pass', new.id, old.client_id, 'cancelled');
  elsif new.valid_until is distinct from old.valid_until then
    perform change_write('pass', new.id, new.client_id, 'extended', jsonb_build_object('dayFrom', old.valid_until, 'dayTo', new.valid_until));
  end if;
  v_fields := array_remove(array[case when (new.holder_name, new.holder_phone) is distinct from (old.holder_name, old.holder_phone) then 'buyer' end,
    case when new.note is distinct from old.note then 'note' end], null);
  if cardinality(v_fields) > 0 then perform change_write('pass', new.id, old.client_id, 'edited', jsonb_build_object('fields', v_fields)); end if;
  return null;
end;
$$;
revoke all on function change_on_pass() from public, anon, authenticated;
create trigger change_log_pass after insert or update of status, valid_until, holder_name, holder_phone, note on passes
  for each row execute function change_on_pass();

create or replace function change_on_use() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_done boolean := tg_op = 'UPDATE';
begin
  if v_done and (old.undone_at is not null or new.undone_at is null) then return null; end if;
  if tg_table_name = 'pass_uses' then
    perform change_write('pass', new.pass_id, (select client_id from passes where id = new.pass_id), case when v_done then 'undone' else 'used' end, jsonb_build_object('entries', new.entries));
  else
    perform change_write('voucher', new.voucher_id, (select coalesce(holder_id, buyer_id) from vouchers where id = new.voucher_id), case when v_done then 'undone' else 'used' end,
      jsonb_build_object('amount', new.amount));
  end if;
  return null;
end;
$$;
revoke all on function change_on_use() from public, anon, authenticated;
create trigger change_log_use after insert or update of undone_at on pass_uses for each row execute function change_on_use();
create trigger change_log_use after insert or update of undone_at on voucher_redemptions for each row execute function change_on_use();

create or replace function change_on_rental() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_fields text[];
begin
  if tg_op = 'INSERT' then
    perform change_write('rental', new.id, new.client_id, 'created');
    return null;
  end if;
  if new.status is distinct from old.status then
    perform change_write('rental', new.id, old.client_id, case when new.status in ('accepted', 'rejected', 'offer_sent', 'cancelled') then new.status else 'status' end);
  elsif new.wanted is distinct from old.wanted then
    perform change_write('rental', new.id, old.client_id, 'moved', jsonb_build_object(
      'from', lower(old.wanted), 'fromEnd', upper(old.wanted), 'to', lower(new.wanted), 'toEnd', upper(new.wanted)));
  end if;
  if new.price is distinct from old.price then
    perform change_write('rental', new.id, old.client_id, 'price', jsonb_build_object('priceFrom', old.price, 'priceTo', new.price));
  end if;
  v_fields := array_remove(array[case when new.contact_name is distinct from old.contact_name then 'name' end, case when new.phone is distinct from old.phone then 'phone' end,
    case when new.owner_note is distinct from old.owner_note then 'note' end, case when new.people is distinct from old.people then 'people' end,
    case when (new.packages, new.whisks) is distinct from (old.packages, old.whisks) then 'packages' end], null);
  if cardinality(v_fields) > 0 then perform change_write('rental', new.id, old.client_id, 'edited', jsonb_build_object('fields', v_fields)); end if;
  return null;
end;
$$;
revoke all on function change_on_rental() from public, anon, authenticated;
create trigger change_log_rental after insert or update of status, wanted, price, contact_name, phone, owner_note, people, packages, whisks on venue_inquiries
  for each row execute function change_on_rental();

-- For the owner: the history of one item (kind + id), of one person (actor), or the latest changes made by the staff.
create or replace function admin_change_log(p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_kind text := nullif(p->>'kind', '');
  v_item uuid := try_uuid(p->>'id');
  v_actor uuid := try_uuid(p->>'actor');
  v_before bigint;
  v_limit int;
begin
  perform assert_owner();
  if v_kind is not null and v_kind not in ('booking', 'voucher', 'pass', 'rental') then raise exception 'Nieznany rodzaj historii.'; end if;
  if (v_kind is null) <> (v_item is null) then raise exception 'Nieprawidłowe dane.'; end if;
  begin
    v_before := (p->>'before')::bigint;
    v_limit := least(greatest(coalesce((p->>'limit')::int, 50), 1), 200);
  exception when others then raise exception 'Nieprawidłowe dane.';
  end;
  return coalesce((
    select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'id', c.id, 'at', c.at, 'role', c.role, 'kind', c.kind, 'itemId', c.item_id, 'action', c.action, 'detail', c.detail,
      'who', (select coalesce(nullif(btrim(pr.full_name), ''), pr.email) from profiles pr where pr.id = c.actor),
      'title', case c.kind
        when 'booking' then (select concat_ws(' · ', coalesce(nullif(btrim(b.booked_for_name), ''), cl.full_name, cl.email, 'Gość'), booking_title(b.id)) from bookings b left join profiles cl on cl.id = b.client_id where b.id = c.item_id)
        when 'voucher' then (select 'Bon nr ' || v.number || ' · ' || v.title from vouchers v where v.id = c.item_id)
        when 'pass' then (select 'Karnet nr ' || x.number || ' · ' || x.title from passes x where x.id = c.item_id)
        else (select concat_ws(' · ', 'Wynajem', q.contact_name) from venue_inquiries q where q.id = c.item_id) end,
      'start', case when c.kind = 'booking' then booking_start(c.item_id) end)) order by c.id desc)
    from (select l.* from change_log l
          where case when v_item is not null then l.kind = v_kind and l.item_id = v_item else l.role in ('owner', 'desk', 'therapist') end
            and (v_actor is null or l.actor = v_actor) and (v_before is null or l.id < v_before)
          order by l.id desc limit v_limit) c), '[]'::jsonb);
end;
$$;
revoke all on function admin_change_log(jsonb) from public, anon;
grant execute on function admin_change_log(jsonb) to authenticated;

-- =====================================================================
-- 5. Giving and taking the role (only the owner)
-- Called when somebody signs in and right after an invitation. The invitation is used up, so a role taken away never comes back by itself.
create or replace function desk_promote(p_user uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  i desk_invites;
begin
  if not exists (select 1 from profiles where id = p_user and role <> 'admin') then return false; end if;
  delete from desk_invites d
   where d.email = (select lower(btrim(coalesce(f.identity_data->>'email', '')))
                      from (select x.provider, x.identity_data from auth.identities x where x.user_id = p_user order by x.created_at, x.id limit 1) f
                     where f.provider = 'google')
   returning * into i;
  if not found then return false; end if;
  insert into desk_staff (user_id, phones, undo, reports, created_by) values (p_user, i.phones, i.undo, i.reports, i.created_by)
    on conflict (user_id) do update set phones = excluded.phones, undo = excluded.undo, reports = excluded.reports, updated_at = now();
  return true;
end;
$$;
revoke all on function desk_promote(uuid) from public, anon, authenticated;

select pg_temp.patch('handle_auth_identity()',
  $x$begin perform owner_promote(new.user_id); exception$x$, $x$begin perform owner_promote(new.user_id); perform desk_promote(new.user_id); exception$x$);
select pg_temp.patch('handle_auth_signin()',
  $x$begin perform owner_promote(new.id); exception$x$, $x$begin perform owner_promote(new.id); perform desk_promote(new.id); exception$x$);
select pg_temp.patch('handle_auth_user()',
  $x$begin perform owner_promote(new.id); exception$x$, $x$begin perform owner_promote(new.id); perform desk_promote(new.id); exception$x$);

-- A new owner leaves the reception: when the ownership is taken away one day, no other access may stay behind.
select pg_temp.patch('owner_promote(uuid)',
  $x$  return found;$x$, $x$  if not found then return false; end if;
  delete from desk_staff where user_id = p_user;
  delete from desk_invites where email in (first_identity_email(p_user), (select lower(btrim(email)) from profiles where id = p_user));
  return true;$x$);

create or replace function desk_switch(p jsonb, p_key text, p_default boolean) returns boolean
language plpgsql immutable set search_path = public as $$
begin
  if p is null or not p ? p_key then return p_default; end if; -- no key = no change
  if jsonb_typeof(p->p_key) <> 'boolean' then raise exception 'Nieprawidłowe dane.'; end if;
  return (p->>p_key)::boolean;
end;
$$;
revoke all on function desk_switch(jsonb, text, boolean) from public, anon, authenticated;

create or replace function admin_desk() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_owner();
  return jsonb_build_object(
    'people', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name, 'email', p.email, 'phones', d.phones, 'undo', d.undo, 'reports', d.reports,
        'createdAt', d.created_at, 'therapist', (select pr.display_name from providers pr where pr.profile_id = p.id),
        'lastSeen', greatest((select max(t.last_seen_at) from push_tokens t where t.user_id = p.id), (select u.last_sign_in_at from auth.users u where u.id = p.id)))
        order by lower(coalesce(p.full_name, p.email)), p.id)
      from desk_staff d join profiles p on p.id = d.user_id where p.role <> 'admin'), '[]'::jsonb),
    'invites', coalesce((
      select jsonb_agg(jsonb_build_object('email', i.email, 'phones', i.phones, 'undo', i.undo, 'reports', i.reports, 'createdAt', i.created_at,
        -- blocked: this address already has an account whose first login method is not Google, so the role will never come
        'state', case when exists (select 1 from (select distinct on (x.user_id) x.provider, x.identity_data from auth.identities x order by x.user_id, x.created_at nulls last, x.id) f
                                    where f.provider <> 'google' and lower(btrim(coalesce(f.identity_data->>'email', ''))) = i.email) then 'blocked' else 'waiting' end)
        order by i.created_at, i.email)
      from desk_invites i), '[]'::jsonb));
end;
$$;
revoke all on function admin_desk() from public, anon;
grant execute on function admin_desk() to authenticated;

create or replace function admin_invite_desk(p_email text, p jsonb default '{}'::jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_user uuid;
  v_done boolean := false;
begin
  perform assert_owner();
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 254 then raise exception 'Sprawdź adres e-mail.'; end if;
  if exists (select 1 from profiles where role = 'admin' and (lower(btrim(email)) = v_email or first_identity_email(id) = v_email))
     or exists (select 1 from owner_invites where email = v_email) then
    raise exception 'Ta osoba jest właścicielem albo ma zaproszenie na właściciela, więc widzi już wszystko.';
  end if;
  if exists (select 1 from desk_staff d where first_identity_email(d.user_id) = v_email) then raise exception 'Ta osoba ma już tę rolę. Jej uprawnienia zmienisz na liście.'; end if;
  insert into desk_invites (email, phones, undo, reports, created_by)
    values (v_email, desk_switch(p, 'phones', false), desk_switch(p, 'undo', false), desk_switch(p, 'reports', false), auth.uid())
    on conflict (email) do update set phones = excluded.phones, undo = excluded.undo, reports = excluded.reports, created_by = excluded.created_by;
  for v_user in select distinct i.user_id from auth.identities i where lower(btrim(i.identity_data->>'email')) = v_email loop
    if desk_promote(v_user) then v_done := true; end if;
  end loop;
  return case when v_done then 'added' else 'invited' end;
end;
$$;
revoke all on function admin_invite_desk(text, jsonb) from public, anon;
grant execute on function admin_invite_desk(text, jsonb) to authenticated;

-- The switches of a person (id) or of a waiting invitation (email)
create or replace function admin_save_desk(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  k text;
begin
  perform assert_owner();
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Nieprawidłowe dane.'; end if;
  for k in select jsonb_object_keys(p) loop
    if k not in ('id', 'email', 'phones', 'undo', 'reports') then raise exception 'Nieznane pole: %', k; end if;
  end loop;
  if try_uuid(p->>'id') is not null then
    update desk_staff set phones = desk_switch(p, 'phones', phones), undo = desk_switch(p, 'undo', undo), reports = desk_switch(p, 'reports', reports), updated_at = now()
     where user_id = try_uuid(p->>'id');
  else
    update desk_invites set phones = desk_switch(p, 'phones', phones), undo = desk_switch(p, 'undo', undo), reports = desk_switch(p, 'reports', reports)
     where email = lower(btrim(coalesce(p->>'email', '')));
  end if;
  if not found then raise exception 'Tej osoby nie ma już na liście. Odśwież ekran.'; end if;
  return admin_desk();
end;
$$;
revoke all on function admin_save_desk(jsonb) from public, anon;
grant execute on function admin_save_desk(jsonb) to authenticated;

create or replace function admin_revoke_desk(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform assert_owner();
  delete from desk_invites where email in (first_identity_email(p_user), (select lower(btrim(email)) from profiles where id = p_user));
  delete from desk_staff where user_id = p_user;
  if not found then raise exception 'Tej osoby nie ma już na liście. Odśwież ekran.'; end if;
  return admin_desk();
end;
$$;
revoke all on function admin_revoke_desk(uuid) from public, anon;
grant execute on function admin_revoke_desk(uuid) to authenticated;

create or replace function admin_cancel_desk_invite(p_email text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform assert_owner();
  delete from desk_invites where email = lower(btrim(coalesce(p_email, '')));
  if not found then raise exception 'Tego zaproszenia już nie ma. Odśwież ekran.'; end if;
  return admin_desk();
end;
$$;
revoke all on function admin_cancel_desk_invite(text) from public, anon;
grant execute on function admin_cancel_desk_invite(text) to authenticated;

-- the app learns about the role here; an app without this update ignores the key
select pg_temp.patch('app_me()',
  $x$'role', pr.role,$x$, $x$'role', pr.role, 'desk', desk_rights(),$x$);

-- =====================================================================
-- 6. Bookings
-- The plan of the day: everything except the owner's tasks; the takings of the day only with the switch "reports".
select pg_temp.patch('app_day_agenda(date)',
  $x$  v_owner boolean := is_owner();$x$, $x$  v_owner boolean := is_owner() or desk_can('desk'); -- the reception sees the whole day (0094)
  v_money boolean := is_owner() or desk_can('reports');$x$,
  $x$      select jsonb_agg(jsonb_build_object(
        'bookingId', b.id, 'start', lower(rr.during)$x$, $x$      select jsonb_agg(desk_view(jsonb_build_object(
        'bookingId', b.id, 'start', lower(rr.during)$x$,
  $x$      ) order by lower(rr.during), pr.display_name)$x$, $x$      ), coalesce(rr.provider_id = v_me, false)) order by lower(rr.during), pr.display_name)$x$,
  $x$      select jsonb_agg(jsonb_build_object('bookingId', b.id,
                                          'name',$x$, $x$      select jsonb_agg(desk_view(jsonb_build_object('bookingId', b.id,
                                          'name',$x$,
  $x$'end', upper(q.wanted), 'note', b.notes)$x$, $x$'end', upper(q.wanted), 'note', b.notes))$x$,
  $x$    'tasks', case when v_owner then$x$, $x$    'tasks', case when is_owner() then$x$,
  $x$    'revenue', (
$x$, $x$    'revenue', case when v_money or v_me is not null then (
$x$,
  $x$and (v_owner or booking_provider(b.id) = v_me))
$x$, $x$and (v_money or booking_provider(b.id) = v_me)) end
$x$);

select pg_temp.patch('admin_session_guests(uuid, date)',
  $x$perform assert_owner();$x$, $x$perform assert_desk();$x$,
  $x$  return jsonb_build_object(
    'guests', coalesce(($x$, $x$  return desk_view(jsonb_build_object(
    'guests', coalesce(($x$,
  $x$      where w.session_id = v_session), '[]'::jsonb)
  );$x$, $x$      where w.session_id = v_session), '[]'::jsonb)
  ));$x$);
select pg_temp.patch('admin_add_guest(uuid, date, integer, text, text)',
  $x$perform assert_owner();$x$, $x$perform assert_desk();$x$);

-- What stays with the owner when the reception changes a booking: a rental (it has its own function with the price list), a visit that is
-- over (moved into the future it could be cancelled and the voucher would come back), giving somebody else's visit to oneself (a therapist
-- sees the phone and the notes of own clients), a visit left without a therapist, and more for the price of a voucher for a service.
create or replace function desk_check_edit(p_booking uuid, p jsonb) returns void
language plpgsql stable security definer set search_path = public as $$
declare
  v_kind text;
  v_seats int;
begin
  if not desk_only() then return; end if;
  if exists (select 1 from venue_inquiries where booking_id = p_booking) then raise exception 'To wynajem — zmienisz go w zapytaniach o wynajem.'; end if;
  if not p ?| array['start', 'providerId', 'resourceId', 'seats', 'sessionId'] then return; end if;
  if desk_ended(p_booking) then raise exception 'Ta wizyta już się odbyła. Zmienić ją może tylko właściciel.' using errcode = '42501'; end if;
  if p ? 'providerId' and booking_provider(p_booking) is not null and try_uuid(p->>'providerId') is null then raise exception 'Wybierz masażystę.'; end if;
  if try_uuid(p->>'providerId') = my_provider_id() and booking_provider(p_booking) is distinct from my_provider_id() then
    raise exception 'Cudzą wizytę przepisze na Ciebie tylko właściciel.' using errcode = '42501';
  end if;
  if p ?| array['seats', 'sessionId'] and exists (select 1 from voucher_redemptions r where r.booking_id = p_booking and r.undone_at is null and r.amount is null) then
    select s.kind::text, bi.seats into v_kind, v_seats from booking_items bi join sessions s on s.id = bi.session_id where bi.booking_id = p_booking limit 1;
    if v_kind <> 'sauna_evening' and p ? 'sessionId' or coalesce(nullif(p->>'seats', ''), v_seats::text) <> v_seats::text then
      raise exception 'Ta rezerwacja jest opłacona bonem na usługę. Zmienić ją może tylko właściciel.' using errcode = '42501';
    end if;
  end if;
end;
$$;
revoke all on function desk_check_edit(uuid, jsonb) from public, anon, authenticated;

select pg_temp.patch('admin_edit_booking(uuid, jsonb)',
  $x$perform assert_owner();$x$, $x$perform assert_desk();$x$,
  $x$  -- imię gościa i notatka (każda rezerwacja)
$x$, $x$  perform desk_not_own(b.client_id);
  perform desk_check_edit(b.id, p);
  -- imię gościa i notatka (każda rezerwacja)
$x$,
  $x$set booked_for_name = nullif(btrim(coalesce(p->>'forName', '')), '') where$x$, $x$set booked_for_name = desk_keep(nullif(btrim(coalesce(p->>'forName', '')), ''), b.booked_for_name) where$x$,
  $x$set notes = nullif(btrim(coalesce(p->>'note', '')), '') where$x$, $x$set notes = desk_keep(nullif(btrim(coalesce(p->>'note', '')), ''), b.notes) where$x$);

select pg_temp.patch('admin_edit_massage(uuid, jsonb)',
  $x$perform assert_owner();$x$, $x$perform assert_desk();
  if p ? 'price' and desk_only() then raise exception 'Cenę wizyty zmienia właściciel.' using errcode = '42501'; end if;$x$,
  $x$  if b.settled_at is not null then$x$, $x$  perform desk_not_own(b.client_id);
  -- a package or a voucher for this massage covers the whole price: another massage would come for free
  if desk_only() and p ?| array['serviceId', 'variantId'] and (b.promotion_id is not null or b.promotion_group is not null
     or exists (select 1 from voucher_redemptions r where r.booking_id = b.id and r.undone_at is null and r.amount is null)) then
    raise exception 'Ta wizyta jest z promocji albo z bonu na usługę. Masaż zmieni w niej tylko właściciel.' using errcode = '42501';
  end if;
  if b.settled_at is not null then$x$);
select pg_temp.patch('admin_move_evening_booking(uuid, date)',
  $x$perform assert_owner();$x$, $x$perform assert_desk();$x$);

-- Cancelling: as the owner (no time limit, the client gets a message), but not a settled visit (that would undo a settlement without the
-- switch), not after it has ended (nobody would hear about it) and not a rental (it has its own function). Own visit: the client's rules.
select pg_temp.patch('cancel_booking(uuid, boolean)',
  $x$  v_owner boolean := is_owner();$x$, $x$  v_owner boolean := is_owner() or desk_over_booking(p_booking);$x$,
  $x$  v_other := booking_package_sibling(p_booking);
$x$, $x$  v_other := booking_package_sibling(p_booking);
  if v_owner and desk_only() then
    if exists (select 1 from bookings where id in (p_booking, v_other) and settled_at is not null) then raise exception 'Ta wizyta jest rozliczona — najpierw trzeba cofnąć rozliczenie.'; end if;
    if desk_ended(p_booking) then raise exception 'Ta wizyta już się odbyła. Odwołać może ją tylko właściciel.'; end if;
    if exists (select 1 from venue_inquiries where booking_id = p_booking) then raise exception 'To wynajem — odwołasz go w zapytaniach o wynajem.'; end if;
  end if;
$x$);
select pg_temp.patch('visit_cancel_until(uuid)',
  $x$and (is_owner() or$x$, $x$and (is_owner() or desk_can('desk') or$x$);
select pg_temp.patch('booking_package_info(uuid)',
  $x$not (is_owner() or$x$, $x$not (is_owner() or desk_can('desk') or$x$);

-- A client from the phone: any therapist, the price from the price list, only inside the working hours.
create or replace function desk_visit_provider(p jsonb) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare
  v_id uuid := try_uuid(p->>'id');
begin
  if not desk_only() or coalesce(v_id, my_provider_id()) = my_provider_id() then return provider_can_manage(p); end if;
  if v_id is null then raise exception 'Wybierz masażystę.'; end if;
  if not exists (select 1 from providers where id = v_id and active) then raise exception 'Nie ma takiego masażysty.'; end if;
  if nullif(p->>'price', '') is not null then raise exception 'Cenę wizyty zmienia właściciel.' using errcode = '42501'; end if;
  if coalesce(p->>'allowOutside', 'false') <> 'false' then raise exception 'Poza grafikiem wizytę wpisuje masażysta albo właściciel.' using errcode = '42501'; end if;
  return v_id;
end;
$$;
revoke all on function desk_visit_provider(jsonb) from public, anon, authenticated;
select pg_temp.patch('therapist_add_visit(jsonb)',
  $x$  v_prov uuid := provider_can_manage(p);$x$, $x$  v_prov uuid := desk_visit_provider(p);$x$);

-- The client gets points for every złoty, so the reception settles exactly what is due. Another amount (or no price at all): the owner.
create or replace function desk_check_amount(p_booking uuid, p_amount numeric) returns void
language plpgsql stable security definer set search_path = public as $$
declare
  v_due numeric := booking_due(p_booking);
begin
  if v_due is null or exists (select 1 from venue_inquiries where booking_id = p_booking and coalesce(price, quote) is null) then
    raise exception 'Ta wizyta nie ma ceny, więc rozlicza ją właściciel.' using errcode = '42501';
  end if;
  if p_amount is distinct from round(v_due, 2) then
    raise exception 'Do zapłaty na miejscu jest %. Inną kwotę wpisuje właściciel.', pl_money(v_due) using errcode = '42501';
  end if;
end;
$$;
revoke all on function desk_check_amount(uuid, numeric) from public, anon, authenticated;

-- desk_not_own also gets the person who asked for the rental: a booking of a rental has no client_id
select pg_temp.patch('admin_settle_booking(uuid, numeric, text)',
  $x$not can_settle(b.id) then raise exception 'Nie ma takiej rezerwacji.'; end if;
$x$, $x$not (can_settle(b.id) or desk_can('desk')) then raise exception 'Nie ma takiej rezerwacji.'; end if;
  perform desk_not_own(b.client_id, (select q.client_id from venue_inquiries q where q.booking_id = b.id));
$x$,
  $x$  if v_amount > 0 and coalesce(p_method, '') not in ($x$, $x$  if not can_settle(b.id) then perform desk_check_amount(b.id, v_amount); end if;
  if v_amount > 0 and coalesce(p_method, '') not in ($x$,
  $x$and undone_at is null) then
      perform dukat_earn(b.client_id, 'referral_friend',$x$, $x$and undone_at is null) then
      if v_referrer = auth.uid() and not can_settle(b.id) then
        raise exception 'To osoba z Twojego polecenia. Jej pierwszą wizytę rozlicza właściciel.' using errcode = '42501';
      end if;
      perform dukat_earn(b.client_id, 'referral_friend',$x$);
select pg_temp.patch('admin_unsettle_booking(uuid)',
  $x$  if not found or not can_settle(b.id) then raise exception 'Nie ma takiej rezerwacji.'; end if;
$x$, $x$  if not found or not (can_settle(b.id) or desk_can('desk')) then raise exception 'Nie ma takiej rezerwacji.'; end if;
  if not can_settle(b.id) then perform assert_desk('undo'); end if;
  perform desk_not_own(b.client_id, (select q.client_id from venue_inquiries q where q.booking_id = b.id));
$x$);

-- =====================================================================
-- 7. Clients: find a person and their visits. Without the switch "phones" also the search does not answer to a phone or an e-mail.
select pg_temp.patch('admin_find_clients(text)',
  $x$perform assert_owner();$x$, $x$perform assert_desk();$x$,
  $x$'[^0-9]', '', 'g');
begin$x$, $x$'[^0-9]', '', 'g');
  v_hide boolean := desk_only() and not desk_can('phones');
begin$x$,
  $x$  return coalesce((
    select jsonb_agg(jsonb_build_object('id', p.id,$x$, $x$  if desk_only() then
    return desk_view(coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(p.full_name, p.email), 'email', p.email, 'phone', p.phone) order by p.full_name nulls last, p.email)
      from (select * from profiles p
            where p.role <> 'admin' and (desk_name(p.full_name, v_hide) ilike '%' || v_q || '%'
               or desk_can('phones') and (p.email ilike '%' || v_q || '%'
                    or (length(v_digits) >= 3 and regexp_replace(coalesce(p.phone, ''), '[^0-9]', '', 'g') like '%' || v_digits || '%')))
            order by p.full_name nulls last, p.email limit 10) p), '[]'::jsonb));
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', p.id,$x$);

-- No notes about the client, labels, birthday, money spent or dukaty: those stay on the owner's card.
create or replace function desk_client(p_client uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  pr profiles;
begin
  perform assert_desk();
  select * into pr from profiles where id = p_client and (role <> 'admin' or is_owner());
  if not found then raise exception 'Nie ma takiego klienta.'; end if;
  return desk_view(jsonb_build_object(
    'id', pr.id, 'name', coalesce(nullif(btrim(pr.full_name), ''), pr.email, 'Klient'), 'phone', pr.phone, 'email', pr.email, 'createdAt', pr.created_at,
    'visits', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'kind', booking_kind(x.id), 'title', booking_title(x.id), 'start', x.start, 'status', x.status, 'settled', x.settled_at is not null,
          'therapist', (select t.display_name from providers t where t.id = booking_provider(x.id)),
          'seats', (select sum(bi.seats) from booking_items bi where bi.booking_id = x.id and bi.session_id is not null)) order by x.start desc nulls last, x.id)
      from (select b.id, b.status, b.settled_at, booking_start(b.id) as start from bookings b
            where b.client_id = pr.id and b.location_id = current_location() order by 4 desc nulls last, b.id limit 30) x), '[]'::jsonb),
    'passes', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'number', x.number, 'title', x.title, 'entries', x.entries_total, 'left', pass_left(x.id), 'validUntil', x.valid_until, 'status', x.status)
        order by x.created_at desc)
      from passes x where x.client_id = pr.id and x.location_id = current_location() and (x.status = 'pending' or x.status = 'active' and x.valid_until >= voucher_today())), '[]'::jsonb),
    'vouchers', coalesce((
      select jsonb_agg(jsonb_build_object('id', v.id, 'number', v.number, 'title', v.title, 'kind', v.kind, 'balance', v.balance, 'validUntil', v.valid_until, 'status', v.status)
        order by v.created_at desc)
      from vouchers v where (v.holder_id = pr.id or v.buyer_id = pr.id and v.holder_id is null) and v.location_id = current_location()
        and (v.status = 'pending' or v.status = 'active' and v.valid_until >= voucher_today())), '[]'::jsonb)));
end;
$$;
revoke all on function desk_client(uuid) from public, anon;
grant execute on function desk_client(uuid) to authenticated;

-- Events for the list of guests: only to look at, the event itself is changed by the owner.
create or replace function desk_events() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_desk();
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', e.id, 'title', coalesce(e.title, t.name), 'type', t.name, 'start', e.starts_at, 'end', e.ends_at,
      'taken', session_taken(e.id), 'capacity', e.capacity, 'waiting', (select count(*) from waitlist w where w.session_id = e.id)) order by e.starts_at, e.id)
    from sessions e join services t on t.id = e.service_id
    where e.kind = 'event' and not e.cancelled and e.hidden_at is null and t.location_id = current_location() and e.ends_at > now() - interval '2 days'), '[]'::jsonb);
end;
$$;
revoke all on function desk_events() from public, anon;
grant execute on function desk_events() to authenticated;

-- =====================================================================
-- 8. Vouchers
-- The list answers the reception only to the last 4 characters of a code, which it shows anyway: an answer to the whole code here would let
-- one guess the missing 4. The whole code is checked by admin_find_voucher, and that one counts wrong codes.
select pg_temp.patch('admin_vouchers(text, text)',
  $x$perform assert_owner();$x$, $x$perform assert_desk();$x$,
  $x$'[^0-9]', '', 'g'), '');
begin$x$, $x$'[^0-9]', '', 'g'), '');
  v_hide boolean := desk_only() and not desk_can('phones');
begin$x$,
  $x$x.recipient_name ilike$x$, $x$desk_name(x.recipient_name, v_hide) ilike$x$,
  $x$x.buyer_name ilike$x$, $x$desk_name(x.buyer_name, v_hide) ilike$x$,
  $x$x.from_name ilike$x$, $x$desk_name(x.from_name, v_hide) ilike$x$,
  $x$pr.full_name ilike$x$, $x$desk_name(pr.full_name, v_hide) ilike$x$,
  $x$jsonb_agg(voucher_json(v, true) order by$x$, $x$jsonb_agg(desk_item(voucher_json(v, true)) order by$x$,
  $x$(length(v_key) >= 4 and x.code_key like '%' || v_key || '%')$x$, $x$(length(v_key) >= 4 and case when desk_only() then length(v_key) in (4, 8, 11) and right(x.code_key, 4) = right(v_key, 4) else x.code_key like '%' || v_key || '%' end)$x$,
  $x$(length(v_digits) >= 3 and regexp_replace(coalesce(x.buyer_phone$x$, $x$(length(v_digits) >= 3 and not v_hide and regexp_replace(coalesce(x.buyer_phone$x$,
  $x$pr.email ilike '%' || v_q || '%'$x$, $x$(not v_hide and pr.email ilike '%' || v_q || '%')$x$,
  $x$(length(v_digits) >= 3 and regexp_replace(coalesce(pr.phone$x$, $x$(length(v_digits) >= 3 and not v_hide and regexp_replace(coalesce(pr.phone$x$);
select pg_temp.patch('admin_voucher(uuid)',
  $x$perform assert_owner();$x$, $x$perform assert_desk();$x$,
  $x$return voucher_json(v, true);$x$, $x$return desk_item(voucher_json(v, true));$x$);
-- Wrong codes are counted like in therapist_find_voucher (0045): 20 an hour. The function writes now, so it cannot stay "stable".
select pg_temp.patch('admin_find_voucher(text)',
  $x$ STABLE SECURITY DEFINER$x$, $x$ VOLATILE SECURITY DEFINER$x$,
  $x$perform assert_owner();$x$, $x$perform assert_desk();
  if desk_only() and (select count(*) from voucher_claim_attempts where user_id = auth.uid() and created_at > now() - interval '1 hour') >= 20 then
    raise exception 'Za dużo błędnych kodów. Spróbuj ponownie za godzinę.';
  end if;$x$,
  $x$if not found then return null; end if;$x$, $x$if not found then
    if desk_only() then insert into voucher_claim_attempts (user_id) values (auth.uid()); end if;
    return null;
  end if;$x$,
  $x$return voucher_json(v, true);$x$, $x$return desk_item(voucher_json(v, true), true);$x$);
-- The reception sells what the client can buy in the app too: offers switched off or of a therapist stay with the owner.
select pg_temp.patch('admin_voucher_offers()',
  $x$perform assert_owner();$x$, $x$perform assert_desk();$x$,
  $x$voucher_offer_json(o) || jsonb_build_object('massagePart', o.massage_part, 'saunaPart', o.sauna_part)$x$, $x$voucher_offer_json(o) || case when desk_only() then '{}'::jsonb else jsonb_build_object('massagePart', o.massage_part, 'saunaPart', o.sauna_part) end$x$,
  $x$and o.archived_at is null)$x$, $x$and o.archived_at is null and (not desk_only() or o.visible and o.provider_id is null))$x$);
select pg_temp.patch('admin_voucher_overview()',
  $x$perform assert_owner();$x$, $x$perform assert_desk();$x$,
  $x$    select jsonb_build_object($x$, $x$    select desk_money(jsonb_build_object($x$,
  $x$r.created_at >= v_month), 0))$x$, $x$r.created_at >= v_month), 0)))$x$);

-- Selling: from the offer, or for an amount within the limits from the settings. Own names, prices and validity stay with the owner.
create or replace function desk_check_sale(p jsonb) returns void
language plpgsql stable security definer set search_path = public as $$
declare
  s jsonb := voucher_settings();
  v_value numeric;
begin
  if not desk_only() then return; end if;
  if nullif(p->>'providerId', '') is not null then raise exception 'Bon masażysty sprzedaje masażysta albo właściciel.' using errcode = '42501'; end if;
  if nullif(p->>'validMonths', '') is not null then raise exception 'Ważność bonu zmienia właściciel.' using errcode = '42501'; end if;
  if try_uuid(p->>'offerId') is not null then
    if not exists (select 1 from voucher_offers o where o.id = try_uuid(p->>'offerId') and o.location_id = current_location() and o.archived_at is null and o.visible and o.provider_id is null) then
      raise exception 'Tego bonu nie ma teraz w sprzedaży. Sprzedać go może właściciel.' using errcode = '42501';
    end if;
    return;
  end if;
  if coalesce(p->>'kind', 'amount') <> 'amount' then raise exception 'Bon na usługę wybierz z oferty.' using errcode = '42501'; end if;
  if nullif(btrim(coalesce(p->>'title', '')), '') is not null or nullif(btrim(coalesce(p->>'description', '')), '') is not null then
    raise exception 'Własną nazwę i opis bonu wpisuje właściciel.' using errcode = '42501';
  end if;
  v_value := voucher_amount(p, 'value');
  if v_value < (s->>'minAmount')::numeric or v_value > (s->>'maxAmount')::numeric then
    raise exception 'Bon na kwotę: od % do %.', pl_money((s->>'minAmount')::numeric), pl_money((s->>'maxAmount')::numeric);
  end if;
end;
$$;
revoke all on function desk_check_sale(jsonb) from public, anon, authenticated;
select pg_temp.patch('admin_sell_voucher(jsonb)',
  $x$perform assert_owner();$x$, $x$perform assert_desk();
  perform desk_check_sale(p);$x$,
  $x$return voucher_json(v, true);$x$, $x$return desk_item(voucher_json(v, true));$x$);

-- Whoever serves vouchers sees their codes, so this person cannot add somebody else's voucher to the own account: not while having the role,
-- and a voucher sold from this account at the desk also later, without the role. A voucher bought by this person is fine.
select pg_temp.patch('claim_voucher(text)',
  $x$  update vouchers set holder_id = v_uid,$x$, $x$  if not is_owner() and v.holder_id is null and v.buyer_id is distinct from v_uid
     and (desk_can('desk') or v.created_by = v_uid and v.source = 'admin' and v.provider_id is null) then
    return jsonb_build_object('ok', false, 'error', 'Pomagasz w recepcji, więc bon na to konto może przyjąć tylko właściciel.');
  end if;
  update vouchers set holder_id = v_uid,$x$);

create or replace function desk_not_own_voucher(p_id uuid) returns void
language sql stable security definer set search_path = public as $$
  select desk_not_own(v.buyer_id, v.holder_id) from vouchers v where v.id = p_id;
$$;
revoke all on function desk_not_own_voucher(uuid) from public, anon, authenticated;
select pg_temp.patch('admin_mark_voucher_paid(uuid, text)',
  $x$perform assert_owner();$x$, $x$perform assert_desk();
  perform desk_not_own_voucher(p_id);$x$,
  $x$return voucher_paid_core(p_id, p_with, auth.uid());$x$, $x$return desk_item(voucher_paid_core(p_id, p_with, auth.uid()));$x$);
select pg_temp.patch('admin_redeem_voucher(uuid, numeric, text, uuid)',
  $x$perform assert_owner();$x$, $x$perform assert_desk();
  perform desk_not_own_voucher(p_id);$x$,
  $x$return voucher_redeem_core(p_id, p_amount, p_note, auth.uid(), p_request);$x$, $x$return desk_item(voucher_redeem_core(p_id, p_amount, p_note, auth.uid(), p_request));$x$);
select pg_temp.patch('admin_undo_voucher_redemption(bigint)',
  $x$perform assert_owner();$x$, $x$perform assert_desk('undo');
  perform desk_not_own_voucher((select voucher_id from voucher_redemptions where id = p_id));$x$,
  $x$return voucher_undo_core(p_id, auth.uid());$x$, $x$return desk_item(voucher_undo_core(p_id, auth.uid()));$x$);

-- =====================================================================
-- 9. Passes
select pg_temp.patch('admin_passes(text, text)',
  $x$perform assert_owner();$x$, $x$perform assert_desk();$x$,
  $x$'[^0-9]', '', 'g'), '');
begin$x$, $x$'[^0-9]', '', 'g'), '');
  v_hide boolean := desk_only() and not desk_can('phones');
begin$x$,
  $x$y.holder_name ilike$x$, $x$desk_name(y.holder_name, v_hide) ilike$x$,
  $x$pr.full_name ilike$x$, $x$desk_name(pr.full_name, v_hide) ilike$x$,
  $x$jsonb_agg(pass_json(x, true) order by$x$, $x$jsonb_agg(desk_item(pass_json(x, true)) order by$x$,
  $x$(length(v_digits) >= 3 and regexp_replace(coalesce(y.holder_phone$x$, $x$(length(v_digits) >= 3 and not v_hide and regexp_replace(coalesce(y.holder_phone$x$,
  $x$pr.email ilike '%' || v_q || '%'$x$, $x$(not v_hide and pr.email ilike '%' || v_q || '%')$x$,
  $x$(length(v_digits) >= 3 and regexp_replace(coalesce(pr.phone$x$, $x$(length(v_digits) >= 3 and not v_hide and regexp_replace(coalesce(pr.phone$x$);
select pg_temp.patch('admin_pass(uuid)',
  $x$perform assert_owner();$x$, $x$perform assert_desk();$x$,
  $x$return pass_json(x, true);$x$, $x$return desk_item(pass_json(x, true));$x$);
select pg_temp.patch('admin_pass_offers()',
  $x$perform assert_owner();$x$, $x$perform assert_desk();$x$,
  $x$and o.archived_at is null)$x$, $x$and o.archived_at is null and (not desk_only() or o.visible and o.provider_id is null))$x$);
select pg_temp.patch('admin_pass_overview()',
  $x$perform assert_owner();$x$, $x$perform assert_desk();$x$,
  $x$    select jsonb_build_object($x$, $x$    select desk_money(jsonb_build_object($x$,
  $x$u.created_at >= v_month), 0))$x$, $x$u.created_at >= v_month), 0)))$x$);
select pg_temp.patch('admin_sell_pass(jsonb)',
  $x$perform assert_owner();$x$, $x$perform assert_desk();
  perform desk_not_own(v_client);$x$,
  $x$if found then return pass_json(x, true); end if;$x$, $x$if found then return desk_item(pass_json(x, true)); end if;$x$,
  $x$  if not found then raise exception 'Wybierz karnet z oferty.'; end if;$x$, $x$  if not found then raise exception 'Wybierz karnet z oferty.'; end if;
  if desk_only() and (not o.visible or o.provider_id is not null) then raise exception 'Tego karnetu nie ma teraz w sprzedaży. Sprzedać go może właściciel.' using errcode = '42501'; end if;$x$,
  $x$  return pass_json(x, true);
end;$x$, $x$  return desk_item(pass_json(x, true));
end;$x$);

create or replace function desk_not_own_pass(p_id uuid) returns void
language sql stable security definer set search_path = public as $$
  select desk_not_own(x.client_id) from passes x where x.id = p_id;
$$;
revoke all on function desk_not_own_pass(uuid) from public, anon, authenticated;
select pg_temp.patch('admin_mark_pass_paid(uuid, text)',
  $x$perform assert_owner();$x$, $x$perform assert_desk();
  perform desk_not_own_pass(p_id);$x$,
  $x$return pass_paid_core(p_id, p_with, auth.uid());$x$, $x$return desk_item(pass_paid_core(p_id, p_with, auth.uid()));$x$);
select pg_temp.patch('admin_use_pass(uuid, integer, text, uuid)',
  $x$perform assert_owner();$x$, $x$perform assert_desk();
  perform desk_not_own_pass(p_id);$x$,
  $x$      return pass_json(x, true);
    end if;$x$, $x$      return desk_item(pass_json(x, true));
    end if;$x$,
  $x$  return pass_json(x, true);
end;$x$, $x$  return desk_item(pass_json(x, true));
end;$x$);
select pg_temp.patch('admin_undo_pass_use(bigint)',
  $x$perform assert_owner();$x$, $x$perform assert_desk('undo');
  perform desk_not_own_pass((select pass_id from pass_uses where id = p_id));$x$,
  $x$return pass_json(x, true);$x$, $x$return desk_item(pass_json(x, true));$x$);

-- =====================================================================
-- 10. Rentals: answer, confirm, enter, move, cancel. Prices and the owner's note stay with the owner; a rental costs what the price list says.
select pg_temp.patch('admin_inquiries()',
  $x$perform assert_owner();$x$, $x$perform assert_desk();$x$,
  $x$    select jsonb_agg(jsonb_build_object($x$, $x$    select jsonb_agg(desk_view(jsonb_build_object($x$,
  $x$'ownerNote', q.owner_note,$x$, $x$'ownerNote', case when not desk_only() then q.owner_note end,$x$,
  $x$    ) order by (q.status = 'new') desc$x$, $x$    )) order by (q.status = 'new') desc$x$);
select pg_temp.patch('admin_rental_settings()',
  $x$perform assert_owner();$x$, $x$perform assert_desk();$x$);
select pg_temp.patch('admin_rental_messages()',
  $x$perform assert_owner();$x$, $x$perform assert_desk();$x$);

create or replace function desk_no_price(p boolean) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if p and desk_only() then raise exception 'Cenę i notatkę właściciela zmienia tylko właściciel.' using errcode = '42501'; end if;
end;
$$;
revoke all on function desk_no_price(boolean) from public, anon, authenticated;

create or replace function desk_not_own_rental(p_id uuid) returns void
language sql stable security definer set search_path = public as $$
  select desk_not_own(q.client_id) from venue_inquiries q where q.id = p_id;
$$;
revoke all on function desk_not_own_rental(uuid) from public, anon, authenticated;

-- The hours paid for: from the price list (items saved with the request)
create or replace function desk_rental_hours(p_packages jsonb) returns interval
language sql immutable set search_path = public as $$
  select make_interval(hours => coalesce((select max((e->>'hours')::numeric)::int from jsonb_array_elements(case when jsonb_typeof(p_packages) = 'array' then p_packages else '[]'::jsonb end) e), 0));
$$;
revoke all on function desk_rental_hours(jsonb) from public, anon, authenticated;

create or replace function desk_rental_too_long(p_start timestamptz, p_end timestamptz, p_most interval) returns void
language plpgsql stable set search_path = public as $$
begin
  if p_end - p_start > p_most then
    raise exception 'Za tę cenę wynajem trwa najwyżej % godz. Dłuższy ustala właściciel.', replace(round(extract(epoch from p_most) / 3600, 1)::text, '.0', '') using errcode = '42501';
  end if;
end;
$$;
revoke all on function desk_rental_too_long(timestamptz, timestamptz, interval) from public, anon, authenticated;

-- Accepting: only with a price that already exists (the price list, or the owner's), and not longer than that price is for.
-- The whole venue has no price list: the owner writes the price first, and the term is at most one day.
create or replace function desk_check_accept(q venue_inquiries, p_start timestamptz, p_end timestamptz) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not desk_only() then return; end if;
  if coalesce(q.price, case when q.kind = 'sauna' then q.quote end) is null then raise exception 'Ten wynajem nie ma jeszcze ceny. Najpierw wpisuje ją właściciel.' using errcode = '42501'; end if;
  perform desk_rental_too_long(p_start, p_end, case when q.kind = 'sauna' then greatest(desk_rental_hours(q.packages), upper(q.wanted) - lower(q.wanted)) else interval '1 day' end);
end;
$$;
revoke all on function desk_check_accept(venue_inquiries, timestamptz, timestamptz) from public, anon, authenticated;

-- Changing: q before, n after. More people, other items or more besoms cost what the price list says; a price set by the owner is not
-- recounted, so then only the owner changes what it was for.
create or replace function desk_rental_after(q venue_inquiries, n venue_inquiries) returns venue_inquiries
language plpgsql stable security definer set search_path = public as $$
declare
  v_quote jsonb;
  v_most interval := greatest(desk_rental_hours(q.packages), upper(q.wanted) - lower(q.wanted));
begin
  if not desk_only() then return n; end if;
  if (n.people, n.whisks, n.packages) is distinct from (q.people, q.whisks, q.packages) then
    if q.kind <> 'sauna' or q.price is distinct from q.quote then
      raise exception 'Cenę tego wynajmu ustalił właściciel, więc liczbę osób i zamówione rzeczy też zmienia właściciel.' using errcode = '42501';
    end if;
    v_quote := rental_quote((select array_agg(e->>'key') from jsonb_array_elements(n.packages) e), n.people, n.whisks);
    n.packages := v_quote->'items';
    n.quote := (v_quote->>'total')::numeric;
    n.price := n.quote;
    if desk_rental_hours(n.packages) < desk_rental_hours(q.packages) then v_most := desk_rental_hours(n.packages); else v_most := greatest(v_most, desk_rental_hours(n.packages)); end if;
  end if;
  perform desk_rental_too_long(lower(n.wanted), upper(n.wanted), v_most);
  return n;
end;
$$;
revoke all on function desk_rental_after(venue_inquiries, venue_inquiries) from public, anon, authenticated;

select pg_temp.patch('admin_update_inquiry(uuid, jsonb)',
  $x$perform assert_owner();$x$, $x$perform assert_desk();
  perform desk_no_price(p ?| array['price', 'ownerNote']);
  perform desk_not_own_rental(p_id);$x$);
select pg_temp.patch('admin_accept_inquiry(uuid, timestamp with time zone, timestamp with time zone, numeric, text, boolean)',
  $x$perform assert_owner();$x$, $x$perform assert_desk();
  perform desk_no_price(p_price is not null);
  perform desk_not_own_rental(p_id);$x$,
  $x$  v_during := tstzrange(p_start, p_end, '[)');$x$, $x$  perform desk_check_accept(q, p_start, p_end);
  v_during := tstzrange(p_start, p_end, '[)');$x$);
select pg_temp.patch('admin_add_rental(jsonb)',
  $x$perform assert_owner();$x$, $x$perform assert_desk();
  perform desk_no_price(nullif(btrim(coalesce(p->>'price', '')), '') is not null);$x$,
  $x$  v_quote := rental_quote(v_keys, v_people, v_whisks);$x$, $x$  v_quote := rental_quote(v_keys, v_people, v_whisks);
  if desk_only() then perform desk_rental_too_long(v_start, v_end, make_interval(hours => (v_quote->>'hours')::int)); end if;$x$);
select pg_temp.patch('admin_edit_rental(uuid, jsonb)',
  $x$perform assert_owner();$x$, $x$perform assert_desk();
  perform desk_no_price(p ? 'price');
  perform desk_not_own_rental(p_id);
  if p ? 'phone' and desk_only() and not desk_can('phones') then raise exception 'Telefon klienta jest ukryty, więc zmienia go tylko właściciel.' using errcode = '42501'; end if;$x$,
  $x$    n.contact_name := btrim(coalesce(p->>'name', ''));$x$, $x$    n.contact_name := coalesce(desk_keep(btrim(coalesce(p->>'name', '')), q.contact_name), '');$x$,
  $x$  n.wanted := tstzrange(v_start, v_end, '[)');$x$, $x$  n.wanted := tstzrange(v_start, v_end, '[)');
  n := desk_rental_after(q, n);$x$);
select pg_temp.patch('admin_cancel_rental(uuid, text, boolean)',
  $x$perform assert_owner();$x$, $x$perform assert_desk();
  perform desk_not_own_rental(p_id);
  if desk_only() and exists (select 1 from venue_inquiries i join bookings b on b.id = i.booking_id where i.id = p_id and (b.settled_at is not null or upper(i.wanted) <= now())) then
    raise exception 'Rozliczony albo zakończony wynajem odwołuje tylko właściciel.' using errcode = '42501';
  end if;$x$);

-- =====================================================================
-- 11. Reports: only with the switch
select pg_temp.patch('admin_report(date, date)',
  $x$perform assert_owner();$x$, $x$perform assert_desk('reports');$x$);
