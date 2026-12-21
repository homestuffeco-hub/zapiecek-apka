// node --experimental-strip-types --import ./tests/register.mjs tests/booking-form.test.mjs
// Formularz rezerwacji od właściciela (0071, edycja na maxa W8): oświadczenie, własne pytania, odpowiedzi w uwagach.
import assert from 'node:assert/strict';
import { BOOKING_FORM_DEFAULTS, MAX_QUESTIONS, answersText, cleanQuestions, missingAnswer, newQuestion, noteWithAnswers, parseBookingForm, parseQuestion, questionsFor } from '../src/booking-form.ts';

let ok = 0;
const t = (name, fn) => { fn(); ok++; console.log('ok', name); };

t('bez zapisu: oświadczenia włączone z tekstami jak dotąd, bez pytań', () => {
  assert.deepEqual(parseBookingForm(null), BOOKING_FORM_DEFAULTS);
  assert.deepEqual(parseBookingForm('x'), BOOKING_FORM_DEFAULTS);
  assert.equal(BOOKING_FORM_DEFAULTS.massageHealthText, 'Nie mam przeciwwskazań do masażu');
});
t('zapis właściciela: własne teksty, wyłączone oświadczenie, pytania', () => {
  const f = parseBookingForm({ massageHealthOn: false, eventHealthText: '  Zapoznałem się z zasadami sauny  ',
    questions: [{ id: 'ciaza', label: 'Czy jesteś w ciąży?', kind: 'yesno', required: false, where: 'masaz' }, { id: 'olejek', label: 'Ulubiony olejek', kind: 'text', required: true, where: 'oba' }] });
  assert.equal(f.massageHealthOn, false);
  assert.equal(f.massageHealthText, BOOKING_FORM_DEFAULTS.massageHealthText);
  assert.equal(f.eventHealthText, 'Zapoznałem się z zasadami sauny');
  assert.equal(f.questions.length, 2);
  assert.deepEqual(questionsFor(f, 'masaz').map((q) => q.id), ['ciaza', 'olejek']);
  assert.deepEqual(questionsFor(f, 'wydarzenia').map((q) => q.id), ['olejek']);
});
t('śmieci w pytaniach: bez etykiety, złe id, powtórzone id, nieznany rodzaj → pominięte albo domyślne', () => {
  const f = parseBookingForm({ questions: [
    { id: 'a', label: '' }, { id: 'Zle ID', label: 'x' }, { id: 'ok', label: 'Pytanie', kind: 'checkbox', where: 'gdzies', required: 'tak' },
    { id: 'ok', label: 'Powtórka' }, 'nie obiekt', { id: 'dlugie', label: 'x'.repeat(121) },
  ] });
  assert.deepEqual(f.questions, [{ id: 'ok', label: 'Pytanie', kind: 'text', required: false, where: 'masaz' }]);
  assert.equal(parseQuestion(null), null);
  const many = parseBookingForm({ questions: Array.from({ length: 15 }, (_, i) => ({ id: `q${i}`, label: `P${i}` })) });
  assert.equal(many.questions.length, MAX_QUESTIONS);
});
t('brakujące odpowiedzi: wymagane tekstowe i do zaznaczenia', () => {
  const qs = [{ id: 'a', label: 'Olejek', kind: 'text', required: true, where: 'masaz' }, { id: 'b', label: 'Zgoda na ciepło', kind: 'yesno', required: true, where: 'masaz' }, { id: 'c', label: 'Uwaga', kind: 'text', required: false, where: 'masaz' }];
  assert.equal(missingAnswer(qs, {}), 'Odpowiedz na pytanie: Olejek');
  assert.equal(missingAnswer(qs, { a: '  ' }), 'Odpowiedz na pytanie: Olejek');
  assert.equal(missingAnswer(qs, { a: 'lawenda' }), 'Zaznacz: Zgoda na ciepło');
  assert.equal(missingAnswer(qs, { a: 'lawenda', b: false }), 'Zaznacz: Zgoda na ciepło');
  assert.equal(missingAnswer(qs, { a: 'lawenda', b: true }), null);
});
t('odpowiedzi w uwagach: pytanie: odpowiedź, zaznaczenia tak/nie, puste pomijane, uwagi klienta pierwsze', () => {
  const qs = [{ id: 'a', label: 'Olejek', kind: 'text', required: false, where: 'masaz' }, { id: 'b', label: 'Ciąża', kind: 'yesno', required: false, where: 'masaz' }, { id: 'c', label: 'Inne', kind: 'text', required: false, where: 'masaz' }];
  assert.equal(answersText(qs, { a: ' lawenda ', b: false }), 'Olejek: lawenda\nCiąża: nie');
  assert.equal(answersText(qs, { b: true }), 'Ciąża: tak');
  assert.equal(answersText(qs, {}), '');
  assert.equal(noteWithAnswers('  boli kark ', qs, { a: 'migdał' }), 'boli kark\nOlejek: migdał');
  assert.equal(noteWithAnswers('', qs, {}), '');
  assert.equal(noteWithAnswers('tylko uwaga', [], {}), 'tylko uwaga');
});
t('edytor właściciela: nowe pytanie ma unikalne id, czyszczenie listy', () => {
  const q1 = newQuestion(1), q2 = newQuestion(2);
  assert.notEqual(q1.id, q2.id);
  assert.match(q1.id, /^[a-z0-9-]{1,30}$/);
  const { questions, error } = cleanQuestions([{ ...q1, label: '  Olejek ' }, { ...q2, label: '' }, { ...q1, label: 'Powtórka id' }]);
  assert.equal(error, null);
  assert.deepEqual(questions.map((q) => q.label), ['Olejek']);
  assert.ok(cleanQuestions([{ ...q1, label: 'x'.repeat(121) }]).error);
  assert.ok(cleanQuestions(Array.from({ length: 11 }, (_, i) => ({ ...newQuestion(i), label: `P${i}` }))).error);
});

console.log(`${ok}/${ok} OK`);
