// Test całej aplikacji w przeglądarce telefonu (Playwright), trzy tryby:
//  preview — atrapa connectora Supabase (jak podgląd na claude.ai) → lokalny PostgreSQL z migracjami i katalogiem,
//  demo    — dane przykładowe,
//  live    — prawdziwa aplikacja bez dostępu do Supabase (sprawdza komunikat o braku połączenia).
// Przygotowanie: baza „e2e” = supabase/tests/auth_shim.sql + migrations/*.sql + tests/grants.sql + seed_zapiecek.sql + seed_sauna_events.sql + seed_content.sql + seed_vouchers.sql + seed_passes.sql (i zaproszenie wlasciciel@example.com).
// Użycie (w mobile/): npx expo export --platform web --output-dir /tmp/web && PGHOST=… PGPORT=… node tests/e2e.cjs /tmp/web /tmp/shots preview
process.env.TZ = 'Europe/Warsaw'; // daty jak w bazie (dzień w Polsce)
const { chromium, devices } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const { execFileSync } = require('child_process');
const [root, out, mode] = process.argv.slice(2); // mode: preview | demo | live
const D = process.env.PGHOST || '/var/tmp/pgt'; // lokalny PostgreSQL z bazą testową (patrz nagłówek)
const psql = (sql) => execFileSync('psql', ['-h', D, '-p', process.env.PGPORT || '5499', '-U', 'postgres', '-d', process.env.PGDATABASE || 'e2e', '-At', '-v', 'ON_ERROR_STOP=1', '-c', sql],
  { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const srv = http.createServer((q, r) => {
  let p = path.join(root, decodeURIComponent(q.url.split('?')[0]));
  if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) p = path.join(root, 'index.html');
  r.end(fs.readFileSync(p));
}).listen(8790);
const results = [];
const check = (cond, name) => { results.push(`${cond ? 'OK  ' : 'FAIL'} ${name}`); };
const DOW = ['nd', 'pon', 'wt', 'śr', 'czw', 'pt', 'sob'];
const MON = ['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru'];
const inDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${DOW[d.getDay()]}, ${d.getDate()} ${MON[d.getMonth()]}`; };

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['Pixel 7'], deviceScaleFactor: 1, timezoneId: 'Europe/Warsaw', locale: 'pl-PL' });
  const pg = await ctx.newPage();
  const errors = [];
  pg.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  pg.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  const dialogs = [];
  let acceptPushOffer = false; // „Powiadomić klientów?” po dodaniu wydarzenia/artykułu — domyślnie „Nie”
  pg.on('dialog', async (d) => {
    dialogs.push(d.message());
    if (d.message().startsWith('Powiadomić klientów') && !acceptPushOffer) await d.dismiss(); else await d.accept();
  });
  const lastDialog = () => dialogs[dialogs.length - 1] || '';
  const go = async (p) => { await pg.goto('http://localhost:8790' + p); await pg.waitForTimeout(1800); };
  const body = async () => (await pg.locator('body').innerText()).toLowerCase(); // nagłówki kart mają styl WIELKICH LITER

  if (mode === 'preview') {
    let calls = 0;
    await pg.exposeFunction('__pgQuery', (sql) => {
      calls++;
      try { return { json: psql(`select coalesce(json_agg(t), '[]'::json) from (${sql}) t`) }; }
      catch (e) { return { error: 'Failed to run sql query: ' + String(e.stderr || e.message) }; }
    });
    await pg.addInitScript(() => {
      const mcp = { callTool: async (server, tool, input) => {
        if (server !== 'Supabase' || tool !== 'execute_sql') throw { code: 'not_in_manifest', message: 'poza manifestem' };
        const r = await window.__pgQuery(input.query);
        if (r.error) throw { code: 'tool_error', message: JSON.stringify({ error: { name: 'HttpException', message: r.error } }) };
        return { payload: { result: 'Below is the result of the SQL query.\n\n<untrusted-data-e2e>\n' + r.json + '\n</untrusted-data-e2e>\n\nUse this data' } };
      } };
      window.claude = { use: async (n) => (n === 'mcp' ? mcp : null) };
    });

    await go('/konto');
    check((await body()).includes('podgląd na żywo'), 'konto: tryb podglądu na żywo');
    check((await body()).includes('panel właściciela'), 'konto: właściciel widzi panel');

    await go('/admin/masaze');
    let t = await body();
    check(t.includes('15 widocznych dla klientów · 1 ukrytych'), 'panel: 15 widocznych i 1 ukryty — prosto z bazy');
    await pg.screenshot({ path: out + '/p-masaze.png', fullPage: true });

    await pg.getByLabel('Masaż bambusami widoczny dla klientów').click(); await pg.waitForTimeout(1200);
    check(psql("select active from services where name = 'Masaż bambusami'") === 'f', 'przełącznik chowa masaż w bazie');

    await pg.getByText('+ Dodaj masaż').click(); await pg.waitForTimeout(1000);
    await pg.getByLabel('Nazwa', { exact: true }).fill('Masaż czekoladą');
    await pg.getByLabel('Cena za 60 minut').fill('210');
    await pg.getByText('Nowość', { exact: true }).click();
    await pg.getByText('Zapisz', { exact: true }).click(); await pg.waitForTimeout(1800);
    check(psql("select s.badge || ' ' || v.duration_minutes || ' ' || v.price from services s join service_variants v on v.service_id = s.id where s.name = 'Masaż czekoladą'") === 'new 60 210.00',
      'nowy masaż zapisany w bazie (Nowość, 60 min, 210 zł)');

    await go('/admin/masaze');
    await pg.getByLabel('Edytuj Masaż relaksacyjny', { exact: true }).click(); await pg.waitForTimeout(1200);
    await pg.getByLabel('Cena za 60 minut').fill('199');
    await pg.getByText('Zapisz', { exact: true }).click(); await pg.waitForTimeout(1800);
    check(psql("select price from service_variants where id = md5('zapiecek:v-relaks-60')::uuid") === '199.00', 'zmiana ceny trafia do tego samego wariantu');

    await go('/admin/kategorie');
    await pg.getByLabel('Nazwa nowej kategorii').fill('relaks');
    await pg.getByText('+ Dodaj kategorię').click(); await pg.waitForTimeout(1500);
    check(lastDialog() === 'Taka kategoria już jest.', 'błąd z bazy pokazany po ludzku: „' + lastDialog() + '”');
    await pg.getByLabel('Nazwa nowej kategorii').fill('Dla par');
    await pg.getByText('+ Dodaj kategorię').click(); await pg.waitForTimeout(1500);
    check(psql("select count(*) from service_categories where name = 'Dla par'") === '1', 'nowa kategoria w bazie');

    await go('/admin/masazysci');
    await pg.getByLabel('Edytuj Nowy masażysta 4').click(); await pg.waitForTimeout(1200);
    await pg.getByLabel('Imię', { exact: true }).fill('Kasia');
    await pg.getByText('Przyjmuje klientów', { exact: true }).click();
    await pg.getByText('Zapisz', { exact: true }).click(); await pg.waitForTimeout(1800);
    check(psql("select display_name || ' ' || active from providers where id = md5('zapiecek:t-nowy-4')::uuid") === 'Kasia true', 'masażystka Kasia zapisana i włączona');

    await pg.getByLabel('Edytuj Darek').click(); await pg.waitForTimeout(1200);
    await pg.getByLabel('E-mail albo telefon (WhatsApp)', { exact: true }).fill('darek@example.com');
    await pg.getByText('Powiąż konto', { exact: true }).click(); await pg.waitForTimeout(1500);
    check(lastDialog().includes('Nie ma konta z adresem darek@example.com'), 'powiązanie z nieistniejącym kontem — jasny komunikat z bazy');
    await pg.getByLabel('E-mail albo telefon (WhatsApp)', { exact: true }).fill('511 222 333');
    await pg.getByText('Powiąż konto', { exact: true }).click(); await pg.waitForTimeout(1500);
    check(lastDialog().includes('przez WhatsApp'), 'masażysta po numerze telefonu (WhatsApp) — jasny komunikat, gdy konta jeszcze nie ma');

    await go('/grafik');
    await pg.getByText('Siergiej (dochodzi)', { exact: true }).click(); await pg.waitForTimeout(300);
    await pg.locator(`[aria-label^="${inDays(2)}"]`).first().click(); await pg.waitForTimeout(300);
    await pg.getByText('Popołudnie 14:00–18:00').click(); await pg.waitForTimeout(1800);
    check(psql("select count(*) from provider_shifts where provider_id = md5('zapiecek:t-siergiej')::uuid") === '1', 'dyżur Siergieja zapisany w bazie');
    await pg.getByText('Popołudnie 14:00–18:00').click(); await pg.waitForTimeout(1500);
    check(lastDialog().includes('nachodzi'), 'nakładający się dyżur odrzucony przez bazę');
    await pg.screenshot({ path: out + '/p-grafik.png', fullPage: true });

    await go('/masaz');
    t = await body();
    check(!t.includes('masaż bambusami') && t.includes('masaż czekoladą'), 'klient: ukryty znika, nowy widoczny');
    await pg.getByText('Siergiej', { exact: true }).click(); await pg.waitForTimeout(300);
    await pg.locator(`[aria-label="${inDays(2)}"]`).click(); await pg.waitForTimeout(500);
    const hours = await pg.locator('text=/^\\d\\d:\\d\\d$/').allInnerTexts();
    check(hours[0] === '14:00' && hours[hours.length - 1] === '17:00', 'godziny u Siergieja z dyżuru 14–18: ' + hours.join(' '));
    await pg.getByText(hours[0], { exact: true }).click();
    await pg.getByText('Nie mam przeciwwskazań do masażu').click();
    await pg.getByText('Rezerwuję', { exact: true }).click(); await pg.waitForTimeout(800);
    check(lastDialog().toLowerCase().includes('w podglądzie rezerwacje są wyłączone'), 'w podglądzie rezerwacja jasno wyłączona');
    await pg.screenshot({ path: out + '/p-masaz.png', fullPage: true });

    // --- sauna: ustawienia, pojedynczy wieczór, gość z telefonu ---
    await go('/admin/sauna');
    t = await body();
    check(t.includes('wieczory w saunie') && t.includes('ustaw cenę'), 'panel sauny: z bazy, przypomina o cenie');
    await pg.screenshot({ path: out + '/p-sauna-top.png' });
    await pg.getByLabel('Cena wejścia').fill('79');
    await pg.getByText('Zapisz ustawienia', { exact: true }).click(); await pg.waitForTimeout(1800);
    check(psql("select price from services where id = md5('zapiecek:s-sauna-wieczor')::uuid") === '79.00', 'cena wieczoru zapisana w bazie (79 zł)');
    await pg.getByLabel(`${inDays(3)} otwarte`).click(); await pg.waitForTimeout(1500);
    check(psql(`select cancelled from sessions where kind = 'sauna_evening' and evening_date = (now() at time zone 'Europe/Warsaw')::date + 3`) === 't',
      'przełącznik zamyka jeden wieczór w bazie');
    await pg.screenshot({ path: out + '/p-sauna-panel.png', fullPage: true });
    await pg.getByLabel(`Wieczór ${inDays(2)}`).click(); await pg.waitForTimeout(1500);
    await pg.getByLabel('Imię i nazwisko', { exact: true }).fill('Jan Telefon');
    await pg.getByLabel('Telefon', { exact: true }).fill('600 100 200');
    await pg.getByText('Dopisz gościa', { exact: true }).last().click(); await pg.waitForTimeout(1800);
    check(psql(`select bi.seats || ' ' || b.notes from bookings b join booking_items bi on bi.booking_id = b.id join sessions s on s.id = bi.session_id
      where b.booked_for_name = 'Jan Telefon' and s.evening_date = (now() at time zone 'Europe/Warsaw')::date + 2`) === '2 tel. 600 100 200', 'gość z telefonu zapisany (2 os.)');
    check((await body()).includes('jan telefon · 2 osoby'), 'gość widoczny na liście gości');
    await pg.screenshot({ path: out + '/p-wieczor.png', fullPage: true });

    // --- wydarzenia: nowe wydarzenie w panelu ---
    await go('/admin/wydarzenia');
    await pg.getByText('+ Dodaj wydarzenie', { exact: true }).click(); await pg.waitForTimeout(1200);
    await pg.getByLabel('Nazwa', { exact: true }).fill('Noc saunowa testowa');
    await pg.getByLabel('Cena biletu').fill('120');
    await pg.getByText('Zapisz', { exact: true }).click(); await pg.waitForTimeout(1800);
    check(psql("select capacity || ' ' || price || ' ' || to_char(starts_at at time zone 'Europe/Warsaw', 'HH24:MI') from sessions where kind = 'event' and title = 'Noc saunowa testowa'") === '20 120.00 19:00',
      'wydarzenie zapisane w bazie (20 miejsc, 120 zł, 19:00)');
    check((await body()).includes('noc saunowa testowa'), 'wydarzenie na liście w panelu');

    // --- klient: sauna i wydarzenia z bazy ---
    await go('/sauna');
    t = await body();
    check(t.includes('79 zł za osobę') && t.includes('sauna sucha'), 'klient: cena i „co w cenie” z bazy');
    check(await pg.locator(`[aria-label="${inDays(3)}, nieczynne"]`).count() === 1, 'klient: zamknięty wieczór oznaczony „nieczynne”');
    await pg.locator(`[aria-label^="${inDays(2)},"]`).click(); await pg.waitForTimeout(300);
    check((await body()).includes('21 wolnych miejsc'), 'klient: gość z telefonu zajął miejsca (21 wolnych)');
    await pg.getByText('Nie mam przeciwwskazań do korzystania z sauny').click();
    await pg.getByText('Rezerwuję', { exact: true }).click(); await pg.waitForTimeout(800);
    check(lastDialog().toLowerCase().includes('w podglądzie rezerwacje są wyłączone'), 'sauna: w podglądzie rezerwacja jasno wyłączona');
    await pg.screenshot({ path: out + '/p-sauna.png', fullPage: true });
    await go('/wydarzenia');
    t = await body();
    check(t.includes('noc saunowa testowa') && t.includes('120 zł') && t.includes('są wolne miejsca') && !t.includes('20 z 20'), 'klient: wydarzenie z bazy z ceną, bez liczby wolnych miejsc');
    await pg.screenshot({ path: out + '/p-wydarzenia.png', fullPage: true });
    await go('/');
    check((await body()).includes('najbliższe wydarzenie') && (await body()).includes('noc saunowa testowa'), 'start: najbliższe wydarzenie z bazy');

    // --- narzędzia właściciela: zadania, zapytanie o wynajem, plan dnia ---
    await go('/panel');
    await pg.getByLabel('Nowe zadanie').fill('Zamówić ręczniki');
    await pg.getByText('Na dziś', { exact: true }).click();
    await pg.getByText('Dodaj', { exact: true }).click(); await pg.waitForTimeout(1500);
    check(psql("select title || ' ' || (due_date = (now() at time zone 'Europe/Warsaw')::date) from tasks") === 'Zamówić ręczniki true', 'zadanie zapisane w bazie (na dziś)');
    await pg.getByLabel('Zamówić ręczniki', { exact: true }).click(); await pg.waitForTimeout(1500);
    check(psql("select done from tasks where title = 'Zamówić ręczniki'") === 't', 'odhaczone zadanie zapisane w bazie');
    await pg.screenshot({ path: out + '/p-panel.png' });

    await go('/zapytanie');
    await pg.getByLabel('Imię i nazwisko').fill('Anna Testowa');
    await pg.getByLabel('Firma (opcjonalnie)').fill('ACME');
    await pg.getByLabel('Telefon').fill('600 200 300');
    await pg.getByLabel('Liczba osób').fill('25');
    await pg.getByLabel('Czego potrzebujecie?').fill('Wigilia firmowa');
    await pg.getByText('Wyślij zapytanie', { exact: true }).click(); await pg.waitForTimeout(1500);
    check(lastDialog().startsWith('Dziękujemy') && psql("select company || ' ' || people || ' ' || status from venue_inquiries") === 'ACME 25 new',
      'zapytanie o wynajem zapisane w bazie');
    await go('/admin/zapytania');
    check((await body()).includes('acme · anna testowa'), 'zapytanie widoczne w panelu');
    await pg.getByLabel('Zapytanie: ACME').click(); await pg.waitForTimeout(1200);
    await pg.getByText('Oferta wysłana', { exact: true }).last().click(); await pg.waitForTimeout(1200); // lista zostaje pod spodem w stosie ekranów
    check(psql('select status from venue_inquiries') === 'offer_sent', 'status „oferta wysłana” w bazie');
    await pg.getByText(/^Zablokuj: /).click(); await pg.waitForTimeout(1800);
    check(psql('select status from venue_inquiries') === 'accepted'
      && psql('select count(*) from resource_reservations rr join venue_inquiries q on q.booking_id = rr.booking_id where rr.active') === '4',
      'przyjęcie blokuje cały obiekt (4 zasoby)');
    await pg.screenshot({ path: out + '/p-zapytanie.png' });
    await go('/sauna');
    check(await pg.locator(`[aria-label="${inDays(1)}, wynajęte"]`).count() === 1, 'klient: jutrzejszy wieczór wynajęty');
    await go('/plan');
    await pg.getByText('Jutro', { exact: true }).click(); await pg.waitForTimeout(1500);
    t = await body();
    check(t.includes('wynajem całego obiektu') && t.includes('acme'), 'plan dnia: wynajem jutro');
    await pg.screenshot({ path: out + '/p-plan.png' });

    // --- aktualności i Wiedza ---
    await go('/admin/aktualnosci');
    check((await body()).includes('szkic — klienci nie widzą'), 'panel: wpis startowy jako szkic');
    await pg.getByLabel('Masaż + wieczór w saunie we dwoje na ekranie Start').click(); await pg.waitForTimeout(1500);
    check(psql("select published_at is not null from posts where title like 'Masaż + wieczór%'") === 't', 'przełącznik publikuje wpis w bazie');
    await go('/');
    check((await body()).includes('masaż + wieczór w saunie we dwoje'), 'start: promocja z bazy');
    await pg.screenshot({ path: out + '/p-start.png' });
    await go('/wiedza');
    t = await body();
    check(t.includes('5 zasad dobrego saunowania') && t.includes('kiedy nie korzystać z sauny'), 'wiedza: artykuły z bazy');
    await pg.getByLabel('Kiedy nie korzystać z sauny — przeciwwskazania').click(); await pg.waitForTimeout(800);
    check((await body()).includes('nie porada medyczna'), 'artykuł otwiera się z pełną treścią');
    await pg.screenshot({ path: out + '/p-artykul.png' });
    await go('/admin/wiedza');
    await pg.getByText('+ Nowy artykuł', { exact: true }).click(); await pg.waitForTimeout(1000);
    await pg.getByLabel('Tytuł', { exact: true }).fill('Skóra po saunie');
    await pg.getByLabel('Treść', { exact: true }).fill('Balsam i woda.');
    await pg.getByText('Widoczny dla klientów', { exact: true }).click();
    await pg.getByText('Zapisz', { exact: true }).click(); await pg.waitForTimeout(1500);
    check(psql("select published from education_articles where title = 'Skóra po saunie'") === 't', 'nowy artykuł opublikowany w bazie');

    // --- powiadomienia ---
    await go('/powiadomienia');
    t = await body();
    check(t.includes('jak często?') && t.includes('o czym chcesz wiedzieć?') && t.includes('zdjęcia i filmy z wieczorów'), 'klient: wybór częstotliwości i tematów');
    await pg.getByText('Do 2 w tygodniu', { exact: true }).click(); await pg.waitForTimeout(200);
    await pg.screenshot({ path: out + '/p-powiadomienia.png', fullPage: true });
    await go('/admin/push');
    t = await body();
    check(t.includes('osób z aplikacją') && t.includes('przypomnienie dzień przed wizytą'), 'panel: statystyki i automaty z bazy');
    await pg.getByLabel('Wolne miejsca dziś wieczorem').click(); await pg.waitForTimeout(1200);
    check(psql("select enabled from push_automations where key = 'last_minute'") === 'f', 'przełącznik automatu zapisany w bazie');
    check(t.includes('dla ciebie i masażystów') && t.includes('rezerwacja wieczoru w saunie'), 'panel: powiadomienia dla obsługi (0022)');
    await pg.getByLabel('Rezerwacja wieczoru w saunie').click(); await pg.waitForTimeout(1200);
    check(psql("select enabled from push_automations where key = 'staff_sauna'") === 'f', 'przełącznik powiadomień obsługi zapisany w bazie');
    await pg.getByText('+ Nowa wiadomość', { exact: true }).click(); await pg.waitForTimeout(1500);
    await pg.getByText('Wolne miejsca dziś', { exact: true }).last().click(); await pg.waitForTimeout(800);
    check((await body()).includes('na telefon:'), 'nowa wiadomość: zasięg policzony przez bazę');
    await pg.screenshot({ path: out + '/p-push-nowa.png', fullPage: true });
    await pg.getByText('Wyślij', { exact: true }).click(); await pg.waitForTimeout(1800);
    check(['sent', 'scheduled'].includes(psql("select status from push_campaigns where title = 'Dziś wieczorem są wolne miejsca 🔥'")),
      'wiadomość zapisana w bazie (wysłana albo czeka do 9:00)');
    check(psql("select count(*) from push_messages m join push_campaigns c on c.id = m.campaign_id where c.title = 'Dziś wieczorem są wolne miejsca 🔥'") ===
      psql("select case when status = 'sent' then (select count(*) from profiles)::text else '0' end from push_campaigns where title = 'Dziś wieczorem są wolne miejsca 🔥'"),
      'rozesłana do wszystkich kont (albo czeka na rano)');
    await go('/admin/push');
    check((await body()).includes('dziś wieczorem są wolne miejsca'), 'historia wysłanych w panelu');
    await pg.screenshot({ path: out + '/p-push.png', fullPage: true });
    // --- bony podarunkowe ---
    await go('/panel');
    check((await body()).includes('bony 🎁') && (await body()).includes('karnety 🎟️'), 'panel: kafelki bonów i karnetów');
    await go('/admin/bony-oferta');
    t = await body();
    check(t.includes('bon 100 zł') && t.includes('rytuał zapiecek'), 'oferta bonów z bazy');
    await pg.getByLabel('Odbiorca przelewu').fill('Sauna Zapiecek');
    await pg.getByLabel('Numer konta').fill('61 1090 1014 0000 0712 1981 2874');
    await pg.getByText('Zapisz ustawienia', { exact: true }).click(); await pg.waitForTimeout(1800);
    check(psql("select settings->'vouchers'->>'transferAccount' from locations") === 'PL61 1090 1014 0000 0712 1981 2874', 'numer konta do przelewu zapisany w bazie');
    await go('/admin/bon-nowy');
    await pg.getByText('Bon 200 zł · 200 zł', { exact: true }).click();
    await pg.getByLabel('Dla kogo', { exact: true }).fill('Kasia');
    await pg.getByLabel('Od kogo', { exact: true }).fill('Tomek');
    await pg.getByText(/^Sprzedaj · /).click(); await pg.waitForTimeout(2200);
    const vcode = psql("select code from vouchers where recipient_name = 'Kasia'");
    check(/^ZAP-/.test(vcode) && (await body()).includes(vcode.toLowerCase()) && psql("select status || ' ' || paid_with from vouchers where recipient_name = 'Kasia'") === 'active cash',
      'bon sprzedany i opłacony gotówką — kod z bazy na karcie');
    await pg.screenshot({ path: out + '/p-bon.png', fullPage: true });
    await pg.getByLabel('Kwota', { exact: true }).fill('50');
    await pg.getByText('Wykorzystaj', { exact: true }).last().click(); await pg.waitForTimeout(1800);
    check(psql("select balance from vouchers where recipient_name = 'Kasia'") === '150.00', 'wykorzystano 50 zł — w bazie zostało 150 zł');
    await go('/admin/bony');
    await pg.getByLabel('Kod bonu do sprawdzenia').fill(vcode.toLowerCase());
    await pg.getByText('Sprawdź kod', { exact: true }).click(); await pg.waitForTimeout(1800);
    check((await body()).includes('zostało 150 zł z 200 zł'), 'recepcja: kod wpisany małymi literami otwiera bon');
    await go('/admin/bony');
    await pg.screenshot({ path: out + '/p-bony-panel.png', fullPage: true });
    await go('/bony');
    t = await body();
    check(t.includes('bon 300 zł') && t.includes('inna kwota') && t.includes('albo przelewem'), 'klient: sklep z bonami z bazy (z przelewem)');
    await pg.screenshot({ path: out + '/p-bony-sklep.png', fullPage: true });
    await pg.getByLabel('Wybierz Bon 100 zł').click(); await pg.waitForTimeout(800);
    await pg.getByText(/^Zamawiam/).click(); await pg.waitForTimeout(800);
    check(lastDialog().toLowerCase().includes('w podglądzie zamawianie bonów jest wyłączone'), 'w podglądzie zamawianie bonu jasno wyłączone');
    // --- karnety ---
    await go('/admin/karnety-oferta');
    check((await body()).includes('karnet 5 masaży relaksacyjnych 60 min'), 'oferta karnetów z bazy');
    await pg.getByText('+ Dodaj karnet', { exact: true }).click(); await pg.waitForTimeout(1200);
    await pg.getByText('Wieczór w saunie', { exact: true }).first().click(); await pg.waitForTimeout(200);
    await pg.getByText('5 w cenie 4 = 316 zł', { exact: true }).click();
    await pg.getByText('Zapisz', { exact: true }).click(); await pg.waitForTimeout(1800);
    check(psql("select title || ' ' || entries || ' ' || price from pass_offers where service_id = md5('zapiecek:s-sauna-wieczor')::uuid") === 'Karnet 5 × wieczór w saunie 5 316.00',
      'karnet na saunę zapisany w bazie (5 w cenie 4 = 316 zł)');
    await go('/admin/karnet-nowy');
    await pg.getByText('Karnet 5 × wieczór w saunie · 316 zł', { exact: true }).click();
    await pg.getByLabel('Imię i nazwisko', { exact: true }).fill('Pan Jan');
    await pg.getByLabel('Telefon', { exact: true }).fill('601 111 222');
    await pg.getByText(/^Sprzedaj · /).click(); await pg.waitForTimeout(2200);
    check(psql("select status || ' ' || holder_name || ' ' || entries_total from passes where holder_name = 'Pan Jan'") === 'active Pan Jan 5', 'karnet sprzedany na imię (aktywny, 5 wejść)');
    await pg.getByText('Odbij 1 wejście', { exact: true }).click(); await pg.waitForTimeout(1800);
    check(psql("select pass_left(id) from passes where holder_name = 'Pan Jan'") === '4', 'recepcja: odbite wejście — w bazie zostały 4');
    await pg.screenshot({ path: out + '/p-karnet.png', fullPage: true });
    await go('/admin/karnety');
    check((await body()).includes('pan jan') && (await body()).includes('zostały 4 wejścia'), 'lista karnetów w panelu');
    await pg.screenshot({ path: out + '/p-karnety-panel.png', fullPage: true });
    await go('/karnety');
    t = await body();
    check(t.includes('karnet 5 × wieczór w saunie') && t.includes('o 79 zł taniej niż osobno'), 'klient: karnety z bazy z oszczędnością');
    await pg.screenshot({ path: out + '/p-karnety.png', fullPage: true });
    await pg.getByLabel('Wybierz Karnet 5 × wieczór w saunie').click(); await pg.waitForTimeout(400);
    await pg.getByText(/^Zamawiam · /).click(); await pg.waitForTimeout(800);
    check(lastDialog().toLowerCase().includes('w podglądzie kupowanie karnetów jest wyłączone'), 'w podglądzie kupowanie karnetu jasno wyłączone');
    // --- program lojalnościowy: rozliczenie wizyty, utarg, dukaty, karta wizyt, kampania ---
    const EWA = '00000000-0000-4000-8000-0000000000e1';
    psql(`insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ('${EWA}', 'ewa@example.com', now(), '{"full_name": "Ewa Klientka"}')`);
    check(psql(`select dukat_balance('${EWA}')`) === '50', 'nowe konto klientki: 50 dukatów na powitanie');
    psql(`set test.uid = '${EWA}'; set role authenticated; select book_sauna_evening((now() at time zone 'Europe/Warsaw')::date + 2, 2)`);
    await go('/admin/sauna');
    await pg.getByLabel(`Wieczór ${inDays(2)}`).click(); await pg.waitForTimeout(1500);
    t = await body();
    check(t.includes('ewa klientka · 2 osoby') && t.includes('do zapłaty: 158 zł'), 'lista gości: do zapłaty 2 × 79 zł');
    const rows = ['jan telefon', 'ewa klientka'].sort((a, x) => t.indexOf(a) - t.indexOf(x));
    await pg.getByText('Rozlicz', { exact: true }).nth(rows.indexOf('ewa klientka')).click(); await pg.waitForTimeout(1200);
    check((await body()).includes('do zapłaty na miejscu: 158 zł'), 'rozliczenie: kwota do zapłaty podpowiedziana');
    await pg.getByText('Karta', { exact: true }).click();
    await pg.screenshot({ path: out + '/p-rozlicz.png', fullPage: true });
    await pg.getByText(/^Rozlicz 158/).click(); await pg.waitForTimeout(1800);
    check(lastDialog().includes('+158 dukatów') && lastDialog().includes('Karta wizyt: 1/7'), 'rozliczone: klientka dostała dukaty i pieczątkę');
    check(psql(`select paid_amount || ' ' || paid_with || ' ' || dukat_balance(client_id) || ' ' || loyalty_card_count(client_id) from bookings where client_id = '${EWA}'`) === '158.00 card 208 1',
      'w bazie: 158 zł kartą, 208 dukatów, 1 pieczątka');
    check(psql(`select count(*) from push_messages where user_id = '${EWA}' and title like 'Dukaty dodane%'`) === '1', 'klientka dostała powiadomienie „Dukaty dodane”');
    check((await body()).includes('✓ rozliczona: 158 zł · karta'), 'lista gości po powrocie: rozliczona');
    await go('/admin/lojalnosc');
    t = await body();
    check(t.includes('utarg') && t.includes('158 zł') && t.includes('1 rozliczona wizyta') && t.includes('karta 158 zł'), 'utarg dziś: 158 zł kartą');
    await pg.screenshot({ path: out + '/p-lojalnosc.png', fullPage: true });
    await pg.getByLabel('Szukaj klienta').fill('ewa'); await pg.waitForTimeout(1500);
    await pg.getByText('Ewa Klientka', { exact: true }).click(); await pg.waitForTimeout(1500);
    t = await body();
    check(t.includes('208 dukatów = 20,80 zł') && t.includes('karta wizyt 1/7'), 'portfel klientki w panelu');
    await pg.getByRole('button', { name: '50', exact: true }).click();
    await pg.getByLabel('Powód (klient go zobaczy)').fill('Przeprosiny za czekanie');
    await pg.getByText('Dodaj', { exact: true }).click(); await pg.waitForTimeout(1800);
    check(psql(`select dukat_balance('${EWA}')`) === '258' && (await body()).includes('przeprosiny za czekanie'), 'ręczne +50 dukatów z powodem (saldo 258)');
    await pg.screenshot({ path: out + '/p-klient.png', fullPage: true });
    await go('/admin/kampania');
    await pg.getByText('Martwy sezon', { exact: true }).click(); await pg.waitForTimeout(300);
    check((await body()).includes('×2 dukatów · karta 5 wizyt'), 'kampania z szablonu: podgląd dla klientów');
    await pg.screenshot({ path: out + '/p-kampania.png', fullPage: true });
    await pg.getByText('Zapisz', { exact: true }).click(); await pg.waitForTimeout(2200);
    check(psql("select title || ' ' || multiplier || ' ' || stamps_visits || ' ' || active from loyalty_campaigns") === 'Lato w Zapiecku 2.0 5 true', 'kampania zapisana w bazie (×2, karta 5)');
    check(lastDialog().startsWith('Kampania zapisana') && (await pg.getByLabel('Tytuł').inputValue()).includes('Lato w Zapiecku'), 'po kampanii: gotowe powiadomienie do klientów');
    check(psql(`select loyalty_card_size((now() at time zone 'Europe/Warsaw')::date)`) === '5', 'w czasie kampanii karta ma 5 wizyt');
    await go('/portfel');
    t = await body();
    check(t.includes('program dukaty') && t.includes('lato w zapiecku') && t.includes('co 5. wizyta'), 'portfel (bez logowania): zasady i trwająca kampania');
    await pg.screenshot({ path: out + '/p-portfel.png', fullPage: true });
    check(calls > 10, `zapytania szły przez connector (${calls})`);

    // --- profil masażysty (0024): właściciel poprawia opis, klient widzi profil ---
    await go('/profil?id=' + psql("select md5('zapiecek:t-siergiej')::uuid"));
    await pg.getByLabel('O mnie', { exact: true }).fill('Masaż sportowy i głęboki. Pomagam po treningu.');
    await pg.getByLabel('Kolor #3F8C8C').click();
    await pg.getByText('Zapisz profil', { exact: true }).click(); await pg.waitForTimeout(1800);
    check(psql("select about || ' ' || color from providers where id = md5('zapiecek:t-siergiej')::uuid") === 'Masaż sportowy i głęboki. Pomagam po treningu. #3F8C8C',
      'profil: opis i kolor masażysty zapisane w bazie');
    check((await body()).includes('wysyłanie plików nie działa'), 'profil: w podglądzie jasna informacja, że zdjęcia dodaje się w aplikacji');
    await pg.getByText('Zobacz, jak widzą mnie klienci', { exact: true }).click(); await pg.waitForTimeout(1800);
    t = await body();
    check(t.includes('masaż sportowy i głęboki') && t.includes('zarezerwuj u: siergiej'), 'profil: klient widzi opis i przycisk rezerwacji u masażysty');

    // --- cennik masażysty (0025): właściciel ustawia cenę i wyłącza 90 min ---
    await go('/cennik?id=' + psql("select md5('zapiecek:t-siergiej')::uuid"));
    await pg.getByLabel('Moja cena: 60 min').first().fill('150');
    await pg.getByLabel('Moja cena: 60 min').first().press('Enter'); await pg.waitForTimeout(1800);
    check(psql("select price from provider_variant_prices where provider_id = md5('zapiecek:t-siergiej')::uuid and variant_id = md5('zapiecek:v-relaks-60')::uuid") === '150.00',
      'cennik: własna cena masażysty zapisana w bazie');
    await pg.getByLabel('90 min — robię').first().click(); await pg.waitForTimeout(1800);
    check(psql("select offered from provider_variant_prices where provider_id = md5('zapiecek:t-siergiej')::uuid and variant_id = md5('zapiecek:v-relaks-90')::uuid") === 'f',
      'cennik: masażysta nie robi 90 min');
    await go('/masazysta?id=' + psql("select md5('zapiecek:t-siergiej')::uuid"));
    t = await body();
    check(t.includes('60 min · 150 zł') && !t.includes('90 min · 240 zł'), 'profil: klient widzi cenę masażysty, bez 90 min');

    // --- osobne dukaty (0026): właściciel zmienia program masażysty, widzi go w Programie lojalnościowym ---
    await go('/moje-dukaty?id=' + psql("select md5('zapiecek:t-siergiej')::uuid"));
    await pg.getByLabel('Program włączony').click(); await pg.waitForTimeout(300);
    await pg.getByText('Zapisz zasady', { exact: true }).click(); await pg.waitForTimeout(1800);
    check(psql("select loyalty->>'enabled' from providers where id = md5('zapiecek:t-siergiej')::uuid") === 'false', 'dukaty masażysty: wyłączony program zapisany w bazie');
    await go('/admin/lojalnosc');
    t = await body();
    check(t.includes('programy masażystów') && t.includes('siergiej · wyłączony'), 'program lojalnościowy: lista programów masażystów');
    await go('/portfel');
    check((await body()).includes('dukaty u masażystów'), 'portfel: sekcja „Dukaty u masażystów”');

    // --- karnety u masażysty (0027): właściciel dodaje karnet u Siergieja, klient widzi „u: Siergiej” ---
    await go('/admin/karnet-rodzaj?id=new');
    await pg.getByText('Masaż relaksacyjny', { exact: true }).first().click(); await pg.waitForTimeout(300);
    await pg.getByText('Siergiej', { exact: true }).first().click(); await pg.waitForTimeout(300);
    await pg.getByLabel('Cena karnetu (zł)').fill('600');
    await pg.getByText('Zapisz', { exact: true }).click(); await pg.waitForTimeout(1800);
    check(psql("select count(*) from pass_offers where provider_id = md5('zapiecek:t-siergiej')::uuid") === '1', 'karnet u masażysty: zapisany w bazie z osobą');
    await go('/karnety');
    check((await body()).includes('karnet u: siergiej'), 'sklep: karnet masażysty z dopiskiem „u: Siergiej”');

    // --- sauna na wyłączność (0028): cennik i kalkulator, prośba → panel → zablokowana tylko strefa saun ---
    await go('/wynajem');
    t = await body();
    check(t.includes('sauna na wyłączność') && t.includes('duża sauna sucha') && t.includes('11. osoba gratis'), 'wynajem: cennik z kartki właściciela');
    await pg.getByLabel('Duża sauna sucha', { exact: true }).click(); await pg.waitForTimeout(300);
    await pg.getByText('+', { exact: true }).first().click(); await pg.waitForTimeout(300);
    check((await body()).includes('razem: 300 zł'), 'kalkulator: 5 osób w dużej saunie = 300 zł');
    const rd = psql("select to_char((now() at time zone 'Europe/Warsaw')::date + 9, 'YYYY-MM-DD')");
    psql(`select submit_private_sauna('{"packages": ["wet"], "people": 6, "date": "${rd}", "time": "12:00", "name": "Grupa Testowa", "phone": "600100200"}')`);
    await go('/admin/zapytania');
    check((await body()).includes('sauna na wyłączność · 250 zł'), 'panel: prośba o saunę na wyłączność z ceną');
    await pg.getByLabel('Zapytanie: Grupa Testowa').click(); await pg.waitForTimeout(1200);
    check((await body()).includes('mała sauna mokra · 4 h'), 'panel: pozycje i czas z prośby (komplet = 4 h)');
    await pg.getByText(/^Zablokuj: /).click(); await pg.waitForTimeout(1800);
    check(psql("select status from venue_inquiries where contact_name = 'Grupa Testowa'") === 'accepted'
      && psql("select count(*) || '/' || count(*) filter (where r.kind = 'zone') from resource_reservations rr join venue_inquiries q on q.booking_id = rr.booking_id join resources r on r.id = rr.resource_id where q.contact_name = 'Grupa Testowa' and rr.active") === '1/1'
      && psql("select to_char(lower(wanted) at time zone 'Europe/Warsaw', 'HH24:MI') || '-' || to_char(upper(wanted) at time zone 'Europe/Warsaw', 'HH24:MI') from venue_inquiries where contact_name = 'Grupa Testowa'") === '12:00-16:00',
      'przyjęcie: termin z prośby, zablokowana tylko strefa saun');
    await go('/admin/wylacznosc');
    await pg.getByLabel('Cena (zł)').nth(2).fill('350'); await pg.waitForTimeout(300);
    await pg.getByText('Zapisz cennik', { exact: true }).click(); await pg.waitForTimeout(1800);
    check(psql("select settings->'rental'->'packages'->2->>'price' from locations") === '350', 'cennik: właściciel zmienia cenę jacuzzi');

    // --- Ławka (0029): tematy na start, nowy temat i odpowiedź jako „Sauna Zapiecek”, moderacja ---
    await go('/lawka');
    t = await body();
    check(t.includes('ławka') && t.includes('witamy na ławce') && t.includes('pierwszy raz w saunie?'), 'Ławka: tematy na start od Zapiecka');
    await pg.getByText('+ Nowy temat', { exact: true }).click(); await pg.waitForTimeout(1200);
    await pg.locator('text="Masaże" >> visible=true').first().click(); await pg.waitForTimeout(200); // „Masaże” jest też na ukrytym Panelu
    await pg.getByLabel('Tytuł tematu').fill('Nowość: masaż gorącymi kamieniami');
    await pg.getByLabel('Treść tematu').fill('Od stycznia w Zapiecku. Kto chce spróbować jako pierwszy?');
    await pg.getByText('Opublikuj', { exact: true }).click(); await pg.waitForTimeout(2000);
    check(psql("select count(*) from forum_topics where as_staff and section = 'masaze' and title like 'Nowość: masaż gorącymi%'") === '1', 'Ławka: właściciel publikuje temat jako „Sauna Zapiecek”');
    await pg.getByLabel('Twoja odpowiedź').fill('Zapisy w zakładce Masaż.');
    await pg.getByText('Odpowiedz', { exact: true }).click(); await pg.waitForTimeout(1800);
    check(psql("select count(*) from forum_posts p join forum_topics t on t.id = p.topic_id where t.title like 'Nowość: masaż gorącymi%' and p.as_staff") === '1'
      && (await body()).includes('zapisy w zakładce masaż'), 'Ławka: odpowiedź zapisana i widoczna');
    await go('/admin/lawka');
    t = await body();
    check(t.includes('brak zgłoszeń') && t.includes('zasady ławki') && (await pg.getByLabel('Nazwa działu').count()) === 8, 'Ławka: panel moderacji (zgłoszenia, zasady, 8 działów)');

    // --- wygląd: właściciel wybiera kolory dla wszystkich (0023) ---
    await go('/admin/wyglad');
    await pg.getByLabel('Lawenda — jasno, relaks').click(); await pg.waitForTimeout(300);
    await pg.getByText('Zapisz: Lawenda', { exact: true }).click(); await pg.waitForTimeout(3500);
    check(psql("select settings->'theme'->>'palette' from locations") === 'lawenda', 'wygląd: kolory dla wszystkich zapisane w bazie');
    check(await pg.evaluate(() => JSON.parse(localStorage.getItem('zapiecek.theme.v1') || '{}').owner?.palette) === 'lawenda', 'wygląd: telefon właściciela zapamiętał paletę');
    await go('/');
    check(await pg.getByText('Witaj w Zapiecku', { exact: true }).evaluate((el) => getComputedStyle(el).color) === 'rgb(45, 40, 64)',
      'wygląd: po przeładowaniu ekrany w kolorach „Lawendy”');
    await pg.screenshot({ path: out + '/p-lawenda.png' });
    psql(`update locations set settings = settings - 'theme'`);
  }

  if (mode === 'demo') {
    await pg.addInitScript(() => { window.__ZAPIECEK_MODE__ = 'demo'; });
    await go('/konto');
    check((await body()).includes('dane przykładowe'), 'demo: tryb danych przykładowych');
    await go('/masaz');
    const hours = await pg.locator('text=/^\\d\\d:\\d\\d$/').allInnerTexts();
    await pg.getByText(hours[0], { exact: true }).click();
    await pg.getByText('Nie mam przeciwwskazań do masażu').click();
    await pg.getByText('Rezerwuję', { exact: true }).click(); await pg.waitForTimeout(800);
    check(lastDialog().startsWith('Zarezerwowano'), 'demo: rezerwacja lokalna działa');
    await go('/sauna');
    await pg.locator(`[aria-label^="${inDays(4)},"]`).click(); await pg.waitForTimeout(300);
    await pg.getByText('Nie mam przeciwwskazań do korzystania z sauny').click();
    await pg.getByText('Rezerwuję', { exact: true }).click(); await pg.waitForTimeout(800);
    check(lastDialog().startsWith('Zarezerwowano') && (await body()).includes('masz rezerwację: 2 osoby'), 'demo: wieczór w saunie zarezerwowany');
    await go('/wydarzenia');
    await pg.getByText('Zarezerwuj bilet', { exact: true }).first().click(); await pg.waitForTimeout(300);
    await pg.getByText('Nie mam przeciwwskazań do korzystania z sauny').click();
    await pg.getByText(/^Potwierdź/).click(); await pg.waitForTimeout(800);
    check(lastDialog().startsWith('Masz bilet'), 'demo: bilet na wydarzenie');
    await go('/wiedza');
    check((await body()).includes('5 zasad dobrego saunowania'), 'demo: artykuły w Wiedzy');
    await go('/');
    check(await pg.getByLabel('Wiadomości: 2 nowe').count() === 1, 'demo: dzwonek z liczbą nowych wiadomości');
    await pg.getByLabel('Wiadomości: 2 nowe').click(); await pg.waitForTimeout(800);
    check((await body()).includes('dziś wieczorem są wolne miejsca'), 'demo: skrzynka wiadomości');
    await pg.screenshot({ path: out + '/d-wiadomosci.png' });
    await go('/bony');
    check((await body()).includes('moje bony') && (await body()).includes('zostało 80 zł'), 'demo: moje bony (ile zostało)');
    await pg.getByLabel('Wybierz Bon 100 zł').click(); await pg.waitForTimeout(600);
    await pg.getByLabel('Dla kogo').fill('Babcia');
    await pg.getByText('Przelewem', { exact: true }).click();
    await pg.getByText(/^Zamawiam/).click(); await pg.waitForTimeout(800);
    check((await body()).includes('zamówienie przyjęte') && (await body()).includes('pl61 1090 1014 0000 0712 1981 2874'), 'demo: zamówienie bonu z danymi do przelewu');
    await pg.screenshot({ path: out + '/d-bon-zamowiony.png', fullPage: true });
    await pg.getByText('Moje bony', { exact: true }).last().click(); await pg.waitForTimeout(800);
    await pg.getByLabel('Mój bon: Bon 200 zł').last().click(); await pg.waitForTimeout(800);
    check((await body()).includes('wyślij kod na whatsapp') && (await body()).includes('kod'), 'demo: mój bon z kodem i wysyłką');
    await pg.screenshot({ path: out + '/d-bon.png', fullPage: true });
    await go('/karnety');
    check((await body()).includes('moje karnety') && (await body()).includes('zostały 3 wejścia'), 'demo: moje karnety (ile wejść zostało)');
    await go('/sauna');
    await pg.locator(`[aria-label^="${inDays(5)},"]`).click(); await pg.waitForTimeout(300);
    check((await body()).includes('zapłać karnetem'), 'demo: przy rezerwacji sauny — „Zapłać karnetem”');
    await pg.getByText('Nie mam przeciwwskazań do korzystania z sauny').click();
    await pg.screenshot({ path: out + '/d-sauna-karnet.png', fullPage: true });
    await pg.getByText('Rezerwuję', { exact: true }).click(); await pg.waitForTimeout(800);
    check(lastDialog().includes('Opłacone karnetem — na karnecie zostało 1 wejście'), 'demo: wieczór dla 2 osób opłacony karnetem');
    await pg.screenshot({ path: out + '/d-wydarzenia.png', fullPage: true });
    // --- kalendarz Google (0032) ---
    await go('/admin/kalendarz');
    const kal = await body();
    check(kal.includes('kalendarz google') && kal.includes('adres robota') && kal.includes('zapiecek-kalendarz@sauna-zapiecek.iam.gserviceaccount.com')
      && kal.includes('kalendarze masażystów') && kal.includes('z jego kalendarza blokujemy 2'), 'demo: Kalendarz Google — adres robota, kalendarze masażystów');
    await pg.getByLabel('Adres kalendarza').first().fill('nie-mail');
    await pg.getByText('Zapisz', { exact: true }).first().click(); await pg.waitForTimeout(600);
    check(lastDialog().includes('Podaj adres kalendarza'), 'demo: zły adres kalendarza odrzucony');
    await pg.getByLabel('Adres kalendarza').first().fill('pawel@gmail.com');
    await pg.getByText('Zapisz', { exact: true }).first().click(); await pg.waitForTimeout(600);
    check(lastDialog().startsWith('Zapisano') && (await body()).includes('łączę'), 'demo: kalendarz właściciela zapisany, stan „Łączę…”');
    await pg.screenshot({ path: out + '/d-kalendarz.png', fullPage: true });
    await go('/moj-kalendarz');
    check((await body()).includes('mój kalendarz google') && (await body()).includes('nie podłączony'), 'demo: masażysta — Mój kalendarz Google');
    // --- dukaty ---
    await go('/');
    check(await pg.locator('[aria-label^="Mój portfel: "]').count() === 1, 'demo: Start — karta „Mój portfel”');
    await pg.screenshot({ path: out + '/d-start.png', fullPage: true });
    await pg.locator('[aria-label^="Mój portfel: "]').click(); await pg.waitForTimeout(1200);
    const dt = await body();
    check(dt.includes('saldo') && dt.includes('karta wizyt') && dt.includes('poleć znajomym') && dt.includes('historia'), 'demo: portfel — saldo, karta wizyt, polecenia, historia');
    await pg.screenshot({ path: out + '/d-portfel.png', fullPage: true });
    await go('/plan');
    await pg.getByText('Jutro', { exact: true }).click(); await pg.waitForTimeout(800); // przykładowe masaże są jutro
    check((await body()).includes('do zapłaty'), 'demo: plan dnia — do zapłaty przy wizycie');
    await pg.getByText('Rozlicz', { exact: true }).first().click(); await pg.waitForTimeout(1200);
    await pg.getByText('Gotówka', { exact: true }).click();
    await pg.getByText(/^Rozlicz \d/).click(); await pg.waitForTimeout(1200);
    check(lastDialog().startsWith('Rozliczone ✓') && lastDialog().includes('dukat'), 'demo: rozliczenie wizyty — dukaty dla klienta');
    check((await body()).includes('✓ rozliczona') && (await body()).includes('utarg'), 'demo: plan dnia po rozliczeniu (rozliczona, utarg)');
    await pg.screenshot({ path: out + '/d-plan.png', fullPage: true });
  }

  if (mode === 'demo') {
    // --- profil masażysty: Rezerwuj → Nasi masażyści → profil → rezerwacja u niej ---
    await go('/rezerwuj');
    check((await body()).includes('nasi masażyści'), 'demo: Rezerwuj — „Nasi masażyści”');
    await pg.getByLabel('Ania — profil').click(); await pg.waitForTimeout(1500);
    await pg.getByText(/^Zarezerwuj u: Ania/).click(); await pg.waitForTimeout(1500);
    check((await body()).includes('poznaj: ania'), 'demo: z profilu do rezerwacji z wybraną masażystką');

    // --- masażysta (demo): utarg i program dukatów ---
    await go('/utarg');
    check((await body()).includes('mój utarg') && (await body()).includes('rabat z twoich dukatów'), 'demo: ekran „Mój utarg”');
    await go('/moje-dukaty');
    check((await body()).includes('w obiegu') && (await body()).includes('program włączony'), 'demo: ekran „Moje dukaty”');
    await go('/moje-karnety');
    check((await body()).includes('moja oferta') && (await body()).includes('aktywne karnety klientów'), 'demo: ekran „Moje karnety”');
    await pg.getByText('+ Nowy karnet', { exact: true }).click(); await pg.waitForTimeout(300);
    await pg.getByText('Masaż relaksacyjny', { exact: true }).first().click(); await pg.waitForTimeout(300);
    await pg.getByLabel('Cena karnetu (zł)').fill('680');
    await pg.getByText('Zapisz', { exact: true }).click(); await pg.waitForTimeout(1200);
    check((await body()).includes('masaż relaksacyjny 60 min') && (await body()).includes('680 zł'), 'demo: masażysta dodaje swój karnet');

    // --- sauna na wyłączność (demo): kalkulator, prośba, „Moje prośby”; nowe menu ---
    await go('/wynajem');
    await pg.getByLabel('Jacuzzi', { exact: true }).click(); await pg.waitForTimeout(300);
    check((await body()).includes('razem: 300 zł'), 'demo: wynajem — kalkulator (jacuzzi 300 zł)');
    await pg.getByText(/^\d\d:00$/).first().click(); await pg.waitForTimeout(200);
    await pg.getByLabel('Imię i nazwisko').fill('Ala Demo');
    await pg.getByLabel('Telefon').fill('600700800');
    await pg.getByText(/^Wyślij prośbę o termin/).click(); await pg.waitForTimeout(1200);
    const tw = await body();
    check(tw.includes('moje prośby') && tw.includes('czeka na potwierdzenie'), 'demo: prośba wysłana — „Moje prośby”');
    await go('/lawka');
    check((await body()).includes('witamy na ławce'), 'demo: Ławka — tematy');
    await pg.getByLabel('Temat: Jaki masaż na zmęczone plecy po pracy przy biurku?').click(); await pg.waitForTimeout(1200);
    check((await body()).includes('masażysta'), 'demo: Ławka — odpowiedź masażystki z oznaczeniem');
    await pg.getByLabel('Twoja odpowiedź').fill('Dzięki za radę!');
    await pg.getByText('Odpowiedz', { exact: true }).click(); await pg.waitForTimeout(1200);
    check((await body()).includes('dzięki za radę!'), 'demo: Ławka — odpowiedź dodana');
    await go('/');
    const tabs = await pg.getByRole('tab').allInnerTexts();
    check(['Start', 'Wydarzenia', 'Wynajem', 'Masaż', 'Blog', 'Konto'].every((x, i) => (tabs[i] || '').trim() === x), `nowe menu wg kartki klienta (${tabs.join(' · ')})`);

    // --- wygląd: własne kolory klienta na tym telefonie ---
    await go('/wyglad');
    await pg.getByLabel('Las — zieleń i mech').click(); await pg.waitForTimeout(3000);
    check(await pg.evaluate(() => JSON.parse(localStorage.getItem('zapiecek.theme.v1') || '{}').mine?.palette) === 'las', 'demo: własne kolory zapisane na telefonie');
    check((await body()).includes('✓ las'), 'demo: po przeładowaniu wybrana paleta „Las”');
    await pg.getByText('Jak w Zapiecku', { exact: true }).click(); await pg.waitForTimeout(3000);
    check(await pg.evaluate(() => JSON.parse(localStorage.getItem('zapiecek.theme.v1') || '{}').mine) === null, 'demo: powrót do kolorów Zapiecka');
  }

  if (mode === 'live') {
    // Kontener nie ma dostępu do Supabase — sprawdzamy, że aplikacja nie udaje danych i mówi, co się dzieje.
    await go('/');
    const t = await body();
    check(t.includes('brak połączenia') && t.includes('spróbuj ponownie'), 'live bez sieci: komunikat i „Spróbuj ponownie”');
    check(!t.includes('masaż relaksacyjny'), 'live bez sieci: brak przykładowych masaży udających prawdziwe');
    await go('/konto');
    const tl = await body();
    check(['kontynuuj z facebookiem', 'kontynuuj z google', 'kontynuuj z whatsappem', 'kontynuuj e-mailem'].every((x) => tl.includes(x))
      && tl.includes('klienci, masażyści i właściciel logują się tak samo'), 'live: 4 drogi logowania, te same dla wszystkich');
    check(!(await body()).includes('panel właściciela'), 'live niezalogowany: brak panelu');
    await pg.getByLabel(/^Kontynuuj e-mailem/).click(); await pg.waitForTimeout(400);
    await pg.getByText('Nowe konto', { exact: true }).click(); await pg.waitForTimeout(400);
    check(await pg.getByLabel('Rejestracja: Promocje SMS').isChecked() && await pg.getByLabel('Rejestracja: Newsletter e-mail').isChecked(),
      'rejestracja: przełączniki promocji domyślnie włączone');
    await pg.screenshot({ path: out + '/l-rejestracja.png' });
    await go('/admin/masaze');
    check((await body()).includes('tylko dla właściciela'), 'live niezalogowany: panel zablokowany');
    await pg.screenshot({ path: out + '/l-konto.png' });
  }

  const realErrors = errors.filter((e) => !/Failed to fetch|ERR_|net::|supabase\.co/.test(e));
  check(realErrors.length === 0, 'brak błędów w konsoli' + (realErrors.length ? ': ' + realErrors.slice(0, 3).join(' | ') : ''));
  console.log(results.join('\n'));
  await b.close(); srv.close();
})().catch((e) => { console.log(results.join('\n')); console.log('PRZERWANO:', e.message.split('\n')[0]); process.exit(1); });
