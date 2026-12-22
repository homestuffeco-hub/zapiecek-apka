// Powiadomienia w trybie przykładowym: wybór klienta, skrzynka, wysyłka właściciela.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/push.test.mjs
import assert from 'node:assert/strict';
globalThis.__ZAPIECEK_MODE__ = 'demo';
const { initBackend } = await import('../src/backend.ts');
await initBackend();
const s = await import('../src/settings.ts');
const p = await import('../src/push.ts');
const ok = (n) => console.log('OK', n);

await s.loadMySettings(false);
assert.equal(s.getMySettings().weeklyCap, null); assert.ok(Object.values(s.getMySettings().topics).every(Boolean)); ok('1 domyślnie: wszystkie tematy, bez limitu');
assert.equal(s.pushSummary(), 'Wszystkie · 6 z 6 tematów'); ok('2 opis w Koncie');
await s.setWeeklyCap(2);
await s.setPushTopic('articles', false);
assert.equal(s.pushSummary(), 'Do 2 w tygodniu · 5 z 6 tematów'); ok('3 limit i temat zmienione');
await s.setEventsNotify(false);
assert.equal(s.getMySettings().topics.events, false); assert.equal(s.getMySettings().events, false); ok('4 przełącznik wydarzeń = temat wydarzeń');
await s.setConsent('marketing_push', false);
assert.equal(s.pushSummary(), 'Wyłączone — tylko przypomnienia o wizytach'); ok('5 wyłączone wiadomości');
assert.deepEqual(s.PUSH_TOPICS.map((t) => t.key), ['events', 'last_minute', 'promotions', 'recaps', 'articles', 'nudges']); ok('6 sześć tematów do wyboru');

await p.reloadInbox(true);
assert.equal(p.getInbox().items.length, 3); assert.equal(p.getInbox().unread, 2); ok('7 skrzynka: 3 wiadomości, 2 nowe');
await p.markRead(p.getInbox().items[0].id);
assert.equal(p.getInbox().unread, 1); ok('8 jedna przeczytana');
await p.markRead();
assert.equal(p.getInbox().unread, 0); ok('9 wszystkie przeczytane');

const before = (await p.pushAdmin.campaigns()).length;
await assert.rejects(p.pushAdmin.send({ topic: 'events', title: ' ', body: '', route: '/', audience: 'all', scheduledFor: null }), /tytuł/); ok('10 pusta wiadomość odrzucona');
const r = await p.pushAdmin.send({ topic: 'events', title: 'Noc Kupały 🔥', body: 'Wianki i ognisko.', route: '/wydarzenia', audience: 'all', scheduledFor: null });
assert.ok(r.sentNow && r.push > 0); ok('11 wysłana od razu');
const later = new Date(Date.now() + 86_400_000);
const r2 = await p.pushAdmin.send({ topic: 'recaps', title: 'Relacja', body: 'Zdjęcia.', route: '/', audience: 'recent', scheduledFor: later });
assert.equal(r2.sentNow, false); ok('12 zaplanowana na jutro');
const list = await p.pushAdmin.campaigns();
assert.equal(list.length, before + 2); assert.equal(list[0].status, 'scheduled'); ok('13 historia: nowe na górze');
await p.pushAdmin.cancel(list[0].id);
assert.equal((await p.pushAdmin.campaigns())[0].status, 'cancelled'); ok('14 odwołana');
await p.pushAdmin.setAutomation('last_minute', true, { hour: 14 });
assert.equal((await p.pushAdmin.overview()).automations.last_minute.params.hour, 14); ok('15 ustawienia automatu');
assert.ok(p.TEMPLATES.every((t) => t.key === 'custom' || (t.title && t.body.length <= 240 && t.title.length <= 65))); ok('16 szablony mieszczą się w limitach');
assert.equal((await p.pushAdmin.overview()).automations.booking_confirm.enabled, false);
assert.ok(p.AUTOMATIONS.some((a) => a.key === 'booking_confirm')); ok('17 potwierdzenie rezerwacji: na liście, domyślnie wyłączone');
