// node --experimental-strip-types supabase/tests/calendar-sync.test.mjs
// Testy funkcji serwerowej calendar-sync (logika z sync.ts) z udawanym Google.
import assert from 'node:assert/strict';
import { generateKeyPairSync, createVerify } from 'node:crypto';
import { handle, busyFrom, explain, readServiceAccount } from '../functions/calendar-sync/sync.ts';

let ok = 0;
const t = async (name, fn) => { await fn(); ok++; console.log('ok', name); };

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' },
});
const SECRET = 's3kret-'.padEnd(40, 'x');
const checkSecret = async (s) => s === SECRET;
const env = { saKey: JSON.stringify({ client_email: 'robot@sauna-zapiecek.iam.gserviceaccount.com', private_key: privateKey }), checkSecret };
const req = (body, secret = SECRET) => new Request('http://x/calendar-sync', {
  method: 'POST', headers: { 'x-sync-secret': secret, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});

// Udawany Google: kolejka odpowiedzi dla kolejnych wywołań API (po tokenie).
function fakeGoogle(responses) {
  const calls = [];
  const f = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method ?? 'GET', body: init.body });
    if (String(url).includes('oauth2.googleapis.com/token')) {
      return new Response(JSON.stringify({ access_token: 'TOKEN' }), { status: 200 });
    }
    const r = responses.shift() ?? { status: 500, body: { error: { message: 'brak odpowiedzi w teście' } } };
    return new Response(r.status === 204 ? null : JSON.stringify(r.body ?? {}), { status: r.status });
  };
  return { f, calls };
}

const ev = { summary: '💆 Masaż — Ala N.', start: { dateTime: '2026-12-14T13:00:00', timeZone: 'Europe/Warsaw' } };
const up = { op: 'upsert', calendarId: 'pawel@gmail.com', eventId: 'kbabc123', event: ev, hash: 'h1', kind: 'booking', ref: 'r1' };

await t('zły sekret → 401', async () => {
  const res = await handle(req({ ops: [] }, 'zly'.padEnd(40, 'z')), env, fakeGoogle([]).f);
  assert.equal(res.status, 401);
});
await t('za krótki sekret odrzucony bez pytania bazy', async () => {
  let asked = false;
  const res = await handle(req({ ops: [] }, 'krotki'), { ...env, checkSecret: async () => { asked = true; return true; } }, fakeGoogle([]).f);
  assert.equal(res.status, 401);
  assert.equal(asked, false);
});
await t('brak klucza Google → not-configured', async () => {
  const res = await handle(req({ ops: [] }), { checkSecret, saKey: null }, fakeGoogle([]).f);
  assert.equal(res.status, 500);
  assert.equal((await res.json()).error, 'not-configured');
});
await t('nieczytelny klucz → opis problemu bez treści klucza', async () => {
  const res = await handle(req({ ops: [] }), { checkSecret, saKey: 'tajne-cos-nie-json' }, fakeGoogle([]).f);
  assert.equal(res.status, 500);
  const b = await res.json();
  assert.equal(b.code, 'bad-key');
  assert.ok(!JSON.stringify(b).includes('tajne'));
  assert.match(readServiceAccount('{"a":1}').problem, /client_email/);
  assert.equal(readServiceAccount('  ').problem, 'missing');
});
await t('klucz wklejony „po swojemu” też działa (jedna linia, cudzysłowy, base64, \\n)', async () => {
  const file = JSON.stringify({ type: 'service_account', client_email: 'r@x.iam.gserviceaccount.com', private_key: privateKey }, null, 2);
  const variants = [file, file.replace(/\n/g, ''), `'${file}'`, JSON.stringify(file), Buffer.from(file).toString('base64'),
    JSON.stringify({ client_email: 'r@x.iam.gserviceaccount.com', private_key: privateKey.replace(/\n/g, '\\n') })];
  for (const v of variants) {
    const r = readServiceAccount(v);
    assert.equal(r.sa?.client_email, 'r@x.iam.gserviceaccount.com', v.slice(0, 20));
    const g = fakeGoogle([]);
    const res = await handle(req({ ops: [] }), { checkSecret, saKey: v }, g.f);
    assert.equal(res.status, 200);
  }
});
await t('logowanie robota: poprawnie podpisany JWT (RS256) z zakresem kalendarza', async () => {
  const g = fakeGoogle([{ status: 200, body: { id: 'kbabc123' } }]);
  await handle(req({ ops: [up] }), env, g.f);
  const assertion = new URLSearchParams(g.calls[0].body).get('assertion');
  const [h, c, s] = assertion.split('.');
  const claims = JSON.parse(Buffer.from(c, 'base64url').toString());
  assert.equal(claims.iss, 'robot@sauna-zapiecek.iam.gserviceaccount.com');
  assert.equal(claims.scope, 'https://www.googleapis.com/auth/calendar');
  const v = createVerify('RSA-SHA256'); v.update(`${h}.${c}`);
  assert.ok(v.verify(publicKey, Buffer.from(s, 'base64url')), 'podpis się zgadza');
});
await t('nowy wpis: PUT 404 → POST z naszym identyfikatorem → ok', async () => {
  const g = fakeGoogle([{ status: 404 }, { status: 200, body: { id: 'kbabc123' } }]);
  const out = await (await handle(req({ ops: [up] }), env, g.f)).json();
  assert.equal(out.serviceEmail, 'robot@sauna-zapiecek.iam.gserviceaccount.com');
  assert.deepEqual([g.calls[1].method, g.calls[2].method], ['PUT', 'POST']);
  assert.equal(JSON.parse(g.calls[2].body).id, 'kbabc123');
  assert.equal(out.results[0].ok, true);
  assert.equal(out.results[0].hash, 'h1');
  assert.equal(out.results[0].event, undefined, 'treść wydarzenia nie wraca do bazy');
});
await t('wpis kiedyś usunięty (POST 409) → przywrócony przez PUT', async () => {
  const g = fakeGoogle([{ status: 404 }, { status: 409 }, { status: 200, body: {} }]);
  const out = await (await handle(req({ ops: [up] }), env, g.f)).json();
  assert.equal(out.results[0].ok, true);
  assert.deepEqual(g.calls.slice(1).map((c) => c.method), ['PUT', 'POST', 'PUT']);
});
await t('usunięcie: 410 (już nie ma) liczy się jako udane', async () => {
  const g = fakeGoogle([{ status: 410 }]);
  const out = await (await handle(req({ ops: [{ op: 'delete', calendarId: 'pawel@gmail.com', eventId: 'kbabc123', kind: 'booking', ref: 'r1' }] }), env, g.f)).json();
  assert.equal(out.results[0].ok, true);
  assert.equal(g.calls[1].method, 'DELETE');
});
await t('brak prawa zapisu (403) → czytelny błąd', async () => {
  const g = fakeGoogle([{ status: 403, body: { error: { message: 'Forbidden' } } }]);
  const out = await (await handle(req({ ops: [up] }), env, g.f)).json();
  assert.equal(out.results[0].ok, false);
  assert.equal(out.results[0].code, 403);
  assert.match(out.results[0].error, /„Wprowadzanie zmian i wyświetlanie szczegółów wydarzeń”/);
});
await t('zajęte terminy: bez wolnych, odwołanych i naszych; całodniowe osobno; dwie strony wyników', async () => {
  const g = fakeGoogle([
    { status: 200, body: { nextPageToken: 'p2', items: [
      { status: 'confirmed', start: { dateTime: '2026-12-14T15:00:00+01:00' }, end: { dateTime: '2026-12-14T16:00:00+01:00' } },
      { status: 'confirmed', transparency: 'transparent', start: { dateTime: '2026-12-14T08:00:00+01:00' }, end: { dateTime: '2026-12-14T09:00:00+01:00' } },
      { status: 'confirmed', start: { dateTime: '2026-12-14T13:00:00+01:00' }, end: { dateTime: '2026-12-14T14:00:00+01:00' },
        extendedProperties: { private: { zapiecek: '1' } } },
    ] } },
    { status: 200, body: { items: [
      { status: 'confirmed', start: { date: '2026-12-15' }, end: { date: '2026-12-16' } },
      { status: 'cancelled', start: { dateTime: '2026-12-16T10:00:00+01:00' }, end: { dateTime: '2026-12-16T11:00:00+01:00' } },
    ] } },
  ]);
  const out = await (await handle(req({ pulls: [{ targetId: 't1', calendarId: 'ania@gmail.com', from: '2026-12-10T00:00:00Z', to: '2027-06-10T00:00:00Z' }] }), env, g.f)).json();
  assert.equal(out.pulls[0].ok, true);
  assert.deepEqual(out.pulls[0].busy, [
    { start: '2026-12-14T15:00:00+01:00', end: '2026-12-14T16:00:00+01:00' },
    { startDate: '2026-12-15', endDate: '2026-12-16' },
  ]);
  assert.match(g.calls[2].url, /pageToken=p2/);
  assert.match(g.calls[1].url, /singleEvents=true/);
});
await t('kalendarz nieudostępniony przy odczycie → 404 z podpowiedzią', async () => {
  const g = fakeGoogle([{ status: 404, body: { error: { message: 'Not Found' } } }]);
  const out = await (await handle(req({ pulls: [{ targetId: 't1', calendarId: 'x@gmail.com', from: '2026-12-10T00:00:00Z', to: '2026-12-20T00:00:00Z' }] }), env, g.f)).json();
  assert.equal(out.pulls[0].ok, false);
  assert.match(out.pulls[0].error, /udostępnij go adresowi robota.*„Wprowadzanie zmian i wyświetlanie szczegółów wydarzeń”/);
});
await t('Google odrzuca klucz → 502 z opisem', async () => {
  const f = async () => new Response(JSON.stringify({ error: 'invalid_grant', error_description: 'Invalid JWT Signature.' }), { status: 400 });
  const res = await handle(req({ ops: [up] }), env, f);
  assert.equal(res.status, 502);
  assert.match((await res.json()).error, /Invalid JWT Signature/);
});
await t('busyFrom i explain — przypadki brzegowe', async () => {
  assert.deepEqual(busyFrom([{ status: 'confirmed' }]), []);
  assert.match(explain(401, {}), /klucz konta usługi/);
});

console.log(`${ok}/${ok} OK`);
