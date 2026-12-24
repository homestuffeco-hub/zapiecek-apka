// Moja promocja (masażystka): najniższa cena z 30 dni przed obniżką (0095). Panel właściciela sprawdza promo-lowest.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/moja-promocja.test.mjs
import assert from 'node:assert/strict';
import { asked, check, count, done, open, press, sent, signInOwner, type } from './panel.mjs';

const RELAKS = { id: 's1', categoryId: null, name: 'Masaż relaksacyjny', short: '', description: '', visible: true, archived: false, variants: [{ id: 'v1', minutes: 60, price: 170 }] };
await signInOwner({ app_me: { id: 'u1', email: 'u1@example.com', fullName: 'Ania', role: 'client', therapistId: 't1', methods: ['google'] }, therapist_save_promotion: 'p9', app_promotions: [],
    app_catalog: { categories: [], services: [RELAKS], therapists: [{ id: 't1', name: 'Ania', bio: '', external: false, active: true, allServices: true, serviceIds: [], color: '#111111' }], rooms: [] } });
const LOWEST = 'Najniższa cena z 30 dni (zł)';
await check('masażystka przy swojej promocji: to samo pytanie i to samo pole', async () => {
  const view = await open('moja-promocja', {});
  type(view, 'Tytuł', 'U Ani taniej'); await press(view, 'Masaż relaksacyjny'); type(view, 'Cena w promocji (zł)', '129');
  await press(view, 'Zapisz promocję');
  assert.equal(asked().title, 'Brakuje najniższej ceny'); assert.equal(count('therapist_save_promotion'), 0);
  type(view, LOWEST, '160'); await press(view, 'Zapisz promocję');
  assert.deepEqual(sent('set_promotion_lowest'), { p_id: 'p9', p_prices: { '': 160 } });
});
done();
