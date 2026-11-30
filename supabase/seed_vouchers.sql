-- Bony startowe Sauny Zapiecek — WYGENEROWANE z mobile/src/voucher-seed.ts (nie edytuj ręcznie).
-- Widoczne w sklepie z bonami. Właściciel zmienia je w Panelu → Bony podarunkowe.
begin;
insert into voucher_offers (id, location_id, kind, title, description, price, service_id, variant_id, people, sort) values
  (md5('zapiecek:vo-100')::uuid, md5('zapiecek:location')::uuid, 'amount', 'Bon 100 zł', 'Na masaże, wieczory w saunie i wydarzenia — obdarowany sam wybierze. Można wykorzystać w częściach.', 100, null, null, 1, 0),
  (md5('zapiecek:vo-200')::uuid, md5('zapiecek:location')::uuid, 'amount', 'Bon 200 zł', 'Na masaże, wieczory w saunie i wydarzenia — obdarowany sam wybierze. Można wykorzystać w częściach.', 200, null, null, 1, 1),
  (md5('zapiecek:vo-300')::uuid, md5('zapiecek:location')::uuid, 'amount', 'Bon 300 zł', 'Na masaże, wieczory w saunie i wydarzenia — obdarowany sam wybierze. Można wykorzystać w częściach.', 300, null, null, 1, 2),
  (md5('zapiecek:vo-relaks')::uuid, md5('zapiecek:location')::uuid, 'service', 'Masaż relaksacyjny 60 min', 'Godzina spokoju dla ciała i głowy: masaż całego ciała ciepłym olejem. Termin obdarowany wybiera sam.', 170, md5('zapiecek:s-relaks')::uuid, md5('zapiecek:v-relaks-60')::uuid, 1, 3),
  (md5('zapiecek:vo-rytual')::uuid, md5('zapiecek:location')::uuid, 'service', 'Rytuał Zapiecek', 'Sauna, peeling solny i masaż relaksacyjny całego ciała — nasz najpiękniejszy prezent dla kogoś bliskiego.', 280, md5('zapiecek:s-rytual')::uuid, md5('zapiecek:v-rytual-90')::uuid, 1, 4)
on conflict (id) do nothing;
commit;
