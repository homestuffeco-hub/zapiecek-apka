// Oferta na wyłączony czas masażu (0090): sklep jej nie pokazuje, a właściciel widzi dlaczego.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/offer-time-off.test.mjs
import assert from 'node:assert/strict';
import { check, db, done, open, signInOwner, text } from './panel.mjs';

const OFFER = { id: 'o1', kind: 'service', title: 'Masaż dla dwojga', description: '', price: 300, serviceId: 's1', variantId: 'v1', people: 1, validMonths: 6, visible: true, service: 'Masaż', minutes: 45 };
const PASS = { id: 'k1', title: 'Karnet 5 masaży', description: '', price: 800, serviceId: 's1', variantId: 'v1', kind: 'massage', service: 'Masaż', minutes: 45, entries: 5, single: 200, validMonths: 3, visible: true };
const NOTE = 'Klienci tego nie widzą: ten czas masażu jest wyłączony. Wejdź w edycję i wybierz inny czas.';
await signInOwner({ admin_pass_rules: '', app_pass_shop: { offers: [] }, app_voucher_shop: { offers: [] } });
const shown = async (screen, fn, answer) => { db.answers[fn] = answer; const view = await open('admin/' + screen); return text(view()).split(NOTE).length - 1; };

await check('oferta bonów: podpis tylko przy wyłączonym czasie i tylko gdy bon jest włączony w sklepie', async () => {
  const offers = [{ ...OFFER, timeOff: true }, { ...OFFER, id: 'o2' }, { ...OFFER, id: 'o3', timeOff: true, visible: false }];
  assert.equal(await shown('bony-oferta', 'admin_voucher_offers', { offers, settings: {} }), 1);
  assert.equal(await shown('bony-oferta', 'admin_voucher_offers', { offers: [OFFER], settings: {} }), 0, 'stara baza: pola nie ma, podpisu też');
});
await check('karnety w ofercie: tak samo', async () => {
  assert.equal(await shown('karnety-oferta', 'admin_pass_offers', [{ ...PASS, timeOff: true }, { ...PASS, id: 'k2' }, { ...PASS, id: 'k3', timeOff: true, visible: false }]), 1);
  assert.equal(await shown('karnety-oferta', 'admin_pass_offers', [PASS]), 0);
});
await check('po wybraniu innego czasu podpis znika od razu, nie dopiero po odświeżeniu', async () => {
  const { parseOffer } = await import('../src/vouchers.ts'), { parsePassOffer } = await import('../src/passes.ts');
  assert.deepEqual([parseOffer({ ...OFFER, timeOff: true }).timeOff, 'timeOff' in parseOffer({ ...OFFER, timeOff: false })], [true, false]);
  assert.deepEqual([parsePassOffer({ ...PASS, timeOff: true }).timeOff, 'timeOff' in parsePassOffer(PASS)], [true, false]);
});
done();
