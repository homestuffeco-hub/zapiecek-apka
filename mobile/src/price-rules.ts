// Price rules (0077): dearer weekends, cheaper Mondays, holiday prices, evening hours. Pure logic, the same as in the database
// (price_rule_matches, provider_price_at); test: tests/price-rules.test.mjs. No imports from catalog, backend or react-native.
// Days and hours are counted in Polish time (Europe/Warsaw), whatever the time zone of the phone.

export type PriceRuleKind = 'amount' | 'percent';
export type PriceRule = {
  id: string;
  providerId: string | null; // null = Zapiecek's rule, otherwise the therapist's own
  serviceId: string | null; // null = every massage
  variantId: string | null; // null = every length
  name: string;
  kind: PriceRuleKind;
  value: number; // signed: positive = dearer, negative = cheaper; zł or %
  weekdays: number[]; // isodow 1 (Monday) … 7 (Sunday); empty = every day
  startsOn: string | null; // YYYY-MM-DD, inclusive
  endsOn: string | null; // YYYY-MM-DD, inclusive
  hourFrom: string | null; // HH:MM, inclusive
  hourTo: string | null; // HH:MM, exclusive
  active: boolean;
  createdAt: string; // ISO
};
export type RuleContext = { providerId: string | null; serviceId: string | null; variantId: string | null };
/** The fields a person fills in; id / owner / creation date come from the database. */
export type PriceRuleInput = Omit<PriceRule, 'id' | 'providerId' | 'createdAt'> & { id?: string };

export const WEEKDAYS: { id: number; short: string; long: string }[] = [
  { id: 1, short: 'Pn', long: 'poniedziałek' }, { id: 2, short: 'Wt', long: 'wtorek' }, { id: 3, short: 'Śr', long: 'środa' }, { id: 4, short: 'Cz', long: 'czwartek' },
  { id: 5, short: 'Pt', long: 'piątek' }, { id: 6, short: 'So', long: 'sobota' }, { id: 7, short: 'Nd', long: 'niedziela' },
];
const PLURAL = ['Poniedziałki', 'Wtorki', 'Środy', 'Czwartki', 'Piątki', 'Soboty', 'Niedziele'];
export const RULE_NAME_MAX = 60;

// ---------- Polish time ----------
// EU rule: summer time (UTC+2) from the last Sunday of March 01:00 UTC to the last Sunday of October 01:00 UTC, otherwise UTC+1.
// The same technique as in src/closures.ts, copied so that this module stays free of imports.
const pad = (n: number) => String(n).padStart(2, '0');
const lastSundayUtc = (year: number, month: number) => {
  const last = new Date(Date.UTC(year, month + 1, 0));
  return Date.UTC(year, month, last.getUTCDate() - last.getUTCDay(), 1);
};
/** The moment shifted so that its UTC fields read as the Polish wall clock. */
function warsawClock(d: Date): Date {
  const ms = d.getTime(), year = d.getUTCFullYear();
  const summer = ms >= lastSundayUtc(year, 2) && ms < lastSundayUtc(year, 9);
  return new Date(ms + (summer ? 120 : 60) * 60_000);
}
/** YYYY-MM-DD: the calendar day in Poland at this moment. */
export function warsawDay(d: Date): string {
  const t = warsawClock(d);
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}
/** HH:MM: the hour in Poland at this moment. */
export function warsawHm(d: Date): string {
  const t = warsawClock(d);
  return `${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}`;
}
/** 1 = Monday … 7 = Sunday for a calendar day YYYY-MM-DD. */
export function isoWeekday(day: string): number {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() || 7;
}

// ---------- choosing the rule ----------
export function ruleMatches(rule: PriceRule, ctx: RuleContext, at: Date): boolean {
  if (!rule.active) return false;
  if (rule.variantId && rule.variantId !== ctx.variantId) return false;
  if (rule.serviceId && rule.serviceId !== ctx.serviceId) return false;
  const day = warsawDay(at);
  if (rule.startsOn && day < rule.startsOn) return false;
  if (rule.endsOn && day > rule.endsOn) return false;
  if (rule.weekdays.length && !rule.weekdays.includes(isoWeekday(day))) return false;
  if (rule.hourFrom && rule.hourTo) {
    const hm = warsawHm(at);
    if (hm < rule.hourFrom || hm >= rule.hourTo) return false;
  }
  return true;
}

const specificity = (r: PriceRule) => (r.variantId ? 3 : r.serviceId ? 2 : 1);
const bound = (r: PriceRule) => (r.startsOn || r.endsOn ? 1 : 0);
const text = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
// milliseconds first, then the text itself: the database sends microseconds, which Date.parse drops
const newestFirst = (a: PriceRule, b: PriceRule) => (Date.parse(b.createdAt) - Date.parse(a.createdAt)) || text(b.createdAt, a.createdAt);
/** Selection order: one length → one massage → all; dated before open-ended; newest first. Returns a new list. */
export function sortRules(rules: PriceRule[]): PriceRule[] {
  return [...rules].sort((a, b) => specificity(b) - specificity(a) || bound(b) - bound(a) || newestFirst(a, b) || text(a.id, b.id));
}
/** The one rule that applies: the therapist's own first, Zapiecek's only when none of the therapist's matches. */
export function pickRule(rules: PriceRule[], ctx: RuleContext, at: Date): PriceRule | null {
  const matching = rules.filter((r) => ruleMatches(r, ctx, at));
  const own = ctx.providerId ? matching.filter((r) => r.providerId === ctx.providerId) : [];
  return sortRules(own.length ? own : matching.filter((r) => r.providerId === null))[0] ?? null;
}
/** Price after the rule, never below 0. Counted on whole grosze, so that x.5 rounds up exactly like numeric in the database. */
export function applyRule(base: number, rule: Pick<PriceRule, 'kind' | 'value'>): number {
  const cents = Math.round(base * 100), value = Math.round(rule.value * 100);
  if (rule.kind === 'amount') return Math.max(0, (cents + value) / 100);
  return Math.max(0, Math.round((cents * (10_000 + value)) / 1_000_000));
}
export function priceAt(base: number | null, rules: PriceRule[], ctx: RuleContext, at: Date): number | null {
  if (base == null) return null;
  const rule = pickRule(rules, ctx, at);
  return rule ? applyRule(base, rule) : base;
}

// ---------- form ----------
const HM = /^([01]\d|2[0-3]):[0-5]\d$/; // the end may also be 24:00 = until midnight
const realDay = (day: string) => {
  if (!/^\d{4}-\d\d-\d\d$/.test(day)) return false;
  const [y, m, d] = day.split('-').map(Number), t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
};
/** The same checks and messages as in the database; null = the rule can be saved. */
export function ruleProblem(rule: Pick<PriceRule, 'name' | 'kind' | 'value' | 'weekdays' | 'startsOn' | 'endsOn' | 'hourFrom' | 'hourTo'>): string | null {
  const name = rule.name.trim();
  if (!name || name.length > RULE_NAME_MAX) return 'Podaj nazwę reguły (do 60 znaków).';
  // the limits apply to the value rounded to 2 places, half away from zero, as in the database
  const value = Math.sign(rule.value) * Math.round(Math.abs(rule.value) * 100) / 100;
  if (!Number.isFinite(value) || value === 0) return 'Podaj kwotę albo procent różny od zera.';
  if (rule.kind === 'percent') {
    if (value <= -100) return 'Obniżka nie może być większa niż 100 %.';
    if (value > 1000) return 'Procent: najwyżej 1000.';
  } else if (Math.abs(value) > 5000) return 'Kwota: od -5000 do 5000 zł.';
  if (rule.weekdays.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) return 'Dni tygodnia: liczby od 1 (poniedziałek) do 7 (niedziela).';
  if ([rule.startsOn, rule.endsOn].some((d) => d && !realDay(d))) return 'Sprawdź datę — takiego dnia nie ma w kalendarzu.';
  if (rule.startsOn && rule.endsOn && rule.endsOn < rule.startsOn) return 'Data „do” nie może być wcześniejsza niż „od”.';
  if (!rule.hourFrom !== !rule.hourTo) return 'Podaj obie godziny albo żadnej.';
  if (rule.hourFrom && rule.hourTo) {
    if (!HM.test(rule.hourFrom) || !(HM.test(rule.hourTo) || rule.hourTo === '24:00')) return 'Godziny wpisz tak: 18:00.';
    if (rule.hourTo <= rule.hourFrom) return 'Godzina „do” musi być późniejsza niż „od”.';
  }
  return null;
}

// ---------- texts ----------
/** „190 zł”, „139,5 zł”: the same look as formatPrice in the catalog, without Intl. */
export function plZl(n: number): string {
  const [whole, fraction] = String(Math.round(Math.abs(n) * 100) / 100).split('.');
  const grouped = whole.length > 4 ? whole.replace(/\B(?=(\d{3})+$)/g, '\u00a0') : whole;
  return `${n < 0 ? '−' : ''}${grouped}${fraction ? `,${fraction}` : ''} zł`;
}
const change = (r: Pick<PriceRule, 'kind' | 'value'>) => {
  const size = Math.abs(r.value);
  return `${r.value < 0 ? '−' : '+'}${r.kind === 'percent' ? `${String(size).replace('.', ',')} %` : plZl(size)}`;
};
function weekdaysText(days: number[]): string {
  const d = [...new Set(days)].sort((a, b) => a - b);
  if (!d.length || d.length === 7) return '';
  if (d.length === 1) return PLURAL[d[0] - 1] ?? '';
  const key = d.join('');
  if (key === '67') return 'Weekendy';
  if (key === '12345') return 'Dni robocze';
  const short = (id: number) => WEEKDAYS[id - 1]?.short ?? '';
  return d.length > 2 && d[d.length - 1] - d[0] === d.length - 1 ? `${short(d[0])}–${short(d[d.length - 1])}` : d.map(short).join(', ');
}
function periodText(from: string | null, to: string | null): string {
  const dm = (day: string) => `${day.slice(8, 10)}.${day.slice(5, 7)}`;
  const dmy = (day: string) => `${dm(day)}.${day.slice(0, 4)}`;
  if (from && to) {
    if (from === to) return dm(from);
    return from.slice(0, 4) === to.slice(0, 4) ? `${dm(from)}–${dm(to)}` : `${dmy(from)}–${dmy(to)}`;
  }
  return from ? `od ${dmy(from)}` : to ? `do ${dmy(to)}` : '';
}
/** One line for lists: „Weekendy: +20 zł”, „Poniedziałki, tylko Masaż relaksacyjny: −10 %”, „Codziennie 18:00–22:00: +10 zł”. */
export function describeRule(rule: Omit<PriceRule, 'id' | 'providerId' | 'createdAt'>, names: { service?: string; variant?: string } = {}): string {
  let when = [weekdaysText(rule.weekdays), periodText(rule.startsOn, rule.endsOn)].filter(Boolean).join(', ') || 'Codziennie';
  if (rule.hourFrom && rule.hourTo) when += ` ${rule.hourFrom}–${rule.hourTo}`;
  const what = [names.service, names.variant].filter(Boolean).join(' ');
  return `${when.charAt(0).toUpperCase()}${when.slice(1)}${what ? `, tylko ${what}` : ''}: ${change(rule)}`;
}

// ---------- reading ----------
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
/** Rules from the database (or phone storage): a missing list = no rules (older database), a malformed entry is dropped. */
export function parseRules(raw: unknown): PriceRule[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((x: Partial<Record<keyof PriceRule, unknown>> | null): PriceRule[] => {
    const id = str(x?.id), value = Number(x?.value);
    if (!x || !id || !Number.isFinite(value) || (x.kind !== 'amount' && x.kind !== 'percent')) return [];
    return [{
      id, providerId: str(x.providerId), serviceId: str(x.serviceId), variantId: str(x.variantId), name: str(x.name) ?? '', kind: x.kind, value,
      weekdays: Array.isArray(x.weekdays) ? x.weekdays.map(Number) : [], startsOn: str(x.startsOn), endsOn: str(x.endsOn),
      hourFrom: str(x.hourFrom)?.slice(0, 5) ?? null, hourTo: str(x.hourTo)?.slice(0, 5) ?? null, active: x.active !== false, createdAt: str(x.createdAt) ?? '',
    }];
  });
}
