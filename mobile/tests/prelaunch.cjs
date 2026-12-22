// Symulacja raportu przedpremierowego Google Play (pre-launch report) na wersji web aplikacji:
//  * wszystkie ekrany na 3 profilach Androida (mały telefon, Pixel 7, tablet) — błędy JS, zrzuty,
//  * dostępność jak Accessibility Scanner / ATF: cele dotyku >= 48 dp, kontrast tekstu, podpisy elementów klikalnych (axe-core),
//  * „robot” klikający wszystko, co klikalne, na każdym ekranie (awarie po kliknięciu).
// Użycie (w mobile/): npm i --no-save axe-core@4.10.2 && npx expo export --platform web --output-dir /tmp/web
//                     node tests/prelaunch.cjs /tmp/web /tmp/prelaunch [demo|preview]   (preview: PGHOST/PGPORT/PGDATABASE jak w e2e.cjs)
// Opcje: ROBOT_CLICKS=15 (dotknięć na ekran, 0 = bez robota), DEVICES=small,pixel,tablet. Wyniki: report.json (zapisywany na bieżąco).
// Pierwszy przegląd: docs/06-przeglad-bledow-2026-12-01.md.
const { chromium, devices } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const { execFileSync } = require('child_process');
const [root, out, mode = 'demo'] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
let AXE;
try { AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8'); }
catch { console.error('Brak axe-core — uruchom najpierw: npm i --no-save axe-core@4.10.2'); process.exit(1); }
const psql = (sql) => execFileSync('psql', ['-h', process.env.PGHOST, '-p', process.env.PGPORT || '5499', '-U', 'postgres', '-d', process.env.PGDATABASE || 'e2e', '-At', '-v', 'ON_ERROR_STOP=1', '-c', sql],
  { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const srv = http.createServer((q, r) => {
  let p = path.join(root, decodeURIComponent(q.url.split('?')[0]));
  if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) p = path.join(root, 'index.html');
  r.end(fs.readFileSync(p));
}).listen(8791);

const ROUTES = ['/', '/rezerwuj', '/wydarzenia', '/wiedza', '/konto', '/masaz', '/sauna', '/zapytanie', '/bony', '/bon-zamow', '/karnety',
  '/powiadomienia', '/wiadomosci', '/grafik', '/plan', '/ceny-dni', '/ceny-dni?id=t-ania', '/panel', '/admin/masaze', '/admin/masaz?id=new', '/admin/masazysci', '/admin/masazysta?id=new', '/admin/wlasciciele',
  '/admin/kategorie', '/admin/sauna', '/admin/wydarzenia', '/admin/wydarzenie', '/admin/zapytania', '/admin/aktualnosci', '/admin/wpis',
  '/admin/wiedza', '/admin/artykul', '/admin/push', '/admin/push-nowa', '/admin/bony', '/admin/bon-nowy', '/admin/bony-oferta', '/admin/bon-rodzaj',
  '/admin/karnety', '/admin/karnet-nowy', '/admin/karnety-oferta', '/admin/karnet-rodzaj',
  '/admin/teksty-automatow', '/moje-wiadomosci', '/admin/klienci', '/admin/klient?id=k-ala',
  '/admin/raporty', '/admin/zasoby', '/moje-bony', '/moje-bony?id=t-ania'];
const ALL_DEVICES = { small: ['maly-telefon-360', devices['Galaxy S8']], pixel: ['pixel-7', devices['Pixel 7']], tablet: ['tablet', devices['Galaxy Tab S4']] };
const DEVICES = (process.env.DEVICES || 'small,pixel,tablet').split(',').map((k) => ALL_DEVICES[k]).filter(Boolean);
const CLICKS = Number(process.env.ROBOT_CLICKS ?? 15);

async function newPage(b, dev) {
  const ctx = await b.newContext({ ...dev, deviceScaleFactor: 1, timezoneId: 'Europe/Warsaw', locale: 'pl-PL' });
  const pg = await ctx.newPage();
  pg.errors = [];
  pg.on('pageerror', (e) => pg.errors.push('pageerror: ' + e.message));
  pg.on('console', (m) => { if (m.type() === 'error') pg.errors.push('console: ' + m.text()); });
  pg.on('dialog', async (d) => { if (d.type() === 'confirm') await d.dismiss(); else await d.accept(); }); // „Na pewno?” → Nie (robot niczego nie kasuje)
  if (mode === 'preview') {
    await pg.exposeFunction('__pgQuery', (sql) => {
      try { return { json: psql(`select coalesce(json_agg(t), '[]'::json) from (${sql}) t`) }; }
      catch (e) { return { error: 'Failed to run sql query: ' + String(e.stderr || e.message) }; }
    });
    await pg.addInitScript(() => {
      const mcp = { callTool: async (server, tool, input) => {
        const r = await window.__pgQuery(input.query);
        if (r.error) throw { code: 'tool_error', message: JSON.stringify({ error: { message: r.error } }) };
        return { payload: { result: '<untrusted-data-x>\n' + r.json + '\n</untrusted-data-x>' } };
      } };
      window.claude = { use: async (n) => (n === 'mcp' ? mcp : null) };
    });
  } else {
    await pg.addInitScript(() => { window.__ZAPIECEK_MODE__ = 'demo'; });
  }
  return pg;
}

// Cele dotyku i podpisy — jak Accessibility Scanner (48 dp; w RN web 1 px CSS = 1 dp).
async function a11yScan(pg) {
  await pg.addScriptTag({ content: AXE });
  const axe = await pg.evaluate(async () => {
    const r = await window.axe.run(document, { runOnly: { type: 'rule', values: ['color-contrast', 'button-name', 'link-name', 'aria-allowed-role', 'aria-valid-attr-value', 'nested-interactive', 'image-alt', 'label', 'aria-toggle-field-name', 'aria-command-name'] } });
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length, sample: v.nodes.slice(0, 3).map((x) => (x.target || []).join(' ') + ' | ' + (x.failureSummary || '').split('\n').slice(1, 2).join(' ').slice(0, 140)) }));
  });
  const small = await pg.evaluate(() => {
    const els = [...document.querySelectorAll('[role="button"],[role="checkbox"],[role="switch"],[role="link"],a[href],button,input')];
    const vis = (e) => { const s = getComputedStyle(e); const r = e.getBoundingClientRect(); return s.visibility !== 'hidden' && s.display !== 'none' && r.width > 0 && r.height > 0; };
    return els.filter(vis).map((e) => { const r = e.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), label: (e.getAttribute('aria-label') || e.innerText || e.getAttribute('type') || '').trim().replace(/\s+/g, ' ').slice(0, 40) }; })
      .filter((x) => x.w < 48 || x.h < 48);
  });
  return { axe, small };
}

(async () => {
  const b = await chromium.launch();
  const report = { mode, devices: {}, robo: [] };
  // 1) każdy ekran na każdym urządzeniu
  for (const [name, dev] of DEVICES) {
    const pg = await newPage(b, dev);
    const rows = [];
    for (const r of ROUTES) {
      pg.errors.length = 0;
      await pg.goto('http://localhost:8791' + r);
      await pg.waitForTimeout(r === '/' ? 2500 : 1300);
      const file = `${name}${r.replace(/[/?=]/g, '_') || '_start'}.png`;
      await pg.screenshot({ path: path.join(out, file) });
      const overflowX = await pg.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      const scan = name === 'pixel-7' ? await a11yScan(pg) : { axe: [], small: [] };
      rows.push({ route: r, errors: [...pg.errors], overflowX, scan });
    }
    report.devices[name] = rows;
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    await pg.context().close();
  }
  // 2) robot: klika każdy element klikalny na każdym ekranie (Pixel 7)
  const pg = await newPage(b, devices['Pixel 7']);
  for (const r of CLICKS > 0 ? ROUTES : []) {
    await pg.goto('http://localhost:8791' + r); await pg.waitForTimeout(1200);
    const count = await pg.locator('[role="button"],[role="checkbox"],[role="switch"]').count();
    let clicked = 0;
    for (let i = 0; i < Math.min(count, CLICKS); i++) {
      pg.errors.length = 0;
      if (!pg.url().endsWith(r.split('?')[0]) && !pg.url().includes(r)) { await pg.goto('http://localhost:8791' + r); await pg.waitForTimeout(900); }
      const el = pg.locator('[role="button"],[role="checkbox"],[role="switch"]').nth(i);
      const label = ((await el.getAttribute('aria-label').catch(() => null)) || (await el.innerText().catch(() => '')) || '').trim().replace(/\s+/g, ' ').slice(0, 40);
      // robot nie wysyła formularzy i niczego nie usuwa
      if (/usuń|wyloguj|wyślij|zapisz|rezerwuj|zamów|sprzedaj|anuluj zam|odwołaj|kup|zablokuj|zaloguj|załóż/i.test(label)) continue;
      try { await el.click({ timeout: 1500 }); clicked++; } catch { continue; }
      await pg.waitForTimeout(350);
      if (pg.errors.length) report.robo.push({ route: r, label, errors: [...pg.errors] });
    }
    report.robo.push({ route: r, clicked });
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  }
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  // podsumowanie
  const all = Object.entries(report.devices).flatMap(([d, rows]) => rows.map((x) => ({ d, ...x })));
  console.log('EKRANY:', all.length, '| z błędem JS:', all.filter((x) => x.errors.length).length, '| poziome przewijanie:', all.filter((x) => x.overflowX).map((x) => `${x.d}${x.route}`).join(', ') || 'brak');
  for (const x of all.filter((x) => x.errors.length)) console.log('  BŁĄD', x.d, x.route, x.errors.slice(0, 2).join(' || ').slice(0, 300));
  const robErr = report.robo.filter((x) => x.errors);
  console.log('ROBOT: kliknięć', report.robo.reduce((n, x) => n + (x.clicked || 0), 0), '| awarie po kliknięciu:', robErr.length);
  for (const x of robErr.slice(0, 10)) console.log('  AWARIA', x.route, '→', x.label, ':', x.errors[0].slice(0, 200));
  const px = report.devices['pixel-7'] || [];
  const axeAgg = {};
  for (const x of px) for (const v of x.scan.axe) { axeAgg[v.id] = axeAgg[v.id] || { impact: v.impact, screens: 0, nodes: 0, sample: v.sample[0], where: [] }; axeAgg[v.id].screens++; axeAgg[v.id].nodes += v.n; axeAgg[v.id].where.push(x.route); }
  console.log('DOSTĘPNOŚĆ (axe):'); for (const [k, v] of Object.entries(axeAgg)) console.log(`  ${k} [${v.impact}] ekranów ${v.screens}, elementów ${v.nodes} — np. ${v.sample} — ${v.where.slice(0, 6).join(' ')}`);
  const smallAgg = {};
  for (const x of px) for (const s of x.scan.small) { const k = `${s.label || '(bez podpisu)'} ${s.w}×${s.h}`; smallAgg[k] = smallAgg[k] || []; smallAgg[k].push(x.route); }
  console.log('CELE DOTYKU < 48 dp:', Object.keys(smallAgg).length, 'rodzajów');
  for (const [k, v] of Object.entries(smallAgg).sort((a, b) => b[1].length - a[1].length).slice(0, 25)) console.log(`  ${k} — ${v.length} ekr. (${v.slice(0, 4).join(' ')})`);
  await b.close(); srv.close();
})();
