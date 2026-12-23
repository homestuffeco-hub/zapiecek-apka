// Nazwa karnetu w ofercie (Z19): po zmianie usługi samoczynna nazwa zmienia się razem z nią, a własna, która mówi o czym innym,
// nie zapisuje się bez pytania („5 masaży relaksacyjnych 60 min” sprzedawane jako wejścia do sauny).
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/pass-title.test.mjs
import assert from 'node:assert/strict';
import { asked, alerts, check, count, db, done, open, press, routes, sent, signInOwner, type, valueOf, yes } from './panel.mjs';

const service = (id, name, variants) => ({ id, categoryId: null, name, short: '', description: '', visible: true, archived: false, variants });
const SAUNA = { serviceId: 'sauna', name: 'Wieczór w saunie', price: 79, capacity: 23, hours: {}, evenings: [] };
const OFFER = { id: 'po1', title: '5 masaży relaksacyjnych 60 min', description: '', serviceId: 's1', variantId: 'v1', kind: 'massage', service: 'Masaż relaksacyjny', minutes: 60, entries: 5, price: 765, validMonths: 6, visible: true };
await signInOwner({ app_sauna_evenings: SAUNA, admin_pass_offers: [OFFER], admin_save_pass_offer: 'po1', app_pass_shop: { offers: [], settings: {} },
  app_catalog: { categories: [], services: [service('s1', 'Masaż relaksacyjny', [{ id: 'v1', minutes: 60, price: 180 }, { id: 'v2', minutes: 90, price: 250 }]), service('s2', 'Masaż twarzy', [{ id: 'v3', minutes: 30, price: 120 }])], therapists: [], rooms: [] },
  app_events: { types: [{ id: 't1', name: 'Noc saunowa' }], events: [] } });
const { passAdmin } = await import('../src/passes.ts');
const start = async (id, offer = OFFER) => { db.answers.admin_pass_offers = [offer]; await passAdmin.offers(); return open('admin/karnet-rodzaj', { id }); };
const title = (view) => valueOf(view, 'Nazwa');

await check('nowy karnet: nazwa idzie za usługą, czasem i liczbą wejść', async () => {
  const view = await start('new');
  await press(view, 'Masaż relaksacyjny');
  assert.equal(title(view), 'Karnet 5 × Masaż relaksacyjny 60 min');
  await press(view, '90 min');
  assert.equal(title(view), 'Karnet 5 × Masaż relaksacyjny 90 min');
  await press(view, 'Liczba wejść: więcej');
  assert.equal(title(view), 'Karnet 6 × Masaż relaksacyjny 90 min');
  await press(view, 'Wejście na saunę');
  assert.equal(title(view), 'Karnet 6 × wieczór w saunie');
  await press(view, 'Noc saunowa');
  assert.equal(title(view), 'Karnet 6 × noc saunowa');
  type(view, 'Cena karnetu (zł)', '400');
  await press(view, 'Zapisz');
  assert.deepEqual([alerts.length, sent('admin_save_pass_offer')?.p.title, routes], [0, 'Karnet 6 × noc saunowa', ['wstecz']]);
});
await check('własna nazwa zostaje przy zmianie usługi', async () => {
  const view = await start('new');
  await press(view, 'Masaż relaksacyjny');
  type(view, 'Nazwa', 'Karnet dla Kasi');
  await press(view, 'Wejście na saunę');
  assert.equal(title(view), 'Karnet dla Kasi');
  type(view, 'Cena karnetu (zł)', '400');
  await press(view, 'Zapisz');
  assert.deepEqual([alerts.length, count('admin_save_pass_offer')], [0, 1], 'nazwa nie mówi o niczym innym, więc bez pytania');
});
await check('przypadek z audytu: nazwa o masażu, karnet na saunę: pytanie, a zapis dopiero po zgodzie', async () => {
  const view = await start('po1');
  await press(view, 'Wejście na saunę');
  await press(view, 'Zapisz');
  assert.equal(count('admin_save_pass_offer'), 0);
  assert.deepEqual([asked()?.title, asked()?.message], ['Nazwa pasuje do karnetu?', 'Nazwa: „5 masaży relaksacyjnych 60 min”, a karnet jest na: wieczór w saunie, 5 wejść. Zapisać?']);
  await yes(view);
  assert.deepEqual([sent('admin_save_pass_offer')?.p.serviceId, sent('admin_save_pass_offer')?.p.title], ['sauna', '5 masaży relaksacyjnych 60 min']);
});
await check('zepsuty już karnet (nazwa o masażu, sauna w bazie) też wywołuje pytanie', async () => {
  const view = await start('po1', { ...OFFER, serviceId: 'sauna', variantId: null, kind: 'sauna', minutes: null });
  await press(view, 'Zapisz');
  assert.deepEqual([asked()?.title, count('admin_save_pass_offer')], ['Nazwa pasuje do karnetu?', 0]);
});
await check('dobra oferta bez zmian zapisuje się bez pytania', async () => {
  const view = await start('po1');
  await press(view, 'Zapisz');
  assert.deepEqual([alerts.length, count('admin_save_pass_offer')], [0, 1]);
});

await check('pytanie: inny czas, inna liczba wejść, sauna przy masażu; bez powodu nie pyta', async () => {
  const { autoPassTitle, passTitleQuestion, withPassTitle } = await import('../src/passes.ts');
  const ask = (t, entries = 5, what = 'Masaż relaksacyjny 60 min', o = { kind: 'massage', minutes: 60 }) => passTitleQuestion({ title: t, entries, serviceId: 's1' }, what, o, null);
  assert.deepEqual(['5 masaży 60 min', 'Karnet na masaż', 'Dla zapracowanych', 'Karnet 5 × Masaż relaksacyjny 60 min', ''].map((t) => ask(t)), Array(5).fill(null));
  assert.match(ask('5 masaży 90 min'), /a karnet jest na: Masaż relaksacyjny 60 min, 5 wejść\. Zapisać\?$/);
  assert.ok(ask('10 masaży 60 min')); assert.ok(ask('Karnet na saunę'));
  assert.ok(ask('5 masaży', 5, 'wieczór w saunie', { kind: 'sauna', minutes: null }));
  assert.equal(ask('5 wieczorów w saunie', 5, 'wieczór w saunie', { kind: 'sauna', minutes: null }), null);
  assert.equal(passTitleQuestion({ title: 'Cokolwiek', entries: 5, serviceId: null }, '', { kind: 'massage', minutes: null }, null), null);
  assert.equal(autoPassTitle(5, ''), ''); assert.ok(autoPassTitle(5, 'x'.repeat(100)).length <= 60);
  const what = (d) => d.what;
  assert.equal(withPassTitle({ title: '', entries: 5, what: '' }, { title: '', entries: 5, what: 'sauna' }, what).title, 'Karnet 5 × sauna');
  assert.equal(withPassTitle({ title: 'Moja', entries: 5, what: 'a' }, { title: 'Moja', entries: 5, what: 'b' }, what).title, 'Moja');
});
done();
