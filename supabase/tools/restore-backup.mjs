// Restore a database backup (zapiecek-baza-….json.gz) and prove that it is complete.
//   node supabase/tools/restore-backup.mjs <backup.json.gz> [--psql <psql.exe>] [--out restore.sql] [--schema 0052] [--keep]
// Always: builds a throwaway LOCAL database from supabase/migrations, loads the backup, compares every row, checks links and counters, runs newer migrations.
// --out also writes the SQL for a real, EMPTY Supabase project (contains client data: keep it out of git and delete it afterwards).
// The SQL needs no superuser: Supabase does not allow session_replication_role, so tables are loaded in the order of their links.
// Prints counts and table names only, never client data. Server: PGHOST/PGPORT/PGUSER (default localhost:5499, postgres).
import { spawn } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const argv = process.argv.slice(2);
const opt = (n) => { const i = argv.indexOf(n); return i < 0 ? null : argv.splice(i, 2)[1]; };
const PSQL = opt('--psql') ?? 'psql', OUT = opt('--out'), SCHEMA = opt('--schema');
const keep = argv.includes('--keep');
const file = argv.find((a) => !a.startsWith('--'));
if (!file) { console.error('Usage: node restore-backup.mjs <backup.json.gz> [--psql path] [--out file.sql] [--schema 0052] [--keep]'); process.exit(2); }
const cwd = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DB = 'zapiecek_restore_drill';
const env = { PGHOST: 'localhost', PGPORT: '5499', PGUSER: 'postgres', ...process.env, PGCLIENTENCODING: 'UTF8', PGTZ: 'UTC', PGOPTIONS: '-c client_min_messages=warning' };
if (!['localhost', '127.0.0.1'].includes(env.PGHOST)) { console.error('The drill runs only on a local server.'); process.exit(2); }

const psql = (args, sql = '') => new Promise((res, rej) => {
  const p = spawn(PSQL, ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', ...args], { cwd, env });
  let out = '', err = '';
  p.on('error', rej);
  p.stdout.setEncoding('utf8').on('data', (d) => out += d); p.stderr.setEncoding('utf8').on('data', (d) => err += d);
  p.stdin.on('error', () => {}); p.on('close', (code) => res({ code, out: out.replace(/\r/g, '').trim(), err })); p.stdin.end(sql);
});
// keep row contents out of the error text
const safe = (e) => e.split('\n').filter((l) => /ERROR/.test(l)).map((l) => l.slice(0, 240)).join(' | ');
const must = async (args, sql, what) => { const r = await psql(args, sql); if (r.code) throw new Error(`${what}: ${safe(r.err)}`); return r.out; };
const lit = (v) => { const s = JSON.stringify(v); let t = 'bk'; while (s.includes(`$${t}$`)) t += 'x'; return `$${t}$${s}$${t}$::jsonb`; };
const id = (n) => `"${n.replaceAll('"', '""')}"`;
const canon = (v) => Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])])) : v;

const raw = gunzipSync(readFileSync(file)).toString('utf8');
const b = JSON.parse(raw);
if (!/^zapiecek-backup-\d$/.test(b.format)) throw new Error('Not a Zapiecek backup');
console.log(`${path.basename(file)}: ${b.format}, ${b.createdAt}, sha256 ${createHash('sha256').update(raw).digest('hex')}`);
console.log(`tables ${Object.keys(b.tables).length}, rows ${Object.values(b.tables).reduce((n, r) => n + r.length, 0)}, accounts ${b.authUsers.length}, photos listed ${b.files?.length ?? 'no list'}`);
const files = readdirSync(path.join(cwd, 'migrations')).filter((f) => f.endsWith('.sql')).sort();
// schema from the day of the backup: names are stored since format 2, older files need --schema
const upto = SCHEMA ?? (b.migrationNames ?? []).map((n) => n.slice(0, 4)).filter((n) => /^\d{4}$/.test(n)).sort().at(-1) ?? files.at(-1).slice(0, 4);
const old = files.filter((f) => f.slice(0, 4) <= upto), newer = files.filter((f) => f.slice(0, 4) > upto);
console.log(`schema up to ${upto}: ${old.length} migrations, newer: ${newer.length}`);

let failed = 0; const bad = (m) => { failed++; console.log('PROBLEM ' + m); };
const D = ['-d', DB], json = async (sql, what) => JSON.parse(await must(D, sql, what));
try {
  await must(['-d', 'postgres'], `drop database if exists ${DB};\ncreate database ${DB};`, 'create');
  const run = (list, what) => must([...D, ...list.flatMap((f) => ['-f', f])], '', what);
  await run(['tests/auth_shim.sql', 'tests/grants.sql', ...old.map((f) => 'migrations/' + f)], 'schema');
  const have = await json(`select jsonb_agg(relname order by relname) from pg_class where relnamespace='public'::regnamespace and relkind='r';`, 'tables');
  const skip = ['push_requests', 'calendar_requests', 'signup_attempts', 'voucher_claim_attempts', 'backup_runs'];
  for (const t of Object.keys(b.tables)) if (!have.includes(t)) bad(`table ${t} is only in the backup`);
  for (const t of have) if (!b.tables[t] && !skip.includes(t)) console.log(`note: table ${t} is not in this backup (added later?)`);
  const gen = await json(`select coalesce(jsonb_agg(attrelid::regclass::text || '.' || attname), '[]') from pg_attribute where attgenerated <> '' and attrelid in (select oid from pg_class where relnamespace='public'::regnamespace);`, 'generated');
  const fks = await json(`select jsonb_agg(jsonb_build_object('n', conname, 't', conrelid::regclass::text, 'f', confrelid::regclass::text,
    'a', (select jsonb_agg(attname order by o) from unnest(conkey) with ordinality k(n,o) join pg_attribute on attrelid=conrelid and attnum=n),
    'b', (select jsonb_agg(attname order by o) from unnest(confkey) with ordinality k(n,o) join pg_attribute on attrelid=confrelid and attnum=n))) from pg_constraint where contype='f' and connamespace='public'::regnamespace;`, 'links');
  const seqs = await json(`select coalesce(jsonb_agg(jsonb_build_object('s', s.relname, 't', d.refobjid::regclass::text, 'c', a.attname)), '[]') from pg_class s join pg_depend d on d.objid=s.oid and d.deptype in ('a','i') and d.refclassid='pg_class'::regclass join pg_attribute a on a.attrelid=d.refobjid and a.attnum=d.refobjsubid where s.relkind='S' and s.relnamespace='public'::regnamespace;`, 'counters');

  // parents first; a table linking to itself is fine (checked at the end of one insert)
  const order = [], left = new Set(have);
  while (left.size) {
    const free = [...left].filter((t) => !fks.some((k) => k.t === t && k.f !== t && left.has(k.f)));
    if (!free.length) throw new Error('circular links: ' + [...left].join(', '));
    free.forEach((t) => { order.push(t); left.delete(t); });
  }

  let sql = `begin;\nset local timezone = 'UTC';\n-- 1. accounts. Triggers on auth.users create profiles and welcome gifts: step 2 clears them.\n`;
  sql += `insert into auth.users (instance_id, id, aud, role, email, phone, email_confirmed_at, created_at, updated_at, last_sign_in_at, raw_app_meta_data, raw_user_meta_data, confirmation_token, recovery_token, email_change_token_new, email_change)
  select '00000000-0000-0000-0000-000000000000', (x->>'id')::uuid, 'authenticated', 'authenticated', x->>'email', x->>'phone', (x->>'emailConfirmedAt')::timestamptz, (x->>'createdAt')::timestamptz, now(), (x->>'lastSignInAt')::timestamptz,
         (select jsonb_build_object('provider', min(i->>'provider'), 'providers', jsonb_agg(distinct i->>'provider')) from jsonb_array_elements(${lit(b.authIdentities)}) i where i->>'userId' = x->>'id'), x->'meta', '', '', '', ''
    from jsonb_array_elements(${lit(b.authUsers)}) x;\n`;
  const identities = `insert into auth.identities (id, user_id, provider, provider_id, identity_data, created_at, updated_at)
  select gen_random_uuid(), (x->>'userId')::uuid, x->>'provider', x->>'providerId', jsonb_build_object('sub', x->>'providerId', 'email', x->>'email', 'email_verified', true), (x->>'createdAt')::timestamptz, now()
    from jsonb_array_elements(${lit(b.authIdentities)}) x;\n`;
  sql += `/*identities*/${identities}`;
  sql += `-- 2. data: own triggers off (no notifications), parents before children\n`;
  sql += have.map((t) => `alter table public.${id(t)} disable trigger user;`).join('\n') + `\ntruncate ${have.map((t) => 'public.' + id(t)).join(', ')};\n`;
  for (const t of order) {
    const rows = b.tables[t];
    if (!rows?.length) continue;
    const cols = [...new Set(rows.flatMap(Object.keys))].filter((c) => !gen.includes(`${t}.${c}`)).map(id).join(', ');
    sql += `insert into public.${id(t)} (${cols}) overriding system value select ${cols} from jsonb_populate_recordset(null::public.${id(t)}, ${lit(rows)});\n`;
  }
  sql += `-- 3. counters: the saved value, never below the data\n`;
  sql += seqs.map((s) => { const v = b.sequences?.[s.s]; return `select setval('public.${id(s.s)}', greatest(coalesce((select max(${id(s.c)}) from public.${id(s.t)}), 0), ${v ?? 0}, (select min_value from pg_sequences where schemaname='public' and sequencename='${s.s}')), ${v != null} or exists (select 1 from public.${id(s.t)}));`; }).join('\n');
  sql += '\n' + have.map((t) => `alter table public.${id(t)} enable trigger user;`).join('\n') + '\ncommit;\n';

  // the local auth stand-in adds an identity by itself; Supabase does not
  await must(D, 'alter table auth.users disable trigger shim_identity;\n' + sql, 'load');
  console.log(`loaded ${order.length} tables in link order`);

  let same = 0;
  for (const [t, rows] of Object.entries(b.tables)) {
    if (!have.includes(t)) continue;
    const got = await json(`select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from public.${id(t)} t;`, 'read ' + t);
    const known = new Set(rows.flatMap(Object.keys)); // columns added after the backup are not a difference
    const key = (list) => list.map((r) => JSON.stringify(canon(Object.fromEntries(Object.entries(r).filter(([k]) => known.has(k)))))).sort();
    const x = key(rows), y = key(got);
    if (x.length === y.length && x.every((v, i) => v === y[i])) same++; else bad(`table ${t} differs: ${x.length} rows in the backup, ${y.length} restored`);
  }
  console.log(`tables identical to the backup: ${same} of ${Object.keys(b.tables).length}`);
  const acc = await json(`select jsonb_build_object('u', (select count(*) from auth.users), 'i', (select count(*) from auth.identities), 'p', (select count(*) from auth.users u where not exists (select 1 from profiles p where p.id = u.id)));`, 'accounts');
  if (acc.u !== b.authUsers.length || acc.i !== b.authIdentities.length || acc.p) bad('accounts differ from the backup'); else console.log(`accounts ${acc.u}, login methods ${acc.i}: ok`);
  const behind = await must(D, seqs.map((s) => `select '${s.t}.${s.c}' from public.${id(s.s)} q where case when q.is_called then q.last_value + 1 else q.last_value end <= (select max(${id(s.c)}) from public.${id(s.t)});`).join('\n'), 'counter check');
  if (behind) bad('counters behind the data: ' + behind.replace(/\n/g, ', ')); else console.log(`counters: ${seqs.length} ok`);
  const off = await must(D, `select count(*) from pg_trigger where not tgisinternal and tgenabled <> 'O' and tgrelid in (select oid from pg_class where relnamespace='public'::regnamespace);`, 'triggers');
  if (off !== '0') bad(`${off} triggers left switched off`);
  if (newer.length) { await run(newer.map((f) => 'migrations/' + f), 'newer migrations'); console.log(`newer migrations on the restored data: ${newer.length} ok`); }
  console.log('app functions: ' + await must(D, `select format('masażyści %s, masaże %s, wydarzenia %s, właściciele %s, rezerwacje %s', jsonb_array_length(app_catalog(false)->'therapists'), jsonb_array_length(app_catalog(false)->'services'), jsonb_array_length(app_events(false)->'events'), (select count(*) from profiles where role='admin'), (select count(*) from bookings));`, 'app functions'));
  if (OUT && !failed) { writeFileSync(OUT, sql.replace('/*identities*/', '')); console.log('SQL for an empty project: ' + OUT); }
} catch (e) { bad(e.message); } finally {
  if (!keep) await psql(['-d', 'postgres'], `drop database if exists ${DB};`).catch(() => {});
}
console.log(failed ? `RESULT: ${failed} problem(s)` : 'RESULT: backup restores completely');
process.exit(failed ? 1 : 0);
