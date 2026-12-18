-- Read-only audit of the live database (one row of JSON). Catalog SELECTs only, no client data.
-- null = nothing found. Lists marked REVIEW are places to read, not findings.
select json_build_object(
-- must be null
'tables_without_rls', (select json_agg(c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('r','p') and not c.relrowsecurity),
-- must be null: the app writes only through functions (migration 0019)
'api_can_write', (select json_agg(c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('r','p','v','m','f')
     and (has_table_privilege('anon', c.oid, 'INSERT,UPDATE,DELETE') or has_table_privilege('authenticated', c.oid, 'INSERT,UPDATE,DELETE'))),
-- must be null
'definer_without_search_path', (select json_agg(p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prosecdef
     and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) x where x like 'search_path=%')),
-- REVIEW: views ignore RLS unless security_invoker = true
'views', (select json_agg(json_build_object('view', c.relname, 'options', c.reloptions)) from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('v','m')),
-- REVIEW: rows visible without a login, with the columns they expose
'public_read', (select json_agg(json_build_object('table', p.tablename, 'rule', p.qual,
     'columns', (select json_agg(a.attname order by a.attnum) from pg_attribute a
       where a.attrelid = format('%I.%I', p.schemaname, p.tablename)::regclass and a.attnum > 0 and not a.attisdropped
         and has_column_privilege('anon', a.attrelid, a.attnum, 'SELECT'))))
   from pg_policies p where p.schemaname = 'public' and p.cmd in ('SELECT','ALL') and p.roles && array['public','anon']::name[]
     and p.qual !~ 'auth\.uid|is_admin|my_provider_id'),
-- REVIEW: callable without a login
'anon_functions', (select json_agg(p.proname order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prokind = 'f' and has_function_privilege('anon', p.oid, 'EXECUTE')
     and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')),
-- REVIEW: no known caller check in the body (it may sit in a called function)
'no_visible_caller_check', (select json_agg(p.proname order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prosecdef and has_function_privilege('authenticated', p.oid, 'EXECUTE')
     and p.prosrc !~* 'auth\.uid|assert_owner|is_owner|is_admin|provider_target|provider_can_manage|my_provider_id|forum_writer|can_settle|auth\.jwt'),
-- REVIEW: text built into SQL; fine when nothing from the caller goes in
'dynamic_sql', (select json_agg(p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prokind = 'f' and p.prosrc ~* '\mexecute\s+(format|''|\w+\s*\|\|)'
     and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')),
-- REVIEW: functions that write to auth.* decide who can log in as whom
'writes_to_auth', (select json_agg(p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prokind = 'f' and p.prosrc ~* '(insert\s+into|update|delete\s+from)\s+auth\.'),
'buckets', (select json_agg(json_build_object('id', id, 'public', public, 'limit', file_size_limit, 'types', allowed_mime_types)) from storage.buckets),
'storage_rules', (select json_agg(json_build_object('rule', policyname, 'cmd', cmd, 'roles', roles, 'using', qual, 'check', with_check))
   from pg_policies where schemaname = 'storage'),
-- the app does not use Realtime: must be null
'realtime_tables', (select json_agg(schemaname || '.' || tablename) from pg_publication_tables where pubname = 'supabase_realtime'),
'last_backups', (select json_agg(x) from (select created_at, status from backup_runs order by created_at desc limit 3) x),
'cron_failed_24h', (select count(*) from cron.job_run_details where status = 'failed' and start_time > now() - interval '24 hours'),
-- password added to an account that also has Google: possible pre-registered account (see sprawdzenia.md, A1)
'password_plus_google', (select count(*) from auth.users u where coalesce(u.encrypted_password, '') <> ''
   and exists (select 1 from auth.identities i where i.user_id = u.id and i.provider in ('google','facebook'))),
'accounts_by_login', (select json_object_agg(provider, n) from (select provider, count(*) n from auth.identities group by 1) x)
) as audit;
