// To samo co after-save.test.mjs w pozostałych plikach: promocje, aktualności i wiedza, zadania i zapytania, skrzynka, forum, wizyty, ceny wg dnia,
// zasoby, rodzaje wydarzeń. Zapis się udał, odczyt nie: sukces zostaje sukcesem, zmianę widać, a sesja wie, że dane są stare.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/after-save-rest.test.mjs
import assert from 'node:assert/strict';
import { auth, check, count, db, done, NO_NETWORK, signIn } from './live-client.mjs';

const backend = await import('../src/backend.ts');
await backend.initBackend();
const pr = await import('../src/promotions.ts'), co = await import('../src/content.ts'), ow = await import('../src/owner.ts'), pu = await import('../src/push.ts');
const fo = await import('../src/forum.ts'), vi = await import('../src/visits.ts'), ru = await import('../src/price-rules-api.ts'), rs = await import('../src/resources.ts');
const ty = await import('../src/event-types.ts');
const { createElement } = await import('react'), { renderToStaticMarkup } = await import('react-dom/server');
/** Stan z haczyka (promocje nie mają zwykłego odczytu stanu). */
const read = (hook) => { let v; renderToStaticMarkup(createElement(() => { v = hook(); return null; })); return v; };

const H = 3_600_000, at = (h) => new Date(Math.ceil(Date.now() / H) * H + h * H), iso = (h) => at(h).toISOString();
const promo = (id, more = {}) => ({ id, title: `Promocja ${id}`, body: '', photos: [], price: 200, used: 1, left: null, visible: true, state: 'live', ...more });
const post = (id, state = 'live') => ({ id, kind: 'news', title: `Wpis ${id}`, body: '', ctaTarget: null, ctaLabel: null, state, showUntil: null });
const article = (id, published = true) => ({ id, title: `Artykuł ${id}`, topic: '', body: 'x', published });
const inquiry = (id, more = {}) => ({ id, status: 'new', name: 'Jan', phone: '600100200', people: 4, kind: 'sauna', packages: [{ key: 'sucha', name: 'Sucha', price: 240, hours: 3 }], quote: 240, whisks: 2, createdAt: iso(-5), ...more });
const rule = { id: 'r1', name: 'Weekend', kind: 'percent', value: 10, weekdays: [6], active: true, createdAt: iso(-9) };
Object.assign(db.answers, {
  app_promotions: [promo('p1', { left: 2 }), promo('p2', { left: 1 }), promo('p3')], book_promotion: { bookingId: 'b1', eveningBookingId: null, price: 200 },
  admin_save_promotion: ({ p }) => p.id ?? 'p9', admin_delete_promotion: 'archived', therapist_save_promotion: ({ p }) => p.promotion.id ?? 'p9', therapist_promotion_action: 'ok',
  app_posts: [post('a1'), post('a2')], admin_posts: [post('a1'), post('a2'), post('a3', 'draft')], admin_save_post: ({ p }) => p.id ?? 'a4',
  app_articles: [article('k1'), article('k3')], admin_articles: [article('k1'), article('k2', false), article('k3')], admin_save_article: ({ p }) => p.id ?? 'k4',
  admin_tasks: [{ id: 't1', title: 'Drewno', dueDate: '2027-01-02', important: false, done: false }, { id: 't2', title: 'Olejki', dueDate: null, important: false, done: false }], admin_save_task: ({ p }) => p.id ?? 't3',
  admin_inquiries: [inquiry('q1'), inquiry('q2', { status: 'accepted', price: 300, start: iso(48), end: iso(51), bookingId: 'b7' }), inquiry('q3', { status: 'rejected' })],
  admin_accept_inquiry: 'b8', admin_add_rental: 'q9', admin_hide_closed_inquiries: 1,
  app_my_inbox: { unread: 2, items: [{ id: 11, title: 'A', body: '', createdAt: iso(-1), read: false }, { id: 12, title: 'B', body: '', createdAt: iso(-2), read: false }, { id: 13, title: 'C', body: '', createdAt: iso(-3), read: true }] },
  app_forum: { enabled: true, rules: 'Zasady', owner: false, sections: [], me: { loggedIn: true, nick: 'Ala', acceptedRules: false } }, app_forum_topics: [], forum_new_topic: 'f1',
  app_availability: { busy: [], shifts: [] }, app_catalog: { categories: [], services: [], therapists: [], rooms: [] }, app_events: { types: [], events: [] },
  therapist_add_visit: 'b5', therapist_save_price_rule: { rule, rules: [rule] }, admin_delete_price_rule: { rules: [] },
  admin_save_resource: { venue: {}, zone: {}, items: [{ id: 'z1', kind: 'sauna', name: 'Balia' }] }, admin_move_resource: { items: [] }, admin_archive_resource: { items: [], unlinkedPackages: ['jacuzzi'] },
  admin_save_event_type: 'n1', admin_delete_event_type: 'archived',
});
const READS = ['app_promotions', 'app_posts', 'admin_posts', 'app_articles', 'admin_articles', 'admin_tasks', 'admin_inquiries', 'app_my_inbox', 'app_forum', 'app_forum_topics', 'app_availability', 'app_catalog', 'app_events'];
const stale = [];
backend.setOnStale((m) => stale.push(m));
const fresh = () => Promise.all([pr.reloadPromotions(), co.reloadContent(), co.reloadAdminPosts(), co.reloadAdminArticles(), ow.reloadTasks(), ow.reloadInquiries(), pu.reloadInbox(true), fo.loadForum()]);

/** Zapis `fn` udany, każdy odczyt bez sieci: brak błędu, zapis poszedł raz, sesja wie, że dane są stare, `see` sprawdza ekran. */
const saved = (name, fn, run, see = () => {}) => check(name, async () => {
  await fresh();
  db.calls = []; stale.length = 0; db.fail = new Set(READS);
  let r;
  try { r = await run(); } finally { db.fail = new Set(); }
  assert.equal(count(fn), 1, `${fn} wysłane ${count(fn)} razy`);
  assert.deepEqual([...new Set(stale)], [NO_NETWORK], 'sesja nie dostała sygnału, że dane są stare');
  await see(r);
});

// ---------- promocje ----------
const promos = () => read(pr.usePromotions).list.map((p) => [p.id, p.used, p.left]);
const ALL = [['p1', 1, 2], ['p2', 1, 1], ['p3', 1, null]], without = (id) => ALL.filter((p) => p[0] !== id);
await saved('klient rezerwuje promocję: o jedno miejsce mniej', 'book_promotion', () => pr.bookPromotion({ promoId: 'p1', price: 200 }), (r) => {
  assert.deepEqual([r.bookingId, promos()], ['b1', [['p1', 2, 1], ...without('p1')]]);
});
await saved('ostatnie miejsce w promocji: znika z listy', 'book_promotion', () => pr.bookPromotion({ promoId: 'p2' }), () => assert.deepEqual(promos(), without('p2')));
await saved('promocja bez limitu zostaje', 'book_promotion', () => pr.bookPromotion({ promoId: 'p3' }), () => assert.deepEqual(promos().at(-1), ['p3', 2, null]));
const draft = pr.draftOf(null);
await saved('zapisana promocja', 'admin_save_promotion', () => pr.promoAdmin.save({ ...draft, id: 'p1' }), (id) => assert.deepEqual([id, promos()], ['p1', ALL]));
await saved('zapisana jako ukryta: znika u klienta', 'admin_save_promotion', () => pr.promoAdmin.save({ ...draft, id: 'p1', visible: false }), () => assert.deepEqual(promos(), without('p1')));
await saved('ukryta promocja', 'admin_set_promotion_visible', () => pr.promoAdmin.setVisible('p1', false), () => assert.deepEqual(promos(), without('p1')));
await saved('pokazana promocja: nie wiadomo, czy aktywna, więc tylko znak nieświeżych danych', 'admin_set_promotion_visible', () => pr.promoAdmin.setVisible('p5', true), () => assert.deepEqual(promos(), ALL));
await saved('usunięta promocja', 'admin_delete_promotion', () => pr.promoAdmin.remove('p1'), (r) => assert.deepEqual([r, promos()], ['archived', without('p1')]));
await saved('masażysta: zapisana promocja', 'therapist_save_promotion', () => pr.myPromotions.save({ ...draft, visible: false, id: 'p3' }), (id) => assert.deepEqual([id, promos()], ['p3', without('p3')]));
await saved('masażysta: usunięta promocja', 'therapist_promotion_action', () => pr.myPromotions.action('p1', 'delete'), () => assert.deepEqual(promos(), without('p1')));
await saved('masażysta: kopia promocji', 'therapist_promotion_action', () => pr.myPromotions.action('p1', 'duplicate'), () => assert.deepEqual(promos(), ALL));

// ---------- aktualności i wiedza ----------
const K = () => co.getContentState(), ids = (list) => K()[list].map((x) => x.id).join(' ');
const wpis = { kind: 'promo', title: ' Święta ', body: ' Krócej ', ctaTarget: '/bony', published: true, showUntil: null };
await saved('nowy wpis jest na górze w Panelu i u klienta', 'admin_save_post', () => co.contentAdmin.savePost(wpis), (id) => {
  assert.deepEqual([id, ids('adminPosts'), ids('posts')], ['a4', 'a4 a1 a2 a3', 'a4 a1 a2']);
  assert.deepEqual([K().posts[0].title, K().posts[0].body, K().posts[0].ctaLabel, K().posts[0].state], ['Święta', 'Krócej', 'Kup bon', 'live']);
});
await saved('wpis cofnięty do szkicu znika u klienta', 'admin_save_post', () => co.contentAdmin.savePost({ ...wpis, id: 'a1', published: false }), () => assert.deepEqual([ids('adminPosts'), ids('posts'), K().adminPosts[0].state], ['a1 a2 a3', 'a2', 'draft']));
await saved('usunięty wpis', 'admin_delete_post', () => co.contentAdmin.deletePost('a2'), () => assert.deepEqual([ids('adminPosts'), ids('posts')], ['a1 a3', 'a1']));
await saved('nowy artykuł jest na końcu', 'admin_save_article', () => co.contentAdmin.saveArticle({ title: ' Skóra ', topic: '', body: 'x', published: true }), () => assert.deepEqual([ids('adminArticles'), ids('articles'), K().articles.at(-1).title], ['k1 k2 k3 k4', 'k1 k3 k4', 'Skóra']));
await saved('ukryty artykuł', 'admin_save_article', () => co.contentAdmin.saveArticle({ ...article('k1'), published: false }), () => assert.deepEqual([ids('adminArticles'), ids('articles')], ['k1 k2 k3', 'k3']));
await saved('usunięty artykuł', 'admin_delete_article', () => co.contentAdmin.deleteArticle('k3'), () => assert.deepEqual([ids('adminArticles'), ids('articles')], ['k1 k2', 'k1']));
await saved('przesunięty artykuł', 'admin_move_article', () => co.contentAdmin.moveArticle('k3', -1), () => assert.deepEqual([ids('adminArticles'), ids('articles')], ['k1 k3 k2', 'k1 k3']));

// ---------- zadania i zapytania o wynajem ----------
const O = () => ow.getOwnerState(), q = (id) => O().inquiries.find((x) => x.id === id), tasks = () => O().tasks.map((t) => [t.id, t.title, t.done]);
await saved('nowe zadanie', 'admin_save_task', () => ow.saveTask({ title: ' Ręczniki ', dueDate: '2027-01-01', important: true }), () => assert.deepEqual(tasks()[0], ['t3', 'Ręczniki', false]));
await saved('zmienione zadanie', 'admin_save_task', () => ow.saveTask({ id: 't1', title: 'Drewno i zapałki', dueDate: null, important: true }), () => assert.deepEqual(tasks(), [['t1', 'Drewno i zapałki', false], ['t2', 'Olejki', false]]));
await saved('zadanie zrobione', 'admin_set_task_done', () => ow.setTaskDone('t1', true), () => assert.deepEqual(tasks(), [['t2', 'Olejki', false], ['t1', 'Drewno', true]]));
await saved('zadanie usunięte', 'admin_delete_task', () => ow.deleteTask('t1'), () => assert.deepEqual(tasks(), [['t2', 'Olejki', false]]));
await saved('notatka, cena i status zapytania', 'admin_update_inquiry', () => ow.updateInquiry('q1', { status: 'offer_sent', ownerNote: ' Zaliczka ', price: '250,50' }), () => assert.deepEqual([q('q1').status, q('q1').ownerNote, q('q1').price], ['offer_sent', 'Zaliczka', 250.5]));
await saved('przyjęty wynajem: termin i cena z kalkulatora', 'admin_accept_inquiry', () => ow.acceptInquiry('q1', at(72), at(75), null), () => assert.deepEqual([q('q1').status, +q('q1').start, +q('q1').end, q('q1').price, q('q1').bookingId], ['accepted', +at(72), +at(75), 240, 'b8']));
await saved('wynajem wpisany z telefonu', 'admin_add_rental', () => ow.addRental({ start: iso(90), end: iso(93), name: 'Ola', phone: '600100200', people: 4, packages: ['sucha'], whisks: 0 }), (id) => assert.equal(id, 'q9'));
await saved('zmieniony wynajem', 'admin_edit_rental', () => ow.editRental('q2', { start: iso(60), end: iso(64), price: '', people: 6, whisks: 0, name: 'Ola' }), () => assert.deepEqual([+q('q2').start, +q('q2').end, q('q2').price, q('q2').people, q('q2').whisks, q('q2').name, q('q2').phone], [+at(60), +at(64), null, 6, null, 'Ola', '600100200']));
await saved('odwołany wynajem', 'admin_cancel_rental', () => ow.cancelRental('q2'), () => assert.equal(q('q2').status, 'cancelled'));
await saved('usunięte zapytanie', 'admin_hide_inquiry', () => ow.hideInquiry('q3'), () => assert.equal(q('q3'), undefined));
await saved('usunięte wszystkie zamknięte', 'admin_hide_closed_inquiries', () => ow.hideClosedInquiries(), (n) => assert.deepEqual([n, O().inquiries.map((x) => x.id)], [1, ['q1', 'q2']]));

// ---------- skrzynka ----------
const box = () => [pu.getInbox().unread, pu.getInbox().items.map((x) => [x.id, x.read])];
await saved('przeczytana jedna wiadomość', 'mark_inbox_read', () => pu.markRead('11'), () => assert.deepEqual(box(), [1, [['11', true], ['12', false], ['13', true]]]));
await saved('przeczytane wszystkie', 'mark_inbox_read', () => pu.markRead(), () => assert.deepEqual(box(), [0, [['11', true], ['12', true], ['13', true]]]));
await saved('usunięta nieprzeczytana', 'delete_my_message', () => pu.deleteMessage('12'), () => assert.deepEqual(box(), [1, [['11', false], ['13', true]]]));
await saved('usunięta przeczytana: licznik bez zmian', 'delete_my_message', () => pu.deleteMessage('13'), () => assert.deepEqual(box(), [2, [['11', false], ['12', false]]]));
await saved('usunięte wszystkie', 'delete_my_message', () => pu.deleteMessage(), () => assert.deepEqual(box(), [0, []]));

// ---------- forum ----------
await saved('przyjęte zasady forum: od razu można pisać', 'forum_accept_rules', () => fo.acceptRules(), () => assert.equal(fo.mustAcceptRules(fo.getForumState().home), false));
await saved('nowy temat', 'forum_new_topic', () => fo.newTopic({ section: 'luzne', title: 'Hej', body: 'Cześć' }), (id) => assert.equal(id, 'f1'));
await saved('wyciszona osoba', 'forum_mute', () => fo.mute('u9', true));
await saved('ustawienia forum', 'admin_save_forum_settings', () => fo.forumAdmin.saveSettings({ enabled: true, rules: '', sections: [], bannedWords: [] }));

// ---------- dotąd cisza: wizyty, ceny wg dnia, zasoby, rodzaje wydarzeń ----------
await saved('zmieniona wizyta', 'therapist_edit_visit', () => vi.editVisit('b1', { note: 'x' }));
await saved('wpisana wizyta', 'therapist_add_visit', () => vi.addVisit({ serviceId: 'm1', variantId: 'v1', start: at(5), name: 'Ola', phone: '', note: '' }), (id) => assert.equal(id, 'b5'));
await saved('odwołana wizyta', 'therapist_cancel_visit', () => vi.cancelVisit('b1'));
const input = { name: 'Weekend', kind: 'percent', value: 10, serviceId: null, variantId: null, weekdays: [6], startsOn: null, endsOn: null, hourFrom: null, hourTo: null, active: true };
await saved('zapisana reguła ceny', 'therapist_save_price_rule', () => ru.savePriceRule({}, input), (r) => assert.equal(r.rule.id, 'r1'));
await saved('usunięta reguła ceny', 'admin_delete_price_rule', () => ru.deletePriceRule('zapiecek', 'r1'), (r) => assert.deepEqual(r, []));
await saved('zapisany zasób', 'admin_save_resource', () => rs.saveResource({ kind: 'sauna', name: 'Balia' }), (r) => assert.equal(r.items[0].name, 'Balia'));
await saved('przesunięty zasób', 'admin_move_resource', () => rs.moveResource('z1', 1));
await saved('ukryty zasób', 'admin_archive_resource', () => rs.archiveResource('z1', false), (r) => assert.deepEqual(r.unlinkedPackages, ['jacuzzi']));
await saved('zapisany rodzaj wydarzenia', 'admin_save_event_type', () => ty.eventTypes.save(ty.blankType()), (id) => assert.equal(id, 'n1'));
await saved('przesunięty rodzaj wydarzenia', 'admin_move_event_type', () => ty.eventTypes.move('n1', 1));
await saved('usunięty rodzaj wydarzenia', 'admin_delete_event_type', () => ty.eventTypes.remove('n1'), (r) => assert.equal(r, 'archived'));

// ---------- kontrola: sieć działa, zapis odrzucony ----------
await check('gdy sieć działa, liczą się dane z bazy i nie ma fałszywego alarmu', async () => {
  await fresh(); stale.length = 0;
  await co.contentAdmin.savePost(wpis); await ow.deleteTask('t1'); await pu.markRead(); await pr.promoAdmin.remove('p1');
  assert.deepEqual([ids('posts'), tasks().length, pu.getInbox().unread, promos().length, stale.length], ['a1 a2', 2, 2, 3, 0]);
});
// ---------- dukaty, karnety, bony i wynajem ----------
READS.push('app_my_wallet', 'app_pass_shop', 'app_voucher_shop', 'app_my_rentals');
const lo = await import('../src/loyalty.ts'), pa = await import('../src/passes.ts'), vo = await import('../src/vouchers.ts'), re = await import('../src/rental.ts');
Object.assign(db.answers, { app_my_wallet: { loggedIn: true, balance: 300 }, app_pass_shop: { offers: [], settings: {} }, app_voucher_shop: { offers: [], settings: {} }, app_my_rentals: [], app_rental: { settings: {}, busy: [] },
  pay_booking_with_dukaty: { points: 100, value: 10, toPay: 90, balance: 200 }, claim_referral: { ok: true, friendPoints: 50 }, admin_save_campaign: 'c1', therapist_save_pass_offer: 'o1', therapist_pass_offer_action: 'archived',
  therapist_save_voucher_offer: 'v1', therapist_voucher_offer_action: 'hidden', submit_private_sauna: { total: 240 } });
await saved('zapłata dukatami', 'pay_booking_with_dukaty', () => lo.payWithDukaty('b1', 100), (r) => assert.deepEqual([r.points, r.toPay], [100, 90]));
await saved('rezygnacja z dukatów', 'unpay_booking_dukaty', () => lo.unpayDukaty('b1'));
await saved('kod od znajomego', 'claim_referral', () => lo.claimReferral('ABC123'), (r) => assert.deepEqual([r.ok, r.friendPoints], [true, 50]));
await saved('data urodzenia', 'set_my_birth_date', () => lo.setBirthDate('12.05.1990'));
await saved('kampania dukatów', 'admin_save_campaign', () => lo.saveCampaign({ title: 'Lato', startsOn: '2027-06-01', endsOn: '2027-08-31', multiplier: 2, hourFrom: null, hourTo: null, stampsVisits: null, active: true }), (id) => assert.equal(id, 'c1'));
await saved('masażysta: karnet w ofercie', 'therapist_save_pass_offer', () => pa.saveTherapistPassOffer({}), (id) => assert.equal(id, 'o1'));
await saved('masażysta: usunięty karnet z oferty', 'therapist_pass_offer_action', () => pa.therapistPassOfferAction('o1', 'delete'), (r) => assert.equal(r, 'archived'));
await saved('masażysta: bon w ofercie', 'therapist_save_voucher_offer', () => vo.therapistVouchers.saveOffer(undefined, {}), (id) => assert.equal(id, 'v1'));
await saved('masażysta: ukryty bon', 'therapist_voucher_offer_action', () => vo.therapistVouchers.offerAction(undefined, 'v1', 'hide'), (r) => assert.equal(r, 'hidden'));
const prosba = () => re.submitRental({ email: '', message: '', packages: [], people: 4, whisks: 0 });
signIn('u1');
await saved('prośba o saunę na wyłączność', 'submit_private_sauna', prosba, (r) => assert.deepEqual([r.total, count('app_my_rentals')], [240, 1]));
auth.session = null; READS.push('app_rental');
await saved('prośba gościa bez konta: o listę próśb nie pyta, a brak świeżych terminów widać', 'submit_private_sauna', prosba, (r) => assert.deepEqual([r.total, count('app_my_rentals')], [240, 0]));
READS.pop();
await saved('usunięty wynajem z listy', 'hide_my_rental', () => re.hideMyRental('w1'));

await check('nieudany zapis nadal jest błędem i nie zmienia ekranu', async () => {
  await fresh(); db.fail = new Set(['book_promotion', 'admin_save_post', 'admin_set_task_done', 'admin_cancel_rental', 'delete_my_message', 'forum_accept_rules']);
  for (const run of [() => pr.bookPromotion({ promoId: 'p2' }), () => co.contentAdmin.savePost(wpis), () => ow.setTaskDone('t1', true), () => ow.cancelRental('q2'), () => pu.deleteMessage(), () => fo.acceptRules()]) {
    await assert.rejects(run(), (e) => e.message === NO_NETWORK && e.code === 'network');
  }
  db.fail = new Set();
  assert.deepEqual([promos(), ids('posts'), tasks()[0][2], q('q2').status, pu.getInbox().items.length, fo.mustAcceptRules(fo.getForumState().home)], [ALL, 'a1 a2', false, 'accepted', 3, true]);
});
await check('zwykłe wczytanie promocji bez sieci: stara lista zostaje, bez błędu', async () => {
  await fresh(); db.fail = new Set(['app_promotions']);
  await pr.reloadPromotions(); db.fail = new Set();
  assert.deepEqual(promos(), ALL);
});
done();
