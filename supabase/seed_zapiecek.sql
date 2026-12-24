-- Katalog startowy Sauny Zapiecek — WYGENEROWANY z mobile/src/seed.ts (nie edytuj ręcznie).
-- Ceny są przykładowe: właściciel poprawia je w Panelu → Masaże.
begin;
insert into locations (id, name, address) values (md5('zapiecek:location')::uuid, 'Sauna Zapiecek', 'ul. Podgórna 11, 16-010 Studzianki') on conflict (id) do nothing;
insert into resources (id, location_id, kind, name) values (md5('zapiecek:venue')::uuid, md5('zapiecek:location')::uuid, 'venue', 'Cały obiekt') on conflict (id) do nothing;
insert into resources (id, location_id, parent_id, kind, name, buffer_minutes) values
  (md5('zapiecek:g1')::uuid, md5('zapiecek:location')::uuid, md5('zapiecek:venue')::uuid, 'massage_room', 'Gabinet 1', 15),
  (md5('zapiecek:g2')::uuid, md5('zapiecek:location')::uuid, md5('zapiecek:venue')::uuid, 'massage_room', 'Gabinet 2', 15),
  (md5('zapiecek:sauna')::uuid, md5('zapiecek:location')::uuid, md5('zapiecek:venue')::uuid, 'zone', 'Strefa saun', 0)
on conflict (id) do nothing;
insert into service_categories (id, location_id, name, sort) values
  (md5('zapiecek:c-relaks')::uuid, md5('zapiecek:location')::uuid, 'Relaks', 0),
  (md5('zapiecek:c-sport')::uuid, md5('zapiecek:location')::uuid, 'Klasyczne i sportowe', 1),
  (md5('zapiecek:c-twarz')::uuid, md5('zapiecek:location')::uuid, 'Twarz, głowa i stopy', 2),
  (md5('zapiecek:c-rytualy')::uuid, md5('zapiecek:location')::uuid, 'Rytuały i specjalne', 3)
on conflict (id) do nothing;
insert into services (id, location_id, category_id, name, short_description, description, category, model, duration_minutes, price, badge, active, sort, requires_health_statement) values
  (md5('zapiecek:s-relaks')::uuid, md5('zapiecek:location')::uuid, md5('zapiecek:c-relaks')::uuid, 'Masaż relaksacyjny', 'Całe ciało, spokojne tempo, ciepły olej', 'Klasyczny masaż całego ciała płynnymi, długimi ruchami. Spokojne tempo i czas tylko dla Ciebie. Idealny na pierwszą wizytę.', 'masaz', 'appointment', 60, 170, 'popular', true, 0, true),
  (md5('zapiecek:s-aroma')::uuid, md5('zapiecek:location')::uuid, md5('zapiecek:c-relaks')::uuid, 'Masaż z olejkami zapachowymi', 'Olejki eteryczne dobrane do nastroju', 'Delikatny masaż z mieszanką olejków eterycznych — do wyboru: wyciszająca lawenda, rozgrzewający imbir lub odświeżająca mięta.', 'masaz', 'appointment', 60, 180, null, true, 1, true),
  (md5('zapiecek:s-kamienie')::uuid, md5('zapiecek:location')::uuid, md5('zapiecek:c-relaks')::uuid, 'Masaż gorącymi kamieniami', 'Ciepło bazaltowych kamieni', 'Rozgrzane kamienie wulkaniczne prowadzone powoli po ciele. Przyjemne, równe ciepło.', 'masaz', 'appointment', 90, 260, null, true, 2, true),
  (md5('zapiecek:s-swieca')::uuid, md5('zapiecek:location')::uuid, md5('zapiecek:c-relaks')::uuid, 'Masaż świecą', 'Ciepły wosk z masłem shea', 'Roztopiony wosk ze świecy z masłem shea i olejami staje się ciepłym olejkiem do masażu. Mocno nawilża skórę.', 'masaz', 'appointment', 60, 190, 'new', true, 3, true),
  (md5('zapiecek:s-bambus')::uuid, md5('zapiecek:location')::uuid, md5('zapiecek:c-relaks')::uuid, 'Masaż bambusami', 'Rolowanie bambusowymi kijami', 'Bambusowe kije o różnych średnicach rolują i ugniatają mięśnie.', 'masaz', 'appointment', 60, 190, null, true, 4, true),
  (md5('zapiecek:s-plecy')::uuid, md5('zapiecek:location')::uuid, md5('zapiecek:c-sport')::uuid, 'Masaż pleców i karku', 'Po całym dniu przy biurku', 'Skupiony masaż pleców, karku i barków. Dobry po pracy przy komputerze.', 'masaz', 'appointment', 30, 100, 'popular', true, 5, true),
  (md5('zapiecek:s-sport')::uuid, md5('zapiecek:location')::uuid, md5('zapiecek:c-sport')::uuid, 'Masaż sportowy', 'Mocny ucisk, szybkie tempo', 'Intensywna praca na mięśniach. Dla osób, które lubią mocny masaż.', 'masaz', 'appointment', 60, 180, null, true, 6, true),
  (md5('zapiecek:s-gleboki')::uuid, md5('zapiecek:location')::uuid, md5('zapiecek:c-sport')::uuid, 'Masaż tkanek głębokich', 'Powoli i mocno', 'Powolny, mocny masaż głębszych warstw mięśni.', 'masaz', 'appointment', 60, 190, null, true, 7, true),
  (md5('zapiecek:s-banka')::uuid, md5('zapiecek:location')::uuid, md5('zapiecek:c-sport')::uuid, 'Masaż bańką chińską', 'Silikonowa bańka i ciepły olej', 'Silikonowa bańka zasysa skórę i przesuwa się po ciele. Mocniejsze wrażenie niż zwykły masaż.', 'masaz', 'appointment', 45, 150, null, true, 8, true),
  (md5('zapiecek:s-kobido')::uuid, md5('zapiecek:location')::uuid, md5('zapiecek:c-twarz')::uuid, 'Masaż twarzy Kobido', 'Japoński masaż twarzy', 'Szybkie, precyzyjne techniki japońskiego masażu twarzy i szyi.', 'masaz', 'appointment', 45, 180, 'new', true, 9, true),
  (md5('zapiecek:s-glowa')::uuid, md5('zapiecek:location')::uuid, md5('zapiecek:c-twarz')::uuid, 'Masaż głowy', 'Chwila wytchnienia', 'Spokojny masaż skóry głowy, karku i twarzy.', 'masaz', 'appointment', 30, 100, null, true, 10, true),
  (md5('zapiecek:s-stopy')::uuid, md5('zapiecek:location')::uuid, md5('zapiecek:c-twarz')::uuid, 'Masaż stóp', 'Stopy i łydki', 'Rozluźniający masaż stóp i łydek.', 'masaz', 'appointment', 45, 140, null, true, 11, true),
  (md5('zapiecek:s-rytual')::uuid, md5('zapiecek:location')::uuid, md5('zapiecek:c-rytualy')::uuid, 'Rytuał Zapiecek: sauna + peeling + masaż', 'Wieczór w saunie i masaż na koniec', 'Peeling solny po saunie, a potem masaż relaksacyjny całego ciała. Najlepszy sposób na zakończenie wieczoru w Zapiecku.', 'masaz', 'appointment', 90, 280, 'promo', true, 12, true),
  (md5('zapiecek:s-lomi')::uuid, md5('zapiecek:location')::uuid, md5('zapiecek:c-rytualy')::uuid, 'Masaż Lomi Lomi', 'Hawajski masaż przedramionami', 'Długie, płynne ruchy przedramionami, jak fale oceanu. Przykład masażu ukrytego — włącz go, gdy wejdzie do oferty.', 'masaz', 'appointment', 90, 260, null, false, 13, true)
on conflict (id) do nothing;
insert into service_variants (id, service_id, label, duration_minutes, price, sort) values
  (md5('zapiecek:v-relaks-60')::uuid, md5('zapiecek:s-relaks')::uuid, null, 60, 170, 0),
  (md5('zapiecek:v-relaks-90')::uuid, md5('zapiecek:s-relaks')::uuid, null, 90, 240, 1),
  (md5('zapiecek:v-aroma-60')::uuid, md5('zapiecek:s-aroma')::uuid, null, 60, 180, 0),
  (md5('zapiecek:v-kamienie-90')::uuid, md5('zapiecek:s-kamienie')::uuid, null, 90, 260, 0),
  (md5('zapiecek:v-swieca-60')::uuid, md5('zapiecek:s-swieca')::uuid, null, 60, 190, 0),
  (md5('zapiecek:v-bambus-60')::uuid, md5('zapiecek:s-bambus')::uuid, null, 60, 190, 0),
  (md5('zapiecek:v-plecy-30')::uuid, md5('zapiecek:s-plecy')::uuid, null, 30, 100, 0),
  (md5('zapiecek:v-plecy-45')::uuid, md5('zapiecek:s-plecy')::uuid, null, 45, 140, 1),
  (md5('zapiecek:v-sport-60')::uuid, md5('zapiecek:s-sport')::uuid, null, 60, 180, 0),
  (md5('zapiecek:v-gleboki-60')::uuid, md5('zapiecek:s-gleboki')::uuid, null, 60, 190, 0),
  (md5('zapiecek:v-banka-45')::uuid, md5('zapiecek:s-banka')::uuid, null, 45, 150, 0),
  (md5('zapiecek:v-kobido-45')::uuid, md5('zapiecek:s-kobido')::uuid, null, 45, 180, 0),
  (md5('zapiecek:v-glowa-30')::uuid, md5('zapiecek:s-glowa')::uuid, null, 30, 100, 0),
  (md5('zapiecek:v-stopy-45')::uuid, md5('zapiecek:s-stopy')::uuid, null, 45, 140, 0),
  (md5('zapiecek:v-rytual-90')::uuid, md5('zapiecek:s-rytual')::uuid, null, 90, 280, 0),
  (md5('zapiecek:v-lomi-90')::uuid, md5('zapiecek:s-lomi')::uuid, null, 90, 260, 0)
on conflict (id) do nothing;
insert into providers (id, location_id, display_name, bio, is_external, active, all_services, color, sort) values
  (md5('zapiecek:t-ania')::uuid, md5('zapiecek:location')::uuid, 'Ania', 'Na pełen etat. Masaże relaksacyjne i klasyczne.', false, true, true, '#B5712E', 0),
  (md5('zapiecek:t-siergiej')::uuid, md5('zapiecek:location')::uuid, 'Siergiej', 'Dochodzi. Sam otwiera grafik.', true, true, true, '#557366', 1),
  (md5('zapiecek:t-darek')::uuid, md5('zapiecek:location')::uuid, 'Darek', 'Dochodzi. Sam otwiera grafik.', true, true, true, '#4F6A8F', 2),
  (md5('zapiecek:t-nowy-4')::uuid, md5('zapiecek:location')::uuid, 'Nowy masażysta 4', null, true, false, true, '#8F4F6A', 3),
  (md5('zapiecek:t-nowy-5')::uuid, md5('zapiecek:location')::uuid, 'Nowy masażysta 5', null, true, false, true, '#6A8F4F', 4),
  (md5('zapiecek:t-nowy-6')::uuid, md5('zapiecek:location')::uuid, 'Nowy masażysta 6', null, true, false, true, '#8F7A4F', 5),
  (md5('zapiecek:t-nowy-7')::uuid, md5('zapiecek:location')::uuid, 'Nowy masażysta 7', null, true, false, true, '#4F8F8A', 6),
  (md5('zapiecek:t-nowy-8')::uuid, md5('zapiecek:location')::uuid, 'Nowy masażysta 8', null, true, false, true, '#7A4F8F', 7)
on conflict (id) do nothing;
insert into availability_rules (id, provider_id, weekday, start_time, end_time) values
  (md5('zapiecek:t-ania:rule:1')::uuid, md5('zapiecek:t-ania')::uuid, 1, '12:00', '20:00'),
  (md5('zapiecek:t-ania:rule:2')::uuid, md5('zapiecek:t-ania')::uuid, 2, '12:00', '20:00'),
  (md5('zapiecek:t-ania:rule:3')::uuid, md5('zapiecek:t-ania')::uuid, 3, '12:00', '20:00'),
  (md5('zapiecek:t-ania:rule:4')::uuid, md5('zapiecek:t-ania')::uuid, 4, '12:00', '20:00'),
  (md5('zapiecek:t-ania:rule:5')::uuid, md5('zapiecek:t-ania')::uuid, 5, '12:00', '21:00'),
  (md5('zapiecek:t-ania:rule:6')::uuid, md5('zapiecek:t-ania')::uuid, 6, '10:00', '18:00')
on conflict (id) do nothing;
commit;
