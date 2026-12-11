// Supabase Edge Function `backup` — nightly data backup without any human or AI copying.
// The database (pg_cron → backup_tick) POSTs { file, data } with header x-sync-secret.
// The secret is checked in the database (RPC calendar_check_secret — the same Vault secret as calendar-sync).
// The function gzips the JSON and stores it in the PRIVATE Storage bucket `backups`, keeping the newest KEEP files.
// Deployed without JWT verification (the secret header is the guard).

const URL = Deno.env.get('SUPABASE_URL') ?? 'https://giqiqimtvrnkifsvnvrv.supabase.co';
// Publishable key — public by design (same as in the app); only used to ask the DB about the secret.
const PUBLIC_KEY = 'sb_publishable_-Thwssx-SNscdpjUXxMH-w_h2I0bcsb';
const BUCKET = 'backups';
const KEEP = 35;

function serviceKey(): string | null {
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (legacy) return legacy;
  const many = Deno.env.get('SUPABASE_SECRET_KEYS');
  if (many) {
    try {
      const o = JSON.parse(many);
      const v = o.default ?? Object.values(o)[0];
      if (typeof v === 'string') return v;
    } catch { /* ignore */ }
  }
  return Deno.env.get('SUPABASE_SECRET_KEY') ?? null;
}

async function checkSecret(secret: string): Promise<boolean> {
  if (secret.length < 32) return false;
  const res = await fetch(`${URL}/rest/v1/rpc/calendar_check_secret`, {
    method: 'POST',
    headers: { apikey: PUBLIC_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_secret: secret }),
  });
  return res.ok && (await res.json()) === true;
}

async function gzip(text: string): Promise<Uint8Array> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function sha256(text: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'method' });
  if (!(await checkSecret(req.headers.get('x-sync-secret') ?? ''))) return json(401, { error: 'secret' });
  const key = serviceKey();
  if (!key) return json(500, { error: 'no-service-key' });
  const auth = { apikey: key, Authorization: `Bearer ${key}` };

  let body: { file?: string; data?: unknown };
  try { body = await req.json(); } catch { return json(400, { error: 'body' }); }
  const file = String(body.file ?? '');
  if (!/^zapiecek-baza-\d{4}-\d{2}-\d{2}(-\d{4})?\.json$/.test(file) || body.data == null) {
    return json(400, { error: 'file-or-data' });
  }
  const text = typeof body.data === 'string' ? body.data : JSON.stringify(body.data);
  const gz = await gzip(text);

  const up = await fetch(`${URL}/storage/v1/object/${BUCKET}/${file}.gz`, {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/gzip', 'x-upsert': 'true' },
    body: gz,
  });
  if (!up.ok) return json(502, { error: 'upload', status: up.status, detail: (await up.text()).slice(0, 300) });

  // Retention: keep the newest KEEP files (names sort by date).
  let removed: string[] = [];
  const list = await fetch(`${URL}/storage/v1/object/list/${BUCKET}`, {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ prefix: '', limit: 1000, sortBy: { column: 'name', order: 'desc' } }),
  });
  if (list.ok) {
    const names = ((await list.json()) as { name: string }[])
      .map((o) => o.name).filter((n) => n.startsWith('zapiecek-baza-')).sort().reverse();
    removed = names.slice(KEEP);
    if (removed.length) {
      await fetch(`${URL}/storage/v1/object/${BUCKET}`, {
        method: 'DELETE',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ prefixes: removed }),
      });
    }
  }
  return json(200, { ok: true, file: `${file}.gz`, bytes: new TextEncoder().encode(text).length, gzBytes: gz.length, sha256: await sha256(text), removed });
});
