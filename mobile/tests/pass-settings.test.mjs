// Panel → Karnety w ofercie: „Zamawianie i przelew”. Do bazy idą tylko pola zmienione na tym ekranie, a po błędzie wpisany tekst zostaje.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/pass-settings.test.mjs
import assert from 'node:assert/strict';
import { asked, button, check, count, db, done, open, press, sent, signInOwner, text, type, valueOf } from './panel.mjs';

const FN = 'admin_save_voucher_settings', SAVE = 'Zapisz zamawianie i przelew';
const saved = { onlineOrders: true, transferName: 'Sauna Zapiecek', transferAccount: 'PL61 1090 1014 0000 0712 1981 2874', minAmount: 50 };
await signInOwner({ admin_pass_offers: [], app_pass_shop: { offers: [], settings: {} }, admin_voucher_offers: () => ({ offers: [], settings: saved }), [FN]: ({ p }) => { Object.assign(saved, p); return saved; } });

await check('pokazuje to, co jest w bazie, a bez zmian nie ma czego zapisywać', async () => {
  const view = await open('admin/karnety-oferta');
  assert.deepEqual([valueOf(view, 'Odbiorca przelewu'), valueOf(view, 'Numer konta')], [saved.transferName, saved.transferAccount]);
  assert.equal(button(view(), SAVE).props.disabled, true);
});
await check('wysyła tylko zmienione pole, bez spacji na brzegach; pusty numer = brak przelewu', async () => {
  const view = await open('admin/karnety-oferta');
  type(view, 'Odbiorca przelewu', ' PG HORYZONT ');
  await press(view, SAVE);
  assert.deepEqual([sent(FN), asked().title], [{ p: { transferName: 'PG HORYZONT' } }, 'Zapisano']);
  type(view, 'Numer konta', '');
  await press(view, SAVE);
  assert.deepEqual(sent(FN), { p: { transferAccount: null } });
  assert.equal(button(view(), SAVE).props.disabled, true, 'po zapisie znowu nie ma zmian');
});
await check('bez sieci: powód, a wpisany numer zostaje', async () => {
  const view = await open('admin/karnety-oferta');
  type(view, 'Numer konta', '61109010140000071219812874');
  db.fail.add(FN); await press(view, SAVE); db.fail.clear();
  assert.deepEqual([asked().title, count(FN), valueOf(view, 'Numer konta')], ['Nie udało się zapisać', 1, '61109010140000071219812874']);
});
await check('ustawień nie udało się wczytać: jest powód, nie ma pustego formularza, który by je skasował', async () => {
  const { clearAdminPasses } = await import('../src/passes.ts'); clearAdminPasses();
  db.fail.add('admin_voucher_offers'); const view = await open('admin/karnety-oferta'); db.fail.clear();
  assert.deepEqual([text(view()).includes('Brak połączenia'), !!button(view(), SAVE)], [true, false]);
});
done();
