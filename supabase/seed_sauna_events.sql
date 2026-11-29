-- Sauna i wydarzenia: dane startowe Sauny Zapiecek (po seed_zapiecek.sql). Można wgrywać wielokrotnie —
-- nie nadpisuje tego, co właściciel ustawił w panelu (cena, limit, godziny).
-- [DO POTWIERDZENIA przez właściciela]: cena wejścia, limit osób na wieczór, dni otwarcia.
begin;

-- Wieczór w saunie: jedno wejście 17:00–23:00, w cenie wszystko. Cena pusta = do ustawienia w panelu.
insert into services (id, location_id, name, short_description, description, category, model, duration_minutes,
                      price, active, sort, requires_health_statement)
values (md5('zapiecek:s-sauna-wieczor')::uuid, md5('zapiecek:location')::uuid, 'Wieczór w saunie',
        'Jedno wejście na cały wieczór — korzystasz ze wszystkiego',
        E'Sauna sucha — do 15 osób\nSauna mokra — do 8 osób\nBasen\nPrysznice\nDomki\nLeżaki\nOgnisko',
        'sauna', 'capacity_session', 360, null, true, 100, true)
on conflict (id) do nothing;
insert into service_resources (service_id, resource_id)
values (md5('zapiecek:s-sauna-wieczor')::uuid, md5('zapiecek:sauna')::uuid)
on conflict do nothing;

-- Limit osób na wieczór (roboczo 15 + 8 miejsc w saunach) — tylko jeśli właściciel jeszcze go nie ustawił.
update resources set capacity = 23 where id = md5('zapiecek:sauna')::uuid and capacity = 1;

-- Godziny: codziennie 17:00–23:00 — tylko gdy strefa nie ma jeszcze żadnych godzin.
insert into availability_rules (id, resource_id, weekday, start_time, end_time)
select md5('zapiecek:sauna:rule:' || d)::uuid, md5('zapiecek:sauna')::uuid, d, '17:00', '23:00'
from generate_series(1, 7) d
where not exists (select 1 from availability_rules where resource_id = md5('zapiecek:sauna')::uuid)
on conflict (id) do nothing;

-- Rodzaje wydarzeń (same wydarzenia dodaje właściciel w panelu).
insert into services (id, location_id, name, short_description, category, model, duration_minutes, price, active, sort,
                      requires_health_statement)
values
  (md5('zapiecek:e-noc')::uuid, md5('zapiecek:location')::uuid, 'Noc saunowa', 'Wieczór z ceremoniami do późnej nocy',
   'wydarzenie', 'event', 360, null, true, 200, true),
  (md5('zapiecek:e-ceremonia')::uuid, md5('zapiecek:location')::uuid, 'Ceremonia zapachowa', 'Seans z saunamistrzem i aromatami',
   'wydarzenie', 'event', 60, null, true, 201, true),
  (md5('zapiecek:e-warsztaty')::uuid, md5('zapiecek:location')::uuid, 'Warsztaty', 'Spotkania i nauka saunowania',
   'wydarzenie', 'event', 120, null, true, 202, false)
on conflict (id) do nothing;
insert into service_resources (service_id, resource_id)
select x, md5('zapiecek:sauna')::uuid
from unnest(array[md5('zapiecek:e-noc')::uuid, md5('zapiecek:e-ceremonia')::uuid, md5('zapiecek:e-warsztaty')::uuid]) x
on conflict do nothing;

commit;
