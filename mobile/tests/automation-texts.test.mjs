// node --experimental-strip-types --import ./tests/register.mjs tests/automation-texts.test.mjs
// Texts of automatic messages (0076): parity with the migration, placeholders, validation, demo API.
import assert from 'node:assert/strict';
import fs from 'node:fs';
globalThis.__ZAPIECEK_MODE__ = 'demo';
const { initBackend } = await import('../src/backend.ts');
await initBackend();
const { pushAdmin } = await import('../src/push.ts');
const m = await import('../src/automation-texts.ts');
const { AUTOMATION_DEFAULTS: D, THERAPIST_TEXT_KEYS, fillText, insertTag, previewText, textProblem } = m;

let ok = 0;
const t = async (name, fn) => { await fn(); ok++; console.log('ok', name); };
const items = await m.loadAutomationTexts();
const item = (key, list = items) => list.find((x) => x.key === key);
const OLD_TEXTS = ['birthday', 'dukaty_expiry'], OLD_FIELDS = ['dukaty', 'kwota'];

const file = new URL('../../supabase/migrations/0076_automation_texts.sql', import.meta.url);
if (!fs.existsSync(file)) console.log('skip: migration not written yet');
else await t('teksty domyślne = blok JSON w migracji', () => {
  const sql = fs.readFileSync(file, 'utf8');
  const block = sql.match(/^-- AUTOMATION_TEXT_DEFAULTS_BEGIN\s*$([\s\S]*?)^-- AUTOMATION_TEXT_DEFAULTS_END\s*$/m);
  assert.ok(block, 'brak znaczników AUTOMATION_TEXT_DEFAULTS_BEGIN / _END');
  const json = block[1].match(/'(\s*\{[\s\S]*\}\s*)'\s*::\s*jsonb/);
  assert.ok(json, "brak literału '…'::jsonb między znacznikami");
  // 0095 poprawia kilka słów w tej samej funkcji
  const later = fs.readFileSync(new URL('./0095_documents_gaps.sql', file), 'utf8');
  const patches = [...later.matchAll(/patch\('automation_text_defaults\(\)', \$x\$(.*?)\$x\$, \$x\$(.*?)\$x\$\)/gs)];
  assert.equal(patches.length, 2);
  const db = JSON.parse(patches.reduce((text, [, old, now]) => text.replace(old, () => now), json[1]).replaceAll("''", "'"));
  // baza ma jeszcze teksty programu, którego w aplikacji nie ma (używają ich starsze wersje); reszta musi się zgadzać co do znaku
  for (const key of OLD_TEXTS) { assert.ok(db.texts[key], key); delete db.texts[key]; }
  for (const tag of OLD_FIELDS) { assert.ok(db.fields[tag], tag); delete db.fields[tag]; }
  for (const x of Object.values(db.texts)) if (x.group === 'Opinie i lojalność') x.group = 'Opinie';
  assert.deepStrictEqual(db, D);
  assert.deepStrictEqual(Object.keys(db.texts), Object.keys(D.texts), 'kolejność tekstów');
});

await t('każde pole ma opis, każdy tekst domyślny przechodzi własną walidację', () => {
  for (const it of items) {
    assert.ok(it.fields.every((f) => f.label && f.sample), it.key);
    assert.equal(textProblem(it, it.defaultTitle, it.defaultBody), null, it.key);
  }
  assert.ok(THERAPIST_TEXT_KEYS.every((k) => D.texts[k]));
});
await t('fillText: pola, {imię} jak {imie}, nieznane znikają', () => {
  assert.equal(fillText('{imię} i {imie}: {kiedy}{brak}.', { imie: 'Ala', kiedy: 'jutro' }), 'Ala i Ala: jutro.');
  assert.equal(fillText('{constructor}{toString}x', {}), 'x');
});
await t('fillText: wartość z klamrami lub $ nie jest podmieniana drugi raz', () => {
  assert.equal(fillText('{masaz} {imie}', { masaz: '{imie} $& $1', imie: 'Ala' }), '{imie} $& $1 Ala');
});
await t('podgląd bez klamer i podwójnych spacji', () => {
  for (const it of items) {
    const p = `${previewText(it.title, it)} | ${previewText(it.body, it)}`;
    assert.doesNotMatch(p, /[{}]| {2}/, p);
  }
  assert.equal(previewText(item('reminder_2h').body, item('reminder_2h')),
    'Masaż o 14:00, prowadzi Ania. Zjedz coś lekkiego i przyjdź 10 minut wcześniej 🙂');
});
await t('{zostalo} w podglądzie bonu, karnetu i wolnych miejsc znaczy co innego', () => {
  assert.match(previewText('{bon}{zostalo}', item('voucher_waiting')), /^Bon na 200 zł \(zostało 120 zł\)$/);
  assert.match(previewText('{karnet}: {zostalo}', item('pass_waiting')), /^Karnet 5 masaży: zostały 3 wejścia$/);
  assert.match(previewText('{zostalo}', item('last_minute')), /^Zostały 3 wolne miejsca$/);
});
await t('podgląd odwołanej wizyty nie mówi o zmianie', () => {
  assert.equal(previewText(item('visit_cancelled').body, item('visit_cancelled')), 'Masaż, 23.12, 14:00, Ania. Wiadomość: przepraszam, umówmy się na inny dzień.');
  assert.match(previewText(item('visit_changed').body, item('visit_changed')), /Zmienione: godzina\./);
});
await t('wspólny przełącznik: nazwy pozostałych tekstów', () => {
  assert.deepEqual(m.sharedWith(items, item('booking_confirm_massage')), ['Potwierdzenie biletu (wieczór, wydarzenie)']);
  assert.equal(m.sharedWith(items, item('reminder_24h_event')).length, 2);
  for (const k of ['reminder_2h', 'visit_changed', 'waitlist']) assert.deepEqual(m.sharedWith(items, item(k)), [], k);
});
await t('textProblem: długość po przycięciu, emoji to jeden znak', () => {
  const it = item('nudge');
  assert.equal(textProblem(it, ` ${'🔥'.repeat(65)} `, 'x'.repeat(240)), null);
  assert.equal(textProblem(it, 'x'.repeat(66), ''), `Tytuł „${it.label}” może mieć najwyżej 65 znaków.`);
  assert.equal(textProblem(it, '', 'x'.repeat(241)), `Treść „${it.label}” może mieć najwyżej 240 znaków.`);
});
await t('textProblem: nieznane pole w tytule i treści', () => {
  const it = item('visit_changed');
  const msg = 'Nieznane pole {godzina} w tekście „Zmiana wizyty przez masażystę”. Dostępne: {imie}, {szczegoly}, {wiadomosc}.';
  assert.equal(textProblem(it, '{godzina}', ''), msg);
  assert.equal(textProblem(it, '', 'o {godzina}'), msg);
  assert.equal(textProblem(it, 'Cześć {imię}', ''), null);
  assert.equal(textProblem(item('last_minute'), '{imię}', ''),
    'Nieznane pole {imie} w tekście „Wolne miejsca dziś wieczorem (dla wszystkich)”. Dostępne: {zostalo}, {godziny}.');
});
await t('textProblem: tekst bez pól mówi to wprost', () => {
  assert.equal(textProblem(item('nudge'), '{imie}', ''),
    'Nieznane pole {imie} w tekście „Dawno Cię nie było (dla wszystkich)”. Ten tekst nie ma pól do wstawienia.');
});
await t('textProblem: pojedynczy nawias w tytule i treści', () => {
  const it = item('reminder_2h');
  const msg = 'W tekście „2 godziny przed masażem” został pojedynczy nawias { albo }. Usuń go albo wpisz całe pole, np. {imie}.';
  for (const bad of ['Cześć {imie', 'Cześć imie}', '{{imie}}']) {
    assert.equal(textProblem(it, bad, ''), msg, bad);
    assert.equal(textProblem(it, '', bad), msg, bad);
  }
});
await t('textLength: licznik jak walidacja — bez spacji na brzegach, emoji to jeden znak', () => {
  assert.equal(m.textLength(` ${'x'.repeat(64)}🔥 `), 65);
});
await t('insertTag: jedna spacja, pola z własnym przecinkiem bez spacji', () => {
  assert.equal(insertTag('', 'imie'), '{imie}');
  assert.equal(insertTag('Cześć ', 'imie'), 'Cześć {imie}');
  assert.equal(insertTag('Masaż', 'prowadzi'), 'Masaż{prowadzi}');
  assert.equal(insertTag('Bon', 'zostalo', ' (zostało 120 zł)'), 'Bon{zostalo}');
});
await t('grupy w kolejności tekstów', () => {
  const g = m.groupsOf(items);
  assert.deepEqual(g.map((x) => x.group), ['Rezerwacje', 'Przypomnienia', 'Wolne miejsca i powroty', 'Bony i karnety', 'Opinie']);
  assert.equal(g.reduce((s, x) => s + x.items.length, 0), items.length);
});
await t('potwierdzenie rezerwacji domyślnie wyłączone, włącznik wspólny z Powiadomieniami', async () => {
  assert.equal(item('booking_confirm_massage').enabled, false);
  await pushAdmin.setAutomation('booking_confirm', true);
  const next = await m.loadAutomationTexts();
  assert.ok(item('booking_confirm_massage', next).enabled && item('booking_confirm_session', next).enabled);
  await pushAdmin.setAutomation('booking_confirm', false);
});
await t('właściciel: zapis części, reszta zostaje; domyślny albo pusty przywraca', async () => {
  let r = await m.saveAutomationTexts({ reminder_2h: { title: '  Już za chwilę  ' } });
  assert.equal(item('reminder_2h', r).title, 'Już za chwilę');
  assert.equal(item('reminder_2h', r).body, D.texts.reminder_2h.body);
  r = await m.saveAutomationTexts({ reminder_2h: { body: 'Do zobaczenia!' } });
  assert.equal(item('reminder_2h', r).title, 'Już za chwilę');
  r = await m.saveAutomationTexts({ reminder_2h: { title: D.texts.reminder_2h.title, body: '' } });
  assert.deepEqual(r, items);
});
await t('właściciel: błąd odrzuca cały zapis', async () => {
  await assert.rejects(m.saveAutomationTexts({ nudge: { title: 'Hej' }, waitlist: { body: '{bon}' } }), /Nieznane pole \{bon\}/);
  await assert.rejects(m.saveAutomationTexts({ inny: { title: 'x' } }), /Nieznany tekst: inny/);
  assert.deepEqual(await m.loadAutomationTexts(), items);
});
await t('masażysta: własne teksty osobno dla każdej osoby, włącznik nie kasuje tekstów', async () => {
  assert.deepEqual((await m.loadTherapistMessages({ id: 'ania' })).items.map((x) => x.key).sort(), [...THERAPIST_TEXT_KEYS].sort());
  let r = await m.saveTherapistMessages({ id: 'ania', on: true, texts: { reminder_2h: { title: 'Ania czeka' } } });
  assert.equal(r.on, true);
  r = await m.saveTherapistMessages({ id: 'ania', on: false });
  assert.deepEqual([r.on, r.texts], [false, { reminder_2h: { title: 'Ania czeka' } }]);
  assert.deepEqual((await m.loadTherapistMessages({ id: 'darek' })).texts, {});
  r = await m.saveTherapistMessages({ id: 'ania', texts: { reminder_2h: null } });
  assert.deepEqual(r.texts, {});
});
await t('masażysta widzi teksty właściciela jako domyślne', async () => {
  await m.saveAutomationTexts({ visit_cancelled: { title: 'Odwołana wizyta' } });
  assert.equal(item('visit_cancelled', (await m.loadTherapistMessages()).items).title, 'Odwołana wizyta');
  await m.saveAutomationTexts({ visit_cancelled: null });
});
await t('masażysta widzi, że wiadomość jest wyłączona w Zapiecku', async () => {
  const on = async (key) => item(key, (await m.loadTherapistMessages({ id: 'ania' })).items).enabled;
  assert.deepEqual([await on('booking_confirm_massage'), await on('visit_changed')], [false, true]);
  await pushAdmin.setAutomation('booking_confirm', true);
  assert.equal(await on('booking_confirm_massage'), true);
  await pushAdmin.setAutomation('booking_confirm', false);
});
await t('masażysta: tylko teksty o masażach', async () => {
  await assert.rejects(m.saveTherapistMessages({ texts: { nudge: { title: 'x' } } }), /Masażysta może zmienić tylko teksty o masażach\./);
});
await t('z bazy: teksty nieznane tej wersji aplikacji są pomijane, a grupa ma nazwę z aplikacji', () => {
  const row = (key, group) => ({ key, group, label: key, switch: null, enabled: true, title: 'a', body: 'b', defaultTitle: 'a', defaultBody: 'b', fields: [], maxTitle: 80, maxBody: 400 });
  const got = m.knownTexts({ items: [row('review_request', 'Opinie i lojalność'), ...OLD_TEXTS.map((k) => row(k, 'Opinie i lojalność')), row('constructor', 'x')] });
  assert.deepEqual(got.map((x) => [x.key, x.group]), [['review_request', 'Opinie']]);
  assert.deepEqual([m.knownTexts(null), m.knownTexts({})], [[], []]);
});

console.log(`${ok}/${ok} OK`);
