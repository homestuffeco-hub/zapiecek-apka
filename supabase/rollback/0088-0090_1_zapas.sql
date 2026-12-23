-- Przed wgraniem 0088–0090: zapas funkcji, wyzwalaczy i ograniczeń w schemacie, którego API nie pokazuje.
-- Nic nie zmienia w działaniu aplikacji. Cofnięcie: 0088-0090_2_cofnij.sql. Po tygodniu bez kłopotów: drop schema zapas cascade; (za zgodą).
-- Puszczać tuż przed pierwszą częścią 0088, przez apply_migration pod nazwą 0088_0090_zapas. Do końca wgrywania nie wgrywać nic innego.
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'sessions' and column_name = 'moved_at')
     or not (massage_rules() ? 'cancelEnforce') or (massage_rules()->'cancelHours') is distinct from 'null'::jsonb and not exists (select 1 from locations where settings->'massage' ? 'cancelHours') then
    raise exception 'Część 0088 jest już w bazie: na zapas starych funkcji za późno.';
  end if;
end $$;
create schema zapas;
revoke all on schema zapas from public, anon, authenticated;
create table zapas.migracje (version text primary key);
do $$ begin
  if to_regclass('supabase_migrations.schema_migrations') is not null then execute 'insert into zapas.migracje select version from supabase_migrations.schema_migrations'; end if;
end $$;
create table zapas.funkcje as
  select format('public.%I(%s)', p.proname, pg_get_function_identity_arguments(p.oid)) as sig, pg_get_functiondef(p.oid) as def,
         array(select distinct case x.grantee when 0 then 'public' else x.grantee::regrole::text end from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x where x.grantee <> p.proowner) as role
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e');
create table zapas.wyzwalacze as
  select t.tgrelid::regclass::text as tab, t.tgname::text as nazwa from pg_trigger t join pg_class c on c.oid = t.tgrelid
   where not t.tgisinternal and c.relnamespace in ('public'::regnamespace, 'auth'::regnamespace);
create table zapas.ograniczenia as
  select conrelid::regclass::text as tab, conname::text as nazwa, pg_get_constraintdef(oid) as def from pg_constraint
   where connamespace = 'public'::regnamespace and conrelid <> 0 and contype in ('f', 'c');