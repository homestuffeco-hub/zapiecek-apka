// Ostrzeżenie przed „Usuń konto” (strona „Jak usunąć konto i dane”, punkt „Zanim usuniesz konto”): karnety, potwierdzony wynajem.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/account-delete.test.mjs
import assert from 'node:assert/strict';
import { deleteWarnings } from '../src/account-delete.ts';

const NOW = new Date('2026-12-24T10:00:00Z');
const base = { passes: [], returning: [], rentals: [], loaded: true, now: NOW };
const pass = (more = {}) => ({ number: 7, state: 'active', left: 3, ...more });
const rental = (more = {}) => ({ status: 'accepted', start: new Date('2027-01-03T17:00:00Z'), end: new Date('2027-01-03T21:00:00Z'), ...more });
let failed = 0;
const check = (name, f) => { try { f(); console.log(`ok   ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.message}`); } };

check('nic do stracenia: żadnych ostrzeżeń', () => {
  assert.deepEqual(deleteWarnings(base), []);
  assert.deepEqual(deleteWarnings({ ...base, passes: [pass({ state: 'used', left: 0 }), pass({ state: 'expired' }), pass({ state: 'pending' })],
    rentals: [rental({ status: 'new' }), rental({ status: 'rejected' }), rental({ end: new Date('2026-12-23T21:00:00Z') })] }), []);
});
check('karnet z wejściami: numer, ile zostało i prośba o kontakt', () => {
  assert.deepEqual(deleteWarnings({ ...base, passes: [pass()] }), ['Karnet nr 7 (zostały 3 wejścia): zapisz numer i zadzwoń do nas, zanim usuniesz konto.']);
  assert.deepEqual(deleteWarnings({ ...base, passes: [pass({ left: 1 }), pass({ number: 9, left: 5 })] }),
    ['Karnety nr 7 (zostało 1 wejście) i 9 (zostało 5 wejść): zapisz numery i zadzwoń do nas, zanim usuniesz konto.']);
});
check('wejście za przyszłą wizytę wróci po odwołaniu, więc też trzeba je zapisać', () => {
  const paid = [{}, { pass: { number: 7, entries: 1 } }];
  assert.deepEqual(deleteWarnings({ ...base, returning: paid, passes: [pass({ state: 'used', left: 0 })] }), ['Karnet nr 7 (zostało 1 wejście): zapisz numer i zadzwoń do nas, zanim usuniesz konto.']);
  assert.deepEqual(deleteWarnings({ ...base, returning: paid, passes: [pass({ left: 1 })] }), ['Karnet nr 7 (zostały 2 wejścia): zapisz numer i zadzwoń do nas, zanim usuniesz konto.']);
  // po terminie ważności nie wraca nic, a inny wykorzystany karnet zostaje wykorzystany
  assert.deepEqual(deleteWarnings({ ...base, returning: paid, passes: [pass({ state: 'used', left: 0, validUntil: '2026-12-23' }), pass({ state: 'used', left: 0, number: 8 })] }), []);
});
check('wynajem sam się nie odwoła', () => {
  assert.deepEqual(deleteWarnings({ ...base, rentals: [rental()] }),
    ['Potwierdzony wynajem sauny nie odwoła się sam. Jeśli z niego rezygnujesz, zadzwoń do nas.']);
});
check('brak danych z bazy: ogólne ostrzeżenie zamiast ciszy', () => {
  assert.deepEqual(deleteWarnings({ ...base, loaded: false }), ['Nie udało się teraz sprawdzić, czy masz karnet albo wynajem. Zajrzyj tam, zanim usuniesz konto.']);
});
console.log(failed ? `${failed} FAIL` : 'WSZYSTKO OK');
process.exit(failed ? 1 : 0);
