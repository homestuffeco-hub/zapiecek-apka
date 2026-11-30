-- Karnety startowe Sauny Zapiecek — WYGENEROWANE z mobile/src/voucher-seed.ts (nie edytuj ręcznie).
-- Widoczne w sklepie z karnetami. Właściciel zmienia je w Panelu → Karnety.
begin;
insert into pass_offers (id, location_id, title, description, service_id, variant_id, entries, price, valid_months, sort) values
  (md5('zapiecek:po-relaks-5')::uuid, md5('zapiecek:location')::uuid, 'Karnet 5 masaży relaksacyjnych 60 min', 'Pięć godzin spokoju — piąty masaż o połowę taniej. Termin wybierasz w aplikacji, płacisz karnetem jednym dotknięciem.', md5('zapiecek:s-relaks')::uuid, md5('zapiecek:v-relaks-60')::uuid, 5, 765, 6, 0)
on conflict (id) do nothing;
commit;
