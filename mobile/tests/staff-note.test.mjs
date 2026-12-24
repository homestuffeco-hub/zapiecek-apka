// Notatka obsługi w formularzach wizyty (0095): gdy znamy podział, idzie do bazy osobno i słowo w słowo, więc niczego z niej nie wycinamy.
// Bez podziału (stara baza, błąd odczytu) pole ma wspólny tekst i idzie jak dotąd, a uwagi klienta oddziela baza.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/staff-note.test.mjs
import assert from 'node:assert/strict';
import { asked, check, count, db, done, open, press, sent, signInOwner, type, yes } from './panel.mjs';

const start = new Date(Math.floor(Date.now() / 60_000) * 60_000 + 48 * 3_600_000).toISOString(); // pełna minuta, jak w formularzu
await signInOwner({ set_staff_note: null, admin_edit_booking: null, therapist_edit_visit: null });
const visit = (x) => ({ bookingId: 'b1', kind: 'massage', name: 'Ewa', what: 'Ewa · Masaż', start, walkIn: '0', therapistId: 't1', note: 'Dzwonić po 17', clientRemarks: 'Uraz barku', apart: '1', ...x });

for (const [screen, field, edit] of [['admin/rezerwacja', 'Notatka (np. telefon)', 'admin_edit_booking'], ['wizyta', 'Notatka', 'therapist_edit_visit']]) {
  await check(`${screen}: sama notatka idzie osobno, bez zmiany wizyty`, async () => {
    const view = await open(screen, visit());
    type(view, field, 'Klientka mówi: Uraz barku');
    await press(view, 'Zapisz zmiany'); await yes(view);
    assert.deepEqual([sent('set_staff_note'), count(edit), asked().title], [{ p_booking: 'b1', p_note: 'Klientka mówi: Uraz barku' }, 0, 'Zapisano']);
  });
  await check(`${screen}: notatka i imię razem to dwa zapisy, notatka nie idzie dwa razy`, async () => {
    const view = await open(screen, visit());
    type(view, field, 'Nowa');
    type(view, 'Imię i nazwisko', 'Ewa Lis');
    await press(view, 'Zapisz zmiany'); await yes(view);
    assert.equal(sent('set_staff_note').p_note, 'Nowa');
    assert.equal(sent(edit).p.forName, 'Ewa Lis');
    assert.deepEqual(['note' in sent(edit).p, 'apart' in sent(edit).p], [false, false]);
  });
  await check(`${screen}: bez podziału zostaje jeden wspólny zapis`, async () => {
    const view = await open(screen, visit({ note: 'Uraz barku · Dzwonić po 17', clientRemarks: '', apart: '0' }));
    type(view, field, 'Uraz barku · Dzwonić po 18');
    await press(view, 'Zapisz zmiany'); await yes(view);
    assert.deepEqual([count('set_staff_note'), sent(edit).p.note, 'apart' in sent(edit).p], [0, 'Uraz barku · Dzwonić po 18', false]);
  });
  await check(`${screen}: błąd zapisu notatki widać i nic więcej się nie zapisuje`, async () => {
    const view = await open(screen, visit());
    type(view, field, 'Nowa');
    await press(view, 'Zapisz zmiany');
    db.fail.add('set_staff_note'); await yes(view); db.fail.clear();
    assert.deepEqual([asked().title, count(edit)], ['Nie udało się zapisać', 0]);
  });
}
done();
