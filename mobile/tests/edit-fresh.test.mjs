// Przełącznik albo formularz otwarty od rana nie cofa tego, co ktoś zmienił w międzyczasie (Z31): przed zapisem świeży wiersz z bazy,
// na nim tylko pola ruszone na tym ekranie, a do bazy idzie całość (brak pola znaczy w bazie „wróć do domyślnego”).
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/edit-fresh.test.mjs
import assert from 'node:assert/strict';
import { asked, check, count, db, done, open, press, routes, sent, signInOwner, type } from './panel.mjs';

const ANIA = { id: 't1', name: 'Ania', bio: 'Stary opis', external: false, active: true, allServices: true, serviceIds: [], color: '#B5712E', hours: { 1: ['09:00', '17:00'] },
  accountEmail: 'ania@example.com', about: 'Rano', photo: 'providers/t1/a.jpg', cover: null, prices: {}, texts: {}, selfManage: false, profileBg: 'app', gallery: [], certificates: [], specialties: [], languages: ['pl'] };
const POST = { id: 'p1', kind: 'promo', title: 'Rano', body: 'Treść rano', ctaLabel: null, ctaTarget: '/karnety', state: 'live', showUntil: '2027-01-31' };
const ARTICLE = { id: 'a1', title: 'Rano', topic: 'Sauna', body: 'Treść rano', published: true };
const TYPE = { id: 'r1', name: 'Joga', short: 'krótko', description: 'Opis rano', minutes: 90, price: 80, health: false, visible: true, events: 0, upcoming: 0, photos: ['site/a.jpg'] };
const catalog = (t) => ({ categories: [], services: [{ id: 's1', categoryId: null, name: 'Masaż', short: '', description: '', visible: true, archived: false, variants: [{ id: 'v1', minutes: 60, price: 200 }] },
  { id: 's2', categoryId: null, name: 'Masaż twarzy', short: '', description: '', visible: true, archived: false, variants: [{ id: 'v2', minutes: 30, price: 120 }] }], therapists: t ? [t] : [], rooms: [] });
const reset = () => Object.assign(db.answers, { app_catalog: catalog(ANIA), admin_posts: [POST], app_posts: [POST], admin_articles: [ARTICLE], app_articles: [ARTICLE], admin_event_types: [TYPE] });
await signInOwner({ admin_save_therapist: 't1', admin_save_post: 'p1', admin_save_article: 'a1', admin_save_event_type: 'r1', admin_unused_photos: [] });
const { reloadCatalog } = await import('../src/catalog.ts');
const start = async (name, params) => { reset(); await reloadCatalog(true); return open(`admin/${name}`, params); };

await check('masażyści, „przyjmuje klientów”: profil zmieniony w międzyczasie zostaje', async () => {
  const view = await start('masazysci');
  db.answers.app_catalog = catalog({ ...ANIA, bio: 'Nowy opis', about: 'Nowe o mnie', hours: { 1: ['12:00', '20:00'] }, photo: 'providers/t1/b.jpg' });
  await press(view, 'Ania przyjmuje klientów');
  const p = sent('admin_save_therapist')?.p;
  assert.deepEqual([p.active, p.bio, p.about, p.hours, p.photo], [false, 'Nowy opis', 'Nowe o mnie', { 1: ['12:00', '20:00'] }, 'providers/t1/b.jpg']);
  assert.deepEqual([p.name, p.color, p.external, p.allServices, p.accountEmail], ['Ania', '#B5712E', false, true, 'ania@example.com'], 'do bazy idzie całość');
});
await check('masażysta, formularz: idzie tylko pole ruszone na tym ekranie, godziny z bazy zostają', async () => {
  const view = await start('masazysta', { id: 't1' });
  type(view, 'Krótko o sobie', 'Wpisane tutaj');
  db.answers.app_catalog = catalog({ ...ANIA, name: 'Anna', about: 'Nowe o mnie', hours: { 1: ['12:00', '20:00'] }, selfManage: true });
  await press(view, 'Zapisz');
  const p = sent('admin_save_therapist')?.p;
  assert.deepEqual([p.bio, p.name, p.about, p.hours, p.selfManage], ['Wpisane tutaj', 'Anna', 'Nowe o mnie', { 1: ['12:00', '20:00'] }, true]);
  assert.deepEqual(routes, ['wstecz']);
});
await check('masażysta usunięty w międzyczasie: czytelna odmowa, nic nie wraca do bazy', async () => {
  const view = await start('masazysci');
  db.answers.app_catalog = catalog(null);
  await press(view, 'Ania przyjmuje klientów');
  assert.deepEqual([asked()?.message, count('admin_save_therapist')], ['Nie ma już tej osoby na liście.', 0]);
});
await check('aktualności, przełącznik: tekst poprawiony w międzyczasie zostaje', async () => {
  const view = await start('aktualnosci');
  db.answers.admin_posts = [{ ...POST, title: 'Poprawiony', body: 'Nowa treść', ctaTarget: '/karnety', showUntil: '2027-02-28' }];
  await press(view, 'Rano na ekranie Start');
  assert.deepEqual(sent('admin_save_post')?.p, { id: 'p1', kind: 'promo', title: 'Poprawiony', body: 'Nowa treść', ctaTarget: '/karnety', published: false, showUntil: '2027-02-28' });
});
await check('aktualności: wpis po terminie, włączony znowu, nie wraca ze starą datą końca', async () => {
  const view = await start('aktualnosci');
  db.answers.admin_posts = [{ ...POST, state: 'expired', showUntil: '2026-12-01' }];
  await press(view, 'Rano na ekranie Start');
  assert.equal(sent('admin_save_post')?.p.showUntil, null);
});
await check('wiedza, przełącznik: treść poprawiona w międzyczasie zostaje', async () => {
  const view = await start('wiedza');
  db.answers.admin_articles = [{ ...ARTICLE, title: 'Poprawiony', body: 'Nowa treść' }];
  await press(view, 'Rano widoczny dla klientów');
  assert.deepEqual(sent('admin_save_article')?.p, { id: 'a1', title: 'Poprawiony', topic: 'Sauna', body: 'Nowa treść', published: false });
});
await check('artykuł i wpis, formularz: idzie tylko ruszone pole, reszta świeża z bazy', async () => {
  const { reloadAdminArticles, reloadAdminPosts } = await import('../src/content.ts');
  reset(); await reloadAdminArticles(); await reloadAdminPosts();
  let view = await open('admin/artykul', { id: 'a1' });
  type(view, 'Tytuł', 'Wpisany tutaj');
  db.answers.admin_articles = [{ ...ARTICLE, body: 'Nowa treść', published: false }];
  await press(view, 'Zapisz');
  assert.deepEqual(sent('admin_save_article')?.p, { id: 'a1', title: 'Wpisany tutaj', topic: 'Sauna', body: 'Nowa treść', published: false });
  view = await open('admin/wpis', { id: 'p1' });
  type(view, 'Tytuł', 'Wpisany tutaj');
  db.answers.admin_posts = [{ ...POST, body: 'Nowa treść', showUntil: '2027-02-28' }];
  await press(view, 'Zapisz');
  assert.deepEqual(sent('admin_save_post')?.p, { id: 'p1', kind: 'promo', title: 'Wpisany tutaj', body: 'Nowa treść', ctaTarget: '/karnety', published: true, showUntil: '2027-02-28' });
});
await check('rodzaje wydarzeń, „Ukryj”: opis i zdjęcia zmienione w międzyczasie zostają', async () => {
  const view = await start('rodzaje-wydarzen');
  db.answers.admin_event_types = [{ ...TYPE, description: 'Nowy opis', minutes: 120, photos: ['site/b.jpg', 'site/c.jpg'] }];
  await press(view, 'Ukryj');
  assert.deepEqual(sent('admin_save_event_type')?.p, { id: 'r1', name: 'Joga', short: 'krótko', description: 'Nowy opis', minutes: 120, price: 80, health: false, visible: false, photos: ['site/b.jpg', 'site/c.jpg'] });
});
await check('rodzaje wydarzeń, formularz: tylko ruszona cena, reszta świeża z bazy', async () => {
  const view = await start('rodzaje-wydarzen');
  await press(view, 'Edytuj');
  type(view, 'Domyślna cena biletu (zł)', '99,50');
  db.answers.admin_event_types = [{ ...TYPE, name: 'Joga w saunie', visible: false }];
  await press(view, 'Zapisz');
  const p = sent('admin_save_event_type')?.p;
  assert.deepEqual([p.id, p.price, p.name, p.visible, p.description], ['r1', 99.5, 'Joga w saunie', false, 'Opis rano']);
});
await check('bez sieci: świeżych danych nie ma, więc nic się nie zapisuje', async () => {
  const view = await start('aktualnosci');
  db.offline = true;
  await press(view, 'Rano na ekranie Start');
  db.offline = false;
  assert.deepEqual([count('admin_save_post'), asked()?.message], [0, 'Brak połączenia z internetem. Spróbuj ponownie.']);
});
done();
