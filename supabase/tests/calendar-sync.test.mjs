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

// ===== Limit Google (24.12.2026: siedem wpisów weszło, ósmy dostał 403 „Rate Limit Exceeded”) =====
// Udawany kalendarz: `answer(call, n)` decyduje o odpowiedzi; zegar jest sztuczny, więc czekanie nie trwa.
const limit = (reason = 'rateLimitExceeded', message = 'Rate Limit Exceeded', code = 403) =>
  ({ status: code, body: { error: { errors: [{ domain: 'usageLimits', reason, message }], code, message } } });
const noRight = { status: 403, body: { error: { errors: [{ domain: 'calendar', reason: 'requiredAccessLevel', message: 'You need to have writer access to this calendar.' }],
  code: 403, message: 'You need to have writer access to this calendar.' } } };
const OK = { status: 200, body: {} };
function lab(answer) {
  const calls = [], waits = [], busy = {}, peak = {};
  let time = 0;
  const clock = { now: () => time, sleep: async (ms) => { waits.push(ms); time += ms; await null; } };
  const f = async (url, init = {}) => {
    if (String(url).includes('oauth2.googleapis.com/token')) return new Response(JSON.stringify({ access_token: 'TOKEN' }), { status: 200 });
    const cal = decodeURIComponent(String(url).split('/calendars/')[1].split('/')[0]);
    calls.push({ cal, method: init.method, url: String(url), at: time });
    busy[cal] = (busy[cal] ?? 0) + 1; peak[cal] = Math.max(peak[cal] ?? 0, busy[cal]);
    await new Promise((r) => setImmediate(r));
    time += 100; busy[cal]--;
    const r = answer({ cal, method: init.method, url: String(url) }, calls.length);
    return new Response(JSON.stringify(r.body), { status: r.status });
  };
  const run = async (body) => (await handle(req(body), env, f, clock)).json();
  return { run, calls, waits, peak, took: () => time };
}
const many = (n, calendarId = 'pawel@gmail.com') => Array.from({ length: n }, (_, i) => ({ ...up, calendarId, eventId: `kb${i}`, ref: `r${i}` }));
// Co zrobi baza z wynikiem (calendar_apply_response, 0032): stan kalendarza po całej paczce.
const statusAfter = (results, cal, before) => results.filter((r) => r.calendarId === cal)
  .reduce((_s, r) => (r.ok ? 'ok' : [403, 404].includes(r.code) ? 'no_access' : 'error'), before);

await t('chwilowy limit (403 i 429) → ponowienie z rosnącym odstępem i wpis wchodzi', async () => {
  for (const l of [limit(), limit('userRateLimitExceeded', 'User Rate Limit Exceeded'), limit('rateLimitExceeded', 'Rate Limit Exceeded', 429),
    { status: 403, body: { error: { code: 403, message: 'Rate Limit Exceeded' } } }, { status: 429, body: null }]) {
    const g = lab((_c, n) => (n <= 2 ? l : OK));
    const out = await g.run({ ops: [up] });
    assert.equal(out.results[0].ok, true, JSON.stringify(l));
    assert.equal(g.calls.length, 3);
    assert.ok(g.waits[0] >= 1000 && g.waits[0] <= 2000 && g.waits[1] >= 2000 && g.waits[1] <= 3000, `odstępy: ${g.waits}`);
  }
});
await t('limit nie ustępuje → „później”, bez adresu kalendarza, więc baza nie zmieni jego stanu', async () => {
  const g = lab((_c, n) => (n <= 7 ? OK : limit()));
  const out = await g.run({ ops: many(25) });
  assert.equal(out.results.length, 25, 'każde zadanie ma wynik — bez niego baza uznałaby je za wykonane');
  assert.equal(out.results.filter((r) => r.ok).length, 7);
  const later = out.results.filter((r) => !r.ok);
  assert.ok(later.every((r) => r.code === 429 && !r.calendarId && r.kind === 'booking' && r.ref && !/prawa zapisu|dostęp/.test(r.error)), JSON.stringify(later[0]));
  assert.equal(statusAfter(out.results, 'pawel@gmail.com', 'pending'), 'ok');
  assert.equal(g.calls.length, 7 + 4, 'po nieudanych ponowieniach nie dobijamy się resztą paczki');
});
await t('sam limit w całej paczce: „Działa” zostaje „Działa”', async () => {
  const out = await lab(() => limit()).run({ ops: many(3) });
  assert.equal(statusAfter(out.results, 'pawel@gmail.com', 'ok'), 'ok');
  assert.equal(statusAfter(out.results, 'pawel@gmail.com', 'pending'), 'pending');
});
await t('403 bez prawa zapisu zostaje jak było: bez ponawiania, z adresem i podpowiedzią', async () => {
  for (const body of [noRight, { status: 403, body: { error: { message: 'Forbidden' } } },
    limit('accessNotConfigured', 'Google Calendar API has not been used in project 1 before or it is disabled.')]) {
    const g = lab(() => body);
    const out = await g.run({ ops: [up] });
    assert.equal(g.calls.length, 1);
    assert.deepEqual([out.results[0].ok, out.results[0].code, out.results[0].calendarId], [false, 403, 'pawel@gmail.com']);
    assert.match(out.results[0].error, /Robot nie ma prawa zapisu/);
    assert.equal(statusAfter(out.results, 'pawel@gmail.com', 'ok'), 'no_access');
  }
});
await t('dłuższy limit użycia (quotaExceeded): bez dobijania się, spokojny opis zamiast „brak dostępu”', async () => {
  const g = lab(() => limit('quotaExceeded', 'Calendar usage limits exceeded.'));
  const out = await g.run({ ops: many(5) });
  assert.equal(g.calls.length, 1);
  assert.equal(statusAfter(out.results, 'pawel@gmail.com', 'ok'), 'error');
  const shown = out.results.find((r) => r.calendarId);
  assert.match(shown.error, /limit użycia.*Ponowimy sami/);
});
await t('jeden zły wpis nie nadpisuje „ok” po udanych z tej samej paczki, a „już usunięte” (404) nie udaje dostępu', async () => {
  const bad = { status: 400, body: { error: { message: 'Bad Request' } } };
  let out = await lab((c) => (c.url.endsWith('/kb4') ? bad : OK)).run({ ops: many(5) });
  assert.deepEqual(out.results.filter((r) => !r.ok).map((r) => r.ref), ['r4']);
  assert.equal(statusAfter(out.results, 'pawel@gmail.com', 'pending'), 'ok');
  out = await lab(() => ({ status: 404, body: {} })).run({ ops: [up, { op: 'delete', calendarId: 'pawel@gmail.com', eventId: 'kx', kind: 'booking', ref: 'r9' }] });
  assert.equal(statusAfter(out.results, 'pawel@gmail.com', 'ok'), 'no_access');
});
await t('do jednego kalendarza zapisujemy po kolei, z przerwą', async () => {
  const g = lab(() => OK);
  const out = await g.run({ ops: [...many(10), ...many(10, 'ania@gmail.com')] });
  assert.ok(out.results.every((r) => r.ok));
  assert.deepEqual(g.peak, { 'pawel@gmail.com': 1, 'ania@gmail.com': 1 });
  assert.ok(g.waits.length >= 18, 'przerwa przed każdym następnym zapisem');
});
await t('limit w jednym kalendarzu nie wstrzymuje drugiego', async () => {
  const out = await lab((c) => (c.cal === 'pawel@gmail.com' ? limit() : OK)).run({ ops: [...many(5), ...many(5, 'ania@gmail.com')] });
  assert.equal(out.results.filter((r) => r.ok && r.calendarId === 'ania@gmail.com').length, 5);
});
await t('paczka większa niż próg (60): reszta wraca jako „później”, nic nie ginie', async () => {
  const g = lab(() => OK);
  const out = await g.run({ ops: many(75) });
  assert.equal(out.results.length, 75);
  assert.equal(new Set(out.results.map((r) => r.ref)).size, 75);
  assert.equal(out.results.filter((r) => r.ok).length, 60);
  assert.ok(out.results.filter((r) => !r.ok).every((r) => !r.calendarId && r.error));
});
await t('twardy limit czasu: ciągłe hamowanie kończy się przed 60 s, na które czeka baza', async () => {
  let n = 0;
  const g = lab(() => (++n % 3 ? limit() : OK)); // co trzecia próba wchodzi
  const out = await g.run({ ops: many(60) });
  assert.ok(g.took() <= 45_000, `trwało ${g.took()} ms`);
  assert.equal(out.results.length, 60);
  assert.ok(out.results.some((r) => r.ok) && out.results.some((r) => !r.ok));
  assert.equal(statusAfter(out.results, 'pawel@gmail.com', 'ok'), 'ok');
});
await t('Google milczy → przerywamy po czasie, reszta „później”', async () => {
  const alive = setInterval(() => {}, 1000);
  const f = (url, init = {}) => (String(url).includes('/token')
    ? Promise.resolve(new Response(JSON.stringify({ access_token: 'TOKEN' }), { status: 200 }))
    : new Promise((_res, rej) => init.signal?.addEventListener('abort', () => rej(init.signal.reason))));
  const started = Date.now();
  const work = handle(req({ ops: many(4) }), env, f, { budgetMs: 3300 }).then((r) => r.json());
  const out = await Promise.race([work, new Promise((r) => setTimeout(() => r(null), 6000))]);
  clearInterval(alive);
  assert.ok(out, 'funkcja wisi');
  assert.ok(Date.now() - started < 5000);
  assert.equal(out.results.length, 4);
  assert.ok(out.results.every((r) => !r.ok && !r.calendarId));
});
await t('limit przy odczycie zajętych godzin: ponowienie, a gdy nie ustąpi — stan i blokady bez zmian', async () => {
  const pull = { targetId: 't1', calendarId: 'ania@gmail.com', from: '2026-12-10T00:00:00Z', to: '2026-12-20T00:00:00Z' };
  let out = await lab((_c, n) => (n === 1 ? limit() : { status: 200, body: { items: [] } })).run({ pulls: [pull] });
  assert.deepEqual([out.pulls[0].ok, out.pulls[0].targetId], [true, 't1']);
  out = await lab(() => limit()).run({ pulls: [pull] });
  assert.equal(out.pulls[0].ok, false);
  assert.ok(!out.pulls[0].targetId, 'bez targetId baza nie zmieni stanu');
  out = await lab(() => noRight).run({ pulls: [pull] });
  assert.deepEqual([out.pulls[0].code, out.pulls[0].targetId], [403, 't1']);
});

// ===== Masażysta dał robotowi samo prawo do odczytu =====
// Co zrobi baza z odczytami (calendar_apply_response, 0032): po kolei, o stanie decyduje ostatni wynik.
const pullStatus = (pulls, before) => pulls.filter((p) => p.targetId === 't1')
  .reduce((_s, p) => (p.ok ? 'ok' : [403, 404].includes(p.code) ? 'no_access' : 'error'), before);
const readAs = (role) => (c) => (c.method !== 'GET' ? (/reader/i.test(role) ? noRight : OK) : { status: 200, body: {
  ...(role && c.url.includes('accessRole') ? { accessRole: role } : {}),
  items: [{ status: 'confirmed', start: { dateTime: '2026-12-11T10:00:00Z' }, end: { dateTime: '2026-12-11T11:00:00Z' } }] } });
const pullT1 = { targetId: 't1', calendarId: 'ania@gmail.com', from: '2026-12-10T00:00:00Z', to: '2026-12-20T00:00:00Z' };
await t('samo prawo do odczytu: zajęte godziny wchodzą, a stan mówi o braku prawa zapisu', async () => {
  for (const role of ['reader', 'freeBusyReader']) {
    for (const ops of [[], [{ ...up, calendarId: 'ania@gmail.com' }]]) { // sam odczyt oraz odczyt z zapisem
      const out = await lab(readAs(role)).run({ ops, pulls: [pullT1] });
      assert.equal(out.pulls.filter((p) => p.ok && p.busy.length === 1).length, 1, 'zajęte godziny nadal blokują rezerwacje');
      assert.equal(pullStatus(out.pulls, 'ok'), 'no_access', role);
      assert.match(out.pulls.at(-1).error, /Robot nie ma prawa zapisu/);
    }
  }
});
await t('prawo zapisu (także bez wglądu w prywatne) albo brak informacji o prawie → „Działa”, bez straszenia', async () => {
  for (const role of ['writer', 'owner', 'writerWithoutPrivateAccess', '']) {
    const out = await lab(readAs(role)).run({ pulls: [pullT1] });
    assert.equal(out.pulls.length, 1);
    assert.equal(pullStatus(out.pulls, 'no_access'), 'ok', `po naprawie uprawnień „brak dostępu” znika sam (${role})`);
  }
});

console.log(`${ok}/${ok} OK`);
