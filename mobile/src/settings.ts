// Ustawienia klienta: powiadomienia (jak często i o czym), przełączniki promocji push / SMS / e-mail.
// Zalogowany w aplikacji — zapis w bazie (zgody z datą: 0011, powiadomienia: 0012); poza tym — tylko na tym urządzeniu.
import { useSyncExternalStore } from 'react';
import { call, getMode } from './backend';

export type ConsentKey = 'marketing_push' | 'marketing_sms' | 'marketing_email';
export const CONSENT_LABELS: Record<ConsentKey, string> = {
  marketing_push: 'Promocje i nowości w powiadomieniach',
  marketing_sms: 'Promocje SMS',
  marketing_email: 'Newsletter e-mail',
};
export const CONSENT_KEYS = Object.keys(CONSENT_LABELS) as ConsentKey[];
// Domyślnie włączone — decyzja właściciela (29.11.2026).
export const DEFAULT_CONSENTS: Record<ConsentKey, boolean> = { marketing_push: true, marketing_sms: true, marketing_email: true };

export type PushTopic = 'events' | 'promotions' | 'articles' | 'recaps' | 'last_minute' | 'nudges';
export const PUSH_TOPICS: { key: PushTopic; label: string; hint: string }[] = [
  { key: 'events', label: '🔥 Wydarzenia i noce saunowe', hint: 'Noc Kupały, nordycka noc, pokazy ognia, ceremonie' },
  { key: 'last_minute', label: '⏰ Wolne miejsca dziś', hint: 'Gdy na dzisiejsze wydarzenie zostały jeszcze miejsca' },
  { key: 'promotions', label: '🎁 Promocje i okazje', hint: 'Lepsze ceny, pakiety, vouchery' },
  { key: 'recaps', label: '📸 Zdjęcia i filmy z wieczorów', hint: 'Dla lubiących pooglądać' },
  { key: 'articles', label: '📖 Artykuły i porady', hint: 'Dla lubiących poczytać' },
  { key: 'nudges', label: '🌿 Przypomnienie o odpoczynku', hint: 'Gdy dawno Cię u nas nie było' },
];
export const FREQUENCIES: { cap: number | null; label: string }[] = [
  { cap: null, label: 'Wszystkie' }, { cap: 3, label: 'Do 3 w tygodniu' }, { cap: 2, label: 'Do 2 w tygodniu' }, { cap: 1, label: 'Raz w tygodniu' },
];
const ALL_TOPICS = (): Record<PushTopic, boolean> => ({ events: true, promotions: true, articles: true, recaps: true, last_minute: true, nudges: true });

type State = {
  consents: Record<ConsentKey, boolean>; topics: Record<PushTopic, boolean>; weeklyCap: number | null; devices: number;
  events: boolean; stored: boolean;
};
const initial = (): State => ({ consents: { ...DEFAULT_CONSENTS }, topics: ALL_TOPICS(), weeklyCap: null, devices: 0, events: true, stored: false });
let state: State = initial();
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => { state = { ...state, ...patch }; state.events = state.topics.events; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useMySettings = () => useSyncExternalStore(subscribe, () => state, () => state);
export const getMySettings = () => state;

type Raw = {
  consents?: Partial<Record<ConsentKey, boolean>>;
  push?: { weeklyCap?: number | null; topics?: Partial<Record<PushTopic, boolean>>; devices?: number };
};
export async function loadMySettings(loggedIn: boolean) {
  if (getMode() !== 'live' || !loggedIn) { set(initial()); return; }
  const r = await call<Raw | null>('app_my_settings');
  set({
    consents: { ...DEFAULT_CONSENTS, ...(r?.consents ?? {}) },
    topics: { ...ALL_TOPICS(), ...(r?.push?.topics ?? {}) },
    weeklyCap: r?.push?.weeklyCap ?? null,
    devices: Number(r?.push?.devices ?? 0),
    stored: true,
  });
}

// Zmiana od razu widoczna; gdy zapis w bazie się nie uda — wraca poprzednia wartość, a błąd idzie do ekranu.
async function optimistic(patch: Partial<State>, save: () => Promise<unknown>) {
  const prev = state;
  set(patch);
  if (!prev.stored) return;
  try {
    await save();
  } catch (e) {
    set({ consents: prev.consents, topics: prev.topics, weeklyCap: prev.weeklyCap });
    throw e;
  }
}

export const setConsent = (k: ConsentKey, v: boolean) =>
  optimistic({ consents: { ...state.consents, [k]: v } }, () => call('set_my_consent', { p_kind: k, p_granted: v }));

export const setPushTopic = (k: PushTopic, v: boolean) =>
  optimistic({ topics: { ...state.topics, [k]: v } }, () => call('set_my_push_settings', { p: { topics: { [k]: v } } }));

export const setWeeklyCap = (cap: number | null) =>
  optimistic({ weeklyCap: cap }, () => call('set_my_push_settings', { p: { weeklyCap: cap } }));

export const setEventsNotify = (v: boolean) => setPushTopic('events', v);

// Krótki opis do ekranu Konto, np. „Do 2 w tygodniu · 5 z 6 tematów”.
export function pushSummary(s: State = state) {
  if (!s.consents.marketing_push) return 'Wyłączone — tylko przypomnienia o wizytach';
  const on = PUSH_TOPICS.filter((t) => s.topics[t.key]).length;
  return `${FREQUENCIES.find((f) => f.cap === s.weeklyCap)?.label ?? `Do ${s.weeklyCap} w tygodniu`} · ${on} z ${PUSH_TOPICS.length} tematów`;
}
