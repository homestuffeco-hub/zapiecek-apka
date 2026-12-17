-- Ławka (0029): tematy na start — po jednym w każdym dziale, od „Sauna Zapiecek”. Stałe ID (md5), można wgrywać wielokrotnie.
insert into forum_topics (id, location_id, section, title, body, as_staff, pinned, created_at, last_post_at)
select md5('zapiecek:forum:' || x.k)::uuid, md5('zapiecek:location')::uuid, x.section, x.title, x.body, true, x.pinned,
       now() - x.age, now() - x.age
from (values
  ('witamy', 'luzne', 'Witamy na forum! Przedstaw się 👋', true, interval '0 minutes',
   E'Forum to miejsce, gdzie goście Zapiecka rozmawiają ze sobą — jak na ławce między wejściami do sauny.\n\n'
   || E'Napisz, skąd jesteś, jak często saunujesz i co lubisz najbardziej: suchą, mokrą, ceremonie, a może ognisko po wszystkim?\n\n'
   || 'Zasady są proste: życzliwie, bez wulgaryzmów i reklam. Coś nie tak? Dotknij „Zgłoś”.'),
  ('pierwszy-raz', 'pierwszy-raz', 'Pierwszy raz w saunie? Zadaj tu każde pytanie', false, interval '10 minutes',
   E'Ile wejść, jak długo, ręcznik czy strój, czy trzeba się schłodzić, co zjeść przed saunowaniem…\n\n'
   || 'Nie ma głupich pytań — odpowiemy my i stali bywalcy. Na dobry początek: 2–3 wejścia po 8–12 minut, między nimi chłodny prysznic i odpoczynek.'),
  ('zapachy', 'ceremonie', 'Jaki zapach na ceremonii lubicie najbardziej?', false, interval '20 minutes',
   'Eukaliptus, mięta, cytrusy, a może coś leśnego — jodła, igliwie? Napiszcie, co chcecie poczuć na najbliższej nocy saunowej. Najczęstsze odpowiedzi trafią do saunamistrza.'),
  ('plecy', 'masaze', 'Jaki masaż na zmęczone plecy po pracy przy biurku?', false, interval '30 minutes',
   'Siedzicie cały dzień przy komputerze? Podzielcie się, co Wam pomogło: relaksacyjny, klasyczny, a może coś mocniejszego? Nasi masażyści też tu zajrzą.'),
  ('odpornosc', 'zdrowie', 'Sauna a odporność zimą — Wasze doświadczenia', false, interval '40 minutes',
   'Czy regularne saunowanie pomaga Wam przejść zimę bez przeziębień? Ile razy w tygodniu saunujecie? Pamiętajcie: dzielimy się doświadczeniem, ale przy chorobach decyduje lekarz.'),
  ('nastepna-noc', 'wydarzenia', 'Jaką noc saunową mamy zrobić następną?', false, interval '50 minutes',
   'Noc przy świecach, ceremonie z muzyką na żywo, saunowanie z sesją oddechową, a może wieczór dla par? Piszcie pomysły — najciekawsze zrobimy.'),
  ('domowe-spa', 'domowe-spa', 'Wasze sposoby na domowe SPA między wizytami', false, interval '60 minutes',
   'Kąpiel z solą, peeling kawowy, zimny prysznic o poranku? Podzielcie się sprawdzonymi sposobami na relaks w domu.'),
  ('pomysly', 'pomysly', 'Czego brakuje Wam w Zapiecku?', false, interval '70 minutes',
   'Czytamy wszystko. Napiszcie, co możemy zrobić lepiej — od godzin otwarcia po herbatę po saunie.')
) as x(k, section, title, pinned, age, body)
where exists (select 1 from locations where id = md5('zapiecek:location')::uuid)
on conflict (id) do nothing;
