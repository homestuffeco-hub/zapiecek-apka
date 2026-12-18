// Wiadomości do klienta o wynajmie sauny (0060): właściciel sam pisze teksty i włącza albo wyłącza każdą z nich.
import { call, getMode } from './backend';
import type { Raw } from './sauna';

export type RentalMessageKey = 'accepted' | 'changed' | 'rejected' | 'cancelled';
export type RentalMessage = { on: boolean; title: string; text: string };
export type RentalMessages = Record<RentalMessageKey, RentalMessage>;

export const RENTAL_MESSAGE_LIST: { key: RentalMessageKey; label: string; hint: string }[] = [
  { key: 'accepted', label: 'Potwierdzenie', hint: 'Gdy przyjmiesz prośbę i zablokujesz termin' },
  { key: 'changed', label: 'Zmiana', hint: 'Gdy zmienisz termin, cenę, liczbę osób albo to, co jest wynajęte' },
  { key: 'rejected', label: 'Odmowa', hint: 'Gdy odrzucisz prośbę' },
  { key: 'cancelled', label: 'Odwołanie', hint: 'Gdy odwołasz potwierdzony wynajem' },
];
// Pola, które baza zamienia na dane z wynajmu (rental_notify_client), z przykładem do podglądu.
export const RENTAL_FIELDS: { tag: string; label: string; sample: string }[] = [
  { tag: '{termin}', label: 'Termin', sample: '22.12.2026, 18:00–21:00' },
  { tag: '{co}', label: 'Co', sample: 'Duża sauna sucha + Jacuzzi' },
  { tag: '{osoby}', label: 'Osoby', sample: '4 osoby' },
  { tag: '{cena}', label: 'Cena', sample: '540 zł' },
];
export const previewText = (text: string) => RENTAL_FIELDS.reduce((t, f) => t.split(f.tag).join(f.sample), text);

// Jak rental_message_defaults() w bazie — tu tylko dla trybu przykładowego.
export const DEFAULT_MESSAGES: RentalMessages = {
  accepted: { on: true, title: 'Sauna na wyłączność potwierdzona 🔥', text: '{termin} · {cena}. Do zobaczenia w Zapiecku!' },
  changed: { on: true, title: 'Zmiana wynajmu sauny', text: 'Aktualny termin: {termin}. {co}, {osoby}, {cena}. Jeśli coś się nie zgadza, zadzwoń do nas.' },
  rejected: { on: true, title: 'Termin wynajmu niedostępny', text: 'Sauna na wyłączność, {termin}: nie możemy potwierdzić tego terminu. Zadzwoń do nas, poszukamy innego.' },
  cancelled: { on: true, title: 'Wynajem sauny odwołany', text: 'Sauna na wyłączność, {termin}: musieliśmy odwołać ten wynajem. Zadzwoń do nas, poszukamy innego terminu.' },
};

const one = (r: unknown, d: RentalMessage): RentalMessage => {
  const x = (r ?? {}) as Raw;
  return { on: x.on !== false, title: String(x.title ?? d.title), text: String(x.text ?? d.text) };
};
const parse = (r: unknown): RentalMessages => {
  const x = (r ?? {}) as Raw;
  return { accepted: one(x.accepted, DEFAULT_MESSAGES.accepted), changed: one(x.changed, DEFAULT_MESSAGES.changed),
    rejected: one(x.rejected, DEFAULT_MESSAGES.rejected), cancelled: one(x.cancelled, DEFAULT_MESSAGES.cancelled) };
};

let demo: RentalMessages = DEFAULT_MESSAGES;
export async function loadRentalMessages(): Promise<{ messages: RentalMessages; defaults: RentalMessages }> {
  if (getMode() === 'demo') return { messages: demo, defaults: DEFAULT_MESSAGES };
  const r = await call<Raw>('admin_rental_messages');
  return { messages: parse(r?.messages), defaults: parse(r?.defaults) };
}
export async function saveRentalMessages(m: RentalMessages): Promise<void> {
  if (getMode() === 'demo') { demo = m; return; }
  await call('admin_save_rental_messages', { p: m });
}
