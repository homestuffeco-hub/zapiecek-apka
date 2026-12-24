// node --experimental-strip-types --import ./tests/register.mjs tests/booking-form.test.mjs
// Formularz rezerwacji od właściciela (0071, edycja na maxa W8): potwierdzenie zasad, własne pytania, odpowiedzi w uwagach, żadnych pytań o zdrowie.
import assert from 'node:assert/strict';
import { asksHealth, BOOKING_FORM_DEFAULTS, MAX_QUESTIONS, answersText, cleanQuestions, missingAnswer, newQuestion, noteWithAnswers, parseBookingForm, parseQuestion, questionsFor } from '../src/booking-form.ts';

let ok = 0;
const t = (name, fn) => { fn(); ok++; console.log('ok', name); };

t('bez zapisu: potwierdzenie zasad włączone, bez pytań i bez słowa o zdrowiu', () => {
  assert.deepEqual(parseBookingForm(null), BOOKING_FORM_DEFAULTS);
  assert.deepEqual(parseBookingForm('x'), BOOKING_FORM_DEFAULTS);
  assert.deepEqual([BOOKING_FORM_DEFAULTS.massageHealthText, BOOKING_FORM_DEFAULTS.eventHealthText].map(asksHealth), [false, false]);
});
t('zapis właściciela: własne teksty, wyłączone potwierdzenie, pytania', () => {
  const f = parseBookingForm({ massageHealthOn: false, eventHealthText: '  Zapoznałem się z zasadami sauny  ',
    questions: [{ id: 'cisza', label: 'Wolę ciszę w trakcie masażu', kind: 'yesno', required: false, where: 'masaz' }, { id: 'olejek', label: 'Ulubiony olejek', kind: 'text', required: true, where: 'oba' }] });
  assert.equal(f.massageHealthOn, false);
  assert.equal(f.massageHealthText, BOOKING_FORM_DEFAULTS.massageHealthText);
  assert.equal(f.eventHealthText, 'Zapoznałem się z zasadami sauny');
  assert.equal(f.questions.length, 2);
  assert.deepEqual(questionsFor(f, 'masaz').map((q) => q.id), ['cisza', 'olejek']);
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
  const qs = [{ id: 'a', label: 'Olejek', kind: 'text', required: false, where: 'masaz' }, { id: 'b', label: 'Cisza', kind: 'yesno', required: false, where: 'masaz' }, { id: 'c', label: 'Inne', kind: 'text', required: false, where: 'masaz' }];
  assert.equal(answersText(qs, { a: ' lawenda ', b: false }), 'Olejek: lawenda\nCisza: nie');
  assert.equal(answersText(qs, { b: true }), 'Cisza: tak');
  assert.equal(answersText(qs, {}), '');
  assert.equal(noteWithAnswers('  mocny nacisk ', qs, { a: 'migdał' }), 'mocny nacisk\nOlejek: migdał');
  assert.equal(noteWithAnswers('', qs, {}), '');
  assert.equal(noteWithAnswers('tylko uwaga', [], {}), 'tylko uwaga');
});
t('o zdrowie aplikacja nie pyta: rozpoznaje takie teksty, a zwykłe przepuszcza', () => {
  const yes = ['Czy jesteś w ciąży?', 'Nie mam przeciwwskazań do masażu', 'Uraz', 'Na co chorujesz?', 'Czy masz alergię na olejki?', 'Jakie leki bierzesz?', 'Czy masz rozrusznik serca?', 'Co Cię boli?', 'Ból pleców', 'Przebyte operacje', 'Stan zdrowia', 'Leczysz się? Napisz o leczeniu'];
  const no = ['Jaki zapach olejku lubisz?', 'Lekki nacisk', 'Zgadzam się na mocniejszy nacisk', 'Masaż z obciążeniem', 'Wolę ciszę w trakcie masażu', 'Znam zasady sauny', 'Skąd o nas wiesz?', ''];
  assert.deepEqual([yes.filter((x) => !asksHealth(x)), no.filter(asksHealth)], [[], []]);
});
t('o zdrowie inaczej: potoczne pytania, literówki i pisownia bez polskich znaków też nie przejdą', () => {
  const yes = ['Czy masz schorzenia kręgosłupa?', 'Masz jakieś dolegliwości?', 'Czy masz problemy z kręgosłupem?', 'Czy masz problem z sercem?', 'Masz żylaki lub zakrzepicę?', 'Czy masz epilepsję lub astmę?', 'Czy leczysz się na coś?',
    'Czy karmisz piersią?', 'Czy są przeciwskazania?', 'Czy masz chore plecy?', 'Czy bierzesz jakiś lek?', 'Czy jesteś ciężarna?', 'Czy masz endoprotezę?', 'Czy przeszedłeś zawał?', 'Czy masz stan zapalny?', 'Czy masz nadcisnienie?',
    'Czy masz wysokie ciśnienie?', 'Czy jestes w ciazy?', 'Czy masz wadę serca?', 'Czy jesteś po porodzie?', 'Czy masz bóle głowy?', 'Bolesne miejsca', 'Masz gorączkę albo infekcję?', 'Czy jesteś chora?'];
  const no = ['Zdrowa herbata czy kawa po masażu?', 'Jaki nacisk lubisz (bez bólu)?', 'Jakie ciśnienie wody lubisz w jacuzzi?', 'Czy przyjeżdżasz z Bolesławca?', 'Z całego serca zapraszamy', 'Para z Serca', 'Czy lubisz choreografię parzenia?',
    'Która świeca: lawenda czy zapalona wanilia?', 'Lekko czy mocno?', 'Czy przyjdziesz z dzieckiem?', 'Masz karnet?', 'Wolisz kobietę czy mężczyznę?', 'Czy zjesz z nami kolację?'];
  assert.deepEqual([yes.filter((x) => !asksHealth(x)), no.filter(asksHealth)], [[], []]);
});
t('zapalenie świec i chór to nie zdrowie, a zapalenie stawów i choroba dalej tak', () => {
  const yes = ['Czy masz zapalenie stawów?', 'Zapalenie ucha', 'Zapalenia zatok', 'zapalenie stawow', 'Czy masz stan zapalny?', 'Zapalenie świec, a może zapalenie stawów?', 'Świecowanie uszu przy zapaleniu ucha', 'Zapalenie ucha świecowanie',
    'Czy chorujesz?', 'Czy jesteś chora?', 'Czy jesteś chory?', 'CZY JESTEŚ CHORY', 'Jakie masz choroby?', 'Chorowałeś ostatnio?', 'Czy jesteście chorzy?', 'Masz chorą nogę?', 'Opieka nad chorym', 'Dla chorych', 'Kto jest chory: chór czy publiczność?'];
  const no = ['Zapalenie świec', 'zapalenie świecy', 'Czy chcesz zapalenia kadzidła?', 'Zapalenie kadzidełka przed masażem', 'Zapalenie pachnącej świecy', 'ZAPALENIE ŚWIEC', 'zapalenie swiec', 'Czy przeszkadza Ci zapalenie dwóch świeczek?',
    'Chóralna muzyka', 'choralna muzyka', 'Chór', 'Śpiew chóru', 'Chóralny śpiew w tle', 'Chórek w tle', 'chorek', 'Muzyka z chórkami', 'Lubisz chóry?', 'Nagrania chórów', 'Wolisz chórzystów czy solistę?', 'Chorał gregoriański'];
  assert.deepEqual([yes.filter((x) => !asksHealth(x)), no.filter(asksHealth)], [[], []]);
});
t('pytanie o zdrowie zapisane dawniej nie pokazuje się klientowi, a własne oświadczenie wraca do domyślnego', () => {
  const f = parseBookingForm({ massageHealthText: 'Nie mam przeciwwskazań', eventHealthText: 'Znam regulamin sauny', questions: [{ id: 'ciaza', label: 'Ciąża?' }, { id: 'olejek', label: 'Olejek?' }] });
  assert.deepEqual([f.massageHealthText, f.eventHealthText, f.questions.map((q) => q.id)], [BOOKING_FORM_DEFAULTS.massageHealthText, 'Znam regulamin sauny', ['olejek']]);
  const { questions, error } = cleanQuestions([{ ...newQuestion(1), label: 'Czy masz alergię?' }]);
  assert.equal(questions.length, 0); assert.match(error, /„Czy masz alergię\?”.*nie może pytać o zdrowie/);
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
