// Najniższa cena z 30 dni przed obniżką (0095): formularz właściciela i masażysty, zapis w dwóch krokach.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/promo-lowest.test.mjs
import assert from 'node:assert/strict';
import { asked, alerts, check, count, db, done, open, press, sent, signInOwner, text, type, valueOf, yes } from './panel.mjs';

const RELAKS = { id: 's1', categoryId: null, name: 'Masaż relaksacyjny', short: '', description: '', visible: true, archived: false, variants: [{ id: 'v1', minutes: 60, price: 170 }] };
const PROMO = { id: 'p1', title: 'Relaks taniej', body: '', photos: [], serviceId: 's1', variantId: 'v1', serviceName: 'Masaż relaksacyjny', minutes: 60, eveningMode: 'none', eventMode: 'none', options: [], price: 129,
  lowest: { '': 165.5 }, visible: true, state: 'live', used: 0, sort: 0 };
await signInOwner({ admin_promotions: [PROMO], admin_save_promotion: 'p1', set_promotion_lowest: {}, app_promotions: [],
  app_catalog: { categories: [], services: [RELAKS], therapists: [], rooms: [] } });
const LOWEST = 'Najniższa cena z 30 dni (zł)';

await check('sam masaż bez najniższej ceny: aplikacja pyta, a po zgodzie zapisuje jednym zapisem', async () => {
  const view = await open('admin/promocja', {});
  type(view, 'Tytuł', 'Relaks taniej'); type(view, 'Cena całego pakietu (zł)', '129');
  await press(view, 'Masaż relaksacyjny'); await press(view, 'Bez sauny');
  assert.match(text(view()), /Zwykła cena dziś: 170 zł/);
  await press(view, 'Zapisz promocję');
  assert.equal(asked().title, 'Brakuje najniższej ceny'); assert.equal(count('admin_save_promotion'), 0);
  await yes(view);
  assert.deepEqual([count('admin_save_promotion'), count('set_promotion_lowest')], [1, 0]);
});
await check('wpisana najniższa cena idzie do bazy po zapisie promocji', async () => {
  const view = await open('admin/promocja', {});
  type(view, 'Tytuł', 'Relaks taniej'); type(view, 'Cena całego pakietu (zł)', '129'); type(view, LOWEST, '165,50');
  await press(view, 'Masaż relaksacyjny'); await press(view, 'Bez sauny'); await press(view, 'Zapisz promocję');
  assert.deepEqual(sent('set_promotion_lowest'), { p_id: 'p1', p_prices: { '': 165.5 } });
});
await check('zła kwota nie zapisuje niczego', async () => {
  const view = await open('admin/promocja', { id: 'p1' });
  assert.equal(valueOf(view, LOWEST), '165,5');
  type(view, LOWEST, '0'); await press(view, 'Zapisz promocję');
  assert.match(alerts.at(-1).message, /od 0,01 do 10 000 zł/); assert.equal(count('admin_save_promotion'), 0);
});
await check('bez zmiany najniższej ceny nie ma drugiego zapisu', async () => {
  const view = await open('admin/promocja', { id: 'p1' });
  await press(view, 'Zapisz promocję');
  assert.deepEqual([count('admin_save_promotion'), count('set_promotion_lowest')], [1, 0]);
});
await check('drugi zapis padł: komunikat mówi, co jest zapisane, a ponowny zapis poprawia tę samą promocję', async () => {
  const view = await open('admin/promocja', {});
  type(view, 'Tytuł', 'Relaks taniej'); type(view, 'Cena całego pakietu (zł)', '129'); type(view, LOWEST, '165');
  await press(view, 'Masaż relaksacyjny'); await press(view, 'Bez sauny');
  db.fail.add('set_promotion_lowest'); await press(view, 'Zapisz promocję'); db.fail.clear();
  assert.equal(alerts.at(-1).title, 'Zapisane bez najniższej ceny');
  await press(view, 'Zapisz promocję');
  assert.equal(sent('admin_save_promotion').p.id, 'p1'); assert.deepEqual(sent('set_promotion_lowest').p_prices, { '': 165 });
});
await check('lista promocji pokazuje najniższą cenę albo to, że jej brakuje', async () => {
  assert.match(text((await open('admin/promocje'))()), /Najniższa cena z 30 dni przed obniżką: 165,5 zł/);
  db.answers.admin_promotions = [{ ...PROMO, lowest: {} }];
  assert.match(text((await open('admin/promocje'))()), /Brakuje najniższej ceny z 30 dni/);
});
done();
