// Karnety startowe w ofercie (Panel → Karnety). Źródło dla bazy (tools/gen-pass-seed.ts → supabase/seed_passes.sql) i dla trybu przykładowego.
// Karnet na saunę właściciel doda sam po ustawieniu ceny wieczoru (np. 5 wejść w cenie 4).
export type SeedPassOffer = {
  key: string; title: string; description: string; serviceKey: string; variantKey: string | null; entries: number; price: number; validMonths: number;
};
export const seedPassOffers: SeedPassOffer[] = [
  { key: 'po-relaks-5', title: 'Karnet 5 masaży relaksacyjnych 60 min',
    description: 'Pięć godzin spokoju — piąty masaż o połowę taniej. Termin wybierasz w aplikacji, płacisz karnetem jednym dotknięciem.',
    serviceKey: 's-relaks', variantKey: 'v-relaks-60', entries: 5, price: 765, validMonths: 6 },
];
