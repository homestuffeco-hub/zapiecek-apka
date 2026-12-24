// Zastrzeżenie „nie jesteśmy lekarzami” ma być zawsze: na ekranach klienta i na każdej stronie www. Pada, gdy zniknie z któregoś miejsca,
// powtórzy się na jednym ekranie albo słowa na stronie rozjadą się z aplikacją.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/disclaimer.test.mjs
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { all, auth, button, check, db, done, idle, open, press, signIn, text } from './panel.mjs';

const { NOT_DOCTORS_LINE, WARNING, WARNING_TEXT } = await import('../src/disclaimer.ts');
const { bootstrap, retry } = await import('../src/session.ts'), { syncConfig } = await import('../src/app-config.ts');
const day = (days, h) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(h, 0, 0, 0); return d.toISOString(); };
const service = (id, name) => ({ id, categoryId: 'c1', name, short: '', description: `Opis: ${name}`, visible: true, variants: [{ id: `v-${id}`, minutes: 60, price: 150 }] });
const promo = (id, more) => ({ id, title: `Pakiet ${id}`, description: '', price: 199, active: true, status: 'active', left: 5, withMassage: false, withEvening: false, photos: [], ...more });
Object.assign(db.answers, {
  app_me: { id: 'u1', email: 'u1@example.com', fullName: 'Ala Nowak', role: 'client', therapistId: null, methods: ['google'] }, app_my_bookings: [], app_my_rentals: [],
  app_catalog: { categories: [{ id: 'c1', name: 'Ciało', sort: 0 }], services: [service('m1', 'Klasyczny'), service('m2', 'Pierwszy raz z REM')], rooms: [{ id: 'r1', name: 'Gabinet', bufferMin: 0 }],
    therapists: [{ id: 'ania', name: 'Ania', bio: 'Masuje od lat', external: false, active: true, allServices: true, serviceIds: [], color: '#111111' }] },
  app_availability: { busy: [], shifts: [{ id: 'z1', therapistId: 'ania', start: day(1, 8), end: day(1, 20) }], rules: { breakMin: 0, stepMin: 30, leadMin: 120, cancelHours: 3, cancelEnforce: true, eventMaxSeats: 4 } },
  app_events: { types: [{ id: 't1', name: 'Noc saunowa' }], events: [{ id: 'e1', typeId: 't1', type: 'Noc saunowa', title: 'Noc Kupały', description: '', start: day(3, 18), end: day(3, 23), capacity: 20, price: 80, taken: 0, left: 20, mine: 0, waiting: 0, status: 'open', photos: [], meWaiting: false }] },
  app_promotions: [promo('p1'), promo('p2', { withMassage: true, serviceId: 'm2', variantId: 'v-m2' })],
  app_articles: [{ id: 'a1', title: 'Jak saunować', topic: 'Sauna', body: 'Powoli.', published: true }], app_posts: [],
  app_forum: { enabled: true, rules: 'Zasady', owner: false, reports: null, sections: [{ key: 'sauna', name: 'Sauna', topics: 1 }], me: { loggedIn: true, nick: 'Ala N.', banned: false, muted: [], acceptedRules: true } },
  app_forum_topics: [{ id: 'q1', section: 'sauna', title: 'Pierwszy raz', excerpt: '', author: 'Jan', posts: 1, lastAt: day(-1, 10), createdAt: day(-1, 10) }],
  app_forum_topic: { id: 'q1', title: 'Pierwszy raz', body: 'Jak długo?', author: 'Jan', authorId: 'j1', section: 'sauna', createdAt: day(-1, 10), canReply: true, posts: [{ id: 'o1', body: 'Dziesięć minut.', author: 'Ola', authorId: 'o9', createdAt: day(-1, 11) }] },
  app_config: { bookingForm: {} },
});
const NOT_DOCTORS = 'Nie jesteśmy lekarzami'; // w ramce i w krótkiej linii dokładnie raz
const times = (where, what) => where.split(what).length - 1;
/** [krótka linia, samo „nie jesteśmy lekarzami”]: na każdym ekranie dokładnie raz. */
const line = (view) => { const t = text(view()); return [times(t, NOT_DOCTORS_LINE), times(t, NOT_DOCTORS)]; };
const box = async () => {
  const s = (await open('(tabs)/konto'))(), t = text(s);
  const heading = all(s, 'Text').find((x) => text(x) === WARNING)?.props;
  return [times(t, WARNING), times(t, NOT_DOCTORS), times(t, WARNING_TEXT), heading?.accessibilityRole, heading?.style.fontSize >= 28, t.trimEnd().endsWith(WARNING_TEXT)];
};
const BOX = [1, 1, 1, 'header', true, true];

// ---------- aplikacja ----------
await check('Konto: duża ramka „UWAGA!” na samym dole, przed zalogowaniem i bez internetu', async () => {
  db.offline = true; await bootstrap(); await idle();
  assert.deepEqual(await box(), BOX);
  db.offline = false; await retry(); await idle();
  assert.deepEqual(await box(), BOX);
});
await check('Konto: ta sama ramka po zalogowaniu', async () => {
  signIn('u1'); auth.listener('SIGNED_IN'); await idle(); await syncConfig(); await idle();
  const s = (await open('(tabs)/konto'))();
  assert.ok(text(s).includes('Ala Nowak'));
  assert.deepEqual(await box(), BOX);
});
const SCREENS = [
  ['zakładka Masaż', '(tabs)/rezerwuj', {}, 'Nasi masażyści'],
  ['rezerwacja masażu z listą i opisem', 'masaz', { s: 'm1' }, 'Opis: Klasyczny'],
  ['masaż umawiany przez telefon', 'masaz', { s: 'm2' }, 'Ten zabieg umawiamy przez telefon'],
  ['profil masażysty i jego masaże', 'masazysta', { id: 'ania' }, 'Klasyczny'],
  ['promocja', 'promocja', { id: 'p1' }, 'Pakiet p1'],
  ['promocja z zabiegiem przez telefon', 'promocja', { id: 'p2' }, 'Ten zabieg umawiamy przez telefon'],
  ['lista bloga', '(tabs)/wiedza', {}, 'Jak saunować'],
  ['artykuł', 'artykul', { id: 'a1' }, 'Powoli.'],
  ['forum, lista', 'lawka', {}, 'Pierwszy raz'],
  ['forum, temat z odpowiedzią', 'lawka-temat', { id: 'q1' }, 'Dziesięć minut.'],
];
for (const [name, screen, params, shown] of SCREENS) await check(`${name}: zastrzeżenie jest, i to raz`, async () => {
  const view = await open(screen, params);
  assert.ok(text(view()).includes(shown), `ekran się nie wczytał: ${text(view()).slice(0, 200)}`);
  assert.deepEqual(line(view), [1, 1]);
});
await check('wydarzenie: zastrzeżenie przy rezerwacji biletu', async () => {
  const view = await open('(tabs)/wydarzenia'); await press(view, 'Zarezerwuj bilet');
  assert.ok(button(view(), 'Rezerwuję z obowiązkiem zapłaty · 80 zł'));
  assert.deepEqual(line(view), [1, 1]);
});
await check('właściciel wyłączył potwierdzenie zasad i Blog: przy rezerwacji zastrzeżenie zostaje', async () => {
  db.answers.app_config = { features: { blog: false }, bookingForm: { massageHealthOn: false, eventHealthOn: false, questions: [] } }; await syncConfig(); await idle();
  const seen = [line(await open('masaz', { s: 'm1' })), line(await open('promocja', { id: 'p1' }))];
  const view = await open('(tabs)/wydarzenia'); await press(view, 'Zarezerwuj bilet');
  assert.deepEqual([...seen, line(view)], [[1, 1], [1, 1], [1, 1]]);
});

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const list = (dir, end) => readdirSync(new URL(`../../${dir}`, import.meta.url), { recursive: true }).map((f) => `${dir}/${String(f).replaceAll('\\', '/')}`).filter((f) => f.endsWith(end));
await check('Panel właściciela i ekrany pracy masażysty są bez zastrzeżenia', () => {
  const work = list('mobile/app', '.tsx').filter((f) => f.includes('/admin/') || read(f).includes("'@/src/admin-ui'"));
  assert.ok(work.includes('mobile/app/profil.tsx') && work.length > 40, String(work.length));
  assert.deepEqual(work.filter((f) => /disclaimer|booking-terms-ui/.test(read(f))), []);
});
await check('artykuły startowe nie powtarzają zdania, które aplikacja dopisuje pod spodem', async () => {
  const { seedArticles } = await import('../src/content-seed.ts');
  assert.deepEqual(seedArticles.filter((a) => /porad[ayę]? (medyczn|lekarsk)/i.test(a.body)).map((a) => a.key), []);
});
await check('ramka jest czytelna w każdej palecie, także ciemnej', async () => {
  const { contrast, PALETTES, tokens } = await import('../src/theme.ts');
  const weak = PALETTES.map((p) => [p.id, tokens(p)]).filter(([, c]) => contrast(c.danger, c.surface) < 4.5 || contrast(c.text, c.surface) < 4.5).map(([id]) => id);
  assert.deepEqual(weak, []);
});

// ---------- strona www ----------
const SITE_BOX = `  <section class="warning" aria-labelledby="uwaga">
    <h2 id="uwaga">${WARNING}</h2>
    <p>${WARNING_TEXT}</p>
  </section>
</main>`;
const template = read('tools/site-download.mjs').match(/const html = `([^`]+)`;/)[1];
await check('szablon strony pobierania ma tę samą ramkę i krótką linię co aplikacja', () => {
  assert.deepEqual([times(template, SITE_BOX), times(template, NOT_DOCTORS_LINE), times(template, NOT_DOCTORS)], [1, 1, 2]);
});
const pages = list('site', '.html');
await check('strona: zastrzeżenie w stopce każdej podstrony, te same słowa co w aplikacji', () => {
  assert.ok(pages.length >= 12, String(pages.length));
  assert.deepEqual(pages.filter((p) => !new RegExp(`<p class="firm">[^<]*${NOT_DOCTORS_LINE.replaceAll('.', '\\.')}</p>`).test(read(p))), []);
});
await check('strona: duża ramka nad stopką na stronie głównej, w cenniku i na stronie pobierania', () => {
  assert.deepEqual(pages.filter((p) => read(p).includes(SITE_BOX)).sort(), ['site/cennik/index.html', 'site/index.html', 'site/pobierz/index.html']);
  assert.ok(read('site/regulamin/index.html').includes(`<li>${NOT_DOCTORS} i nie udzielamy porad lekarskich. `), 'regulamin, punkt 9');
});
await check('strona pobierania z następnego wydania będzie taka sama: szablon w tools/site-download.mjs zgadza się ze stroną', () => {
  const page = read('site/pobierz/index.html');
  let at = 0;
  for (const part of template.split(/\$\{[^}]+\}/)) { const i = page.indexOf(part, at); assert.ok(i >= 0, `na stronie nie ma: ${part.slice(0, 200)}`); at = i + part.length; }
});
done();
