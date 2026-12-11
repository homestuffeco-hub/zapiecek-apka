// Supabase Edge Function `send-sms` — sends login codes by SMS.
// Called ONLY by the database (auth_send_sms hook → pg_net) with header x-sync-secret (Vault secret
// `calendar_sync_secret`, checked through RPC calendar_check_secret). Deployed without JWT verification.
// Function secrets (Supabase → Edge Functions → Secrets):
//   SMSGATE_USERNAME, SMSGATE_PASSWORD — from the "SMS Gateway for Android" app on the Zapiecek phone (cloud mode)
//   SMSAPI_TOKEN (optional) — paid fallback when the phone does not respond; SMSAPI_FROM (optional sender name)
import { handle } from './sms.ts';

const URL = Deno.env.get('SUPABASE_URL') ?? 'https://giqiqimtvrnkifsvnvrv.supabase.co';
// Publishable key — public by design (same as in the app); only used to ask the DB about the secret.
const PUBLIC_KEY = 'sb_publishable_-Thwssx-SNscdpjUXxMH-w_h2I0bcsb';
let lastOk = '';

async function checkSecret(secret: string): Promise<boolean> {
  if (secret.length < 32) return false;
  if (secret === lastOk) return true;
  const res = await fetch(`${URL}/rest/v1/rpc/calendar_check_secret`, {
    method: 'POST',
    headers: { apikey: PUBLIC_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_secret: secret }),
  });
  const ok = res.ok && (await res.json()) === true;
  if (ok) lastOk = secret;
  return ok;
}

const clean = (v: string | undefined) => v?.trim().replace(/^["']|["']$/g, '') || undefined;

Deno.serve((req) => handle(req, {
  fetch,
  checkSecret,
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  env: {
    smsgateUser: clean(Deno.env.get('SMSGATE_USERNAME')),
    smsgatePass: clean(Deno.env.get('SMSGATE_PASSWORD')),
    smsgateUrl: clean(Deno.env.get('SMSGATE_URL')),
    smsapiToken: clean(Deno.env.get('SMSAPI_TOKEN')),
    smsapiFrom: clean(Deno.env.get('SMSAPI_FROM')),
  },
}));
