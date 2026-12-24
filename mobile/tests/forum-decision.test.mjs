// Decyzja o wpisie na forum (0095): bez powodu nie da się ukryć wpisu ani zablokować autora.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/forum-decision.test.mjs
import assert from 'node:assert/strict';
import { DECISION_REASONS, decisionProblem, REASON_MAX } from '../src/forum.ts';

let failed = 0;
const check = (name, f) => { try { f(); console.log(`ok   ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.message}`); } };

check('powód jest obowiązkowy', () => {
  assert.match(decisionProblem('hide', '', 7), /Podaj powód/);
  assert.match(decisionProblem('ban', '  a ', 7), /Podaj powód/);
  assert.equal(decisionProblem('hide', 'Reklama', null), null);
});
check('za długi powód', () => {
  assert.equal(decisionProblem('hide', 'x'.repeat(REASON_MAX), null), null);
  assert.match(decisionProblem('hide', 'x'.repeat(REASON_MAX + 1), null), /najwyżej 200/);
});
check('dni blokady: 1–365 albo puste, a przy ukryciu nie mają znaczenia', () => {
  assert.equal(decisionProblem('ban', 'Reklama', 7), null);
  assert.equal(decisionProblem('ban', 'Reklama', null), null);
  assert.match(decisionProblem('ban', 'Reklama', 0), /od 1 do 365/);
  assert.match(decisionProblem('ban', 'Reklama', 366), /od 1 do 365/);
  assert.equal(decisionProblem('hide', 'Reklama', 0), null);
});
check('podpowiedzi same przechodzą sprawdzenie', () => {
  for (const r of DECISION_REASONS) assert.equal(decisionProblem('hide', r, null), null);
});

if (failed) { console.error(`${failed} FAIL`); process.exit(1); }
