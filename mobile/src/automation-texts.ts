// Texts of automatic client messages (0076): owner-level overrides and per-therapist overrides.
// No react-native import here — tested in tests/automation-texts.test.mjs.
import { ApiError, call, getMode } from './backend';
import { pushAdmin, type AutomationKey } from './push';

export type TextField = { tag: string; label: string; sample: string };
/** push_automations key, 'reviews' / 'birthday' = switched on elsewhere, null = always on. */
export type TextSwitch = AutomationKey | 'reviews' | 'birthday' | null;
export type AutomationItem = {
  key: string; group: string; label: string; switch: TextSwitch; enabled: boolean;
  title: string; body: string; defaultTitle: string; defaultBody: string;
  fields: TextField[]; maxTitle: number; maxBody: number;
};
/** null, empty or equal to the default = remove the override; a missing part = leave as it is. */
export type TextPart = { title?: string | null; body?: string | null };
export type TextPatch = Record<string, TextPart | null>;
export type TextOverrides = Record<string, { title?: string; body?: string }>;
/** enabled = the salon's switch, read-only here; missing = the database does not say. */
export type TherapistItem = Pick<AutomationItem, 'key' | 'label' | 'title' | 'body' | 'fields' | 'maxTitle' | 'maxBody'> & { enabled?: boolean };
export type TherapistMessages = { on: boolean; texts: TextOverrides; items: TherapistItem[] };

type TextDefault = { group: string; label: string; switch: TextSwitch; title: string; body: string; fields: string[]; maxTitle: number; maxBody: number };

// Exact copy of automation_text_defaults() in supabase/migrations/0076_automation_texts.sql — the unit test compares both.
export const AUTOMATION_DEFAULTS: { texts: Record<string, TextDefault>; fields: Record<string, { label: string; sample: string }> } = {
  texts: {
    booking_confirm_massage: {
      group: 'Rezerwacje', label: 'Potwierdzenie rezerwacji masażu', switch: 'booking_confirm',
      title: 'Rezerwacja przyjęta 🙂',
      body: '{czesc} Czekamy na Ciebie {kiedy} — {masaz}{prowadzi}. Gdyby coś wypadło, odwołaj w aplikacji.',
      fields: ['czesc', 'imie', 'kiedy', 'dzien', 'data', 'godzina', 'masaz', 'masazysta', 'prowadzi'], maxTitle: 80, maxBody: 400,
    },
    booking_confirm_session: {
      group: 'Rezerwacje', label: 'Potwierdzenie biletu (wieczór, wydarzenie)', switch: 'booking_confirm',
      title: 'Rezerwacja przyjęta 🙂',
      body: '{czesc} Masz {miejsca} na {wydarzenie} — {kiedy}. Do zobaczenia w Zapiecku!',
      fields: ['czesc', 'imie', 'kiedy', 'dzien', 'data', 'godzina', 'wydarzenie', 'miejsca'], maxTitle: 80, maxBody: 400,
    },
    visit_changed: {
      group: 'Rezerwacje', label: 'Zmiana wizyty przez masażystę', switch: null,
      title: 'Zmiana w Twojej wizycie', body: '{szczegoly}{wiadomosc}',
      fields: ['imie', 'szczegoly', 'wiadomosc'], maxTitle: 80, maxBody: 400,
    },
    visit_cancelled: {
      group: 'Rezerwacje', label: 'Odwołanie wizyty przez masażystę', switch: null,
      title: 'Wizyta odwołana', body: '{szczegoly}{wiadomosc}',
      fields: ['imie', 'szczegoly', 'wiadomosc'], maxTitle: 80, maxBody: 400,
    },
    reminder_24h_evening: {
      group: 'Przypomnienia', label: 'Dzień przed: wieczór w saunie', switch: 'reminder_24h',
      title: 'Wieczór w saunie — {dzien} 🔥',
      body: 'Czekamy na Ciebie {kiedy}. Zabierz klapki, ręcznik i dobry humor — resztę mamy na miejscu.',
      fields: ['imie', 'kiedy', 'dzien', 'data', 'godzina'], maxTitle: 80, maxBody: 400,
    },
    reminder_24h_event: {
      group: 'Przypomnienia', label: 'Dzień przed: wydarzenie', switch: 'reminder_24h',
      title: '{wydarzenie} — {dzien}',
      body: 'Widzimy się {kiedy}. Przyjdź kilka minut wcześniej — będzie pięknie!',
      fields: ['imie', 'kiedy', 'dzien', 'data', 'godzina', 'wydarzenie'], maxTitle: 80, maxBody: 400,
    },
    reminder_24h_massage: {
      group: 'Przypomnienia', label: 'Dzień przed: masaż', switch: 'reminder_24h',
      title: 'Masaż {dzien} 🙂',
      body: 'Czekamy na Ciebie {kiedy} — {masaz}{prowadzi}. Gdyby coś wypadło, odwołaj w aplikacji — ktoś inny skorzysta.',
      fields: ['imie', 'kiedy', 'dzien', 'data', 'godzina', 'masaz', 'masazysta', 'prowadzi'], maxTitle: 80, maxBody: 400,
    },
    reminder_2h: {
      group: 'Przypomnienia', label: '2 godziny przed masażem', switch: 'reminder_2h',
      title: 'Za 2 godziny masaż',
      body: '{masaz} o {godzina}{prowadzi}. Zjedz coś lekkiego i przyjdź 10 minut wcześniej 🙂',
      fields: ['imie', 'godzina', 'masaz', 'masazysta', 'prowadzi'], maxTitle: 80, maxBody: 400,
    },
    waitlist: {
      group: 'Przypomnienia', label: 'Zwolnione miejsce z listy oczekujących', switch: 'waitlist',
      title: 'Zwolniło się miejsce! 🎉',
      body: '{wydarzenie} — {kiedy}. Kto pierwszy, ten lepszy: zarezerwuj w aplikacji.',
      fields: ['imie', 'kiedy', 'dzien', 'data', 'godzina', 'wydarzenie'], maxTitle: 80, maxBody: 400,
    },
    last_minute: {
      group: 'Wolne miejsca i powroty', label: 'Wolne miejsca dziś wieczorem (dla wszystkich)', switch: 'last_minute',
      title: 'Dziś wieczorem jest jeszcze miejsce 🔥',
      body: '{zostalo} w saunie ({godziny}). Wpadnij odsapnąć po pracy — rezerwacja zajmie minutę.',
      fields: ['zostalo', 'godziny'],maxTitle: 65, maxBody: 240,
    },
    nudge: {
      group: 'Wolne miejsca i powroty', label: 'Dawno Cię nie było (dla wszystkich)', switch: 'nudge',
      title: 'Dawno Cię nie było 🌿',
      body: 'Tydzień w biegu? Daj sobie wieczór w saunie albo masaż — odpoczynek też jest w planie dnia. Czekamy na Ciebie!',
      fields: [], maxTitle: 65, maxBody: 240,
    },
    voucher_expiry_soon: {
      group: 'Bony i karnety', label: 'Bon wygasa (do 7 dni)', switch: 'voucher_expiry',
      title: '{wygasa} ⏳',
      body: '{bon}{zostalo} jest ważny do {data}. Szkoda, żeby przepadł — zarezerwuj termin w aplikacji 🙂',
      fields: ['imie', 'wygasa', 'bon', 'zostalo', 'data'], maxTitle: 80, maxBody: 400,
    },
    voucher_waiting: {
      group: 'Bony i karnety', label: 'Bon czeka (do 30 dni)', switch: 'voucher_expiry',
      title: 'Twój bon czeka 🎁',
      body: '{bon}{zostalo} jest ważny do {data}. Umów masaż albo wieczór w saunie — należy Ci się odpoczynek.',
      fields: ['imie', 'bon', 'zostalo', 'data'], maxTitle: 80, maxBody: 400,
    },
    pass_expiry_soon: {
      group: 'Bony i karnety', label: 'Karnet traci ważność (do 3 dni)', switch: 'pass_expiry',
      title: '{traci} ⏳',
      body: '{karnet}: {zostalo}, ważny do {data}. Zarezerwuj termin w aplikacji — szkoda, żeby przepadły.',
      fields: ['imie', 'traci', 'karnet', 'zostalo', 'data'], maxTitle: 80, maxBody: 400,
    },
    pass_waiting: {
      group: 'Bony i karnety', label: 'Na karnecie czekają wejścia (do 14 dni)', switch: 'pass_expiry',
      title: '{czeka} 🎟️',
      body: '{karnet}: {zostalo}, ważny do {data}. Zarezerwuj termin w aplikacji — szkoda, żeby przepadły.',
      fields: ['imie', 'czeka', 'karnet', 'zostalo', 'data'], maxTitle: 80, maxBody: 400,
    },
    review_request: {
      group: 'Opinie i lojalność', label: 'Prośba o opinię po wizycie', switch: 'reviews',
      title: 'Jak było w Zapiecku? 🌿',
      body: 'Dziękujemy za wizytę{usluga}! Napisz nam, jak było — a jeśli masz minutę, zostaw opinię w Google. To bardzo pomaga.',
      fields: ['imie', 'usluga'], maxTitle: 80, maxBody: 400,
    },
    dukaty_expiry: {
      group: 'Opinie i lojalność', label: 'Dukaty wkrótce przepadną', switch: null,
      title: 'Dukaty wkrótce przepadną ⏳',
      body: 'Masz {dukaty} ({kwota}), które tracą ważność {data}. Wykorzystaj je przy najbliższej wizycie — zapłacisz nimi w aplikacji.',
      fields: ['imie', 'dukaty', 'kwota', 'data'], maxTitle: 80, maxBody: 400,
    },
    birthday: {
      group: 'Opinie i lojalność', label: 'Urodziny', switch: 'birthday',
      title: 'Wszystkiego najlepszego! 🎂',
      body: 'Z okazji urodzin dostajesz {dukaty} ({kwota}) do wykorzystania w Zapiecku. Zrób sobie prezent — masaż albo wieczór w saunie!',
      fields: ['imie', 'dukaty', 'kwota'], maxTitle: 80, maxBody: 400,
    },
  },
  fields: {
    czesc: { label: 'Powitanie', sample: 'Cześć Ala!' },
    imie: { label: 'Imię klienta', sample: 'Ala' },
    kiedy: { label: 'Kiedy (słownie)', sample: 'jutro o 14:00' },
    dzien: { label: 'Dzień (słownie)', sample: 'jutro' },
    data: { label: 'Data', sample: '23.12.2026' },
    godzina: { label: 'Godzina', sample: '14:00' },
    godziny: { label: 'Godziny wieczoru', sample: '17:00–23:00' },
    masaz: { label: 'Masaż (bez nazwy zabiegu)', sample: 'Masaż' }, // 0095: the name of a massage may tell something about health
    masazysta: { label: 'Masażysta', sample: 'Ania' },
    prowadzi: { label: 'Kto prowadzi (z przecinkiem)', sample: ', prowadzi Ania' },
    wydarzenie: { label: 'Wydarzenie', sample: 'Noc saunowa' },
    miejsca: { label: 'Liczba miejsc', sample: '2 miejsca' },
    zostalo: { label: 'Ile zostało', sample: 'Zostały 3 wolne miejsca' },
    bon: { label: 'Nazwa bonu', sample: 'Bon na 200 zł' },
    karnet: { label: 'Nazwa karnetu', sample: 'Karnet 5 masaży' },
    wygasa: { label: 'Kiedy bon wygasa', sample: 'Bon wygasa za 3 dni' },
    traci: { label: 'Kiedy karnet traci ważność', sample: 'Karnet traci ważność za 2 dni' },
    czeka: { label: 'Ile wejść czeka', sample: 'Na karnecie czekają 3 wejścia' },
    usluga: { label: 'Usługa w nawiasie', sample: ' (Masaż)' },
    dukaty: { label: 'Dukaty', sample: '120 dukatów' },
    kwota: { label: 'Wartość w złotych', sample: '12 zł' },
    szczegoly: { label: 'Szczegóły wizyty', sample: 'Masaż, 23.12, 14:00, Ania. Zmienione: godzina.' },
    wiadomosc: { label: 'Wiadomość masażysty', sample: ' Wiadomość: przepraszam za zmianę.' },
  },
};

export const THERAPIST_TEXT_KEYS = ['booking_confirm_massage', 'reminder_24h_massage', 'reminder_2h', 'visit_changed', 'visit_cancelled'];

// The same field can mean something else in another text ({zostalo} in vouchers and passes, {szczegoly} of a cancelled visit);
// one shared sample would give a nonsense preview.
const SAMPLES: Record<string, Record<string, string>> = {
  voucher_expiry_soon: { zostalo: ' (zostało 120 zł)' }, voucher_waiting: { zostalo: ' (zostało 120 zł)' },
  pass_expiry_soon: { zostalo: 'zostały 3 wejścia' }, pass_waiting: { zostalo: 'zostały 3 wejścia' },
  visit_cancelled: { szczegoly: 'Masaż, 23.12, 14:00, Ania.', wiadomosc: ' Wiadomość: przepraszam, umówmy się na inny dzień.' },
};

// ---------- pure helpers ----------
const TAG = /\{([^{}]*)\}/g;
const tagName = (raw: string) => (raw === 'imię' ? 'imie' : raw);

/** Replaces {tag} with values in one pass (values are never expanded again); unknown tags disappear. */
export function fillText(text: string, vars: Record<string, string>): string {
  return text.replace(TAG, (_, raw: string) => { const k = tagName(raw); return Object.hasOwn(vars, k) ? vars[k] ?? '' : ''; });
}
export function fieldsOf(item: { key: string; fields: TextField[] }): TextField[] {
  return item.fields.map((f) => ({ ...f, sample: SAMPLES[item.key]?.[f.tag] ?? f.sample }));
}
export const sampleVars = (item: { key: string; fields: TextField[] }): Record<string, string> =>
  Object.fromEntries(fieldsOf(item).map((f) => [f.tag, f.sample]));
export const previewText = (text: string, item: { key: string; fields: TextField[] }) => fillText(text, sampleVars(item));

// Counted like char_length() in the database: an emoji is one character, not two.
// Outer spaces do not count, because they are not saved.
export const textLength = (s: string) => [...s.trim()].length;

/** The same rules and wording as automation_validate() in 0076; null = fine. Empty text is fine (it means the default one). */
export function textProblem(item: Pick<AutomationItem, 'label' | 'fields' | 'maxTitle' | 'maxBody'>, title: string, body: string): string | null {
  if (textLength(title) > item.maxTitle) return `Tytuł „${item.label}” może mieć najwyżej ${item.maxTitle} znaków.`;
  if (textLength(body) > item.maxBody) return `Treść „${item.label}” może mieć najwyżej ${item.maxBody} znaków.`;
  for (const text of [title, body]) {
    for (const [, raw] of text.matchAll(TAG)) {
      const tag = tagName(raw);
      if (item.fields.some((f) => f.tag === tag)) continue;
      const rest = item.fields.length ? `Dostępne: ${item.fields.map((f) => `{${f.tag}}`).join(', ')}.` : 'Ten tekst nie ma pól do wstawienia.';
      return `Nieznane pole {${tag}} w tekście „${item.label}”. ${rest}`;
    }
    // a brace left without its pair would reach the client literally
    if (/[{}]/.test(text.replace(TAG, ''))) return `W tekście „${item.label}” został pojedynczy nawias { albo }. Usuń go albo wpisz całe pole, np. {imie}.`;
  }
  return null;
}

/** Adds {tag} at the end. Fields that bring their own leading space or comma (", prowadzi Ania") are glued on without a space. */
export function insertTag(text: string, tag: string, sample = AUTOMATION_DEFAULTS.fields[tag]?.sample ?? ''): string {
  const base = text.trimEnd();
  return base ? `${base}${/^[\s,]/.test(sample) ? '' : ' '}{${tag}}` : `{${tag}}`;
}

export function groupsOf<T extends { group: string }>(items: readonly T[]): { group: string; items: T[] }[] {
  const out: { group: string; items: T[] }[] = [];
  for (const it of items) {
    const g = out.find((x) => x.group === it.group);
    if (g) g.items.push(it); else out.push({ group: it.group, items: [it] });
  }
  return out;
}

/** Labels of the other texts turned on and off by the same switch. */
export const sharedWith = (items: readonly AutomationItem[], item: AutomationItem): string[] =>
  item.switch === null ? [] : items.filter((x) => x.key !== item.key && x.switch === item.switch).map((x) => x.label);

// ---------- API ----------
type ItemsResult = { items?: AutomationItem[] } | null;

export async function loadAutomationTexts(): Promise<AutomationItem[]> {
  if (getMode() === 'demo') return demoItems();
  return (await call<ItemsResult>('admin_automation_texts'))?.items ?? [];
}

export async function saveAutomationTexts(patch: TextPatch): Promise<AutomationItem[]> {
  if (getMode() === 'demo') {
    const items = await demoItems();
    demoOwner = applyPatch(demoOwner, patch, (key) => {
      const it = items.find((x) => x.key === key);
      if (!it) throw new ApiError(`Nieznany tekst: ${key}`);
      return { ...it, title: it.defaultTitle, body: it.defaultBody };
    });
    return demoItems();
  }
  return (await call<ItemsResult>('admin_save_automation_texts', { p: patch }))?.items ?? [];
}

const parseTherapist = (r: Partial<TherapistMessages> | null): TherapistMessages => ({ on: r?.on === true, texts: r?.texts ?? {}, items: r?.items ?? [] });

export async function loadTherapistMessages(p: { id?: string } = {}): Promise<TherapistMessages> {
  if (getMode() === 'demo') return demoTherapist(p.id);
  return parseTherapist(await call('therapist_messages', { p }));
}

export async function saveTherapistMessages(p: { id?: string; on?: boolean; texts?: TextPatch }): Promise<TherapistMessages> {
  if (getMode() === 'demo') {
    const cur = await demoTherapist(p.id);
    const texts = applyPatch(cur.texts, p.texts ?? {}, (key) => {
      const it = cur.items.find((x) => x.key === key);
      if (!it) throw new ApiError('Masażysta może zmienić tylko teksty o masażach.');
      return it;
    });
    demoTherapists.set(p.id ?? '', { on: p.on ?? cur.on, texts });
    return demoTherapist(p.id);
  }
  return parseTherapist(await call('therapist_save_messages', { p }));
}

// ---------- demo mode (in memory) ----------
let demoOwner: TextOverrides = {};
const demoTherapists = new Map<string, { on: boolean; texts: TextOverrides }>();

async function demoItems(): Promise<AutomationItem[]> {
  const { automations } = await pushAdmin.overview();
  return Object.entries(AUTOMATION_DEFAULTS.texts).map(([key, d]) => ({
    key, group: d.group, label: d.label, switch: d.switch,
    enabled: d.switch === null || d.switch === 'reviews' || d.switch === 'birthday' ? true : automations[d.switch].enabled,
    title: demoOwner[key]?.title ?? d.title, body: demoOwner[key]?.body ?? d.body, defaultTitle: d.title, defaultBody: d.body,
    fields: d.fields.map((tag) => ({ tag, ...AUTOMATION_DEFAULTS.fields[tag] })), maxTitle: d.maxTitle, maxBody: d.maxBody,
  }));
}

async function demoTherapist(id = ''): Promise<TherapistMessages> {
  const s = demoTherapists.get(id) ?? { on: false, texts: {} };
  const items = (await demoItems()).filter((x) => THERAPIST_TEXT_KEYS.includes(x.key))
    .map(({ key, label, title, body, fields, maxTitle, maxBody, enabled }) => ({ key, label, title, body, fields, maxTitle, maxBody, enabled }));
  return { on: s.on, texts: { ...s.texts }, items };
}

// Validates everything first (throws), then returns new overrides holding only differences from the base text.
function applyPatch(cur: TextOverrides, patch: TextPatch, baseOf: (key: string) => TherapistItem): TextOverrides {
  const out: TextOverrides = { ...cur };
  for (const [key, part] of Object.entries(patch)) {
    const base = baseOf(key);
    const next: { title?: string; body?: string } = part ? { ...out[key] } : {};
    for (const f of ['title', 'body'] as const) {
      if (part?.[f] === undefined) continue;
      const v = (part[f] ?? '').trim();
      if (v && v !== base[f]) next[f] = v; else delete next[f];
    }
    const problem = textProblem(base, next.title ?? '', next.body ?? '');
    if (problem) throw new ApiError(problem);
    if (Object.keys(next).length) out[key] = next; else delete out[key];
  }
  return out;
}
