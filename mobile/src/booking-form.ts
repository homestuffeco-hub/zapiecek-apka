// Formularz rezerwacji od właściciela (0071, sekcja bookingForm; „edycja na maxa” W8): oświadczenie zdrowotne z własną
// treścią (osobno masaż i sauna / wydarzenia) i własne dodatkowe pytania przy masażu. Odpowiedzi trafiają do uwag wizyty,
// więc masażysta i właściciel widzą je w Planie dnia. Czyste funkcje — test: tests/booking-form.test.mjs.

export type QuestionKind = 'text' | 'yesno';
export type QuestionWhere = 'masaz' | 'wydarzenia' | 'oba';
export type Question = { id: string; label: string; kind: QuestionKind; required: boolean; where: QuestionWhere };
export type BookingForm = {
  massageHealthOn: boolean; massageHealthText: string;
  eventHealthOn: boolean; eventHealthText: string;
  questions: Question[];
};
export const MAX_QUESTIONS = 10;
export const BOOKING_FORM_DEFAULTS: BookingForm = {
  massageHealthOn: true, massageHealthText: 'Nie mam przeciwwskazań do masażu',
  eventHealthOn: true, eventHealthText: 'Nie mam przeciwwskazań do korzystania z sauny',
  questions: [],
};
export const QUESTION_KINDS: { key: QuestionKind; label: string; hint: string }[] = [
  { key: 'text', label: 'Odpowiedź tekstem', hint: 'klient wpisuje odpowiedź' },
  { key: 'yesno', label: 'Do zaznaczenia', hint: 'klient zaznacza „tak”; wymagane = bez zaznaczenia nie zarezerwuje' },
];
export const QUESTION_WHERE: { key: QuestionWhere; label: string }[] = [
  { key: 'masaz', label: 'Masaż' }, { key: 'wydarzenia', label: 'Wydarzenia' }, { key: 'oba', label: 'Oba' },
];

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const str = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() && v.trim().length <= max ? v.trim() : null);
export const ID_RE = /^[a-z0-9-]{1,30}$/;

/** Jedno pytanie z zapisu; null, gdy nie da się go użyć (bez etykiety, zły rodzaj). */
export function parseQuestion(raw: unknown): Question | null {
  const q = obj(raw);
  const id = typeof q.id === 'string' && ID_RE.test(q.id) ? q.id : null;
  const label = str(q.label, 120);
  if (!id || !label) return null;
  const kind: QuestionKind = q.kind === 'yesno' ? 'yesno' : 'text';
  const where: QuestionWhere = q.where === 'wydarzenia' || q.where === 'oba' ? q.where : 'masaz';
  return { id, label, kind, required: q.required === true, where };
}

/** Zapis właściciela nałożony na domyślne; śmieci pomijane, najwyżej MAX_QUESTIONS pytań, powtórzone id odrzucone. */
export function parseBookingForm(raw: unknown): BookingForm {
  const r = obj(raw);
  const seen = new Set<string>();
  const questions: Question[] = [];
  for (const x of Array.isArray(r.questions) ? r.questions : []) {
    const q = parseQuestion(x);
    if (q && !seen.has(q.id) && questions.length < MAX_QUESTIONS) { seen.add(q.id); questions.push(q); }
  }
  return {
    massageHealthOn: typeof r.massageHealthOn === 'boolean' ? r.massageHealthOn : BOOKING_FORM_DEFAULTS.massageHealthOn,
    massageHealthText: str(r.massageHealthText, 300) ?? BOOKING_FORM_DEFAULTS.massageHealthText,
    eventHealthOn: typeof r.eventHealthOn === 'boolean' ? r.eventHealthOn : BOOKING_FORM_DEFAULTS.eventHealthOn,
    eventHealthText: str(r.eventHealthText, 300) ?? BOOKING_FORM_DEFAULTS.eventHealthText,
    questions,
  };
}

/** Pytania pokazywane przy tej rezerwacji. */
export const questionsFor = (f: BookingForm, where: 'masaz' | 'wydarzenia'): Question[] => f.questions.filter((q) => q.where === 'oba' || q.where === where);

export type Answers = Record<string, string | boolean | undefined>;

/** Czego brakuje, zanim klient zarezerwuje: komunikat albo null. */
export function missingAnswer(questions: Question[], a: Answers): string | null {
  for (const q of questions) {
    if (!q.required) continue;
    const v = a[q.id];
    if (q.kind === 'yesno' ? v !== true : !(typeof v === 'string' && v.trim())) return q.kind === 'yesno' ? `Zaznacz: ${q.label}` : `Odpowiedz na pytanie: ${q.label}`;
  }
  return null;
}

/** Odpowiedzi jako linijki do uwag wizyty („Pytanie: odpowiedź”); puste pomijane, zaznaczenia jako „tak” / „nie”. */
export function answersText(questions: Question[], a: Answers): string {
  return questions.map((q) => {
    const v = a[q.id];
    if (q.kind === 'yesno') return v === undefined ? '' : `${q.label}: ${v ? 'tak' : 'nie'}`;
    return typeof v === 'string' && v.trim() ? `${q.label}: ${v.trim()}` : '';
  }).filter(Boolean).join('\n');
}

/** Uwagi klienta razem z odpowiedziami (uwagi pierwsze). */
export const noteWithAnswers = (note: string, questions: Question[], a: Answers): string => [note.trim(), answersText(questions, a)].filter(Boolean).join('\n');

/** Nowe pytanie w edytorze właściciela: id z czasu, żeby nie powtórzyć istniejących. */
export const newQuestion = (seed: number): Question => ({ id: `p-${seed.toString(36)}`, label: '', kind: 'text', required: false, where: 'masaz' });

/** Lista do zapisu w bazie: bez pustych etykiet i bez powtórzonych id; zwraca też komunikat, gdy coś jest nie tak. */
export function cleanQuestions(list: Question[]): { questions: Question[]; error: string | null } {
  const out: Question[] = [];
  const ids = new Set<string>();
  for (const q of list) {
    const label = q.label.trim();
    if (!label) continue;
    if (label.length > 120) return { questions: [], error: `Pytanie „${label.slice(0, 30)}…” jest za długie (najwyżej 120 znaków).` };
    if (ids.has(q.id)) continue;
    ids.add(q.id);
    out.push({ ...q, label });
  }
  if (out.length > MAX_QUESTIONS) return { questions: [], error: `Najwyżej ${MAX_QUESTIONS} pytań.` };
  return { questions: out, error: null };
}
