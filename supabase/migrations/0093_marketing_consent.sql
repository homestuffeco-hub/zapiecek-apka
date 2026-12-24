-- The switch "Wiadomości od Zapiecka" really stops marketing, and settled forum reports are erased after 12 months.
-- Found by the check of the documents on 23.12.2026 (0_SPIS.md, 7b): the app did something else than the privacy policy says.
-- 1. With the consent off, campaigns still went to the inbox in the app, and the request for a review and the birthday wishes did not look
--    at the consent at all. The policy (points 8 and 12): "od razu przestaniemy go wysyłać, także do skrzynki w aplikacji".
--    Now such a person gets none of them. Unchanged: visit reminders, the waitlist, vouchers and passes about to expire, important
--    information (topic "info") and the birthday gift itself - only the wishes are not sent.
-- 2. The policy (point 9) promises to keep forum reports up to 12 months after they are settled. The nightly job zapiecek-erase does it now.
-- Consents themselves and their default value are not touched here. Old apps work without an update: admin_push_audience keeps all its keys
-- ("pushOff" is now always 0, these people are counted in "optedOut", which the owner's screen already shows).
--
-- Changed: push_recipients (0012), review_run_requests (0076), loyalty_run (0076), erase_due_inquiries (0064, 0089).
-- New, internal: marketing_ok, erase_old_reports. Undo: supabase/rollback/0093_cofnij.sql.
--
-- Functions are changed in place, like in 0089: each text must occur exactly once, otherwise the migration stops.
create or replace function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $f$
declare
  d text := replace(pg_get_functiondef(p_fn), E'\r', '');
  v_old text := replace(p_old, E'\r', '');
begin
  if (length(d) - length(replace(d, v_old, ''))) / length(v_old) <> 1 then raise exception 'patch %: text not found exactly once: %', p_fn, p_old; end if;
  execute replace(d, v_old, replace(p_new, E'\r', ''));
end $f$;

-- =====================================================================
-- 1. Marketing only with the consent
-- The latest entry decides; no entry = on, as before (the default is a separate decision).
create or replace function marketing_ok(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select c.granted from consents c where c.user_id = p_user and c.kind = 'marketing_push'
                   order by c.created_at desc, c.id desc limit 1), true);
$$;
revoke all on function marketing_ok(uuid) from public, anon, authenticated;

select pg_temp.patch('push_recipients(text, text)', $x$         case p_topic
           when 'events' then coalesce(np.events, true)$x$, $x$         (p_topic = 'info' or marketing_ok(a.id)) and case p_topic
           when 'events' then coalesce(np.events, true)$x$);
-- without the consent "wants" is already false, so the way of delivery does not look at it any more
select pg_temp.patch('push_recipients(text, text)', $x$              when p_topic <> 'info' and not x.push_ok then 'inbox'
$x$, '');
select pg_temp.patch('push_recipients(text, text)', $x$              when p_topic <> 'info' and not x.push_ok then 'powiadomienia wyłączone'
$x$, '');
select pg_temp.patch('push_recipients(text, text)', $x$    coalesce((select c.granted from consents c where c.user_id = a.id and c.kind = 'marketing_push'
              order by c.created_at desc, c.id desc limit 1), true) as push_ok,
$x$, '');

select pg_temp.patch('review_run_requests()', $x$      and coalesce(np.nudges, true)
$x$, $x$      and coalesce(np.nudges, true) and marketing_ok(e.client_id)
$x$);

select pg_temp.patch('loyalty_run()', $x$      continue when v_id is null;
$x$, $x$      continue when v_id is null;
      n_bday := n_bday + 1;
      continue when not marketing_ok(r.id); -- the gift stays, only the wishes are not sent
$x$);
select pg_temp.patch('loyalty_run()', $x$extract(year from v_today));
      n_bday := n_bday + 1;
$x$, $x$extract(year from v_today));
$x$);

-- =====================================================================
-- 2. Forum reports: 12 months after they are settled
create or replace function erase_old_reports() returns void
language sql security definer set search_path = public as $$
  delete from forum_reports where resolved_at < now() - interval '12 months';
$$;
revoke all on function erase_old_reports() from public, anon, authenticated;

select pg_temp.patch('erase_due_inquiries()', $x$  perform erase_old_senders();
$x$, $x$  perform erase_old_senders();
  perform erase_old_reports();
$x$);
