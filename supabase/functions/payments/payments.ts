// Logic of the `payments` Edge Function (no Deno here, so tests run it in Node with a fake operator and database).
// The rule of the whole file: an order is paid only when the operator, asked by us, says so. A phone or a notification
// is just a hint to ask. All decisions about money are made in the database (migration 0087).
import { OperatorError, type Method, type Operator, type State } from './payu.ts';
import { badPassword, day, letter, mailProblem, pageBody, PAGES, type Mailer, type Purchase } from './receipt.ts';

export type Row = {
  id: string; kind: string; itemId: string | null; provider: string; method: Method; status: string; problem: boolean;
  externalId: string | null; sandbox: boolean; grosze: number; currency: string; description: string;
  refund: { status: string; ref: string | null; grosze: number } | null; // ref = null: made in the operator's own panel
};
type StartRow = Row & { close: Row[]; email: string | null };
export type Deps = {
  // user = the caller's own token (the database checks the rights); null = the function's service key
  rpc: (name: string, args: Record<string, unknown>, user: string | null) => Promise<unknown>;
  operator: (provider: string) => Operator | null;
  mailer: () => Promise<Mailer | null>;      // null = the mailbox is not connected
  page: (path: string) => Promise<string>;   // the HTML of a page of our website
  checkSecret: (secret: string) => Promise<boolean>;
  sleep: (ms: number) => Promise<void>;
  log: (message: string) => void;
  returnUrl: string; // the page to which the operator sends the client back
  selfUrl: string;   // the public address of this function
};
// A sentence for the person (from `raise exception` in the database); everything else stays in the log.
export class ForPerson extends Error {}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
// The operator is silent. Somebody who has just paid must not read „zapłać na miejscu”.
const noAnswer = (path: string) => path === '/start' ? 'Operator płatności nie odpowiada. Spróbuj ponownie za chwilę albo zapłać na miejscu.'
  : path === '/check' ? 'Operator płatności chwilowo nie odpowiada. Sprawdzimy płatność sami za kilka minut.'
  : 'Operator płatności chwilowo nie odpowiada. Spróbuj ponownie za chwilę.';
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

// The test environment knows nothing about real money: with test keys a real payment is left alone until the real ones are back.
const foreign = (row: Row, op: Operator) => op.sandbox && !row.sandbox;

// Ask the operator and write the answer down. close = this attempt is no longer needed, so it must not be paid.
// The same row comes back when there is nobody to ask.
async function sync(row: Row, d: Deps, close = false): Promise<Row> {
  const op = d.operator(row.provider);
  if (!op || !row.externalId || foreign(row, op)) return row;
  let s: State = await op.status(row.externalId, row.id);
  if (close && s.state === 'open') {
    await op.cancel(row.externalId);
    for (const ms of [700, 1500]) { // the operator closes a started BLIK about a second later
      await d.sleep(ms);
      s = await op.status(row.externalId, row.id);
      if (s.state !== 'open') break;
    }
  }
  return await d.rpc('payment_settle', { p_id: row.id, p: { ...s, externalId: row.externalId } }, null) as Row;
}

// The state of our refund, or of one made in the operator's own panel. A refund the operator has never heard of is sent (again).
async function syncRefund(row: Row, d: Deps): Promise<Row> {
  const op = d.operator(row.provider);
  if (!op || !row.externalId || foreign(row, op)) return row;
  const save = async (p: { state: string; grosze?: number; error?: string }) => await d.rpc('payment_refund_result', { p_id: row.id, p }, null) as Row;
  const ref = row.refund && ['requested', 'pending'].includes(row.refund.status) ? row.refund.ref : null; // our refund on its way
  if (ref && row.sandbox && !op.sandbox) return await save({ state: 'failed', error: 'To była płatność na próbę, nie ma czego oddawać. Wybierz „Załatwione inaczej”.' });
  const list = await op.refunds(row.externalId);
  if (!list) {
    return ref ? await save({ state: 'failed', error: 'Podłączone konto operatora nie zna tej wpłaty (czy zmieniono konto?). Oddaj pieniądze w panelu, w którym ją widać, i wybierz „Załatwione inaczej”.' }) : row;
  }
  const back = list.reduce((n, x) => n + (x.state === 'done' ? x.grosze : 0), 0); // ours and those from the operator's panel
  if (!ref) return back ? await save({ state: 'done', grosze: back }) : row;
  const ours = list.find((x) => x.ref === ref);
  if (ours) return await save(ours.state === 'done' ? { state: 'done', grosze: back } : ours.state === 'failed' ? { state: 'failed', error: 'Operator anulował zwrot.' } : { state: 'pending' });
  const r = await op.refund(row.externalId, { ref, grosze: row.refund!.grosze, currency: row.currency, description: `Zwrot: ${row.description}` });
  return await save(r.ok ? { state: 'pending' } : { state: 'failed', error: r.error });
}

async function start(body: Record<string, unknown>, user: string, ip: string, d: Deps): Promise<Response> {
  const op = d.operator(String(body.provider ?? ''));
  if (!op) throw new ForPerson('Płatność online jest chwilowo niedostępna — zapłać na miejscu.');
  const row = await d.rpc('start_online_payment', { p: { kind: body.kind, id: body.id, provider: body.provider, method: body.method, terms: body.terms } }, user) as StartRow;
  try {
    for (const old of row.close) {
      const was = await sync(old, d, true);
      if (was.status === 'paid') { // the client has just paid with the previous attempt (or it needs explaining: also no second payment)
        await d.rpc('payment_failed', { p_id: row.id, p_error: 'already-paid' }, null);
        return json(200, { payment: was });
      }
      if (was.status === 'started') { // it could still be paid, so a second page would mean paying twice
        await d.rpc('payment_failed', { p_id: row.id, p_error: 'previous-open' }, null);
        throw new ForPerson('Poprzednia płatność jeszcze się zamyka. Poczekaj minutę i spróbuj ponownie.');
      }
    }
    const o = await op.start({
      id: row.id, grosze: row.grosze, currency: row.currency, description: row.description, method: row.method, email: row.email ?? undefined,
      ip, returnUrl: `${d.returnUrl}?id=${row.id}`, notifyUrl: `${d.selfUrl}/notify/${row.provider}`,
    });
    const ok = await d.rpc('payment_started', { p_id: row.id, p_external: o.externalId, p_url: o.url, p_sandbox: op.sandbox }, null) as { ok: boolean; reason?: string };
    if (!ok.ok) {
      await op.cancel(o.externalId).catch((e) => d.log(`cancel ${row.id}: ${message(e)}`));
      throw new ForPerson(ok.reason === 'sandbox' ? 'Płatności online są jeszcze w próbach. Zapłać na miejscu.'
        : ok.reason === 'item' ? 'To zamówienie nie czeka już na płatność.' : 'Ta płatność została otwarta drugi raz. Dokończ tę nowszą.');
    }
    return json(200, { payment: { id: row.id, kind: row.kind, itemId: row.itemId, provider: row.provider, method: row.method, status: 'started', problem: false }, url: o.url });
  } catch (e) {
    if (!(e instanceof ForPerson)) await d.rpc('payment_failed', { p_id: row.id, p_error: message(e) }, null).catch(() => {});
    throw e;
  }
}

async function check(body: Record<string, unknown>, user: string, d: Deps): Promise<Response> {
  const mine = await d.rpc('app_payment', { p_id: body.id }, user) as Row; // also: is it mine?
  if (mine.status !== 'started') return json(200, { payment: mine });
  const row = await d.rpc('payment_find', { p: { id: mine.id } }, null) as Row;
  const now = await sync(row, d);
  return json(200, { payment: now === row ? mine : now }); // the operator's data stay here
}

async function refund(body: Record<string, unknown>, user: string, d: Deps): Promise<Response> {
  // without the keys the refund would hang as „w trakcie” and block „Załatwione inaczej”
  if (!d.operator('payu')) throw new ForPerson('Konto PayU nie jest podłączone. Oddaj pieniądze w panelu PayU, a tutaj wybierz „Załatwione inaczej”.');
  const row = await d.rpc('admin_refund_begin', { p_id: body.id, p_amount: body.amount ?? null }, user) as Row; // also: is it the owner?
  try {
    const now = await syncRefund(row, d);
    return json(200, { refund: now.refund, later: now.refund?.status === 'requested' });
  } catch (e) { // the order for the refund is saved: the tick sends it again with the same number
    d.log(`refund ${row.id}: ${message(e)}`);
    return json(200, { refund: row.refund, later: true });
  }
}

async function notify(provider: string, req: Request, d: Deps): Promise<Response> {
  const op = d.operator(provider);
  if (!op) return json(404, { error: 'provider' });
  const raw = await req.text();
  if (raw.length > 100000) return json(413, { error: 'size' });
  const n = op.notice(req.headers, raw);
  if (!n) { // a wrong second key would otherwise be invisible: payments work, but every notification is refused
    if ([...req.headers.keys()].some((k) => k.endsWith('signature'))) d.log(`notify ${provider}: bad signature`);
    return json(401, { error: 'signature' });
  }
  const row = await d.rpc('payment_find', { p: { id: n.id, provider, externalId: n.externalId } }, null) as Row | null;
  if (!row) { d.log(`notify ${provider}: unknown order ${n.externalId}`); return json(200, { ok: true }); }
  // The keys of the public test environment are known to everybody, so its word counts only for an order that we have opened there.
  if (op.sandbox && !row.externalId) return json(200, { ok: true });
  // it can come before we have saved the operator's number; status() checks that the order is really this one
  const known = { ...row, externalId: row.externalId ?? n.externalId ?? null, sandbox: row.externalId ? row.sandbox : op.sandbox };
  await (n.refund ? syncRefund(known, d) : sync(known, d));
  return json(200, { ok: true });
}

// The confirmations of purchases. One after another: a mailbox does not like many connections at once.
async function receipts(d: Deps): Promise<number> {
  const list = await d.rpc('payment_receipts_due', { p_limit: 10 }, null) as Purchase[];
  if (!list.length) return 0;
  const save = (id: string, ok: boolean, error: string | null, stop = false) => d.rpc('payment_receipt_result', { p_id: id, p_ok: ok, p_error: error, p_stop: stop }, null);
  let sent = 0;
  let mailer: Mailer | null = null;
  let docs: string[] | null = null;
  let broken = ''; // the same for every letter: the mailbox or the website
  try {
    mailer = await d.mailer();
    if (!mailer) broken = 'Poczta aplikacji nie jest podłączona.';
    else docs = await Promise.all(PAGES.map(async (p) => pageBody(await d.page(p), p)));
  } catch (e) {
    d.log(`receipts: ${message(e)}`);
    broken = mailer ? 'Nie udało się pobrać regulaminu ze strony.' : 'Poczta aplikacji nie działa.';
  }
  for (const p of list) {
    try {
      if (!p.email) { await save(p.id, false, 'Klient nie ma adresu e-mail.', true); continue; }
      if (broken) { await save(p.id, false, broken); continue; }
      // sent again after a change of the terms, or bought in an app without the update: the letter would carry other terms than accepted
      if (p.terms && !docs![0].includes(`Wersja z ${day(p.terms)}`)) {
        await save(p.id, false, 'Regulamin na stronie ma inną datę niż ten, który klient zaakceptował.');
        continue;
      }
      try {
        await mailer!.send(letter(p, docs!));
      } catch (e) {
        const why = mailProblem(e);
        d.log(`receipt ${p.id}: ${(e as { code?: string })?.code ?? 'error'} ${(e as { responseCode?: number })?.responseCode ?? ''}`); // never the address
        await save(p.id, false, why.text, why.stop);
        continue;
      }
      await save(p.id, true, null);
      sent++;
    } catch (e) { d.log(`receipt ${p.id}: ${message(e)}`); } // the database plans the next attempt by itself
  }
  mailer?.close();
  return sent;
}

async function tick(d: Deps): Promise<Response> {
  const due = await d.rpc('payments_due', { p_limit: 20 }, null) as (Row & { close: boolean })[];
  let failed = 0;
  const one = async (row: Row & { close: boolean }) => {
    try {
      await (row.status === 'started' ? sync(row, d, row.close) : syncRefund(row, d));
    } catch (e) { failed++; d.log(`tick ${row.id}: ${message(e)}`); }
  };
  for (let i = 0; i < due.length; i += 5) await Promise.all(due.slice(i, i + 5).map(one));
  const sent = await receipts(d).catch((e) => { d.log(`receipts: ${message(e)}`); return 0; });
  return json(200, { ok: true, checked: due.length, failed, sent });
}

// For the owner's screen: does the mailbox for the confirmations work.
async function mail(d: Deps): Promise<'ok' | 'none' | 'rejected' | 'down'> {
  let m: Mailer | null = null;
  try {
    m = await d.mailer();
    if (!m) return 'none';
    await m.check();
    return 'ok';
  } catch (e) {
    d.log(`mail: ${(e as { code?: string })?.code ?? 'error'}`);
    return badPassword(e) ? 'rejected' : 'down';
  } finally { m?.close(); }
}

// For the owner's screen: are the keys in place and does the operator accept them.
async function status(user: string, d: Deps): Promise<Response> {
  await d.rpc('admin_payments_waiting', {}, user); // only the owner gets through
  const post = mail(d); // never throws
  const op = d.operator('payu');
  if (!op) return json(200, { payu: { ready: false }, mail: await post });
  try {
    await op.check();
  } catch (e) {
    if (!(e instanceof OperatorError && e.rejected)) throw e; // no connection: nothing wrong with the keys
    d.log(`status: ${message(e)}`);
    return json(200, { payu: { ready: false, sandbox: op.sandbox, rejected: true }, mail: await post });
  }
  return json(200, { payu: { ready: true, sandbox: op.sandbox }, mail: await post });
}

export async function handle(req: Request, d: Deps): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return json(405, { error: 'method' });
  const path = new URL(req.url).pathname.replace(/^.*\/payments(?=\/|$)/, '').replace(/\/+$/, '');
  try {
    const op = /^\/notify\/([a-z0-9]+)$/.exec(path)?.[1];
    if (op) return await notify(op, req, d);
    if (path === '/tick') return await d.checkSecret(req.headers.get('x-sync-secret') ?? '') ? await tick(d) : json(401, { error: 'secret' });
    const user = /^Bearer (.+)$/i.exec(req.headers.get('authorization') ?? '')?.[1];
    if (!user) return json(401, { error: 'Zaloguj się, żeby zapłacić.' });
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') return json(400, { error: 'body' });
    const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim();
    // the operator wants an IPv4 address; mobile networks often give only IPv6
    if (path === '/start') return await start(body, user, /^\d{1,3}(\.\d{1,3}){3}$/.test(ip) && ip !== '0.0.0.0' ? ip : '127.0.0.1', d);
    if (path === '/check') return await check(body, user, d);
    if (path === '/refund') return await refund(body, user, d);
    if (path === '/status') return await status(user, d);
    return json(404, { error: 'path' });
  } catch (e) {
    if (e instanceof ForPerson) return json(400, { error: e.message });
    d.log(`${path}: ${message(e)}`);
    // 500 on a notification = the operator will send it again
    return json(e instanceof OperatorError ? 502 : 500, { error: e instanceof OperatorError ? noAnswer(path) : 'Coś poszło nie tak. Spróbuj ponownie za chwilę.' });
  }
}
