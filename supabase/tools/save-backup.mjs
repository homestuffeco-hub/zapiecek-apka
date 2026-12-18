// Save an off-site copy of the live database and photos on this computer.
// 1. Run through the Supabase connector (the result is large, so it lands in a file on disk, never in the chat):
//    with b as materialized (select backup_export() d) select d, encode(sha256(convert_to(d,'UTF8')),'hex') as sha from b
// 2. node supabase/tools/save-backup.mjs <that result file> <folder, e.g. ..\kopie-bazy>
// The text is stored exactly as the database produced it: the checksum comes from the database. Prints no client data.
import { readFileSync, writeFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import path from 'node:path';

const [src, dir] = process.argv.slice(2);
if (!src || !dir || !existsSync(dir)) { console.error('Usage: node save-backup.mjs <connector result file> <existing folder>'); process.exit(2); }
const sha = (x) => createHash('sha256').update(x).digest('hex');
let text = readFileSync(src, 'utf8');
try { const o = JSON.parse(text); if (typeof o.result === 'string') text = o.result; } catch { /* already plain */ }
const a = text.indexOf('[{"d":'), b = text.lastIndexOf('}]');
if (a < 0 || b < a) throw new Error('No backup in this file');
const row = JSON.parse(text.slice(a, b + 2))[0];
if (sha(Buffer.from(row.d, 'utf8')) !== row.sha) throw new Error('Checksum differs from the database: nothing saved');
const data = JSON.parse(row.d);
const when = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw', dateStyle: 'short', timeStyle: 'short' }).format(new Date(data.createdAt)).replace(' ', '-').replace(':', '');
const out = path.join(dir, `zapiecek-baza-${when}.json.gz`);
if (existsSync(out)) throw new Error(`${out} already exists: nothing overwritten`);
const gz = gzipSync(Buffer.from(row.d, 'utf8'), { level: 9 });
writeFileSync(out, gz);
if (sha(gunzipSync(readFileSync(out))) !== row.sha) throw new Error('The saved file is damaged');
console.log(`saved ${out}\nbytes ${gz.length}, file sha256 ${sha(gz)}`);

// photos: the bucket is public, the list comes from the backup; existing files with the right size are kept
const photos = path.join(dir, 'zdjecia');
let got = 0, have = 0; const missing = [];
for (const f of data.files ?? []) {
  const to = path.resolve(photos, ...f.name.split('/'));
  if (!to.startsWith(path.resolve(photos) + path.sep)) { missing.push(f.name); continue; }
  if (existsSync(to) && statSync(to).size === Number(f.bytes)) { have++; continue; }
  const res = await fetch(`https://giqiqimtvrnkifsvnvrv.supabase.co/storage/v1/object/public/media/${f.name.split('/').map(encodeURIComponent).join('/')}`);
  const body = res.ok ? Buffer.from(await res.arrayBuffer()) : null;
  if (!body || body.length !== Number(f.bytes)) { missing.push(f.name); continue; }
  mkdirSync(path.dirname(to), { recursive: true });
  writeFileSync(to, body); got++;
}
console.log(`photos: ${data.files?.length ?? 0} listed, downloaded ${got}, already here ${have}, failed ${missing.length}${missing.length ? ': ' + missing.join(', ') : ''}`);
process.exit(missing.length ? 1 : 0);
