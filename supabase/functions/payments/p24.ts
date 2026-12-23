// Przelewy24 (REST API v1) behind the common `Operator` interface.
// Docs: https://developers.przelewy24.pl/  Tests with a fake Przelewy24: supabase/tests/payments.test.mjs
// Different from PayU:
//   * the payment is known by OUR number (sessionId = online_payments.id), so that is also the external id here;
//   * the client's money is ours only after our PUT /transaction/verify; without it Przelewy24 gives it back after 30 days;
//   * an open payment cannot be cancelled, it runs out of time, and a page left once does not open again: every attempt is a new one;
//   * nobody tells us about a payment that failed: „no payment” looks the same before, during and after an attempt.
import { createHash } from 'node:crypto';
import { OperatorError, same, type Method, type Operator } from './operator.ts';
import { CONTACT } from './receipt.ts';

export type P24Env = { env?: string; merchantId?: string; posId?: string; apiKey?: string; crc?: string };
type Way = { id: number; name?: string; group?: string; status?: boolean };
// deno-lint-ignore no-explicit-any
type Answer = { http: number; j: any };

const MINUTES = 15;            // how long the payment page lives once the client has opened it
const GIVEN_UP = 2 * 3600_000; // after that an unpaid attempt is over for us; money that still comes is booked anyway
// Bits: 1 cards with Google Pay and Apple Pay, 2 quick transfers, 4096 cards, 8192 BLIK, 131072 Google Pay.
// Never 4: a traditional transfer takes days and the client would think that the payment got lost.
const CHANNEL: Record<Method, number> = { blik: 8192, gpay: 131072, card: 4096, any: 1 + 2 + 8192 };
const BLIK_IDS = [154, 181, 341]; // when the list of methods cannot be read
const PAYMENT_SIGN = ['merchantId', 'posId', 'sessionId', 'amount', 'originAmount', 'currency', 'orderId', 'methodId', 'statement'];
const REFUND_SIGN = ['orderId', 'sessionId', 'refundsUuid', 'merchantId', 'amount', 'currency', 'status'];
const REFUND_ERRORS: [RegExp, string][] = [
  [/insufficient funds/i, 'Za mało środków na koncie Przelewy24. Zasil je albo poczekaj na nowe wpłaty i spróbuj ponownie.'],
  [/exceeds available/i, 'Przelewy24: kwota zwrotu jest za duża (część mogła być już zwrócona).'],
  [/wrong status/i, 'Przelewy24 nie może teraz oddać tej wpłaty. Spróbuj ponownie później.'],
];

const isBlik = (w: Way) => /blik/i.test(`${w.group} ${w.name}`);
const isGoogle = (w: Way) => /google/i.test(w.name ?? '');
const isCard = (w: Way) => /card/i.test(w.group ?? '') || /(google|apple)\s*pay/i.test(w.name ?? '');
const FITS: Partial<Record<Method, (w: Way) => boolean>> = { blik: isBlik, gpay: isGoogle, card: (w) => /card/i.test(w.group ?? '') };

let ways: { key: string; until: number; list: Way[] } | null = null; // lives as long as the function instance

export function p24(env: P24Env, fetchFn: typeof fetch, now: () => number = Date.now): Operator | null {
  const merchantId = Number(env.merchantId), posId = Number(env.posId || env.merchantId);
  const { apiKey, crc } = env;
  if (!merchantId || !posId || !apiKey || !crc) return null; // also: a number with a typing error
  const sandbox = env.env !== 'production'; // anything else than an explicit „production” is the test environment
  const host = sandbox ? 'https://sandbox.przelewy24.pl' : 'https://secure.przelewy24.pl';
  const sign = (o: Record<string, unknown>) => createHash('sha384').update(JSON.stringify({ ...o, crc }), 'utf8').digest('hex');

  const api = async (method: string, path: string, body?: unknown): Promise<Answer> => {
    try {
      const r = await fetchFn(`${host}/api/v1${path}`, {
        method, redirect: 'manual', signal: AbortSignal.timeout(15000),
        headers: { Authorization: `Basic ${btoa(`${posId}:${apiKey}`)}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      return { http: r.status, j: await r.json().catch(() => null) };
    } catch (e) {
      throw new OperatorError(`p24 network: ${(e as Error).message}`);
    }
  };
  const reason = ({ j }: Answer) => String(Array.isArray(j?.error) ? j.error[0]?.message ?? '' : j?.error ?? '');
  const fail = (what: string, r: Answer): never => { throw new OperatorError(`p24 ${what}: http ${r.http} ${reason(r)}`.trim()); };

  // null = no payment under this number: a wrong number, or the client has not chosen the way to pay yet
  const find = async (id: string) => {
    const r = await api('GET', `/transaction/by/sessionId/${encodeURIComponent(id)}`);
    if (r.http === 404) return null;
    const t = r.j?.data;
    if (r.http !== 200 || !t || ![0, 1, 2, 3].includes(Number(t.status ?? NaN))) return fail('status', r);
    if (t.sessionId !== id) throw new OperatorError('p24 status: another order');
    return { status: Number(t.status), orderId: Number(t.orderId), grosze: Number(t.amount), currency: String(t.currency), method: Number(t.paymentMethod) };
  };
  // The ways to pay switched on for this shop. Only a help: without the list everything works, just with plainer labels.
  const methods = async (): Promise<Way[]> => {
    const key = `${host}|${posId}`;
    if (ways && ways.key === key && ways.until > now()) return ways.list;
    const r = await api('GET', '/payment/methods/pl').catch(() => null);
    if (r?.http !== 200 || !Array.isArray(r.j?.data)) return [];
    ways = { key, until: now() + 3600_000, list: r.j.data };
    return r.j.data;
  };
  const paidWith = async (method: number) => {
    const w = (await methods()).find((x) => Number(x.id) === method);
    if (!w) return BLIK_IDS.includes(method) ? 'blik' : 'other';
    return isBlik(w) ? 'blik' : isCard(w) ? 'card' : /transfer/i.test(w.group ?? '') ? 'transfer' : 'other';
  };

  return {
    sandbox,
    async start(o) {
      const order = {
        merchantId, posId, sessionId: o.id, amount: o.grosze, currency: o.currency, description: o.description,
        // it must be given and has a limit of 50 characters; a cut address would belong to somebody else
        email: o.email && o.email.length <= 50 ? o.email : CONTACT.email,
        country: 'PL', language: 'pl', urlReturn: o.returnUrl, urlStatus: o.notifyUrl, timeLimit: MINUTES, waitForResult: true,
        sign: sign({ sessionId: o.id, merchantId, amount: o.grosze, currency: o.currency }),
      };
      const fits = FITS[o.method];
      const on = fits ? (await methods()).filter((w) => w.status !== false) : [];
      // a method that is not switched on for this shop: the page with all the quick ones instead
      const channel = fits && on.length && !on.some(fits) ? CHANNEL.any : CHANNEL[o.method];
      let r = await api('POST', '/transaction/register', { ...order, channel });
      if (r.http === 400 && channel !== CHANNEL.any) r = await api('POST', '/transaction/register', { ...order, channel: CHANNEL.any });
      const token = r.j?.data?.token;
      if (r.http !== 200 || typeof token !== 'string' || !token) return fail('register', r);
      return { externalId: o.id, url: `${host}/trnRequest/${encodeURIComponent(token)}` };
    },
    async status(_externalId, id, startedAt) {
      let t = await find(id);
      if (t?.status === 1) { // paid, and waiting for our word
        const { orderId, grosze: amount, currency } = t;
        const r = await api('PUT', '/transaction/verify', { merchantId, posId, sessionId: id, amount, currency, orderId, sign: sign({ sessionId: id, orderId, amount, currency }) });
        if (r.http !== 200 || r.j?.data?.status !== 'success') {
          t = await find(id); // a notification and the client's phone can ask at the same moment
          if (t?.status !== 2) return fail('verify', r);
        }
      }
      if (!t || t.status === 0) {
        return now() - (Date.parse(startedAt ?? '') || now()) > GIVEN_UP ? { state: 'cancelled', opStatus: 'EXPIRED' } : { state: 'open', opStatus: 'NEW' };
      }
      if (t.status === 3) return { state: 'cancelled', opStatus: 'RETURNED' }; // the money went back before it was booked
      return { state: 'paid', grosze: t.grosze, currency: t.currency, with: await paidWith(t.method), opStatus: 'PAID', opMethod: t.method ? String(t.method) : undefined };
    },
    async refund(externalId, x) {
      const t = await find(externalId);
      if (!t) return { ok: false, error: 'Przelewy24 nie zna tej wpłaty.' };
      // the same number on every retry: Przelewy24 refuses the second one, so the money goes back once
      const r = await api('POST', '/transaction/refund', {
        requestId: x.ref, refundsUuid: x.ref, urlStatus: x.notifyUrl,
        refunds: [{ orderId: t.orderId, sessionId: externalId, amount: x.grosze, description: x.description.replace(/ · .*$/, '').replace(/[^\p{L}\d .-]/gu, '').slice(0, 35) }],
      });
      const why = reason(r);
      if (r.http === 200 || r.http === 201 || /already exists|concur+ent/i.test(why)) return { ok: true };
      if (r.http >= 500 || r.http === 429) return fail('refund', r);
      return { ok: false, error: REFUND_ERRORS.find(([re]) => re.test(why))?.[1]
        ?? `Przelewy24 nie przyjęło zwrotu (kod ${r.http}). Zrób zwrot w panelu Przelewy24, a tutaj wybierz „Załatwione inaczej”.` };
    },
    async refunds(externalId, ours) {
      const t = await find(externalId);
      if (!t) return null;
      const r = await api('GET', `/refund/by/orderId/${t.orderId}`);
      if (r.http === 404) return [];
      // This service has to be switched on by Przelewy24. The keys are good (find() went through), so it is off:
      // the result comes only in the signed notification, or with the whole payment marked as returned.
      if (r.http === 401 || r.http === 403) {
        return t.status === 3 && ours?.grosze === t.grosze ? [{ ref: ours.ref, state: 'done', grosze: t.grosze }] : 'hidden';
      }
      const list = r.j?.data?.refunds;
      if (r.http !== 200 || !Array.isArray(list)) return fail('refunds', r);
      return list.map((x: { requestId?: string; status?: number; amount?: number }) => ({
        ref: x.requestId || null, grosze: Number(x.amount), state: Number(x.status) === 1 ? 'done' : Number(x.status) === 4 ? 'failed' : 'pending',
      }));
    },
    notice(_headers, raw) {
      let j: Record<string, unknown> | null = null;
      try { j = JSON.parse(raw); } catch { /* not theirs */ }
      if (typeof j?.sign !== 'string') return null;
      const refund = j.refundsUuid !== undefined;
      const signed = Object.fromEntries((refund ? REFUND_SIGN : PAYMENT_SIGN).map((k) => [k, j![k]])); // the order of the keys matters
      if (!same(sign(signed), j.sign.toLowerCase())) return null;
      const id = String(j.sessionId);
      if (!refund) return { externalId: id, id, refund };
      const state = Number(j.status) === 0 ? 'done' : Number(j.status) === 1 ? 'failed' : 'pending'; // other numbers than in refunds()
      return { externalId: id, id, refund, told: { ref: String(j.refundsUuid), state, grosze: Number(j.amount) } };
    },
    async check() {
      const r = await api('GET', '/testAccess');
      if (r.http === 200 && r.j?.data === true) return;
      throw Object.assign(new OperatorError(`p24 login: http ${r.http} ${reason(r)}`.trim()), { rejected: [400, 401, 403].includes(r.http) });
    },
  };
}
