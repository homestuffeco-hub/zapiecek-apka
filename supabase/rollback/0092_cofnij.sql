-- Cofa 0092 (pytanie o wizytę przed końcem 14 dni na zwrot). Wszystko albo nic. Puszczać przez apply_migration pod nazwą 0092_cofnij.
-- Nowa aplikacja działa dalej: bez earlyUntil o nic nie pyta.
-- Zapisane już potwierdzenia klientów to dowód, więc kolumna z choć jedną datą zostaje. Znika tylko pusta. Potem 0092 można wgrać jeszcze raz.
do $do$
declare
  r record;
  d text;
begin
  for i in 1..200 loop
    begin lock table vouchers, passes in access exclusive mode nowait; exit; exception when lock_not_available then
      if i = 200 then raise exception 'Baza jest zajęta. Spróbuj jeszcze raz.'; end if;
      perform pg_sleep(0.05);
    end;
  end loop;

  for r in select * from (values
    ('pass_json(passes, boolean)', $x$'earlyUntil', case when not p_owner then early_until(p.source, p.paid_at, p.early_consent_at) end, 'earlyAt', case when p_owner then p.early_consent_at end,
    'createdAt', p.created_at,$x$, $x$'createdAt', p.created_at,$x$),
    ('voucher_json(vouchers, boolean)', $x$'earlyUntil', case when not p_owner then early_until(v.source, v.paid_at, v.early_consent_at) end, 'earlyAt', case when p_owner then v.early_consent_at end,
    'createdAt', v.created_at,$x$, $x$'createdAt', v.created_at,$x$)) t(fn, now_text, old_text)
  loop
    d := replace(pg_get_functiondef(r.fn::regprocedure), E'\r', '');
    r.now_text := replace(r.now_text, E'\r', '');
    if (length(d) - length(replace(d, r.now_text, ''))) / length(r.now_text) <> 1 then
      raise exception 'Funkcja % wygląda inaczej niż po 0092. Nic nie zmieniono.', r.fn;
    end if;
    execute replace(d, r.now_text, r.old_text);
  end loop;

  drop function confirm_early_use(uuid);
  drop function early_until(text, timestamptz, timestamptz);
  drop function is_day_off(date);

  if not exists (select 1 from vouchers where early_consent_at is not null) then alter table vouchers drop column early_consent_at; end if;
  if not exists (select 1 from passes where early_consent_at is not null) then alter table passes drop column early_consent_at; end if;
end $do$;
