-- Cofa 0093 (zgoda na promocje, zgłoszenia z forum). Wszystko albo nic. Puszczać przez apply_migration pod nazwą 0093_cofnij.
-- Skasowanych zgłoszeń z forum (załatwionych ponad 12 miesięcy temu) nie przywraca; są w nocnej kopii bazy.
do $do$
declare
  r record;
  d text;
begin
  for r in select * from (values
    ('push_recipients(text, text)', $x$(p_topic = 'info' or marketing_ok(a.id)) and case p_topic$x$, $x$case p_topic$x$),
    ('push_recipients(text, text)', $x$t.disabled_at is null) as has_app,
$x$, $x$t.disabled_at is null) as has_app,
    coalesce((select c.granted from consents c where c.user_id = a.id and c.kind = 'marketing_push'
              order by c.created_at desc, c.id desc limit 1), true) as push_ok,
$x$),
    ('push_recipients(text, text)', $x$         case when not x.has_app then 'inbox'
$x$, $x$         case when not x.has_app then 'inbox'
              when p_topic <> 'info' and not x.push_ok then 'inbox'
$x$),
    ('push_recipients(text, text)', $x$         case when not x.has_app then 'brak aplikacji na telefonie'
$x$, $x$         case when not x.has_app then 'brak aplikacji na telefonie'
              when p_topic <> 'info' and not x.push_ok then 'powiadomienia wyłączone'
$x$),
    ('review_run_requests()', $x$ and marketing_ok(e.client_id)$x$, ''),
    ('loyalty_run()', $x$      n_bday := n_bday + 1;
      continue when not marketing_ok(r.id); -- the gift stays, only the wishes are not sent
$x$, ''),
    ('loyalty_run()', $x$'bday:' || r.id || ':' || extract(year from v_today));
$x$, $x$'bday:' || r.id || ':' || extract(year from v_today));
      n_bday := n_bday + 1;
$x$),
    ('erase_due_inquiries()', $x$  perform erase_old_reports();
$x$, '')) t(fn, now_text, old_text)
  loop
    d := replace(pg_get_functiondef(r.fn::regprocedure), E'\r', '');
    r.now_text := replace(r.now_text, E'\r', '');
    if (length(d) - length(replace(d, r.now_text, ''))) / length(r.now_text) <> 1 then
      raise exception 'Funkcja % wygląda inaczej niż po 0093. Nic nie zmieniono.', r.fn;
    end if;
    execute replace(d, r.now_text, replace(r.old_text, E'\r', ''));
  end loop;
  drop function erase_old_reports();
  drop function marketing_ok(uuid);
end $do$;
