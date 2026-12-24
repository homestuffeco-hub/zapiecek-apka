// Zasady właściciela na ekranach (0083): przeklikanie prawdziwej aplikacji (tryb live) w przeglądarce telefonu.
// Zapytania do Supabase są przechwytywane i idą do LOKALNEJ bazy; każde inne połączenie poza localhost jest zrywane, więc żywa baza nie bierze udziału.
// Baza: świeża kopia przygotowana jak „e2e” (nagłówek tests/e2e.cjs). Skrypt sam dodaje klientkę, grafik, wydarzenie i promocje, więc na każdy przebieg potrzebna jest nowa kopia.
// Użycie (w mobile/): npx expo export --platform web --output-dir <web> && PGDATABASE=… node tests/rules-screens.cjs <web> <katalog na zrzuty>
process.env.TZ = 'Europe/Warsaw';
const pw = (() => { try { return require('playwright'); } catch { return require('playwright-core'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
const { spawn } = require('child_process');
const [root, out] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const PORT = Number(process.env.PORT || 8791);
const OWNER = '00000000-0000-0000-0000-00000000a001', ALA = '00000000-0000-0000-0000-00000000c001';

// Zapytanie przez stdin, bo polskie litery w argumentach psql na Windowsie się psują.
const psql = (sql, user = 'postgres') => new Promise((ok, bad) => {
  const p = spawn('psql', ['-h', process.env.PGHOST || 'localhost', '-p', process.env.PGPORT || '5499', '-U', user, '-d', process.env.PGDATABASE || 'e2e', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose', '-f', '-'],
    { env: { ...process.env, PGCLIENTENCODING: 'UTF8' } });
  let o = '', e = '';
  p.stdout.setEncoding('utf8').on('data', (x) => { o += x; }); p.stderr.setEncoding('utf8').on('data', (x) => { e += x; });
  p.on('close', (c) => (c === 0 ? ok(o.trim()) : bad(new Error(e.trim()))));
  p.stdin.end(sql);
});
const lit = (v) => (v === null || v === undefined ? 'null' : typeof v === 'number' || typeof v === 'boolean' ? String(v)
  : typeof v === 'string' ? `'${v.replace(/'/g, "''")}'` : `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb`);
const rpc = async (uid, fn, args) => {
  const list = Object.entries(args || {}).map(([k, v]) => `${k} => ${lit(v)}`).join(', ');
  const who = uid ? `set local role authenticated; set local test.uid = '${uid}';` : 'set local role anon;';
  return JSON.parse(await psql(`begin; ${who} select coalesce(json_agg(t), '[]'::json) from (select public.${fn}(${list}) as r) t; commit;`, 'tester'))[0]?.r ?? null;
};
const owner = (fn, args) => rpc(OWNER, fn, args);

const srv = http.createServer((q, r) => {
  let p = path.join(root, decodeURIComponent(q.url.split('?')[0]));
  if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) p = path.join(root, 'index.html');
  r.end(fs.readFileSync(p));
}).listen(PORT);
const results = [];
const check = (cond, name, extra = '') => { results.push(!!cond); console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}${cond || !extra ? '' : ` [${extra}]`}`); };
const p2 = (n) => String(n).padStart(2, '0');
const inDays = (n) => { const t = new Date(), d = new Date(t.getFullYear(), t.getMonth(), t.getDate() + n); return d; };
const iso = (n) => { const d = inDays(n); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
const MONTHS_OF = ['stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca', 'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia'];
const WEEK = ['Niedziela', 'Poniedziałek', 'Wtorek', 'Środa', 'Czwartek', 'Piątek', 'Sobota'];
const at = (n, hm) => new Date(`${iso(n)}T${hm}:00`).toISOString();

async function prepare() {
  await psql(`insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
    ('${OWNER}', 'wlasciciel@example.com', now(), '{"full_name": "Właściciel"}'), ('${ALA}', 'ala@example.com', now(), '{"full_name": "Alicja Nowak"}');
    update profiles set role = 'admin' where id = '${OWNER}'; update profiles set phone = '600100200' where id = '${ALA}';`);
  // Pierwsza osoba robi tylko pierwszy masaż, druga tylko drugi: zmiana masażu musi zmienić osobę.
  const d = JSON.parse(await psql(`with s as (select id, name, row_number() over (order by sort, name) n from services where category = 'masaz' and active and archived_at is null
      and exists (select 1 from service_variants v where v.service_id = services.id and v.active and v.duration_minutes = 60) limit 2),
    p as (select id, display_name, row_number() over (order by sort, display_name) n from providers where active limit 2)
    select json_build_object('s', (select json_agg(s order by n) from s), 'p', (select json_agg(p order by n) from p))`));
  await psql(`update providers set active = (id in ('${d.p[0].id}', '${d.p[1].id}')), all_services = false;
    delete from service_providers; insert into service_providers (service_id, provider_id) values ('${d.s[0].id}', '${d.p[0].id}'), ('${d.s[1].id}', '${d.p[1].id}');
    delete from availability_rules where provider_id is not null; delete from provider_shifts;
    insert into provider_shifts (provider_id, during) select x.id, tstzrange((d::date + time '08:00') at time zone 'Europe/Warsaw', (d::date + time '22:00') at time zone 'Europe/Warsaw', '[)')
      from providers x, generate_series(date '${iso(1)}', date '${iso(40)}', interval '1 day') d where x.active;`);
  d.v = await psql(`select id from service_variants where service_id = '${d.s[0].id}' and active and duration_minutes = 60 limit 1`);
  const type = (await rpc(null, 'app_events', {})).types[0].id;
  d.event = await owner('admin_save_event', { p: { typeId: type, title: 'Noc saunowa', start: at(5, '18:00'), end: at(5, '23:00'), capacity: 40, price: 50 } });
  await owner('admin_save_massage_rules', { p: { eventMaxSeats: 4, maxAheadDays: 20, cancelHours: 96, cancelEnforce: true, leadMin: 60 } });
  d.group = await owner('admin_save_promotion', { p: { title: 'Grupa na wydarzenie', price: 200, eveningSeats: 6, eventMode: 'any' } });
  d.massage = await owner('admin_save_promotion', { p: { title: 'Masaż w promocji', serviceId: d.s[0].id, variantId: d.v, price: 150 } });
  d.pack = await owner('admin_save_promotion', { p: { title: 'Masaż i wieczór', serviceId: d.s[0].id, variantId: d.v, price: 250, eveningSeats: 2, eveningMode: 'any' } });
  const room = await psql("select id from resources where kind = 'massage_room' and active order by name limit 1");
  await rpc(ALA, 'book_promotion', { p_promo: d.pack, p_resource: room, p_provider: d.p[0].id, p_start: at(2, '12:00'), p_evening: iso(8) });
  await owner('admin_set_sauna_evening', { p_date: iso(9), p_open: true, p_capacity: 30 });
  return d;
}

(async () => {
  const d = await prepare();
  const b = await pw.chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  const errors = [];
  // Osoba zalogowana na „telefonie”: sesja w pamięci przeglądarki, baza dostaje jej identyfikator.
  const phone = async (uid, timezoneId = 'Europe/Warsaw') => {
    const ctx = await b.newContext({ ...pw.devices['Pixel 7'], deviceScaleFactor: 1, timezoneId, locale: 'pl-PL', serviceWorkers: 'block' });
    const user = { id: uid, aud: 'authenticated', role: 'authenticated', email: uid === OWNER ? 'wlasciciel@example.com' : 'ala@example.com', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
    const b64 = (x) => Buffer.from(JSON.stringify(x)).toString('base64url');
    const exp = Math.floor(Date.now() / 1000) + 86_400;
    const session = { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: uid, role: 'authenticated', exp })}.test`, refresh_token: 'test', token_type: 'bearer', expires_in: 86_400, expires_at: exp, user };
    await ctx.addInitScript((s) => { localStorage.setItem('sb-giqiqimtvrnkifsvnvrv-auth-token', s); }, JSON.stringify(session));
    await ctx.route('**/*', async (route) => {
      const q = route.request(), u = new URL(q.url());
      if (u.hostname === 'localhost' || u.protocol === 'data:' || u.protocol === 'blob:') return route.continue();
      if (!u.hostname.endsWith('.supabase.co')) return route.abort();
      const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'content-type': 'application/json' };
      const send = (status, x) => route.fulfill({ status, headers, body: JSON.stringify(x) });
      if (q.method() === 'OPTIONS') return send(200, {});
      const m = u.pathname.match(/^\/rest\/v1\/rpc\/([a-z0-9_]+)$/);
      if (m) {
        try { return await send(200, await rpc(uid, m[1], q.postDataJSON() || {})); }
        catch (e) { const x = String(e.message).match(/ERROR:\s+([0-9A-Z]{5}): (.*)/); return send(400, { code: x?.[1], message: x?.[2] ?? String(e.message) }); }
      }
      if (u.pathname === '/auth/v1/user') return send(200, user);
      if (u.pathname === '/auth/v1/settings') return send(200, { external: { google: true, email: true } });
      return send(404, { message: 'poza testem' });
    });
    const pg = await ctx.newPage();
    pg.on('pageerror', (e) => errors.push(e.message));
    const dialogs = [];
    pg.on('dialog', async (x) => { dialogs.push(x.message()); await x.accept(); });
    return {
      pg, ctx, last: () => dialogs[dialogs.length - 1] || '',
      go: async (p) => { await pg.goto(`http://localhost:${PORT}${p}`); await pg.waitForTimeout(2500); },
      body: async () => pg.locator('body').innerText(),
      btn: (name) => pg.getByRole('button', { name, exact: true }),
      shot: (name) => pg.screenshot({ path: path.join(out, `${name}.png`), fullPage: true }),
    };
  };
  // Wybrany przycisk poznajemy po kolorze akcentu: wersja web nie przekazuje stanu „wybrany” z accessibilityState.
  const chosen = async (x, name) => (await x.btn(name).count()) > 0 && await x.btn(name).first().evaluate((el) => getComputedStyle(el.firstElementChild).backgroundColor === 'rgb(217, 160, 91)');
  const dayChips = (x) => x.pg.getByRole('button', { name: /^(nd|pon|wt|śr|czw|pt|sob), \d+ \S+(, .+)?$/ }).count();
  const [P1, P2] = d.p.map((x) => x.display_name), [S1, S2] = d.s.map((x) => x.name);
  const ala = await phone(ALA);

  // 1 i 4: Masaż
  await ala.go('/masaz');
  check((await ala.body()).includes(S1) && await chosen(ala, 'Dowolna osoba'), 'Masaż: domyślnie „Dowolna osoba”');
  const n20 = await dayChips(ala);
  check(n20 === 21, 'Masaż: lista dni idzie 20 dni naprzód, jak ustawił właściciel', `dni: ${n20}`);
  // 2: Wydarzenia
  await ala.go('/wydarzenia');
  await ala.btn('Zarezerwuj bilet').first().click(); await ala.pg.waitForTimeout(300);
  for (let i = 0; i < 8; i++) await ala.btn('+').first().click();
  const tickets = await ala.pg.getByLabel(/^Liczba biletów: \d+$/).first().getAttribute('aria-label');
  check(tickets === 'Liczba biletów: 4', 'Wydarzenia: licznik zatrzymuje się na 4 biletach z zasad', tickets);
  await ala.shot('wydarzenia');
  // 1: promocja, kalendarz masażu
  await ala.go(`/promocja?id=${d.massage}`);
  const dayInCalendar = async (n) => {
    const x = inDays(n), name = `${x.getDate()} ${MONTHS_OF[x.getMonth()]}`;
    for (let i = 0; i < 3 && !(await ala.pg.getByRole('button', { name: new RegExp(`^${name}( — niedostępny)?$`) }).count()); i++) await ala.pg.getByLabel('Następny miesiąc').click();
    return ala.btn(name).count();
  };
  // limit liczy się co do godziny (jak w bazie), więc 20. dzień otwiera się dopiero o tej porze, o której ktoś patrzy
  const open = inDays(19).getDay() === 6 ? 18 : 19; // w sobotę nikt tu nie masuje
  check(await dayInCalendar(open) === 1 && await dayInCalendar(21) === 0, 'Promocja: przedostatni dzień do wyboru, 21. już nie');
  check(await chosen(ala, 'Dowolna osoba'), 'Promocja: domyślnie „Dowolna osoba”, gdy właściciel ją dopuszcza');

  // 4 i 5: „Dowolna osoba” wyłączona
  await owner('admin_save_massage_rules', { p: { anyPerson: false, maxAheadDays: 5 } });
  await ala.go('/masaz');
  check(await ala.btn('Dowolna osoba').count() === 0 && await chosen(ala, P1), 'Masaż bez „Dowolnej osoby”: wybrana pierwsza osoba, która robi ten masaż');
  const n5 = await dayChips(ala);
  check(n5 === 6, 'Masaż: 5 dni naprzód = dziś i 5 kolejnych', `dni: ${n5}`);
  await ala.pg.getByText(S2, { exact: true }).first().click(); await ala.pg.waitForTimeout(500);
  check(await chosen(ala, P2) && await ala.btn(P1).count() === 0, 'Masaż bez „Dowolnej osoby”: po zmianie masażu wybrana osoba, która go robi');
  await ala.shot('masaz-bez-dowolnej');
  await ala.go(`/promocja?id=${d.massage}`);
  let t = await ala.body();
  check(await ala.btn('Dowolna osoba').count() === 0 && t.includes('Najpierw wybierz, kto masuje.') && !(await chosen(ala, P1)), 'Promocja bez „Dowolnej osoby”: nic nie jest wybrane, prośba o wybór');
  await ala.shot('promocja-bez-osoby');
  await ala.pg.getByRole('checkbox').first().click();
  await ala.pg.getByRole('button', { name: /^Rezerwuję/ }).click(); await ala.pg.waitForTimeout(400);
  check(ala.last().startsWith('Wybierz osobę'), 'Promocja: „Rezerwuję” bez osoby mówi, czego brakuje', ala.last());
  await ala.btn(P1).click(); await ala.pg.waitForTimeout(400);
  check(await chosen(ala, P1) && !(await ala.body()).includes('Najpierw wybierz, kto masuje.'), 'Promocja: po wskazaniu osoby widać dni');

  // 3: promocja dla 6 osób przy limicie 4 miejsc na klienta
  await ala.go(`/promocja?id=${d.group}`);
  await ala.pg.getByRole('radio').first().click();
  await ala.pg.getByRole('checkbox').first().click();
  await ala.pg.getByRole('button', { name: /^Rezerwuję/ }).click(); await ala.pg.waitForTimeout(2000);
  const seats = await psql(`select coalesce(sum(bi.seats), 0) from booking_items bi join bookings b on b.id = bi.booking_id where bi.session_id = '${d.event}' and b.status <> 'cancelled'`);
  check(ala.last().startsWith('Zarezerwowano') && seats === '6', 'Promocja dla 6 osób zarezerwowana mimo limitu 4 biletów', `${ala.last()} / ${seats}`);

  // 7: Konto — pakiet z masażem pojutrze, okno odwołania 96 h
  await ala.go('/konto');
  t = await ala.body();
  const calls = t.split('Termin bezpłatnego odwołania minął. Zadzwoń do nas.').length - 1, offs = await ala.btn('Odwołaj').count();
  check(calls === 2 && offs === 1, 'Konto: obie części pakietu po oknie masażu „zadzwoń”, samo wydarzenie nadal „Odwołaj”', `zadzwoń ${calls}, odwołaj ${offs}`);
  await ala.shot('konto');

  // 9: Wynajem na telefonie w Nowym Jorku
  const far = await phone(ALA, 'America/New_York');
  await far.go('/wynajem');
  await far.pg.getByRole('checkbox', { name: 'Duża sauna sucha' }).click();
  await far.pg.getByRole('button', { name: `Wynajem: ${inDays(6).toLocaleDateString('pl-PL', { weekday: 'short', day: 'numeric', month: 'long' })}`, exact: true }).click({ timeout: 4000 }).catch(() => {});
  await far.pg.waitForTimeout(400);
  const hours = (await far.pg.getByRole('button', { name: /^\d\d:\d\d$/ }).allInnerTexts()).join(' ');
  // 0085: godziny wynajmu 10–23, godziny pracy sauny dla gości (17–23) go nie zawężają
  check(hours === '10:00 11:00 12:00 13:00 14:00 15:00 16:00 17:00 18:00 19:00 20:00', 'Wynajem na telefonie w innej strefie: godziny jak w Polsce', hours);
  if (await far.btn('17:00').count()) {
    await far.btn('17:00').click();
    await far.pg.getByLabel('Telefon', { exact: true }).fill('600 100 200');
    await far.pg.getByRole('button', { name: /^Wyślij prośbę o termin/ }).click(); await far.pg.waitForTimeout(2000);
  }
  const wanted = await psql("select coalesce(max(to_char(lower(wanted) at time zone 'Europe/Warsaw', 'YYYY-MM-DD HH24:MI')), 'brak') from venue_inquiries");
  check(wanted === `${iso(6)} 17:00` && far.last().includes('17:00–20:00') && (await far.body()).includes('17:00–20:00'), 'Prośba z innej strefy trafia na 17:00 czasu polskiego i tak ją widać', `${wanted} / ${far.last()}`);
  await far.shot('wynajem-nowy-jork');

  // 6: Panel → Przerwy i godziny
  const own = await phone(OWNER);
  await own.go('/przerwy');
  const flag = own.pg.getByRole('switch', { name: 'Klient może wybrać „Dowolna osoba”' });
  await flag.click();
  await own.pg.getByLabel('Zaplanowane masaże na klienta, liczba').fill('3');
  check(await own.btn('Zapisz (2)').count() === 1, 'Przerwy: dwie niezapisane zmiany (liczba i przełącznik)');
  await own.btn('Cofnij zmiany').click(); await own.pg.waitForTimeout(400);
  check(await own.btn('Zapisane').count() === 1 && await flag.getAttribute('aria-checked') === 'false', 'Przerwy: „Cofnij zmiany” cofa liczby i przełączniki');
  await own.shot('przerwy');
  // 8: Panel → Sauna na wyłączność
  await own.go('/admin/wylacznosc');
  for (let i = 0; i < 3; i++) await own.btn('Do godziny: więcej').click();
  await own.btn('Poniedziałek: ustaw własne godziny').click();
  await own.btn('Poniedziałek: do: mniej').click(); await own.btn('Poniedziałek: do: więcej').click();
  await own.shot('wylacznosc');
  await own.btn('Zapisz cennik').click(); await own.pg.waitForTimeout(1500);
  const saved = await psql("select settings->'rental'->>'openTo' || ' ' || coalesce(settings->'rental'->'hoursByDay'->'1'->>1, '-') from locations limit 1");
  check(saved === '24:00 24:00' && own.last().startsWith('Zapisano'), 'Sauna na wyłączność: „Wynajem do” i poniedziałek zapisane do 24:00', `${saved} / ${own.last()}`);
  // 10: Panel → Godziny pracy sauny
  await own.go('/admin/sauna');
  await own.pg.getByRole('switch', { name: `${WEEK[inDays(9).getDay()]}: sauna czynna`, exact: true }).click();
  await own.btn('Zapisz godziny').click(); await own.pg.waitForTimeout(1500);
  check(own.last().includes('1 dzień ustawiony ręcznie zostaje otwarty'), 'Godziny pracy sauny: po zamknięciu dnia tygodnia widać, ile dni zostaje otwartych', own.last());
  await own.shot('godziny-sauny');

  check(!errors.length, 'żaden ekran nie zgłosił błędu', errors.slice(0, 3).join(' | '));
  await b.close(); srv.close();
  console.log(`${results.filter(Boolean).length} OK, ${results.filter((x) => !x).length} FAIL`);
  process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
