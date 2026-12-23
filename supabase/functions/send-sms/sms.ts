// Logic of the `send-sms` Edge Function (separate file so tests can run it with a fake fetch).
// Primary: SMSGate — an Android phone with the "SMS Gateway for Android" app (cloud mode) sends the SMS from its own SIM.
// Fallback (optional): SMSAPI.pl — paid, used only when the phone does not take the message in time.

export type Env = {
  smsgateUser?: string;
  smsgatePass?: string;
  smsgateUrl?: string;      // default public cloud server
  smsapiToken?: string;     // optional fallback
  smsapiFrom?: string;      // optional registered sender name
  waitMs?: number;          // how long to wait for the phone to pick the message up
  pollMs?: number;
};
export type Deps = {
  fetch: typeof fetch;
  checkSecret: (secret: string) => Promise<boolean>;
  sleep: (ms: number) => Promise<void>;
  env: Env;
};

const SMSGATE_URL = 'https://api.sms-gate.app/3rdparty/v1';
const OK_STATES = ['Processed', 'Sent', 'Delivered'];

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

// Only Polish mobile numbers: +48 and 9 digits. Protects the SIM (and the paid fallback) from foreign/premium numbers.
export function polishNumber(raw: unknown): string | null {
  const d = String(raw ?? '').replace(/[^\d]/g, '');
  return /^48\d{9}$/.test(d) ? '+' + d : null;
}

type Attempt = { ok: boolean; via: string; id?: string; state?: string; error?: string };

async function viaSmsGate(phone: string, text: string, d: Deps): Promise<Attempt> {
  const { smsgateUser: u, smsgatePass: p } = d.env;
  if (!u || !p) return { ok: false, via: 'smsgate', error: 'not-configured' };
  const base = d.env.smsgateUrl || SMSGATE_URL;
  const auth = { Authorization: `Basic ${btoa(`${u}:${p}`)}` };
  let res: Response;
  try {
    res = await d.fetch(`${base}/messages`, {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json' },
      // ttl: a login code older than 5 minutes is useless; priority > 99 skips the app's own delays/limits
      body: JSON.stringify({ textMessage: { text }, phoneNumbers: [phone], ttl: 300, priority: 100 }),
    });
  } catch (e) {
    return { ok: false, via: 'smsgate', error: `network: ${(e as Error).message}` };
  }
  if (!res.ok) return { ok: false, via: 'smsgate', error: `http ${res.status}` };
  let msg: { id?: string; state?: string };
  try { msg = await res.json(); } catch { msg = {}; }
  const id = msg.id;
  let state = msg.state ?? 'Pending';
  if (OK_STATES.includes(state)) return { ok: true, via: 'smsgate', id, state };
  if (!id) return { ok: true, via: 'smsgate', state }; // accepted, cannot follow it

  // Wait for the phone to take it. Without a fallback there is nothing better to do than leave it queued.
  const wait = d.env.waitMs ?? 12000;
  const step = d.env.pollMs ?? 2000;
  for (let t = 0; t < wait; t += step) {
    await d.sleep(step);
    try {
      const r = await d.fetch(`${base}/messages/${id}`, { headers: auth });
      if (r.ok) state = ((await r.json()) as { state?: string }).state ?? state;
    } catch { /* keep waiting */ }
    if (OK_STATES.includes(state)) return { ok: true, via: 'smsgate', id, state };
    if (state === 'Failed' || state === 'Cancelled') return { ok: false, via: 'smsgate', id, state, error: state };
  }
  // Still pending (phone off / no signal): cancel so the code does not arrive twice later, then let the caller fall back.
  if (d.env.smsapiToken) {
    try { await d.fetch(`${base}/messages/${id}`, { method: 'DELETE', headers: auth }); } catch { /* ignore */ }
    return { ok: false, via: 'smsgate', id, state, error: 'phone-not-responding' };
  }
  return { ok: true, via: 'smsgate', id, state: 'Pending' };
}

async function viaSmsApi(phone: string, text: string, d: Deps): Promise<Attempt> {
  const token = d.env.smsapiToken;
  if (!token) return { ok: false, via: 'smsapi', error: 'not-configured' };
  const form = new URLSearchParams({ to: phone.replace('+', ''), message: text, format: 'json', encoding: 'utf-8' });
  if (d.env.smsapiFrom) form.set('from', d.env.smsapiFrom);
  try {
    const res = await d.fetch('https://api.smsapi.pl/sms.do', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form,
    });
    const b = await res.json().catch(() => ({})) as { error?: number; message?: string; list?: { id?: string }[] };
    if (!res.ok || b.error) return { ok: false, via: 'smsapi', error: `smsapi ${b.error ?? res.status}: ${b.message ?? ''}`.trim() };
    return { ok: true, via: 'smsapi', id: b.list?.[0]?.id, state: 'Sent' };
  } catch (e) {
    return { ok: false, via: 'smsapi', error: `network: ${(e as Error).message}` };
  }
}

export async function handle(req: Request, d: Deps): Promise<Response> {
  if (req.method !== 'POST') return json(405, { error: 'method' });
  if (!(await d.checkSecret(req.headers.get('x-sync-secret') ?? ''))) return json(401, { error: 'secret' });
  let body: { phone?: unknown; text?: unknown; test?: boolean };
  try { body = await req.json(); } catch { return json(400, { error: 'body' }); }

  // Configuration check only (no SMS is sent): which channels are set up.
  if (body.test === true) {
    return json(200, { ok: true, smsgate: !!(d.env.smsgateUser && d.env.smsgatePass), smsapi: !!d.env.smsapiToken });
  }

  const phone = polishNumber(body.phone);
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (!phone) return json(400, { error: 'phone' });
  if (!text || text.length > 300) return json(400, { error: 'text' });

  const tries: Attempt[] = [];
  const first = await viaSmsGate(phone, text, d);
  tries.push(first);
  if (first.ok) return json(200, { ok: true, via: first.via, state: first.state, tries });
  const second = await viaSmsApi(phone, text, d);
  tries.push(second);
  if (second.ok) return json(200, { ok: true, via: second.via, state: second.state, tries });
  return json(502, { ok: false, error: 'not-sent', tries });
}
