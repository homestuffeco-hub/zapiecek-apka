-- Cofa 0088–0090 do stanu z 0088-0090_1_zapas.sql, także gdy wgrywanie stanęło w połowie. Wszystko albo nic, można puścić drugi raz.
-- NIE wgrywać zamiast tego starych migracji: cztery funkcje mają nowe parametry, więc stara i nowa stanęłyby obok siebie i nikt nie odwołałby wizyty.
-- Gdy telefony mają już nową aplikację, najpierw cofnąć aktualizację (update:rollback), dopiero potem bazę.
-- Puszczać przez apply_migration pod nazwą 0088_0090_cofnij. Lista migracji dalej pokazuje potem 0088–0090 jako wgrane: to tylko historia.
-- Zostają puste, nieużywane kolumny i cztery indeksy (0088–0090 da się potem wgrać ponownie) oraz to, co klienci zrobili w międzyczasie.
-- Potem puścić osobno zapytanie z końca pliku. Pokazuje masaże, których czas zdjęto z cennika, choć ktoś ma na niego bon albo karnet: do ponownego
-- wgrania 0090 nie zapisywać ich w Panelu, bo stara wersja skasuje ten czas i bon będzie ważny na dowolny.
do $$
declare r record; x text; v_later text; v_roles text; n_f int := 0; n_d int := 0; n_t int := 0; n_c int := 0;
begin
  if to_regclass('zapas.funkcje') is null then raise exception 'Nie ma zapasu starych funkcji (0088-0090_1_zapas.sql).'; end if;
  -- inna migracja wgrana po zapasie (0092 i dalsze) też byłaby cofnięta
  if to_regclass('supabase_migrations.schema_migrations') is not null then
    execute $q$select string_agg(name, ', ' order by version) from supabase_migrations.schema_migrations m
      where not exists (select 1 from zapas.migracje z where z.version = m.version) and name !~ '^(0088|0089|0090)' and name !~* 'cofnij|zapas'$q$ into v_later;
    if v_later is not null then raise exception 'Po zapasie wgrano jeszcze: %. Najpierw trzeba zdecydować, co z nimi.', v_later; end if;
  end if;
  for i in 1..200 loop
    begin
      lock table sessions, bookings, vouchers, voucher_offers, voucher_redemptions, passes, pass_offers, pass_uses, promotions, services, service_variants in access exclusive mode nowait;
      lock table auth.users in access exclusive mode nowait;
      exit;
    exception when lock_not_available then
      if i = 200 then raise exception 'Baza jest zajęta. Spróbuj jeszcze raz.'; end if;
      perform pg_sleep(0.05);
    end;
  end loop;

  for r in select t.tgname, t.tgrelid::regclass::text as tab from pg_trigger t join pg_class c on c.oid = t.tgrelid
            where not t.tgisinternal and c.relnamespace in ('public'::regnamespace, 'auth'::regnamespace)
              and not exists (select 1 from zapas.wyzwalacze z where z.tab = t.tgrelid::regclass::text and z.nazwa = t.tgname) loop
    begin
      execute format('drop trigger %I on %s', r.tgname, r.tab); n_t := n_t + 1;
    exception when insufficient_privilege then -- auth.users należy do Supabase; dziś wolno nam usunąć tam swój wyzwalacz (supautils.drop_trigger_grants)
      raise notice 'zostaje wyzwalacz % na % (nieszkodliwy)', r.tgname, r.tab;
    end;
  end loop;

  for r in select format('public.%I(%s)', p.proname, pg_get_function_identity_arguments(p.oid)) as sig, p.oid::regprocedure::text as fn from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
              and not exists (select 1 from pg_trigger t where t.tgfoid = p.oid)
              and not exists (select 1 from zapas.funkcje z where z.sig = format('public.%I(%s)', p.proname, pg_get_function_identity_arguments(p.oid))) loop
    execute 'drop function ' || r.fn; n_d := n_d + 1;
  end loop;

  for r in select z.*, p.oid is null as nowa from zapas.funkcje z
             left join pg_proc p on p.pronamespace = 'public'::regnamespace and z.sig = format('public.%I(%s)', p.proname, pg_get_function_identity_arguments(p.oid))
            where p.oid is null or pg_get_functiondef(p.oid) <> z.def loop
    execute r.def; n_f := n_f + 1;
    if r.nowa then
      select string_agg(quote_ident(rolname), ', ') into v_roles from pg_roles where rolname in ('anon', 'authenticated', 'service_role');
      execute format('revoke all on function %s from public%s', r.sig, coalesce(', ' || v_roles, ''));
      foreach x in array r.role loop execute format('grant execute on function %s to %s', r.sig, x); end loop;
    end if;
  end loop;

  for r in select c.conrelid::regclass::text as tab, c.conname, z.def from pg_constraint c left join zapas.ograniczenia z on z.tab = c.conrelid::regclass::text and z.nazwa = c.conname
            where c.connamespace = 'public'::regnamespace and c.conrelid <> 0 and c.contype in ('f', 'c') and (z.nazwa is null or z.def <> pg_get_constraintdef(c.oid)) loop
    execute format('alter table %s drop constraint %I', r.tab, r.conname) || case when r.def is null then '' else format(', add constraint %I %s', r.conname, r.def) end; n_c := n_c + 1;
  end loop;
  raise notice 'cofnięte: funkcje przywrócone %, usunięte %, wyzwalacze %, ograniczenia %', n_f, n_d, n_t, n_c;
end $$;

select s.name as masaz, v.duration_minutes as minut, count(distinct b.id) as bony, count(distinct k.id) as karnety
  from service_variants v join services s on s.id = v.service_id
  left join vouchers b on b.variant_id = v.id and b.status = 'active' left join passes k on k.variant_id = v.id and k.status = 'active'
 where not v.active group by 1, 2 having count(b.id) + count(k.id) > 0 order by 1, 2;
