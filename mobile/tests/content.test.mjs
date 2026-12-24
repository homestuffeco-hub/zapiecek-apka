// Aktualności i Wiedza w trybie przykładowym (bez bazy).
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/content.test.mjs
import assert from 'node:assert/strict';
globalThis.__ZAPIECEK_MODE__ = 'demo';
const { initBackend } = await import('../src/backend.ts');
await initBackend();
const c = await import('../src/content.ts');
const ok = (n) => console.log('OK', n);
const st = () => c.getContentState();

await c.reloadContent();
await Promise.all([c.reloadAdminPosts(), c.reloadAdminArticles()]);
assert.equal(st().posts.length, 1); assert.equal(st().posts[0].ctaLabel, 'Zarezerwuj masaż'); ok('1 przykładowy wpis z przyciskiem do masażu');
assert.equal(st().articles.length, 4); assert.equal(st().articles[1].topic, 'Bezpieczeństwo'); ok('2 cztery artykuły, drugi o bezpieczeństwie');

const id = await c.contentAdmin.savePost({ kind: 'news', title: ' Nowe godziny ', body: 'W święta krócej.', ctaTarget: null, published: true, showUntil: null });
assert.equal(st().posts[0].id, id); assert.equal(st().posts[0].title, 'Nowe godziny'); assert.equal(st().posts[0].ctaLabel, null); ok('3 nowy wpis na górze, bez przycisku');
await c.contentAdmin.savePost({ id, kind: 'news', title: 'Nowe godziny', body: '', ctaTarget: '/sauna', published: false, showUntil: null });
assert.ok(!st().posts.some((p) => p.id === id)); assert.equal(st().adminPosts.find((p) => p.id === id).state, 'draft'); ok('4 szkic znika ze Startu, zostaje w panelu');
await assert.rejects(c.contentAdmin.savePost({ kind: 'news', title: ' ', body: '', ctaTarget: null, published: true, showUntil: null }), /Wpisz tytuł/); ok('5 wpis bez tytułu odrzucony');
await c.contentAdmin.deletePost(id);
assert.ok(!st().adminPosts.some((p) => p.id === id)); ok('6 usunięty wpis');

const a = await c.contentAdmin.saveArticle({ title: 'Skóra po saunie', topic: 'Pielęgnacja', body: 'Balsam.', published: false });
assert.equal(st().articles.length, 4); assert.equal(st().adminArticles.length, 5); ok('7 szkic artykułu tylko w panelu');
await c.contentAdmin.saveArticle({ id: a, title: 'Skóra po saunie', topic: 'Pielęgnacja', body: 'Balsam.', published: true });
assert.equal(st().articles[4].title, 'Skóra po saunie'); ok('8 opublikowany na końcu');
await c.contentAdmin.moveArticle(a, -1);
assert.equal(st().articles[3].title, 'Skóra po saunie'); ok('9 przesunięty wyżej');
await assert.rejects(c.contentAdmin.saveArticle({ title: 'X', topic: '', body: ' ', published: true }), /Wpisz treść/); ok('10 artykuł bez treści odrzucony');
await c.contentAdmin.deleteArticle(a);
assert.equal(st().articles.length, 4); ok('11 usunięty artykuł');
assert.equal(c.ctaLabel('/zapytanie'), 'Zapytaj o termin'); assert.equal(c.ctaLabel('https://x.pl'), null); ok('12 przycisk tylko do ekranów aplikacji');
