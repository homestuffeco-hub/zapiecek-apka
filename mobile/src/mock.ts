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

// ---------- SAUNA: jedno wejście na cały wieczór ----------
export const saunaEvening = {
  time: '17:00–23:00',
  price: '[CENA]', // za osobę [DO POTWIERDZENIA]
  capacity: 23, // limit osób na wieczór [DO POTWIERDZENIA] (roboczo: 15 + 8 miejsc w saunach)
  included: [
    'Sauna sucha — do 15 osób',
    'Sauna mokra — do 8 osób',
    'Basen',
    'Prysznice',
    'Domki',
    'Leżaki',
    'Ognisko',
  ],
};
// Ile osób już zapisanych na dany wieczór (przykład): klucz = przesunięcie dnia od dziś
export const eveningTaken: Record<number, number> = { 0: 12, 1: 6, 2: 21, 3: 23, 5: 17, 6: 19 };

// ---------- WYDARZENIA ----------
export type EventItem = { id: string; day: string; month: string; title: string; time: string; left: number; total: number; price: string };
export const events: EventItem[] = [
  { id: 'e1', day: '12', month: 'GRU', title: 'Noc saunowa: ceremonie zapachowe', time: '19:00–01:00', left: 8, total: 30, price: '[CENA]' },
  { id: 'e2', day: '20', month: 'GRU', title: 'Ceremonia świąteczna: pomarańcza i goździk', time: '17:00', left: 14, total: 20, price: '[CENA]' },
  { id: 'e3', day: '31', month: 'GRU', title: 'Sylwester w saunie', time: '20:00–02:00', left: 0, total: 30, price: '[CENA]' },
];

export const articles = [
  { id: 'a1', title: '5 zasad dobrego saunowania', topic: 'Saunowanie' },
  { id: 'a2', title: 'Kiedy nie korzystać z sauny — przeciwwskazania', topic: 'Zdrowie' },
  { id: 'a3', title: 'Czym jest ceremonia zapachowa (Aufguss)?', topic: 'Ceremonie' },
  { id: 'a4', title: 'Jak przygotować się do masażu', topic: 'Masaże' },
];

export const ownerTasks = ['Zamówić olejki i ręczniki', 'Opublikować post o nocy saunowej', 'Zadzwonić do firmy w sprawie wynajmu'];
