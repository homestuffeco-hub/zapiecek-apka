// Dane obiektu Sauna Zapiecek (Studzianki, ul. Podgórna 11).
// [DO POTWIERDZENIA] = wartość robocza, czeka na odpowiedź właściciela.
// Docelowo wszystko z Supabase (tabele: services, resources, sessions, posts...).
import type { Busy, Room, Shift } from './slots';

export const place = { name: 'Sauna Zapiecek', address: 'ul. Podgórna 11, 16-010 Studzianki' };

// ---------- MASAŻ ----------
// Masaże, kategorie i masażyści są w katalogu edytowanym przez właściciela: src/catalog.ts (+ src/seed.ts).

// 2 gabinety. bufferMin = sprzątanie i przygotowanie po każdym kliencie [DO POTWIERDZENIA]
export const rooms: Room[] = [
  { id: 'g1', name: 'Gabinet 1', bufferMin: 15 },
  { id: 'g2', name: 'Gabinet 2', bufferMin: 15 },
];

// Przykładowe zajęte terminy na najbliższe dni (żeby było widać, że godziny znikają).
function at(dayOffset: number, hh: number, mm: number) {
  const n = new Date();
  return new Date(n.getFullYear(), n.getMonth(), n.getDate() + dayOffset, hh, mm);
}
export const busy: Busy[] = [
  { roomId: 'g1', therapistId: 't-ania', start: at(1, 12, 0), end: at(1, 13, 0) },
  { roomId: 'g1', therapistId: 't-ania', start: at(1, 17, 0), end: at(1, 18, 30) },
  { roomId: 'g2', therapistId: 't-siergiej', start: at(1, 16, 0), end: at(1, 17, 0) },
  { roomId: 'g1', therapistId: 't-ania', start: at(2, 15, 0), end: at(2, 16, 0) },
];

// Przykładowe dyżury dochodzących (w wersji próbnej można dodawać/usuwać w „Mój grafik”).
export const initialShifts: Shift[] = [
  { id: 'sh1', therapistId: 't-siergiej', start: at(1, 14, 0), end: at(1, 20, 0) },
  { id: 'sh2', therapistId: 't-darek', start: at(3, 10, 0), end: at(3, 16, 0) },
  { id: 'sh3', therapistId: 't-siergiej', start: at(4, 16, 0), end: at(4, 21, 0) },
];

export const cancelPolicy = 'Bezpłatna zmiana lub odwołanie do [X] h przed wizytą.'; // [DO POTWIERDZENIA]

// ---------- SAUNA I WYDARZENIA (tylko tryb przykładowy; prawdziwe dane: src/sauna.ts → baza) ----------
// Jedno wejście na cały wieczór 17:00–23:00 z dostępem do wszystkiego. Cenę, limit i dni ustawia właściciel w panelu.
export const saunaDemo = {
  name: 'Wieczór w saunie',
  short: 'Jedno wejście na cały wieczór — korzystasz ze wszystkiego',
  description: 'Sauna sucha — do 15 osób\nSauna mokra — do 8 osób\nBasen\nPrysznice\nDomki\nLeżaki\nOgnisko',
  capacity: 23, // limit osób na wieczór [DO POTWIERDZENIA] (roboczo: 15 + 8 miejsc w saunach)
  hours: ['17:00', '23:00'] as [string, string],
  takenByOffset: { 0: 12, 1: 6, 2: 21, 3: 23, 5: 17, 6: 19 } as Record<number, number>, // zapisani: dziś + n dni
};

export const eventTypesDemo = [
  { id: 'et-noc', name: 'Noc saunowa' },
  { id: 'et-cer', name: 'Ceremonia zapachowa' },
  { id: 'et-war', name: 'Warsztaty' },
];
export const eventsDemo = [
  { id: 'e1', typeId: 'et-noc', title: 'Noc saunowa: ceremonie zapachowe', description: 'Pięć ceremonii z saunamistrzem, ognisko i ciepła kolacja.', inDays: 5, start: '19:00', minutes: 360, capacity: 30, taken: 22 },
  { id: 'e2', typeId: 'et-cer', title: 'Ceremonia: pomarańcza i goździk', description: 'Świąteczny seans z aromatami i naparem.', inDays: 9, start: '18:00', minutes: 60, capacity: 20, taken: 6 },
  { id: 'e3', typeId: 'et-war', title: 'Warsztaty: jak saunować z głową', description: 'Dla początkujących: czas, temperatura, schładzanie, odpoczynek.', inDays: 16, start: '12:00', minutes: 120, capacity: 12, taken: 12 },
];

export const articles = [
  { id: 'a1', title: '5 zasad dobrego saunowania', topic: 'Saunowanie' },
  { id: 'a2', title: 'Kiedy nie korzystać z sauny — przeciwwskazania', topic: 'Zdrowie' },
  { id: 'a3', title: 'Czym jest ceremonia zapachowa (Aufguss)?', topic: 'Ceremonie' },
  { id: 'a4', title: 'Jak przygotować się do masażu', topic: 'Masaże' },
];

export const ownerTasks = ['Zamówić olejki i ręczniki', 'Opublikować post o nocy saunowej', 'Zadzwonić do firmy w sprawie wynajmu'];
