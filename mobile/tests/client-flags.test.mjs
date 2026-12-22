// node --experimental-strip-types --import ./tests/register.mjs tests/client-flags.test.mjs
// Klienci właściciela (0078, edycja na maxa, partia 9): plik CSV, etykiety, szukanie, nieobecności i blokada;
// tryb przykładowy trzyma się tych samych zasad co baza, a tryb podglądu wysyła właściwe funkcje i argumenty.
import assert from 'node:assert/strict';
const { addLabel, clientFlagsProblem, clientSettingsProblem, csvForClients, DEFAULT_BLOCKED_MESSAGE, exportFileName, filterClientsLocal, isVip, labelProblem, noShowLine, plDate } = await import('../src/client-flags.ts');
globalThis.__ZAPIECEK_MODE__ = 'demo';
const { initBackend } = await import('../src/backend.ts');
await initBackend();
const { exportClients, loadClientFlags, loadClients, markNoShow, saveClientFlags, saveClientSettings, shareCsv } = await import('../src/client-flags-api.ts');

let ok = 0;
const t = async (name, fn) => { await fn(); ok++; console.log('ok', name); };

const row = (x = {}) => ({ name: 'Ala Kowalska', phone: '+48 600 100 200', email: 'ala@example.com', createdAt: '2026-01-05', visits: 6, lastVisit: '2026-12-10',
  noShows: 1, labels: ['VIP', 'Sauna'], blocked: false, marketing: true, note: 'Woli popołudnia.', ...x });
const HEADER = '"Imię i nazwisko";"Telefon";"E-mail";"Konto od";"Wizyty";"Ostatnia wizyta";"Nieobecności";"Etykiety";"Zablokowany";"Zgoda marketingowa";"Notatka"';
const second = (r) => csvForClients([r]).split('\r\n')[1];

// ===== CSV
await t('CSV: BOM na początku, nagłówek po polsku, same nagłówki przy pustej liście', () => {
  assert.equal(csvForClients([]), `\uFEFF${HEADER}\r\n`);
});
await t('CSV: cały wiersz - daty, telefon jako tekst, etykiety po przecinku, tak/nie', () => {
  assert.equal(csvForClients([row()]), `\uFEFF${HEADER}\r\n"Ala Kowalska";"'+48 600 100 200";"ala@example.com";"05.01.2026";"6";"10.12.2026";"1";"VIP, Sauna";"nie";"tak";"Woli popołudnia."\r\n`);
});
await t('CSV: średnik i cudzysłów w treści nie psują kolumn', () => {
  assert.ok(second(row({ note: 'Mówi „tak"; potem "nie"' })).endsWith(';"Mówi „tak""; potem ""nie"""'));
});
await t('CSV: tekst wyglądający jak formuła dostaje apostrof', () => {
  for (const c of ['=', '+', '-', '@']) assert.ok(second(row({ name: `${c}SUM(A1)` })).startsWith(`"'${c}SUM(A1)";`), c);
  assert.ok(second(row({ name: 'Anna-Maria' })).startsWith('"Anna-Maria";'), 'myślnik w środku zostaje');
});
await t('CSV: wiersze kończą się CRLF', () => {
  const csv = csvForClients([row(), row({ name: 'Ola' })]);
  assert.equal(csv.split('\r\n').length, 4);
  assert.ok(csv.endsWith('\r\n'));
});
await t('CSV: zablokowany bez zgody, bez etykiet i notatki, brak danych = puste pola', () => {
  assert.equal(second(row({ phone: null, email: null, createdAt: null, lastVisit: null, visits: 0, noShows: 0, labels: [], blocked: true, marketing: false, note: '' })),
    '"Ala Kowalska";"";"";"";"0";"";"0";"";"tak";"nie";""');
});
await t('nazwa pliku z dzisiejszą datą', () => {
  assert.equal(exportFileName(new Date(2026, 11, 22)), 'klienci-zapiecek-2026-12-22.csv');
  assert.equal(exportFileName(new Date(2027, 0, 5)), 'klienci-zapiecek-2027-01-05.csv');
});

// ===== napisy, etykiety, szukanie
await t('odmiana nieobecności', () => {
  assert.deepEqual([0, 1, 2, 5, 22].map(noShowLine), ['0 nieobecności', '1 nieobecność', '2 nieobecności', '5 nieobecności', '22 nieobecności']);
});
await t('daty po polsku, śmieci = brak', () => {
  assert.equal(plDate('2026-12-31T12:00:00.000Z'), '31.12.2026');
  assert.equal(plDate('wczoraj'), null);
  assert.equal(plDate(null), null);
});
await t('etykieta: od 2 do 30 znaków po przycięciu', () => {
  assert.equal(labelProblem('VIP'), null);
  assert.equal(labelProblem('x'.repeat(30)), null);
  for (const bad of ['', '  ', ' a ', 'x'.repeat(31)]) assert.equal(labelProblem(bad), 'Etykieta: od 2 do 30 znaków.');
});
await t('dodawanie etykiety: przycięcie, bez powtórek mimo wielkości liter, bez zmiany listy wejściowej', () => {
  const list = ['VIP'];
  assert.deepEqual(addLabel(list, '  Masaż   pleców '), { list: ['VIP', 'Masaż pleców'], problem: null });
  assert.deepEqual(list, ['VIP']);
  assert.deepEqual(addLabel(list, 'vip'), { list: ['VIP'], problem: 'Ta etykieta już jest na liście.' });
  assert.deepEqual(addLabel(list, 'x').list, ['VIP']);
});
await t('najwyżej 15 etykiet', () => {
  const full = Array.from({ length: 15 }, (_, i) => `etykieta ${i}`);
  assert.equal(addLabel(full.slice(1), 'nowa').list.length, 15);
  assert.deepEqual(addLabel(full, 'nowa'), { list: full, problem: 'Najwyżej 15 etykiet.' });
});
await t('VIP bez względu na wielkość liter', () => {
  assert.equal(isVip(['Sauna', 'vip']), true);
  assert.equal(isVip(['VIP-owski']), false);
});
await t('szukanie: bez polskich znaków, e-mail, cyfry telefonu', () => {
  const list = [{ name: 'Jan Wiśniewski', phone: '+48 600 100 200', email: 'jan@example.com' }, { name: 'Ola Łoś', phone: null, email: null }];
  const names = (q) => filterClientsLocal(list, q).map((c) => c.name);
  assert.deepEqual(names(' '), ['Jan Wiśniewski', 'Ola Łoś']);
  assert.deepEqual(names('WISNIEW'), ['Jan Wiśniewski']);
  assert.deepEqual(names('los'), ['Ola Łoś']);
  assert.deepEqual(names('jan@'), ['Jan Wiśniewski']);
  assert.deepEqual(names('600100'), ['Jan Wiśniewski']);
  assert.deepEqual(names('nikt'), []);
});
await t('szukanie po telefonie jak w bazie: z +48 i bez, cyfry w imieniu lub e-mailu nie łapią numerów', () => {
  const list = [{ name: 'Jan', phone: '600 100 200', email: 'jan85@example.com' }, { name: 'Bob', phone: '+48 600 851 200', email: null }];
  const names = (q) => filterClientsLocal(list, q).map((c) => c.name);
  for (const q of ['+48 600 100 200', '48600100200', '600100200', ' 600-100-200 ']) assert.deepEqual(names(q), ['Jan'], q);
  for (const q of ['600851200', '+48 600 851 200', '(600) 851']) assert.deepEqual(names(q), ['Bob'], q);
  assert.deepEqual(names('jan85'), ['Jan']);
  assert.deepEqual(names('01'), [], 'dwie cyfry nie łączą się przez spację');
  assert.deepEqual(names('+48'), ['Bob'], 'krótki tekst tylko tak, jak jest zapisany');
});
await t('sprawdzenie przed zapisem: limity jak w bazie', () => {
  for (const good of [null, 1, 20]) assert.equal(clientSettingsProblem({ noShowLimit: good }), null);
  for (const bad of [0, 21, 2.5, NaN]) assert.equal(clientSettingsProblem({ noShowLimit: bad }), 'Liczba nieobecności: wpisz liczbę od 1 do 20.');
  assert.match(clientSettingsProblem({ blockedMessage: 'x'.repeat(301) }), /300 znaków/);
  assert.match(clientFlagsProblem({ note: 'x'.repeat(2001) }), /2000 znaków/);
  assert.match(clientFlagsProblem({ blockReason: 'x'.repeat(201) }), /200 znaków/);
  assert.equal(clientFlagsProblem({ labels: ['x'] }), 'Etykieta: od 2 do 30 znaków.');
});

// ===== tryb przykładowy
const names = async (p) => (await loadClients(p)).clients.map((c) => c.name);
await t('przykład: sześć osób, filtry i liczniki z rezerwacji', async () => {
  const page = await loadClients();
  assert.equal(page.clients.length, 6);
  assert.deepEqual(page.settings, { noShowLimit: 3, blockedMessage: DEFAULT_BLOCKED_MESSAGE });
  assert.ok(page.labels.some((l) => l.label === 'VIP' && l.count === 1));
  assert.deepEqual(await names({ filter: 'vip' }), ['Ala Kowalska']);
  assert.deepEqual(await names({ filter: 'blocked' }), ['Ewa Zielińska']);
  assert.deepEqual(await names({ filter: 'noshow' }), ['Ala Kowalska', 'Dariusz Łoś']);
  assert.deepEqual(await names({ filter: 'new' }), ['Jan Wiśniewski']);
  assert.deepEqual(await names({ filter: 'label:sauna' }), ['Ola Nowak']);
  assert.deepEqual(await names({ filter: 'inactive' }), ['Ewa Zielińska', 'Jan Wiśniewski', 'Piotr Żuk']);
  assert.deepEqual(await names({ q: 'los', filter: 'noshow' }), ['Dariusz Łoś']);
  const ala = page.clients.find((c) => c.id === 'k-ala');
  assert.equal(ala.visits, 2);
  assert.ok(ala.nextVisit && ala.lastVisit);
});
await t('przykład: notatka i etykiety zapisują się bez ruszania reszty', async () => {
  const f = await saveClientFlags({ clientId: 'k-ola', note: '  Lubi ciszę.  ', labels: ['Sauna', 'VIP'] });
  assert.equal(f.note, 'Lubi ciszę.');
  assert.equal(f.blocked, false);
  assert.deepEqual((await saveClientFlags({ clientId: 'k-ola', labels: ['Sauna'] })), { ...f, labels: ['Sauna'] });
  await assert.rejects(saveClientFlags({ clientId: 'nikt', note: 'x' }), /Nie ma takiego klienta/);
});
await t('przykład: blokada widoczna na liście, odblokowanie zeruje nieobecności', async () => {
  const f = await saveClientFlags({ clientId: 'k-ala', blocked: true, blockReason: 'Próba' });
  assert.equal(f.blocked, true);
  assert.equal(f.blockedAuto, false);
  assert.ok(f.blockedAt);
  assert.equal(f.noShows, 1);
  assert.ok((await names({ filter: 'blocked' })).includes('Ala Kowalska'));
  const back = await saveClientFlags({ clientId: 'k-ala', blocked: false });
  assert.deepEqual([back.blocked, back.blockedAt, back.noShows], [false, null, 0]);
  assert.ok(back.noShowResetAt);
  assert.ok(!(await names({ filter: 'blocked' })).includes('Ala Kowalska'));
});
await t('przykład: trzecia nieobecność blokuje sama, cofnięcie nie odblokowuje', async () => {
  await saveClientFlags({ clientId: 'k-darek', blockReason: 'Stary powód' });
  assert.deepEqual(await markNoShow('kb-darek-1'), { status: 'no_show', blocked: true, noShows: 3 });
  const f = await loadClientFlags('k-darek');
  assert.deepEqual([f.blocked, f.blockedAuto, f.blockReason], [true, true, '']);
  assert.deepEqual(await markNoShow('kb-darek-1', false), { status: 'confirmed', blocked: true, noShows: 2 });
});
await t('przykład: automat nie rusza blokady ustawionej przez właściciela', async () => {
  await saveClientFlags({ clientId: 'k-darek', blocked: true, blockReason: 'Mój powód' });
  assert.equal((await markNoShow('kb-darek-1')).noShows, 3);
  const f = await loadClientFlags('k-darek');
  assert.deepEqual([f.blocked, f.blockedAuto, f.blockReason], [true, false, 'Mój powód']);
  await markNoShow('kb-darek-1', false);
});
await t('przykład: bez limitu nikt nie jest blokowany sam', async () => {
  assert.equal((await saveClientSettings({ noShowLimit: null })).noShowLimit, null);
  await saveClientFlags({ clientId: 'k-darek', blocked: false });
  assert.equal((await markNoShow('kb-darek-1')).blocked, false);
});
await t('przykład: odmowy nieobecności jak w bazie', async () => {
  await assert.rejects(markNoShow('kb-jan-1'), /dopiero po godzinie wizyty/);
  await assert.rejects(markNoShow('kb-ewa-1'), /tylko, gdy jest aktywna/);
  await assert.rejects(markNoShow('kb-ola-1', false), /nie jest oznaczona jako nieobecność/);
  await assert.rejects(markNoShow('demo-0'), /trybie przykładowym/);
});
await t('przykład: ustawienia - pusta wiadomość wraca do domyślnej, zła liczba odrzucona', async () => {
  assert.equal((await saveClientSettings({ blockedMessage: ' Zadzwoń. ' })).blockedMessage, 'Zadzwoń.');
  assert.deepEqual(await saveClientSettings({ blockedMessage: ' ', noShowLimit: 2 }), { noShowLimit: 2, blockedMessage: DEFAULT_BLOCKED_MESSAGE });
  await assert.rejects(saveClientSettings({ noShowLimit: 0 }), /od 1 do 20/);
  assert.equal((await loadClients()).settings.noShowLimit, 2);
});
await t('przykład: etykiety bez powtórek, klient z karnetów i programu to Ala', async () => {
  assert.deepEqual((await saveClientFlags({ clientId: 'k-jan', labels: [' Stały \t klient', 'stały klient', 'VIP'] })).labels, ['Stały klient', 'VIP']);
  assert.equal((await loadClientFlags('demo-client')).clientId, 'k-ala');
});
await t('eksport: ten sam filtr co lista, pełna notatka, plik do pobrania na stronie', async () => {
  const out = await exportClients({ filter: 'label:Trudny kontakt' });
  assert.deepEqual(out.map((r) => [r.name, r.blocked, r.marketing]), [['Ewa Zielińska', true, false]]);
  const a = { click() { this.clicked = true; }, remove() {} };
  let blob;
  const real = URL.createObjectURL;
  globalThis.document = { createElement: () => a, body: { appendChild() {} } };
  URL.createObjectURL = (b) => { blob = b; return real.call(URL, b); };
  try { await shareCsv(csvForClients(out), 'lista.csv'); } finally { URL.createObjectURL = real; delete globalThis.document; }
  assert.equal(a.download, 'lista.csv');
  assert.equal(a.clicked, true);
  assert.deepEqual([...new Uint8Array(await blob.arrayBuffer())].slice(0, 3), [0xEF, 0xBB, 0xBF], 'BOM w pliku');
});

// ===== tryb podglądu: nazwy funkcji i argumentów (druga kopia modułów, bo tryb wybiera się raz)
await t('baza: właściwe funkcje i argumenty, braki w odpowiedzi nie wywracają ekranu', async () => {
  const { registerHooks } = await import('node:module');
  const hooks = registerHooks({ resolve: (s, ctx, next) => {
    const r = next(s, ctx);
    return ctx.parentURL?.includes('?preview') && r.url.includes('/src/') ? { ...r, url: `${r.url}?preview` } : r;
  } });
  const sent = [];
  let answer = {};
  delete globalThis.__ZAPIECEK_MODE__;
  globalThis.claude = { use: async () => ({ callTool: async (_s, _t, { query }) => { sent.push(query); return { payload: [{ r: answer }] }; } }) };
  try {
    const backend = await import('../src/backend.ts?preview');
    const api = await import('../src/client-flags-api.ts?preview');
    assert.equal(await backend.initBackend(), 'preview');
    assert.deepEqual(await api.loadClients({ q: ' ala ', filter: 'vip' }), { clients: [], total: 0, labels: [], settings: { noShowLimit: null, blockedMessage: DEFAULT_BLOCKED_MESSAGE } });
    await api.loadClientFlags('c1');
    await api.saveClientFlags({ clientId: 'c1', blocked: false });
    await api.saveClientSettings({ noShowLimit: null });
    answer = { status: 'no_show', blocked: true, noShows: 3 };
    assert.deepEqual(await api.markNoShow('b1'), answer);
    answer = { rows: [{ name: 'Ala', marketing: true }] };
    assert.equal((await api.exportClients())[0].marketing, true);
  } finally { hooks.deregister(); delete globalThis.claude; }
  assert.deepEqual(sent, [
    `select public.admin_clients(p => '{"q":"ala","filter":"vip"}'::jsonb) as r`,
    `select public.admin_client_flags(p_client => 'c1') as r`,
    `select public.admin_save_client_flags(p => '{"clientId":"c1","blocked":false}'::jsonb) as r`,
    `select public.admin_save_client_settings(p => '{"noShowLimit":null}'::jsonb) as r`,
    `select public.admin_mark_no_show(p_booking => 'b1', p_on => true) as r`,
    `select public.admin_export_clients(p => '{}'::jsonb) as r`,
  ]);
});

console.log(`${ok}/${ok} OK`);
