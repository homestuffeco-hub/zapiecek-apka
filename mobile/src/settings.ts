// Ustawienia klienta: przełączniki promocji (push / SMS / e-mail) i powiadomienia o nowych wydarzeniach.
// Zalogowany w aplikacji — zapis w bazie (każda zmiana z datą, migracja 0011); poza tym — tylko na tym urządzeniu.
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

type State = { consents: Record<ConsentKey, boolean>; events: boolean; stored: boolean };
let state: State = { consents: { ...DEFAULT_CONSENTS }, events: true, stored: false };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useMySettings = () => useSyncExternalStore(subscribe, () => state, () => state);

export async function loadMySettings(loggedIn: boolean) {
  if (getMode() !== 'live' || !loggedIn) { set({ consents: { ...DEFAULT_CONSENTS }, events: true, stored: false }); return; }
  const r = await call<{ consents?: Partial<Record<ConsentKey, boolean>>; notify?: { events?: boolean } } | null>('app_my_settings');
  set({ consents: { ...DEFAULT_CONSENTS, ...(r?.consents ?? {}) }, events: r?.notify?.events ?? true, stored: true });
}

// Zmiana od razu widoczna; gdy zapis w bazie się nie uda — wraca poprzednia wartość, a błąd idzie do ekranu.
export async function setConsent(k: ConsentKey, v: boolean) {
  const prev = state.consents[k];
  set({ consents: { ...state.consents, [k]: v } });
  if (!state.stored) return;
  try {
    await call('set_my_consent', { p_kind: k, p_granted: v });
  } catch (e) {
    set({ consents: { ...state.consents, [k]: prev } });
    throw e;
  }
}

export async function setEventsNotify(v: boolean) {
  const prev = state.events;
  set({ events: v });
  if (!state.stored) return;
  try {
    await call('set_my_notification', { p_key: 'events', p_on: v });
  } catch (e) {
    set({ events: prev });
    throw e;
  }
}
