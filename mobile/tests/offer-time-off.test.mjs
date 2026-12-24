// Oferta na wyłączony czas masażu (0090): sklep jej nie pokazuje, a właściciel widzi dlaczego.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/offer-time-off.test.mjs
import assert from 'node:assert/strict';
import { check, db, done, open, signInOwner, text } from './panel.mjs';

const PASS = { id: 'k1', title: 'Karnet 5 masaży', description: '', price: 800, serviceId: 's1', variantId: 'v1', kind: 'massage', service: 'Masaż', minutes: 45, entries: 5, single: 200, validMonths: 3, visible: true };
const NOTE = 'Klienci tego nie widzą: ten czas masażu jest wyłączony. Wejdź w edycję i wybierz inny czas.';
await signInOwner({ admin_pass_rules: '', app_pass_shop: { offers: [] }, admin_voucher_offers: { offers: [], settings: {} } });
const shown = async (screen, fn, answer) => { db.answers[fn] = answer; const view = await open('admin/' + screen); return text(view()).split(NOTE).length - 1; };

await check('karnety w ofercie: podpis tylko przy wyłączonym czasie i tylko gdy karnet jest włączony w sklepie', async () => {
  assert.equal(await shown('karnety-oferta', 'admin_pass_offers', [{ ...PASS, timeOff: true }, { ...PASS, id: 'k2' }, { ...PASS, id: 'k3', timeOff: true, visible: false }]), 1);
  assert.equal(await shown('karnety-oferta', 'admin_pass_offers', [PASS]), 0, 'stara baza: pola nie ma, podpisu też');
});
await check('po wybraniu innego czasu podpis znika od razu, nie dopiero po odświeżeniu', async () => {
  const { parsePassOffer } = await import('../src/passes.ts');
  assert.deepEqual([parsePassOffer({ ...PASS, timeOff: true }).timeOff, 'timeOff' in parsePassOffer(PASS), 'timeOff' in parsePassOffer({ ...PASS, timeOff: false })], [true, false, false]);
});
done();
