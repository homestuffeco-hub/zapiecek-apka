// Bony startowe w ofercie (Panel → Bony podarunkowe). Źródło dla bazy (tools/gen-voucher-seed.ts → supabase/seed_vouchers.sql)
// i dla trybu przykładowego. Właściciel zmienia je potem sam: nazwy, ceny, kolejność, widoczność.

export type SeedVoucherOffer = {
  key: string; kind: 'amount' | 'service'; title: string; description: string; price: number;
  serviceKey: string | null; variantKey: string | null; people: number;
};

const ANY = 'Na masaże, wieczory w saunie i wydarzenia — obdarowany sam wybierze. Można wykorzystać w częściach.';

export const seedVoucherOffers: SeedVoucherOffer[] = [
  { key: 'vo-100', kind: 'amount', title: 'Bon 100 zł', description: ANY, price: 100, serviceKey: null, variantKey: null, people: 1 },
  { key: 'vo-200', kind: 'amount', title: 'Bon 200 zł', description: ANY, price: 200, serviceKey: null, variantKey: null, people: 1 },
  { key: 'vo-300', kind: 'amount', title: 'Bon 300 zł', description: ANY, price: 300, serviceKey: null, variantKey: null, people: 1 },
  { key: 'vo-relaks', kind: 'service', title: 'Masaż relaksacyjny 60 min',
    description: 'Godzina spokoju dla ciała i głowy: masaż całego ciała ciepłym olejem. Termin obdarowany wybiera sam.',
    price: 170, serviceKey: 's-relaks', variantKey: 'v-relaks-60', people: 1 },
  { key: 'vo-rytual', kind: 'service', title: 'Rytuał Zapiecek',
    description: 'Sauna, peeling solny i masaż relaksacyjny całego ciała — nasz najpiękniejszy prezent dla kogoś bliskiego.',
    price: 280, serviceKey: 's-rytual', variantKey: 'v-rytual-90', people: 1 },
];

// Karnety startowe (Panel → Karnety). Karnet na saunę właściciel doda sam po ustawieniu ceny wieczoru (np. 5 wejść w cenie 4).
export type SeedPassOffer = {
  key: string; title: string; description: string; serviceKey: string; variantKey: string | null; entries: number; price: number; validMonths: number;
};
export const seedPassOffers: SeedPassOffer[] = [
  { key: 'po-relaks-5', title: 'Karnet 5 masaży relaksacyjnych 60 min',
    description: 'Pięć godzin spokoju — piąty masaż o połowę taniej. Termin wybierasz w aplikacji, płacisz karnetem jednym dotknięciem.',
    serviceKey: 's-relaks', variantKey: 'v-relaks-60', entries: 5, price: 765, validMonths: 6 },
];
