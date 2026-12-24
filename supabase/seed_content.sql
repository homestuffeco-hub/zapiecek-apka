-- Treści startowe Sauny Zapiecek — WYGENEROWANE z mobile/src/content-seed.ts (nie edytuj ręcznie).
-- Artykuły (Wiedza) opublikowane, wpis na ekran Start jako szkic. Właściciel zmienia je w panelu.
begin;
insert into education_articles (id, location_id, title, topic, body, published, sort) values
  (md5('zapiecek:a-zasady')::uuid, md5('zapiecek:location')::uuid, '5 zasad dobrego saunowania', 'Saunowanie', '1. Prysznic i ręcznik
Przed pierwszym wejściem weź ciepły prysznic i dokładnie się osusz — sucha skóra szybciej zaczyna się pocić. W saunie siadaj albo kładź się na ręczniku tak, żeby całe ciało (także stopy) było na nim.

2. Krótko na start
Pierwsze wejście: 8–12 minut. Im wyżej siedzisz, tym goręcej. Gdy poczujesz dyskomfort, zawroty głowy albo kołatanie serca — wyjdź od razu. W saunie nie ma rekordów do bicia.

3. Schładzanie stopniowo
Po saunie najpierw chwila na świeżym powietrzu, potem zimny prysznic albo basen. Polewaj się od stóp i dłoni w stronę serca. Jeśli nie masz wprawy, nie wskakuj do zimnej wody od razu po wyjściu.

4. Odpoczynek i woda
Odpoczywaj co najmniej tyle, ile trwał seans — leżak, koc, ciepła herbata. Pij wodę między wejściami. Alkohol i sauna to złe połączenie.

5. Dwa, trzy seanse wystarczą
Najlepiej 2–3 wejścia z odpoczynkiem pomiędzy. Nie saunuj na pełny żołądek ani tuż po ciężkim treningu. Po ostatnim seansie daj ciału 20–30 minut spokoju.', true, 0),
  (md5('zapiecek:a-przeciwwskazania')::uuid, md5('zapiecek:location')::uuid, 'Kiedy nie korzystać z sauny', 'Bezpieczeństwo', 'Sauna jest bezpieczna dla większości zdrowych dorosłych, ale są sytuacje, w których trzeba z niej zrezygnować albo najpierw zapytać lekarza.

Nie korzystaj z sauny, gdy:
• masz gorączkę albo ostrą infekcję,
• piłeś alkohol,
• masz świeży uraz, stłuczenie, oparzenie słoneczne albo stan zapalny skóry,
• źle się czujesz — masz zawroty głowy, osłabienie, nudności.

Zapytaj lekarza przed sauną, jeśli:
• chorujesz na serce albo masz nieustabilizowane ciśnienie (za wysokie lub za niskie),
• niedawno przeszedłeś zawał, udar albo operację,
• masz zakrzepicę, mocno nasilone żylaki albo zaburzenia krzepnięcia,
• jesteś w ciąży,
• chorujesz na padaczkę, cukrzycę z dużymi wahaniami cukru, choroby nerek albo jesteś w trakcie leczenia onkologicznego,
• przyjmujesz leki, które wpływają na ciśnienie lub tętno.

Dzieci mogą korzystać z sauny krócej, w niższej temperaturze i zawsze pod opieką dorosłego.

Jeśli w trakcie seansu poczujesz się źle — wyjdź, usiądź, schładzaj się powoli i daj znać obsłudze.

To ogólne wskazówki, nie porada medyczna. W razie wątpliwości porozmawiaj z lekarzem.', true, 1),
  (md5('zapiecek:a-ceremonia')::uuid, md5('zapiecek:location')::uuid, 'Czym jest ceremonia zapachowa (Aufguss)?', 'Ceremonie', 'Ceremonia zapachowa (z niemieckiego Aufguss — „polewanie”) to seans prowadzony przez saunamistrza. Polewa on rozgrzane kamienie wodą z olejkami eterycznymi, a potem ręcznikiem rozprowadza gorące, pachnące powietrze po saunie.

Jak to wygląda?
Ceremonia trwa zwykle 10–15 minut i ma trzy rundy. Z każdą rundą robi się goręcej — to krótkie, intensywne fale ciepła. Między rundami saunamistrz opowiada o aromatach: cytrusy, mięta, eukaliptus, lawenda, a zimą pomarańcza i goździk.

Jak się przygotować?
• Wejdź przed rozpoczęciem — w trakcie drzwi są zamknięte.
• Na pierwszą ceremonię usiądź niżej, tam jest chłodniej.
• Możesz wyjść w każdej chwili, najlepiej w przerwie między rundami.
• Po ceremonii: świeże powietrze, schłodzenie, odpoczynek i woda.

W Zapiecku ceremonie odbywają się podczas nocy saunowych i wydarzeń — terminy znajdziesz w zakładce Wydarzenia.', true, 2),
  (md5('zapiecek:a-masaz')::uuid, md5('zapiecek:location')::uuid, 'Jak przygotować się do masażu', 'Masaże', '• Przyjdź 10 minut wcześniej — spokojnie się przebierzesz i odetchniesz.
• Nie jedz ciężkiego posiłku na 1,5–2 godziny przed masażem.
• Zanim masaż się zacznie, powiedz masażyście na miejscu o wszystkim, co może mieć znaczenie, np. o urazie, ciąży albo alergii na olejki. W aplikacji nie wpisuj informacji o zdrowiu.
• W trakcie mów, jeśli ucisk jest za mocny albo za słaby. To Twój czas.
• Po masażu wypij wodę i nie planuj od razu wysiłku.
• Łączysz masaż z sauną? Najlepiej najpierw sauna, potem masaż — rozgrzane mięśnie lepiej się rozluźniają.

Zmiana planów? Odwołaj wizytę w aplikacji (Konto → Moje wizyty) najpóźniej 3 godziny przed. Później zadzwoń do nas.', true, 3)
on conflict (id) do nothing;
insert into posts (id, location_id, kind, title, body, cta_target, cta_label, published_at) values
  (md5('zapiecek:p-voucher')::uuid, md5('zapiecek:location')::uuid, 'promo', 'Masaż + wieczór w saunie we dwoje', 'Prezent, który naprawdę cieszy. Zarezerwuj masaż i zostań na wieczór w saunie — basen, ognisko, domki.', '/masaz', post_cta_label('/masaz'), null)
on conflict (id) do nothing;
commit;
