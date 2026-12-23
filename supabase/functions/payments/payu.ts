// PayU (REST API 2.1) behind the common `Operator` interface; Przelewy24 will be the second implementation.
// Docs: https://developers.payu.com/europe/docs/  Tests with a fake PayU: supabase/tests/payments.test.mjs
import { createHash } from 'node:crypto';

export type Method = 'blik' | 'gpay' | 'card' | 'any';
export type State = {
  state: 'open' | 'cancelled' | 'paid';
  grosze?: number;
  currency?: string;
  with?: 'blik' | 'card' | 'transfer' | 'other'; // = vouchers.paid_with
  opStatus?: string;
  opMethod?: string;
};
export type Refund = { ref: string | null; state: 'pending' | 'done' | 'failed'; grosze: number };
export type NewOrder = {
  id: string; grosze: number; currency: string; description: string; method: Method;
  email?: string; ip: string; returnUrl: string; notifyUrl: string;
};
export type Notice = { externalId?: string; id?: string; refund: boolean };
export interface Operator {
  sandbox: boolean;
  start(o: NewOrder): Promise<{ externalId: string; url: string }>;
  status(externalId: string, id: string): Promise<State>;
  cancel(externalId: string): Promise<void>;
  refund(externalId: string, r: { ref: string; grosze: number; currency: string; description: string }): Promise<{ ok: boolean; error?: string }>;
  refunds(externalId: string): Promise<Refund[] | null>; // null = this account has never had such an order
  notice(headers: Headers, raw: string): Notice | null; // null = not signed by the operator
  check(): Promise<void>;                               // are the keys good?
}

export class OperatorError extends Error {
  rejected = false; // the operator does not accept our keys (anything else may be a passing failure)
}

export type PayuEnv = { env?: string; posId?: string; clientId?: string; clientSecret?: string; secondKey?: string };

const VALID_FOR = 3600; // how long an untouched payment page lives, in seconds
const PBL: Record<string, string> = { blik: 'blik', gpay: 'ap', card: 'c' };
const BANKS = ['m', 'w', 'o', 'i', 'p', 'g', 'gbx', 'l', 'ab', 'bn', 'wm', 'bo', 'bnx', 'bs', 'nstb', 'plsb', 'wys', 'b', 'as', 'ib', 'u', 'ap24', 'pf'];
const REFUND_ERRORS: Record<string, string> = {
  '9102': 'Za mało środków na koncie PayU. Zasil je albo poczekaj na nowe wpłaty i spróbuj ponownie.',
  '9103': 'PayU: kwota zwrotu jest za duża (część mogła być już zwrócona).',
  '9104': 'PayU: kwota zwrotu jest za mała.',
  '9108': 'PayU: ta wpłata jest już zwrócona.',
  '9113': 'PayU jeszcze rozlicza tę wpłatę. Spróbuj ponownie później.',
};

export function paidWith(value: string): NonNullable<State['with']> {
  if (value === 'blik') return 'blik';
  if (['c', 'ap', 'jp', 'vm', 'ma'].includes(value)) return 'card';
  return BANKS.includes(value) ? 'transfer' : 'other';
}

function same(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ (b.charCodeAt(i % (b.length || 1)) || 0);
  return diff === 0;
}

let token: { key: string; value: string; until: number } | null = null; // lives as long as the function instance

export function payu(env: PayuEnv, fetchFn: typeof fetch, now: () => number = Date.now): Operator | null {
  const { posId, clientSecret, secondKey } = env;
  const clientId = env.clientId || posId;
  if (!posId || !clientId || !clientSecret || !secondKey) return null;
  const sandbox = env.env !== 'production'; // anything else than an explicit „production” is the test environment
  const base = sandbox ? 'https://secure.snd.payu.com' : 'https://secure.payu.com';

  const send = async (path: string, init: RequestInit): Promise<Response> => {
    try {
      return await fetchFn(base + path, { ...init, redirect: 'manual', signal: AbortSignal.timeout(15000) });
    } catch (e) {
      throw new OperatorError(`payu network: ${(e as Error).message}`);
    }
  };
  const login = async (fresh: boolean): Promise<string> => {
    const key = `${base}|${clientId}|${clientSecret}`;
    if (!fresh && token && token.key === key && token.until > now()) return token.value;
    const r = await send('/pl/standard/user/oauth/authorize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret }).toString(),
    });
    const j = await r.json().catch(() => ({})) as { access_token?: string; expires_in?: number };
    if (!r.ok || !j.access_token) throw Object.assign(new OperatorError(`payu login: http ${r.status}`), { rejected: [400, 401, 403].includes(r.status) });
    token = { key, value: j.access_token, until: now() + Math.max(0, (j.expires_in ?? 0) - 300) * 1000 };
    return j.access_token;
  };
  // deno-lint-ignore no-explicit-any
  const api = async (method: string, path: string, body?: unknown): Promise<{ http: number; j: any }> => {
    for (let fresh = false; ; fresh = true) {
      const r = await send(`/api/v2_1${path}`, {
        method,
        headers: { Authorization: `Bearer ${await login(fresh)}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      const j = await r.json().catch(() => null);
      if (r.status === 401 && !fresh) continue;
      return { http: r.status, j };
    }
  };
  const fail = (what: string, r: { http: number; j: { status?: { statusCode?: string; codeLiteral?: string } } | null }): never => {
    throw new OperatorError(`payu ${what}: http ${r.http} ${r.j?.status?.statusCode ?? ''} ${r.j?.status?.codeLiteral ?? ''}`.trim());
  };

  return {
    sandbox,
    async start(o) {
      const order = {
        customerIp: o.ip, merchantPosId: posId, description: o.description, currencyCode: o.currency, totalAmount: String(o.grosze),
        extOrderId: o.id, continueUrl: o.returnUrl, notifyUrl: o.notifyUrl, validityTime: String(VALID_FOR),
        products: [{ name: o.description.slice(0, 255), unitPrice: String(o.grosze), quantity: '1' }],
        ...(o.email ? { buyer: { email: o.email, language: 'pl' } } : {}),
      };
      const pbl = PBL[o.method];
      let r = await api('POST', '/orders', pbl ? { ...order, payMethods: { payMethod: { type: 'PBL', value: pbl } } } : order);
      // the chosen method is not switched on for this shop: the operator's page with all the methods instead
      if (pbl && r.http === 400 && r.j?.status?.statusCode === 'ERROR_VALUE_INVALID') r = await api('POST', '/orders', order);
      if (!r.j?.orderId || !r.j?.redirectUri) fail('order', r);
      return { externalId: r.j.orderId, url: r.j.redirectUri };
    },
    async status(externalId, id) {
      const r = await api('GET', `/orders/${encodeURIComponent(externalId)}`);
      if (r.http === 404) return { state: 'cancelled', opStatus: 'NOT_FOUND' };
      const o = r.j?.orders?.[0];
      if (r.http !== 200 || !o?.status) return fail('status', r);
      if (o.extOrderId !== id) throw new OperatorError('payu status: another order');
      if (o.status === 'CANCELED') return { state: 'cancelled', opStatus: o.status };
      if (o.status !== 'COMPLETED') return { state: 'open', opStatus: o.status };
      // the method is only a label, so its lack must not stop the booking of the money
      let value = '', flow = '';
      try {
        const t = await api('GET', `/orders/${encodeURIComponent(externalId)}/transactions`);
        value = String(t.j?.transactions?.[0]?.payMethod?.value ?? '');
        flow = String(t.j?.transactions?.[0]?.paymentFlow ?? '');
      } catch { /* the money matters more */ }
      return {
        state: 'paid', grosze: Number(o.totalAmount), currency: o.currencyCode, with: paidWith(value), opStatus: o.status,
        opMethod: /GOOGLE/.test(flow) ? 'ap' : /APPLE/.test(flow) ? 'jp' : value || undefined,
      };
    },
    async cancel(externalId) {
      const r = await api('DELETE', `/orders/${encodeURIComponent(externalId)}`);
      if (r.http >= 500 || r.http === 401 || r.http === 429) fail('cancel', r); // 4xx = paid or closed already: status() will tell
    },
    async refund(externalId, x) {
      const r = await api('POST', `/orders/${encodeURIComponent(externalId)}/refunds`,
        { refund: { description: x.description, amount: String(x.grosze), extRefundId: x.ref, currencyCode: x.currency } });
      if (r.http === 200 || r.http === 201) return { ok: true };
      if (r.http >= 500 || r.http === 401 || r.http === 429) return fail('refund', r);
      const code = String(r.j?.status?.code ?? '');
      return { ok: false, error: REFUND_ERRORS[code] ?? `PayU nie przyjęło zwrotu (kod ${code || r.http}). Spróbuj ponownie później albo zrób zwrot w panelu PayU.` };
    },
    async refunds(externalId) {
      const r = await api('GET', `/orders/${encodeURIComponent(externalId)}/refunds`);
      if (r.http === 404) return null;
      const list = Array.isArray(r.j) ? r.j : r.j?.refunds;
      if (r.http !== 200 || !Array.isArray(list)) return fail('refunds', r);
      return list.map((x: { extRefundId?: string; status?: string; amount?: string | number }) => ({
        ref: x.extRefundId ?? null, grosze: Number(x.amount),
        state: x.status === 'FINALIZED' ? 'done' : /^CANCEL/.test(x.status ?? '') ? 'failed' : 'pending',
      }));
    },
    notice(headers, raw) {
      const h = headers.get('openpayu-signature') ?? headers.get('x-openpayu-signature') ?? '';
      const part = Object.fromEntries(h.split(';').map((s) => { const i = s.indexOf('='); return [s.slice(0, i).trim(), s.slice(i + 1).trim()]; }));
      const algorithm = ({ MD5: 'md5', 'SHA-256': 'sha256', SHA256: 'sha256' } as Record<string, string>)[(part.algorithm ?? 'MD5').toUpperCase()];
      if (!part.signature || !algorithm) return null;
      if (!same(createHash(algorithm).update(raw + secondKey, 'utf8').digest('hex'), part.signature.toLowerCase())) return null;
      const j = JSON.parse(raw);
      return j.refund ? { externalId: j.orderId, id: j.extOrderId, refund: true }
        : { externalId: j.order?.orderId, id: j.order?.extOrderId, refund: false };
    },
    async check() { await login(true); },
  };
}
