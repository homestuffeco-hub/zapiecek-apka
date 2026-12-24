// Goście wydarzenia, któremu zmienia się termin albo które się nie odbędzie (0088): kto dostanie wiadomość w aplikacji,
// a do kogo trzeba zadzwonić. Baza bez tych danych oddaje null: wtedy niczego nie obiecujemy.
import { plural } from './plural';

export type EventContact = { name: string; phone: string | null; seats: number };
export type EventPeople = {
  guests: number; // zapisane miejsca
  notified: number; // ile osób zobaczy powiadomienie w telefonie przed rozpoczęciem
  toCall: EventContact[]; // wszyscy pozostali: bez konta, z wyłączonymi powiadomieniami albo w nocy przed porannym wydarzeniem
  inPackage: number; // ile kont ma w pakiecie także masaż
};
/** Co zostaje na ekranie po zapisie, aż właściciel obdzwoni gości. */
export type EventOutcome = { title: string; lines: string[]; toCall: EventContact[] };

type Raw = Record<string, unknown>;
const contacts = (v: unknown): EventContact[] => (Array.isArray(v) ? (v as Raw[]) : []).map((c) => ({
  name: String(c.name ?? '').trim() || 'Gość bez imienia', phone: String(c.phone ?? '').trim() || null, seats: Number(c.seats ?? 1),
}));
export const parseEventPeople = (r: unknown): EventPeople | null => {
  const p = r as Raw | null;
  return p == null || p.notified == null ? null
    : { guests: Number(p.guests ?? 0), notified: Number(p.notified), toCall: contacts(p.toCall), inPackage: Number(p.inPackage ?? 0) };
};

export const osob = (n: number) => `${n} ${plural(n, 'osoba', 'osoby', 'osób')}`;
const guestsHead = (n: number) => `Są zapisani goście (${n}).`;
const got = (n: number) => (n ? `Powiadomienie w telefonie ${plural(n, 'dostanie', 'dostaną', 'dostanie')} ${osob(n)}.` : 'Nikt nie dostanie powiadomienia w telefonie.');
const without = (list: EventContact[]) => `Do obdzwonienia: ${list.length} ${plural(list.length, 'rezerwacja', 'rezerwacje', 'rezerwacji')}, bo powiadomienie tam nie dotrze. Telefony pokażemy zaraz potem.`;
const CALL = 'Zadzwoń do osób z listy. Powiadomienie do nich nie dotrze albo przyjdzie za późno.';

type Move = { taken: number; start: Date; sameDay: boolean; now?: Date };
/** Pytanie przed zapisem nowego terminu; null = nikogo nie ma, nie ma o co pytać. `taken` liczy się tylko, gdy baza nie zna gości. */
export function moveQuestion(p: EventPeople | null, { taken, start, sameDay, now = new Date() }: Move): string | null {
  const n = p?.guests ?? taken;
  if (!n) return null;
  const say = !p ? 'Daj im znać o nowym terminie, aplikacja im tego nie wyśle.'
    : +start <= +now ? 'Wydarzenie już trwa, więc nie wyślemy im wiadomości. Powiedz im o zmianie.'
    : !p.notified ? without(p.toCall)
    : `Wyślemy im wiadomość o nowym terminie.${p.toCall.length ? ` ${without(p.toCall)}` : ''}`;
  const pack = p?.inPackage ? `\n\n${osob(p.inPackage)} ${plural(p.inPackage, 'ma', 'mają', 'ma')} w pakiecie także masaż. Masaż zostaje ${sameDay ? 'o starej godzinie' : 'w starym dniu'}, przenieś go osobno.` : '';
  return `${guestsHead(n)} ${say}${pack}`;
}
export function movedOutcome(p: EventPeople | null, { start, sameDay, now = new Date() }: Move): EventOutcome | null {
  if (!p?.guests) return null;
  const late = +start <= +now; // o wydarzeniu, które już trwa, baza nie pisze do nikogo
  return {
    title: 'Termin zmieniony', toCall: p.toCall,
    lines: [
      late ? 'Wydarzenie już trwa, więc nikt nie dostał wiadomości.' : got(p.notified),
      ...(p.toCall.length ? [CALL] : []),
      ...(p.inPackage ? [`Masaż z pakietu został ${sameDay ? 'o starej godzinie' : 'w starym dniu'} (${osob(p.inPackage)}). Przenieś go w Planie dnia.`] : []),
    ],
  };
}

/** Pytanie przed odwołaniem wydarzenia, na które ktoś się zapisał. */
export function cancelQuestion(title: string, p: EventPeople | null, taken: number): string {
  return [
    `Na „${title}” są już zapisani goście (${p?.guests || taken}). Ich rezerwacje zostaną anulowane.`,
    !p ? 'Daj im znać.' : p.notified ? 'Wyślemy im wiadomość.' : null,
    p?.toCall.length ? without(p.toCall) : null,
    p?.inPackage ? `Masaż z pakietu zostaje (${osob(p.inPackage)}). Klient zdecyduje, czy go zostawia, a zadania w planie dnia przypomną, kogo zapytać i komu ustalić cenę.` : null,
  ].filter(Boolean).join(' ');
}
export type RemovedEvent = { deleted: boolean; cancelledBookings: number; notified?: number; toCall?: EventContact[] };
export const parseRemoved = (r: unknown): RemovedEvent => {
  const x = (r ?? {}) as Raw;
  return { deleted: x.deleted === true, cancelledBookings: Number(x.cancelledBookings ?? 0),
    ...(x.notified == null ? {} : { notified: Number(x.notified), toCall: contacts(x.toCall) }) };
};
export function cancelledOutcome(r: RemovedEvent): EventOutcome {
  const n = r.cancelledBookings, toCall = r.toCall ?? [];
  return {
    title: 'Wydarzenie odwołane', toCall,
    lines: [
      `Anulowano ${n} ${plural(n, 'rezerwację', 'rezerwacje', 'rezerwacji')}.`,
      r.notified == null ? 'Daj gościom znać, że wydarzenie się nie odbędzie.' : got(r.notified),
      ...(toCall.length ? [CALL] : []),
    ],
  };
}

/** Odwołanie jednego gościa: czy sam się o tym dowie. `client`: konto gościa, null = bez konta, undefined = nie wiemy. */
export function guestCancelNote(g: { client: string | null | undefined; phone: string | null }, over: boolean): string {
  if (g.client === undefined) return '';
  if (!g.client) return `Ta osoba nie ma konta w aplikacji i nie dostanie wiadomości. Zadzwoń do niej${g.phone ? `: ${g.phone}` : ''}.`;
  return over ? 'Ten termin już minął, więc klient nie dostanie wiadomości.' : 'Klient dostanie wiadomość w aplikacji.';
}
