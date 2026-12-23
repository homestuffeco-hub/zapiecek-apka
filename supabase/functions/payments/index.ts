// Supabase Edge Function `payments` — online payments for vouchers and passes (PayU and Przelewy24).
//   POST /start, /check          the client's phone, with the client's own token
//   POST /refund, /status        the owner's phone, with the owner's own token
//   POST /notify/payu            PayU (signed with the second key)
//   POST /notify/p24             Przelewy24 (signed with the CRC key)
//   POST /tick                   the database every 5 minutes (header x-sync-secret, like calendar-sync)
// Deployed without JWT verification: every path checks its caller itself.
// Function secrets (Supabase → Edge Functions → Secrets), never in the repo:
//   PAYU_ENV = sandbox | production, PAYU_POS_ID, PAYU_CLIENT_ID, PAYU_CLIENT_SECRET, PAYU_SECOND_KEY
//   P24_ENV = sandbox | production, P24_MERCHANT_ID, P24_POS_ID (only when different), P24_API_KEY, P24_CRC
//   MAIL_PASSWORD = the app password of CONTACT.email (receipt.ts), the mailbox that sends the confirmations
import { p24 } from './p24.ts';
import { ForPerson, handle } from './payments.ts';
import { payu } from './payu.ts';
import { CONTACT, SITE, type Mailer } from './receipt.ts';

const URL_ = Deno.env.get('SUPABASE_URL') ?? 'https://giqiqimtvrnkifsvnvrv.supabase.co';
// Publishable key — public by design (same as in the app).
const PUBLIC_KEY = 'sb_publishable_-Thwssx-SNscdpjUXxMH-w_h2I0bcsb';
const clean = (name: string) => Deno.env.get(name)?.trim().replace(/^["']|["']$/g, '') || undefined;

function serviceKey(): string {
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (legacy) return legacy;
  try {
    const o = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}');
    const v = o.default ?? Object.values(o)[0];
    if (typeof v === 'string') return v;
  } catch { /* the next one */ }
  const one = Deno.env.get('SUPABASE_SECRET_KEY');
  if (!one) throw new Error('no-service-key');
  return one;
}

async function rpc(name: string, args: Record<string, unknown>, user: string | null): Promise<unknown> {
  const key = user ? PUBLIC_KEY : serviceKey();
  const res = await fetch(`${URL_}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${user ?? key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(15000),
  });
  if (res.ok) return res.status === 204 ? null : await res.json();
  const e = await res.json().catch(() => ({})) as { code?: string; message?: string };
  if (user && res.status === 401) throw new ForPerson('Zaloguj się ponownie i spróbuj jeszcze raz.');
  if (user && e.code === 'P0001' && e.message) throw new ForPerson(e.message);
  throw new Error(`db ${name}: ${res.status} ${e.code ?? ''} ${e.message ?? ''}`);
}

let lastOk = '';
async function checkSecret(secret: string): Promise<boolean> {
  if (secret.length < 32) return false;
  if (secret === lastOk) return true;
  const res = await fetch(`${URL_}/rest/v1/rpc/calendar_check_secret`, {
    method: 'POST',
    headers: { apikey: PUBLIC_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_secret: secret }),
  });
  const ok = res.ok && (await res.json()) === true;
  if (ok) lastOk = secret;
  return ok;
}

// Gmail over port 465 (Supabase blocks 25 and 587). The library is loaded only here: its trouble must not stop the payments.
async function mailer(): Promise<Mailer | null> {
  const user = CONTACT.email;
  const pass = clean('MAIL_PASSWORD')?.replace(/\s+/g, ''); // Google shows it in four groups
  if (!pass) return null;
  const { default: nodemailer } = await import('npm:nodemailer@11.1.0');
  const t = nodemailer.createTransport({
    host: 'smtp.gmail.com', port: 465, secure: true, pool: true, maxConnections: 1, auth: { user, pass },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000,
  });
  return {
    send: async (m) => { await t.sendMail({ from: { name: 'Sauna Zapiecek', address: user }, ...m }); },
    check: async () => { await t.verify(); },
    close: () => t.close(),
  };
}

const pages = new Map<string, { at: number; html: string }>();
async function page(path: string): Promise<string> {
  const old = pages.get(path);
  if (old && Date.now() - old.at < 600000) return old.html;
  const res = await fetch(SITE + path, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`page ${path}: ${res.status}`);
  const html = await res.text();
  pages.set(path, { at: Date.now(), html });
  return html;
}

Deno.serve((req) => handle(req, {
  rpc,
  checkSecret,
  operator: (provider) => provider === 'payu' ? payu({
    env: clean('PAYU_ENV'), posId: clean('PAYU_POS_ID'), clientId: clean('PAYU_CLIENT_ID'),
    clientSecret: clean('PAYU_CLIENT_SECRET'), secondKey: clean('PAYU_SECOND_KEY'),
  }, fetch) : provider === 'p24' ? p24({
    env: clean('P24_ENV'), merchantId: clean('P24_MERCHANT_ID'), posId: clean('P24_POS_ID'), apiKey: clean('P24_API_KEY'), crc: clean('P24_CRC'),
  }, fetch) : null,
  mailer,
  page,
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  log: (m) => console.error(m), // never keys, tokens or personal data
  returnUrl: 'https://sauna-zapiecek.expo.app/platnosc/',
  selfUrl: `${URL_}/functions/v1/payments`,
}));
