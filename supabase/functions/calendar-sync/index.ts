// Supabase Edge Function `calendar-sync` — pośrednik między bazą a Google Calendar.
// Sekret (Supabase → Edge Functions → Secrets): GOOGLE_SA_KEY — klucz JSON konta usługi Google.
// Wołająca baza podaje nagłówek x-sync-secret; funkcja sprawdza go w bazie (RPC calendar_check_secret) —
// sam sekret zna tylko baza (Vault). Wdrażana bez weryfikacji JWT.
import { handle } from './sync.ts';

const URL = Deno.env.get('SUPABASE_URL') ?? 'https://giqiqimtvrnkifsvnvrv.supabase.co';
// Klucz publiczny (publishable) — jawny z założenia, ten sam co w aplikacji.
const KEY = 'sb_publishable_-Thwssx-SNscdpjUXxMH-w_h2I0bcsb';
let lastOk = '';

async function checkSecret(secret: string): Promise<boolean> {
  if (secret === lastOk) return true;
  const res = await fetch(`${URL}/rest/v1/rpc/calendar_check_secret`, {
    method: 'POST',
    headers: { apikey: KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_secret: secret }),
  });
  const ok = res.ok && (await res.json()) === true;
  if (ok) lastOk = secret;
  return ok;
}

Deno.serve((req) => handle(req, { saKey: Deno.env.get('GOOGLE_SA_KEY'), checkSecret }));
