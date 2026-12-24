# Historia zmian aplikacji Sauna Zapiecek

Prostym językiem: co się zmieniło w aplikacji i kiedy. Najnowsze na górze.
Szczegóły techniczne są w `docs/24-szczegoly-techniczne.md` i w kolejnych dokumentach w `docs/`.

## 24.12.2026, wieczór: Wspólna wersja 1.2.0 opublikowana (strona, plik do pobrania i baza)

- **Baza:** migracje 0097 (Dukaty wstrzymane), 0098 (bez danych o zdrowiu) i 0099 (teksty komunikatów) są na żywo od ok. 20:25, po świeżej kopii. Wpisy niżej, które mówią „nie na żywo”, opisują stan sprzed tej chwili.
- **Treści na żywo:** opisy masaży, wydarzeń, masażysty i artykuły bez porad zdrowotnych. Zdjęte dwa zdjęcia. Jak cofnąć: `notatki-sesji\narzedzia-2026-12-24\teksty-bez-porad-cofniecie.sql`.
- **Plik dla ludzi:** APK 1.2.0 numer 8 z commita `49db8f5`, 32 MB, na stronie `/pobierz/`. Wersja 1.1.0 zaproponuje aktualizację; `min` zostaje 1.0.0, więc nikogo nie blokuje.
- **Próba na telefonie budującego przed publikacją:** ramka UWAGA, rezerwacja masażu bez pytań o zdrowie, powiadomienie, odwołanie, Panel, wysłanie zdjęcia, klienci, Plan dnia.
- **Strona:** nowe dokumenty z datą 25.12.2026, bez bonów i Dukatów, ramka na każdej podstronie.
- **Google Play:** plik AAB numer 9 z tego samego commita zlecony do budowy, jeszcze niewysłany do sklepu.
## 24.12.2026: Trzy drobne poprawki: raporty, elektronika w szatni, zapalenie świec (w kodzie, nie na telefonach ani na żywej bazie)

- **Raporty, nierozliczone wizyty:** przycisk do Planu dnia jest teraz tylko w raporcie za dziś, bo Plan zaczyna się od dziś. Przy innym zakresie jest zwykły tekst: ile wizyt czeka i gdzie je zobaczyć (właściciel na karcie klienta, recepcja przez „Znajdź klienta”).
- **„Zostaw elektronikę w szatni”** w opisie masażu nie wyłącza już rezerwacji. Elektrostymulacja, elektroterapia, elektrody i podobne dalej są tylko przez telefon. Ta sama reguła jest w aplikacji i w bazie: migracja 0098 poprawiona w miejscu, bo nie jest jeszcze na żywo.
- **Pytania w formularzu rezerwacji:** „zapalenie świec”, „zapalenie kadzidła”, „chór” i „chóralna muzyka” przechodzą. Pytania o zapalenie stawów, stan zapalny czy choroby dalej są zatrzymywane.
- **Sprawdzone lokalnie:** nowe przypadki padały na starym kodzie, teraz przechodzą. `no_health.sql` 86 z 86.
- **Poprawka po kontroli, zabiegi z prądem:** „Masaż elektroniczny”, „Elektroniczna stymulacja mięśni”, „Elektroniczny masażer karku” i „elektroniczna akupunktura” znowu są tylko przez telefon. Doszły „Masażer elektryczny” i „mikroprądy”. „Elektroniczny bilet”, „elektroniczny zamek” i „elektrolity” nie wyłączają rezerwacji. Reguła jest taka sama w aplikacji i w bazie (0098 dalej nie na żywo): 1515 tekstów, 0 różnic. `no_health.sql` 104 z 104.
- **Poprawka po kontroli, „Mój utarg” masażysty:** przycisk do Planu dnia jest tylko wtedy, gdy zakres to dzisiejszy dzień. Przy „7 dni” i „Ten miesiąc” jest zwykły tekst: dzisiejsze wizyty rozlicza się w Planie dnia, a wcześniejszych masażysta tam nie otworzy. Masażysta z rolą recepcji dostaje drogę przez „Znajdź klienta”.

## 24.12.2026: Ostatnie wzmianki o Dukatach (gałąź `bez-bonow`, nieopublikowane)

- W aplikacji 1.2 nie było już nic do usunięcia. Na stronie zostały trzy zdania „nie ma już programu lojalnościowego” w nowościach regulaminu, polityki i zasad karnetów. Teraz mówią ogólnie o zapisach, których już nie ma.
- **Zostaje celowo:** polityka prywatności i strona o usuwaniu danych wymieniają „kod polecający” i „historię punktów”, bo takie wpisy są jeszcze w bazie. Znikną razem z nimi.
- Instrukcja właściciela nie opisuje już programu lojalnościowego. Test `store-rules.test.mjs` pilnuje też strony.
- **Baza bez zmian.**

## 24.12.2026: Bony wycięte z aplikacji i strony (gałąź `bez-bonow`, nieopublikowane)

- **Po co:** Google dwa razy odrzucił aplikację. Wersja do sklepu ma być prosta, a bony wrócą, gdy Google zatwierdzi aplikację (decyzja budującego z 24.12.2026).
- **Co zniknęło:** sklep z bonami, „Moje bony”, dodawanie bonu z kodem, płacenie bonem za wizytę, cały dział Bony w Panelu i u masażysty, bony w raportach, historii i powiadomieniach pisanych w Panelu. To 9 ekranów i cały ich kod, nie sam przełącznik.
- **Karnety zostają** i działają jak dotąd. Numer konta do przelewu i włącznik „Zamawianie w aplikacji” były tylko w ustawieniach bonów, więc przeszły do Panel → Karnety → Karnety w ofercie.
- **Strona:** zasady karnetów mają nowy adres `/karnety/`. Stary `/bony-i-karnety/` od razu tam przenosi, bo jest w starszych aplikacjach i w wysłanych e-mailach. Cennik pokazuje same karnety. Bez bonów są też regulamin, polityka prywatności, reklamacje, usuwanie danych, cookies, zasady forum i strona pobierania.
- **Baza bez zmian:** tabele, funkcje i dane bonów zostały. Polityka prywatności mówi o nich jako o „zamówieniach z dawnej oferty”.
- **Stare powiadomienia i linki:** powiadomienie o bonie otwiera Konto, a stary link pokazuje „Tego ekranu nie ma”.
- **Zanim to wyjdzie do ludzi:** strona i aplikacja 1.2.0 muszą wyjść razem, bo aplikacja otwiera `/karnety/`. Telefony z wersją 1.1.0 dalej mają bony, dopóki nie dostaną nowego pliku albo właściciel nie wyłączy ich w Panelu (Funkcje aplikacji). Przed włączeniem płatności online trzeba wdrożyć funkcję `payments`, bo bierze zasady z nowego adresu.
- **Pilnuje tego test** `store-rules.test.mjs`: pada, gdy słowo o bonach wróci do aplikacji albo na stronę.
- **Kiedy wrócą:** dopiero gdy Google zatwierdzi aplikację i odpowie, jak robić bony. Wtedy nowy plik do sprawdzenia i poprawione formularze w Play Console, nigdy po cichu zwykłą aktualizacją.
- **Jak przywrócić kod:** `git revert` wszystkich zmian z gałęzi `bez-bonow` po `cde3a85`, od najnowszej. Sprawdzone 24.12.2026 na kopii: kod wrócił co do znaku. Gdy zatrzyma się na tym pliku albo na `CLAUDE.md`, zostawić nowszy tekst. Pełna wersja z bonami i Dukatami jest też na gałęzi `wydanie-1.2.0` (3ccba75). Kroki: `notatki-sesji\2026-12-24-bony-plan-usuniecia.md`.

## 24.12.2026: „UWAGA! Nie jesteśmy lekarzami” w aplikacji i na stronie (w kodzie, jeszcze nieopublikowane)

- **Po co:** klient ma zawsze widzieć, że nie jesteśmy lekarzami i nie udzielamy porad lekarskich.
- **Duża ramka „UWAGA!”:** w aplikacji na samym dole Konta, także przed zalogowaniem. Na stronie nad stopką: strona główna, cennik i pobieranie aplikacji.
- **Krótkie zdanie w aplikacji:** przy rezerwacji masażu, promocji i wydarzenia, na zakładce Masaż, w profilu masażysty, na liście bloga i pod każdym artykułem, na forum i w każdym temacie. Zostaje też wtedy, gdy właściciel wyłączy potwierdzanie zasad przy rezerwacji.
- **Strona:** to samo zdanie jest w stopce każdej podstrony i w punkcie 9 regulaminu.
- **Gdzie zmienić słowa:** w aplikacji w jednym pliku, `mobile/src/disclaimer.ts`. W Panelu celowo nie ma takiego pola. Na stronie te same słowa są wpisane w plikach, a test `disclaimer.test.mjs` pada, gdy się rozjadą albo gdy zastrzeżenie zniknie z któregoś miejsca.
- **Artykuł „Kiedy nie korzystać z sauny”:** z wersji startowej zniknęło zdanie „To ogólne wskazówki, nie porada medyczna”, bo aplikacja dopisuje teraz swoje. W artykule na żywo to zdanie zostaje, dopóki ktoś nie usunie go w Panelu.
- **Strona pobierania:** szablon w `tools/site-download.mjs` mówił jeszcze o Dukatach. Teraz zgadza się ze stroną, więc następne wydanie ich nie przywróci.

## 24.12.2026: Strona dopasowana do wersji bez Dukatów i bez pytań o zdrowie (gałąź `sklep-dokumenty`, nieopublikowana)

- **Po co:** Google porównuje stronę, formularze i aplikację. Strona ma mówić to samo co wersja do sklepu.
- **Dukaty:** nie ma ich już na żadnej stronie (decyzja budującego z 24.12.2026). Z regulaminu zniknął punkt 11, a dalsze mają numer o jeden mniejszy. Polityka mówi tylko o historii punktów z wcześniejszych wersji, bo te wpisy są jeszcze w bazie.
- **Zdrowie:** aplikacja o nie nie pyta. O przeciwwskazaniach rozmawiamy na miejscu albo przez telefon. Polityka uczciwie opisuje starsze uwagi i starszą wersję aplikacji.
- **Zmienione strony:** polityka prywatności, regulamin, bony i karnety, pobierz, reklamacje, usuwanie danych, zasady forum.
- **Zmiany regulaminu (punkt 14):** drobne i korzystne działają od dnia publikacji. Te, które coś klientowi odbierają, nadal ogłaszamy 14 dni wcześniej. Tę wersję wprowadzamy od razu, bo w aplikacji są na razie tylko konta testowe (decyzja budującego z 24.12.2026).
- **Data dokumentów:** 25 grudnia 2026, planowany dzień publikacji strony. Jest na sześciu stronach i w `DOCS_VERSION` w `mobile/src/config.ts`. Gdy publikacja się przesunie, trzeba zmienić oba miejsca.

## 24.12.2026: Wersja do Google Play bez Dukatów i bez pytań o zdrowie (gałąź `sklep-bez-dukatow`, nie na telefonach)

- **Po co:** Google odrzucił dziś aplikację dwa razy, bo formularz mówi co innego niż aplikacja. Aplikacja ma teraz być dokładnie tym, co wpisujemy: rezerwacje sauny, wydarzeń i masaży.
- **Dukaty:** nie ma ich na żadnym ekranie, u klienta, masażysty ani w Panelu. Zniknęły też pieczątki, karta wizyt i polecenia. Zebrane punkty zostają w bazie, a cały kod w historii projektu, więc nic nie przepadło. Bony i karnety zostają.
- **Zdrowie:** aplikacja nie zadaje ani jednego pytania o zdrowie. Zamiast „Nie mam przeciwwskazań” klient zaznacza, że zna zasady bezpieczeństwa. Przy uwagach stoi, że o zdrowiu ma powiedzieć masażyście na miejscu. W Panelu nie da się dodać takiego pytania do formularza, także potocznie i z literówką.
- **Zabiegi z prądem i ultradźwiękami:** tylko przez telefon. Aplikacja poznaje je po nazwie i po opisie.
- **Raporty:** wrócił udział masażystów w bonach i karnetach. Był na skasowanym ekranie programu.
- **Baza, migracja 0097 (przygotowana, nie na żywo):** jeden znacznik blokuje Dukaty. Bez niego nowy albo przywrócony masażysta ma program włączony od razu, a nowa aplikacja nie ma przycisku, żeby go wyłączyć. Stara aplikacja też już go nie włączy. Cofnięcie: `supabase/rollback/0097_cofnij.sql`.
- **Uwaga przy wysyłce:** aktualizacje na kanały `production` i `store` muszą iść z tego kodu. Aktualizacja ze starszego przywróci Dukaty i pytanie o zdrowie, także w wersji ze sklepu.
- **Dokumenty na stronie** czekają na gałęzi `sklep-dokumenty` na wybór daty.

## 24.12.2026: Baza bez danych o zdrowiu, zabieg z prądem tylko przez telefon (migracja 0098, nie na żywo)

- **Po co:** aplikacja nie pyta o zdrowie, masażysta rozmawia o tym z klientem na miejscu. Baza ma do tego pasować.
- **Tabela na alergie i przeciwwskazania znika.** Była pusta i nic z niej nie korzystało. Gdyby ktoś coś w niej zapisał, migracja sama się zatrzyma i niczego nie zmieni.
- **Zabiegu z prądem, impulsami albo ultradźwiękami klient nie zarezerwuje sam**, także ze starszej aplikacji i w promocji. Zobaczy: „Ten zabieg umówisz przez telefon. Zadzwoń do nas, znajdziemy termin.” Baza poznaje taki zabieg po tych samych słowach co aplikacja: w nazwie, krótkim opisie, pełnym opisie i własnym opisie masażysty.
- **Obsługa wpisuje taki zabieg ręcznie jak dawniej:** właściciel, recepcja i masażysta w swoim grafiku. Wizyty już umówione zostają.
- **Teraz nikt nie zauważy różnicy:** wszystkie takie zabiegi są w cenniku ukryte. Zasada zadziała, gdy któryś zostanie pokazany.
- **Sprawdzone lokalnie:** nowy test `supabase/tests/no_health.sql` 75 z 75 (bez migracji 54 punkty padają), wgranie, cofnięcie i ponowne wgranie dają bazę identyczną co do linii. Cofnięcie: `supabase/rollback/0098_cofnij.sql`.

## 24.12.2026, 16:18: Baza 0092–0096 wgrana na żywo

- **Co działa od teraz, bez aktualizacji telefonów:** kto wyłączył „Wiadomości od Zapiecka”, nie dostanie promocji. W powiadomieniach o wizycie jest samo „Masaż”, bez nazwy zabiegu. Uwagi klienta są osobno od notatek obsługi i kasują się same 30 dni po wizycie. Gdy odwołamy wydarzenie z pakietu, masaż zostaje, a klient dostaje wiadomość. Zanim aplikacja sama zablokuje komuś rezerwacje, wyśle ostrzeżenie.
- **Co czeka na nową aplikację:** rola „Recepcja / Menedżer” (do tego czasu nikomu jej nie nadawać), przycisk „Usuń uwagi”, pytanie o wizytę przed końcem 14 dni na zwrot, ostrzeżenie i powód blokady wpisywane przez właściciela oraz powody decyzji na forum. Opisy są we wpisach niżej. Dopisek „nie na żywo” dotyczy w nich już tylko ekranów i strony.
- **Uważaj do czasu aktualizacji telefonów:** stara aplikacja mówi właścicielowi, że odwołanie wydarzenia odwoła też masaż z pakietu, a masaż zostaje.
- **Przebieg:** 8 kroków między 16:04 a 16:18, wszystkie weszły. Kopia `zapiecek-baza-2026-12-24-1613` ze statusem „ok”, zrobiona przed krokiem 6, jedynym, który przepisuje dane.
- **Kontrola:** po każdym kroku żywa baza była co do znaku taka jak na próbie. Na końcu: funkcje 692 `0d4aa62e`, kolumny 741 `866320b6`, ograniczenia, indeksy i reguły 796 `98a86747`, wyzwalacze 58 `7d8a867f`. Wszystkie dotychczasowe notatki do rezerwacji są przepisane, żadna nie zginęła.
- **Cofnięcie:** najpierw telefony, jeśli nowa aplikacja już wyszła, potem pliki z `supabase/rollback` od 0096 do 0092.

## 24.12.2026: Strona, regulamin bez zmian i nowa polityka (w kodzie, jeszcze nieopublikowane)

- **Regulamin** jest znowu słowo w słowo taki jak na żywej stronie. Jedno zdanie o usuwaniu uwag czeka na jego następną wersję, zapisane w `docs/22-platnosci-online.md`.
- **Polityka prywatności** mówi na górze, co jest nowe: rola Recepcja / Menedżer, „Dodaj do kalendarza”, usuwanie uwag oraz ostrzeżenia i powody blokad. Datą będzie dzień publikacji strony. Dziś jest wpisany 24 grudnia 2026, do zmiany w jednym miejscu, w wierszu pod tytułem strony. Zasady forum też mają nową treść, więc dostały tę samą datę.

## 24.12.2026: Mniejszy plik na Androida (w kodzie, działa od następnego zbudowanego pliku)

- **Po co:** plik 1.2.0 numer 6 ma 56,4 mln bajtów, a miejsce, z którego klienci go pobierają, przyjmuje najwyżej 52,4 mln. Najwięcej urosły grafiki ekranu startowego.
- **Co teraz:** biblioteki w środku pliku są spakowane (oficjalne ustawienie Expo `useLegacyPackaging` w `mobile/app.json`). Z wyliczenia plik będzie miał około 32–33 mln bajtów, czyli pobierze się też szybciej.
- **Bez zmian:** ekran startowy (te same grafiki co do bajta), ikona, starsze telefony 32-bitowe, numer wersji i iPhone.
- **Dlaczego nie samo zmniejszenie grafik:** mandala ma tyle szczegółów, że w dobrej jakości plik miałby ok. 52,2 mln bajtów, czyli prawie bez zapasu.
- **Do sprawdzenia na telefonie:** instalacja w miejsce starej wersji i czas startu. Telefon rozpakowuje biblioteki przy instalacji, a według dokumentacji Androida niespakowane wczytują się szybciej.

## 24.12.2026: Bramka na GitHubie znowu przechodzi (same testy, aplikacja bez zmian)

- **Co było:** po pushu Bramka na GitHubie padała na dwóch testach wolnych godzin masażu. Testy liczyły godziny w strefie komputera, a serwer GitHuba nie jest ustawiony na czas polski. Aplikacja liczy dobrze.
- **Co teraz:** oba testy mają ustawiony czas polski, a bramka na komputerze puszcza każdy test od razu w czasie polskim i w czasie serwera (UTC). Taki błąd wyjdzie więc przed pushem. Bramka trwa około 10 sekund dłużej.

## 24.12.2026: przycisk „Dodaj do kalendarza” dla klienta (w kodzie, jeszcze nie na żywo)

Klient może wpisać swój termin do własnego kalendarza. Przycisk otwiera Kalendarz Google z gotowym wpisem, a klient sam go zapisuje.

- **Gdzie:** Konto → Moje wizyty, przy każdej potwierdzonej wizycie, która jest dopiero przed nami. Pakiet ma osobny przycisk przy każdej części, bo mają różne godziny. Wynajem ma go dopiero po zatwierdzeniu. Na telefonie przycisk jest też w okienku po rezerwacji masażu, wydarzenia i promocji. Przy pakiecie z dwóch części okienko prowadzi do Konta.
- **Co jest we wpisie:** samo „Masaż” bez rodzaju (albo nazwa wydarzenia, „Wieczór w saunie”, „Wynajem na wyłączność”), nazwa i adres sauny, początek i koniec oraz zdanie „Zmiany i odwołanie w aplikacji Sauna Zapiecek”. Nie ma imion, telefonu, ceny, uwag ani niczego o zdrowiu.
- **Godziny** zgadzają się także po zmianie czasu i na telefonie ustawionym na inny kraj.
- **Ważne dla klienta:** wpis nie zmieni się sam po odwołaniu albo zmianie terminu. Mówi o tym zdanie pod wizytami i w okienku.
- **Bez przycisku:** wizyty minione, odwołane i czekające na potwierdzenie.
- **Czego nie ma:** plik .ics i kalendarz Apple. Do tego trzeba biblioteki w telefonie i nowej wersji aplikacji.
- **Okienko po rezerwacji** (poprawka po przeglądzie) szuka nowej wizyty po jej numerze. Wcześniej, gdy klient miał już inną wizytę o tej samej porze, przycisk mógł otworzyć tę starą.
- **Polityka prywatności:** nowe dwa zdania o tym, co dostaje Google po dotknięciu przycisku. Strona nieopublikowana, data „Obowiązuje od” bez zmian.
- **Do wgrania za zgodą:** ekrany z następną aktualizacją telefonów, polityka razem z publikacją strony. Baza bez zmian.

## 24.12.2026: Kalendarz masażysty, „Działa” tylko z prawem zapisu (w kodzie, funkcja jeszcze niewdrożona)

Gdy masażysta dał robotowi samo prawo do odczytu, aplikacja przez większość czasu pokazywała „Działa”, choć jego wizyty nie trafiały do Google. Udany odczyt zajętych godzin, co kilka minut, zakrywał błąd zapisu.

- **Teraz:** przy każdym odczycie funkcja `calendar-sync` sprawdza też, jakie prawo ma robot. Przy samym odczycie masażysta widzi „Robot nie ma prawa zapisu” z podpowiedzią, co wybrać.
- **Zajęte godziny** z jego kalendarza dalej blokują rezerwacje.
- **Po poprawieniu uprawnień** komunikat znika sam, przy następnym odczycie (do ok. 5 minut). Zaległe wizyty dochodzą w ciągu godziny.
- **Testy:** `calendar-sync.test.mjs` 28, `google_calendar.sql` 52. Osiem kolejnych kroków odtworzonych na lokalnej bazie z udawanym Google: przed poprawką stan przeskakiwał między „Działa” i „brak dostępu”, po poprawce jest stały.
- **Do wdrożenia za zgodą:** ta sama funkcja `calendar-sync`, razem z poprawką limitu niżej. Bez zmian w bazie.

## 24.12.2026: Kalendarz Google, chwilowy limit to nie „brak dostępu” (w kodzie, funkcja jeszcze niewdrożona)

Przy pierwszym podłączeniu kalendarza właściciela Google przyjęło siedem wpisów, a przy ósmym chwilowo przyhamowało. Aplikacja pokazała wtedy „Robot nie ma prawa zapisu”, choć wszystko działało i kolejne próby same to naprawiały.

- **Chwilowy limit:** funkcja `calendar-sync` rozpoznaje go po powodzie podanym przez Google, czeka 1, 2 i 4 sekundy i próbuje jeszcze raz. Gdy to nie pomoże, reszta zmian zostaje w kolejce i idzie z następną paczką. Właściciel dalej widzi „Działa”.
- **Prawdziwy brak uprawnień** pokazuje się tak jak dotąd.
- **Dłuższy limit użycia:** zamiast „brak dostępu” jest spokojne „Google wstrzymał na jakiś czas zmiany w kalendarzu. Ponowimy sami”.
- **Mniej okazji do limitu:** do jednego kalendarza funkcja zapisuje po kolei, z krótką przerwą, a nie cztery wpisy naraz. Całość trwa najwyżej ok. 40 sekund, bo baza czeka na odpowiedź minutę.
- **Jeden zły wpis** nie zmienia już stanu całego kalendarza, jeśli inne z tej samej paczki weszły.
- **Przy okazji:** z paczki większej niż 60 zmian nadwyżka przepadała po cichu. Teraz zostaje w kolejce.
- **Testy:** `calendar-sync.test.mjs` 26 (12 nowych, na starym kodzie 9 z nich nie przechodziło), `google_calendar.sql` 49. Dzisiejsze zdarzenie odtworzone na lokalnej bazie z udawanym Google: stara funkcja „brak dostępu”, nowa „Działa”, na końcu komplet 25 wpisów.
- **Do wdrożenia za zgodą:** sama funkcja `calendar-sync`. Baza, sekrety i telefony bez zmian. Cofnięcie: wdrożyć poprzednią wersję funkcji.

## 24.12.2026: Kalendarz Google, nowe kroki udostępniania (w kodzie, jeszcze nie na żywo)

Google zmieniło nazwy na ekranie udostępniania, więc nasza instrukcja prowadziła do przycisków, których już nie ma.

- **Nowe kroki:** „Moje kalendarze” → trzy kropki przy swoim kalendarzu → „Ustawienia i udostępnianie” → „Udostępnione dla” → „Dodaj osoby i grupy” → adres robota → „Wprowadzanie zmian i wyświetlanie szczegółów wydarzeń” → „Wyślij”. Nazwy są z pomocy Google.
- **Gdzie:** Panel → Kalendarz Google, „Mój kalendarz Google” u masażysty, wiadomość z adresem robota, `docs/13-kalendarz-google.md` i komunikaty błędów w funkcji `calendar-sync`.
- **Nowe zdanie w Panelu:** kalendarz właściciela jest tylko kopią z aplikacji, a wpis dodany w nim ręcznie nie blokuje wynajmu ani masaży. Blokują tylko zajęte godziny z kalendarza masażysty.
- **Do wgrania za zgodą:** ekrany z następną aktualizacją telefonów, komunikaty błędów po wdrożeniu funkcji `calendar-sync`. Kolejność dowolna, baza bez zmian. Bez wdrożenia funkcji komunikat błędu dalej podaje starą nazwę uprawnienia.

## 24.12.2026: recepcja razem z poprawkami do regulaminu (0096, w kodzie, jeszcze nie na żywo)

Gałąź `recepcja-menedzer` ma teraz jedno i drugie: rolę „Recepcja / Menedżer” (0094) i zmiany z `braki-przed-oddaniem` (0095). Nowa migracja 0096 mówi, co z tych drugich wolno recepcji.

- **Recepcja może:** przeczytać osobno uwagi klienta i notatkę obsługi, napisać notatkę i odwołać jedną część pakietu, gdy to my odwołujemy. Klient zawsze dostaje wtedy wiadomość, a właściciel zadanie, żeby go zapytać i ustalić cenę.
- **Ukryte telefony:** gdy przełącznik „Widzi telefony klientów” jest wyłączony, numery i e-maile są zakryte także w uwagach i w notatce. Notatki z ukrytym numerem recepcja nie poprawi, więc nie da się go skasować przez pomyłkę. Dotyczy to też numeru wpisanego w imię.
- **Skopiowane „(telefon ukryty)”** (poprawka po przeglądzie): gdy recepcja wkleiła te słowa do pustej notatki albo pustego imienia, aplikacja mówiła „Zapisano”, a tekst przepadał. Teraz wychodzi komunikat, żeby usunąć te słowa i zapisać jeszcze raz. Tak samo przy „(e-mail ukryty)” i w nazwie wynajmu.
- **Recepcja nie może:** usunąć uwag klienta (nie da się tego cofnąć, więc nie widzi tego przycisku), decydować o wpisach na forum, ostrzec ani zablokować klienta, wpisać najniższej ceny promocji, dodać własnego dopisku do odwołania ani odwołać części własnego pakietu.
- **Zmiana wobec 0094:** wizyty, która się skończyła, recepcja już w ogóle nie zmieni. Wcześniej mogła poprawić w niej imię, notatkę i rodzaj masażu, a inny masaż to inna kwota do zapłaty. Rozliczyć ją może jak dotąd. Przyciski zmiany znikają po końcu wizyty i wydarzenia.
- **Historia zmian** zapisuje, że ktoś zmienił notatkę albo usunął uwagi klienta, ale nigdy ich treść. Kasowanie uwag po 30 dniach robi baza sama i nie zostawia wpisu. Gdy recepcja odwoła część pakietu, w historii jest też nowa cena drugiej części: wylicza ją baza, nie ta osoba.
- **Testy:** 78 plików SQL, 4111 sprawdzeń, jeden znany wyjątek tego komputera („duplikat nazwy”). Nowy `supabase/tests/reception_remarks.sql` ma 82 sprawdzenia, bez 0096 nie przechodzą 44 z nich. `reception_role.sql`: 184. Pełna bramka przeszła, a plan dnia i karta rezerwacji są przeklikane na lokalnej bazie jako recepcja (z telefonami i bez) i jako właściciel.
- **Kolejność wgrania:** 0092, 0093, 0094, 0095, 0096, potem telefony, na końcu strona. Rolę nadawać dopiero po 0096.
- **Cofnięcie:** `supabase/rollback/0096_cofnij.sql`, wypróbowane lokalnie, baza wraca do stanu sprzed 0096 co do znaku. Zawsze przed cofnięciem 0095 albo 0094.

## 24.12.2026: rola „Recepcja / Menedżer” (0094, w kodzie, jeszcze nie na żywo)

Partia 13 z `docs/21-edycja-na-maxa.md`: ktoś pomaga w recepcji i nie potrzebuje do tego konta właściciela.

- **Właściciel:** Panel → Treści i wygląd → „Recepcja / Menedżer”. Zaprasza adresem e-mail konta Google, przy każdej osobie ma trzy przełączniki (widzi telefony klientów, może cofać rozliczenia, widzi raporty) i przycisk „Odbierz dostęp”, który działa od razu. Na początku wszystkie trzy są wyłączone. Aplikacja nie wysyła zaproszenia mailem, trzeba powiedzieć tej osobie samemu.
- **Ta osoba może:** wpisać, przenieść i odwołać rezerwację, rozliczyć wizytę na miejscu, sprzedać i przyjąć bon albo karnet, znaleźć klienta i jego wizyty, zobaczyć i dopisać gości wydarzenia, odpowiedzieć na zapytanie o wynajem i zablokować termin.
- **Nie może:** zmieniać cen, oferty, wyglądu i tekstów, robić zwrotów, ruszać płatności online, pisać do klientów ani dawać ról. Pilnuje tego baza, nie ekran. Wpisanie adresu zamkniętego ekranu nic nie da.
- **Zabezpieczenia przed nadużyciem:** rozlicza dokładnie kwotę do zapłaty, nie obsługuje własnych wizyt, bonów, karnetów i wynajmów, nie przyjmie cudzego bonu na swoje konto, nie przeniesie wizyty, która już była, a po 20 błędnych kodach bonu czeka godzinę. Cały obiekt zablokuje dopiero, gdy właściciel wpisze cenę.
- **Historia zmian** (tylko dla właściciela): kto i kiedy zmienił rezerwację, rozliczenie, bon, karnet albo wynajem. Jest na osobnym ekranie, przy osobie i na dole rezerwacji, bonu, karnetu i wynajmu. Bez imion i telefonów klientów w samym zapisie.
- **Stara aplikacja 1.1.0** działa z nową bazą bez zmian. Osoba z tą rolą widzi w niej tylko to, co klient.
- **Strona:** w polityce prywatności i w „Usuwaniu danych” jest gotowy tekst o tej roli. Nieopublikowany, data na stronie bez zmian.
- Niezależny przegląd na przekór znalazł 15 sposobów obejścia uprawnień. Wszystkie są zamknięte i mają test.
- Testy: 70 plików SQL, 3846 sprawdzeń, jeden znany wyjątek tego komputera („duplikat nazwy”), nowy `supabase/tests/reception_role.sql` (183 sprawdzenia, bez 0094 pada). Cofnięcie: `supabase/rollback/0094_cofnij.sql`, sprawdzone, że baza wraca dokładnie do stanu sprzed 0094.
- Do wgrania po zgodzie, po kolei: 0092–0096, potem aktualizacja telefonów (wpis wyżej).

## 24.12.2026: to, co obiecują regulamin i polityka, a czego aplikacja nie robiła (baza 0095, gotowa w kodzie, nie na żywo)

Gałąź `braki-przed-oddaniem`. Nic nie jest wgrane, wysłane ani opublikowane.

- **Forum:** autor ukrytego wpisu i osoba z blokadą dostają wiadomość z powodem i z tym, jak się odwołać. Kto zgłosił wpis, dostaje odpowiedź, także wtedy, gdy wpis zostaje. Właściciel wybiera powód na nowym ekranie „Decyzja”. Wpis, który autor sam usunął, nie wraca już na forum, gdy obsługa zamyka stare zgłoszenie.
- **Uwagi do wizyty:** uwagi klienta są osobno od notatek obsługi i dopisku o bonie. Klient ma w Koncie „Usuń uwagi”, a 30 dni po wizycie baza kasuje je sama. Wszystko, co było zapisane do tej pory, trafia do notatek obsługi, bo nie da się odróżnić, kto to pisał. Tych starszych uwag klient nie zobaczy w Koncie i nie skasują się same. Gdy obsługa poprawia notatkę w starej aplikacji, baza sama oddziela od niej uwagi klienta. Jeden wyjątek: jeśli klient usunie uwagi, kiedy ktoś ma już otwarty stary formularz, zapis z tego formularza wpisze je do notatki obsługi.
- **Pakiet:** gdy to my odwołujemy jedną część, druga zostaje. Klient dostaje wiadomość, że może z niej skorzystać albo odwołać ją bez kosztów, a w „Do zrobienia” pojawia się zadanie, żeby go zapytać. Przy pakiecie z bonu zadanie podaje numer bonu i kwotę za saunę. Dotyczy też odwołanego wydarzenia. Gdy bez internetu nie da się sprawdzić, czy to pakiet, aplikacja mówi o tym i niczego nie odwołuje. Gdy rezygnuje klient, znikają obie części, jak dotąd.
- **Blokada rezerwacji:** przed blokadą jest ostrzeżenie, a blokada wysyła klientowi powód, który właściciel wpisuje w osobnym polu. Prywatna uwaga właściciela nie wychodzi do klienta. Automat ostrzega o jedną nieobecność przed progiem i nie zablokuje nikogo, kto nie dostał ostrzeżenia. Cofnięcie nieobecności zaznaczonej przez pomyłkę cofa też ostrzeżenie automatu. Późne odwołania same nie blokują, właściciel może za nie wysłać ostrzeżenie.
- **Zdrowie:** w powiadomieniach i w kalendarzu Google jest samo „Masaż”, bez nazwy zabiegu. W aplikacji pełna nazwa zostaje, a dopisek obsługi do klienta wychodzi tak, jak został napisany. Przy notatkach obsługi jest zdanie „Nie wpisuj informacji o zdrowiu bez zgody klienta”.
- **Promocje:** przy cenie jest pole „Najniższa cena z 30 dni”, a klient widzi ją obok obniżonej. Baza nie ma historii cen, więc wpisuje ją ten, kto ustawia promocję. Przy obniżce samego masażu aplikacja przypomina o pustym polu.
- **Bon:** nic nie trzeba było dodawać. Zasady bonu, 14 dni na rezygnację i odnośniki są nad przyciskiem od 23.12.
- **Z audytu Google Play, forum:** „Zgłoś” jest też pod tematami i odpowiedziami Zapiecka, a przy kratce „Znam i akceptuję zasady forum” i pod „Zasady forum” jest link do pełnych zasad na stronie. Wpis Zapiecka zgłoszony przez trzy osoby chowa się sam jak każdy inny, właściciel przywraca go jednym dotknięciem. Przy takim wpisie nie ma „Zablokuj autora”, a „Ukryj” działa od razu, bez pytania o powód.
- **Z audytu Google Play, stałe godziny masażysty:** liczone są w czasie polskim także wtedy, gdy telefon jest ustawiony na inny kraj. Wcześniej taki telefon pokazywał godziny, których baza nie przyjmowała. „Mój grafik” pokazuje je tak samo. Dziś nikt nie ma stałych godzin, więc nikomu to nie przeszkadzało.
- **Z audytu Google Play, kalendarz Google:** po usunięciu konta miniona wizyta zostaje w kalendarzu bez imienia i telefonu. Dotyczy tylko wizyt, które już tam są: stare wizyty nie pojawią się w nim na nowo. Do kalendarza, który ktoś wcześniej odłączył, aplikacja nie ma dostępu, więc strona mówi o tym wprost. Kalendarz nie jest dziś podłączony.
- **Strona:** poprawione teksty w `site/` (regulamin, polityka prywatności, zasady forum, usuwanie danych). Adres IP z zakładania konta ma teraz podany czas: około 7 dni (tak działa baza od 0089), a polityka mówi też o adresie IP, który system logowania trzyma do wylogowania. Bez nowej daty, datę poda budujący. Publikować dopiero razem z bazą i aplikacją.
- **Rola „Recepcja / Menedżer” (0094):** nowe funkcje tej zmiany działają dla właściciela, klienta i masażysty. Dostęp dla recepcji dodaje 0096 (wpis wyżej).
- **Kolejność wgrania:** 0092, 0093, 0094, 0095, 0096, dopiero potem aplikacja i strona. Stara aplikacja działa z nową bazą.
- **Zaraz przed wgraniem** zajrzyj, ile jest uwag wpisanych przez klientów: `select count(*) from bookings where notes is not null and source = 'app' and client_id is not null`. Trafią do notatek obsługi.
- **Cofnięcie:** `supabase/rollback/0095_cofnij.sql`, wypróbowane lokalnie, odtwarza funkcje i wyzwalacze co do znaku. Najpierw cofnij aplikację, bo nowe ekrany wołają nowe funkcje.

## 24.12.2026, 11:02: aktualizacja dla wersji 1.2.0 (tylko telefon budującego)

- Trzy rzeczy: oczko przy haśle, odstęp w przyciskach z długim napisem i ponowne ustawianie koloru dolnych przycisków telefonu.
- Grupa `5a82362b-fe7c-4480-a120-6026723fe39b`, kanał `preview`, wersja 1.2.0, gałąź `wersja-1.2.0` (`394f12f`). Klienci z 1.1.0 mają bez zmian grupę z 09:12 i dostaną oczko oraz odstęp dopiero z następną aktualizacją dla 1.1.0.
- To pierwsza aktualizacja dla 1.2.0, więc cofnięcie (`update:rollback` tej grupy) wraca do kodu z pliku numer 6.
- Plik do Google Play (numer 5) ma kanał `store`, który nie jest jeszcze podpięty: tych poprawek nie dostanie bez osobnej zgody.

## 24.12.2026: oczko przy haśle (na telefonie budującego)

- Uwaga budującego: przy wpisywaniu hasła było widać tylko kropki. Teraz po prawej stronie pola jest oczko: pokazuje wpisane hasło i zakrywa je z powrotem. Jest przy logowaniu, zakładaniu konta, ustawianiu nowego hasła i w Koncie. Na początku hasło jest zawsze zakryte.

## 24.12.2026: wersja 1.2.0, przyciski telefonu na dole i odstęp w długich przyciskach (w kodzie, jeszcze nie na telefonach)

- Po pierwszym logowaniu przez Google przyciski telefonu na samym dole były białe na białym tle. Po ponownym otwarciu aplikacji były już szare i czytelne (zrzuty budującego z 10:27 i 10:35).
- Po drugim logowaniu przez Google (10:50) błąd się nie powtórzył, więc przyczyna nie jest potwierdzona. Możliwa: Android czasem tworzy okno od nowa, a biblioteka paska pamięta, że kolor już ustawiła, i nie robi tego drugi raz. Teraz aplikacja ustawia kolor bezpośrednio i powtarza to przy każdym powrocie na ekran.
- Napis w kilku liniach nie dotyka już ramki przycisku.
- Dotyczy tylko wersji 1.2.0. Wystarczy zwykła aktualizacja, bez nowego pliku.

## 24.12.2026: odstęp w przyciskach z długim napisem (w kodzie, jeszcze nie na telefonach)

- Zrzut budującego z 1.2.0, ekran Konto: w przyciskach promocji napis w dwóch i trzech liniach dotykał ramki. Teraz nad i pod napisem jest odstęp, u klienta i w Panelu. Krótkie przyciski wyglądają jak dotąd.
- Na tym samym zrzucie przyciski telefonu na samym dole były białe na białym tle, tylko zaraz po pierwszym logowaniu przez Google. Po ponownym otwarciu aplikacji i po drugim logowaniu przez Google (10:50) były już czytelne. Dotyczy tylko 1.2.0, poprawka jest na gałęzi `wersja-1.2.0`.

## 24.12.2026, 10:14: plik 1.2.0 na telefon budującego

- Plik do instalacji z linku, tylko do próby 1.2.0 przed testem zamkniętym w Google Play: wersja 1.2.0, numer 6, gałąź `wersja-1.2.0` (`07ce327`), build `15909c45-8cc1-4df8-a2f0-7111f26d0d24`, kanał `preview`. Ten sam podpis co 1.1.0, więc instaluje się na starą aplikację.
- Telefon z 1.2.0 nie dostaje już aktualizacji wysyłanych dla 1.1.0. Poprawki dla niego trzeba wysłać osobno z gałęzi `wersja-1.2.0`.
- Następny plik do sklepu będzie miał numer co najmniej 7. Na stronie `/pobierz/` nic się nie zmieniło.

## 24.12.2026, 09:52 — Wersja 1.2.0: nowy plik do Google Play, z ekranami z 09:12

- **Po co drugi plik:** poprzedni (numer 4, z 03:35) powstał przed nowymi ekranami. Ten ma dokładnie te same ekrany co telefony z wersją 1.1.0, a do tego pasek z przyciskami telefonu w kolorach aplikacji.
- Plik AAB, wersja 1.2.0, numer 5, profil `production`, commit `6ce7453` (build `0ef2936d-0d28-44d5-8e8c-4a4559a592b6`). Kopia: `apk\zapiecek-1.2.0-5-2026-12-24-google-play.aab` w folderze nadrzędnym. Pełna bramka `--strict-deps` PASS przed budowaniem.
- **Sprawdzone w samym pliku** tak jak poprzedni, wynik ten sam: API 36, bez identyfikatora reklamowego, aparatu, mikrofonu, lokalizacji i kontaktów, biblioteki gotowe na pamięć 16 KB, bez kluczy tajnych, kanał `store`, raporty o awariach bez zgody wyłączone, ten sam klucz podpisu. W porównaniu z numerem 4 zmienił się tylko kod ekranów, numer i podpis; nowe napisy są, a „zapisz się na listę” i „masażysta oddzwoni” zniknęły.
- Wgrywa go budujący. Pliku z numerem 4 już nie używamy; gdyby był wgrany, numer 5 go zastąpi.

## 24.12.2026 — Wizyta przed końcem 14 dni na zwrot: pytanie i zapis (0092, w kodzie, jeszcze nie na żywo)

Zasady na stronie obiecywały to pytanie, a aplikacja go nie zadawała. Bez niego klient mógłby wykorzystać bon albo karnet i jeszcze zażądać zwrotu całości.

- **Klient:** gdy płaci bonem albo karnetem zamówionym w aplikacji, a wizyta wypada przed końcem 14 dni od zapłaty, potwierdza, że chce skorzystać wcześniej i wie, że po pełnym wykonaniu usługi nie może już odstąpić od umowy. Aplikacja pyta raz na każdy bon i karnet. „Nie” niczego nie rezerwuje i niczego nie pobiera. Przy pakiecie z promocji liczy się jego wcześniejsza część, na przykład sauna, nawet gdy masaż jest później.
- **Przycisk nie zawiesza się po zamkniętym pytaniu:** Android pokazuje jedno okienko naraz, więc nowe (na przykład „Nowa wersja aplikacji”) zamyka poprzednie bez odpowiedzi. Aplikacja liczy to teraz jak „Nie”. Wcześniej przycisk czekał bez końca, także w Koncie.
- **Nie pyta** przy bonie i karnecie sprzedanym na miejscu, przy nagrodzie z karty wizyt i przy wizycie po tych 14 dniach.
- **Gdy ostatni dzień wypada w sobotę, niedzielę albo święto,** czas na zwrot trwa do najbliższego dnia roboczego. Tak liczy kodeks cywilny i tak liczy baza.
- **Właściciel:** Panel → bon lub karnet pokazuje, kiedy klient potwierdził.
- **Czego nie obejmuje:** wizyty, którą właściciel sam dopisze albo rozliczy w recepcji, oraz bonu i karnetu sprzedanego przez telefon i wpisanego w Panelu (kupujący też ma wtedy 14 dni, ale baza nie odróżnia go od kupującego na miejscu). Tam trzeba zapytać klienta osobiście.
- **Baza `0092_early_use_consent.sql`:** data `early_consent_at` przy bonie i karnecie, funkcja `confirm_early_use`, w danych dla klienta `earlyUntil` (do kiedy pytać), dla właściciela `earlyAt`. Święta, także Wielkanoc i Boże Ciało, liczy sama (`is_day_off`). 0088–0090 są już na żywo, więc można wgrywać. Stara aplikacja działa dalej, tylko nie pyta. Cofnięcie: `supabase/rollback/0092_cofnij.sql`; zapisanych potwierdzeń nie kasuje. Wgranie i cofnięcie 0092 i 0093, w obu kolejnościach, wypróbowane 24.12 na lokalnej bazie w stanie takim jak żywa: zgodne co do znaku.
- **Polityka prywatności** wymienia tę datę wśród zapisywanych danych. Strona jeszcze nieopublikowana.

## 24.12.2026, 09:12 — Nowe ekrany i czytelny Panel na telefonach

- **Co weszło:** dwa wpisy niżej z 24.12 (04:00 „Aplikacja mówi to samo co regulamin” i 02:55 „Panel: widoczna godzina i bateria”) oraz poprawki z niezależnego przeglądu zrobionego tuż przed wysyłką.
- **Poprawki z przeglądu:** osoba z przeciwwskazaniem do zabiegu z prądem ma zapytać lekarza, a nie od razu brać zwykły masaż (tak mówi regulamin). Usuwanie konta ostrzega też o bonie i wejściu z karnetu za przyszłą wizytę, bo po jej odwołaniu wracają, a gdy lista jeszcze się wczytuje, mówi, że nie sprawdziło. Przy wydarzeniu i masażu bez ceny nie ma już słów, że wpłata przepadnie. „Ekran główny” i „Opis sauny” w Panelu mają jasny nagłówek i polski tytuł. Długi napis na przycisku jest na środku także w dwóch liniach.
- **Aktualizacja na telefony (OTA)**, za zgodą budującego, na kanał `preview`, wersja 1.1.0, commit `094de7e`, po pełnej bramce PASS i obejrzeniu ekranów w przeglądarce. Grupa: 41e94fce-444e-4267-ac34-2a8d40cc0e4b; poprzednia: f06caf49-69f4-457f-b4eb-2c41cc0b7b69. Po wysłaniu pobrana tak, jak robi to telefon: zgodna co do bajta, razem z obrazkami.
- **Awaria** = aplikacja się nie otwiera albo klient nie może zarezerwować masażu, promocji lub wydarzenia → `npx eas-cli@latest update:rollback 41e94fce-444e-4267-ac34-2a8d40cc0e4b`.
- **Do sprawdzenia na telefonie:** godzina i bateria w Panelu, bon w PDF przez WhatsApp, zapis listy klientów. Baza bez zmian: 0092 i 0093 dalej czekają.

## 24.12.2026, 04:05 — Wyłączone promocje są naprawdę wyłączone (baza 0093, gotowa w kodzie, nie na żywo)

- **Kto wyłączy „Wiadomości od Zapiecka”**, nie dostanie już promocji nawet do skrzynki w aplikacji, ani prośby o opinię, ani życzeń urodzinowych (sam prezent dostanie). Tak obiecuje polityka prywatności. Przypomnienia o wizytach, lista oczekujących, kończące się bony i karnety oraz „ważna informacja” przychodzą dalej.
- **Zgłoszenia wpisów z forum** kasują się same 12 miesięcy po załatwieniu, też zgodnie z polityką.
- Sprawdzone odczytem na żywo 24.12: nikt z 7 osób nie ma dziś wyłączonych promocji, więc nikt nie dostał czegoś, czego nie chciał. Aktualizacja telefonów nie jest potrzebna, stara aplikacja działa z tą bazą.
- Cofnięcie: `supabase/rollback/0093_cofnij.sql`, wypróbowane lokalnie, odtwarza funkcje co do znaku. Domyślne ustawienie zgód bez zmian, to osobna decyzja.

## 24.12.2026, 04:00 — Aplikacja mówi to samo co regulamin (na telefonach od 24.12, 09:12)

- **Zabiegi z prądem, impulsami i ultradźwiękami** (BEM, REM, TIM, nasadka ultradźwiękowa): przed rezerwacją klient osobno potwierdza, że nie ma rozrusznika ani innego wszczepionego urządzenia, nie jest w ciąży, nie ma padaczki, zakrzepicy ani nowotworu. Bez tego nie zarezerwuje. Tak samo w promocjach z takim zabiegiem. Aplikacja poznaje je po nazwie z cennika, więc nowy taki zabieg też dostanie pytanie.
- **Przycisk mówi wprost o zapłacie:** „Rezerwuję z obowiązkiem zapłaty · 160 zł”. Przy karnecie jest „Rezerwuję · karnet”, a gdy nic się nie płaci albo ceny jeszcze nie ma, samo „Rezerwuję”. Nad nim zdanie, że przy konkretnym dniu nie działa 14 dni na odstąpienie, i link do regulaminu.
- **Wydarzenie bez ceny** ma napis „cena do ustalenia” zamiast pustego miejsca i wyjaśnienie, że rezerwacja wiąże dopiero po zgodzie na cenę.
- **Usuwanie konta** najpierw ostrzega o tym, co klient naprawdę ma: karnet i bon (zapisz numer lub kod), dukaty, potwierdzony wynajem.
- **Znikły obietnice bez pokrycia** przy masażu („zapisz się na listę”, „masażysta oddzwoni”); zamiast nich jest numer telefonu. Lista oczekujących przy wydarzeniach działa i zostaje.
- **W Koncie** są linki do regulaminu, polityki prywatności, reklamacji i cookies, a przy logowaniu zdanie, że telefon je zapamięta.
- **PDF bonu i lista klientów** znikają z telefonu około minuty po wysłaniu, a resztki przy następnym starcie. Strona o cookies ma już ten opis w kodzie; opublikować ją dopiero po aktualizacji telefonów.
- Bez zmian w bazie. Do sprawdzenia na telefonie: wysłanie bonu w PDF przez WhatsApp i zapis listy klientów.

## 24.12.2026, 03:35 — Wersja 1.2.0: pierwszy plik do Google Play (zastąpiony nowszym z 09:52)

- Plik AAB, wersja 1.2.0, numer 4, zbudowany w Expo profilem `production` z commita `dfed038` (build `88ccdfbc-c1b0-43ad-8b54-b07aa72fb75d`). Kopia: `apk\zapiecek-1.2.0-4-2026-12-24-google-play.aab` w folderze nadrzędnym.
- **Sprawdzone w samym pliku:** cel Android 16 (API 36), bez identyfikatora reklamowego, bez rysowania po innych aplikacjach, bez aparatu, mikrofonu, lokalizacji i kontaktów, biblioteki gotowe na pamięć 16 KB, bez kluczy tajnych, własny kanał aktualizacji `store`, raporty o awariach wyłączone do czasu zgody klienta.
- **Dla kogo:** na razie nikt go nie ma. Wgrywa go budujący w Play Console. Telefony z wersją 1.1.0 ze strony działają dalej bez zmian.
- **Aktualizacje:** kanał `store` jest pusty, więc aplikacja ze sklepu działa na kodzie z pliku. Każda następna aktualizacja dla sklepu wymaga osobnej wysyłki na ten kanał.

## 24.12.2026, 03:15 — Wersja 1.2.0: pasek z przyciskami telefonu w kolorach aplikacji

- **Po co:** przy ciemnych kolorach pasek z przyciskami na dole telefonu świecił na jasno (zrzut budującego z 02:48). Teraz jest ciemny przy ciemnych paletach, a jasny przy jasnych i w Panelu.
- Nowy moduł `expo-navigation-bar`, wczytywany tylko przez `mobile/src/nav-bar.ts` po sprawdzeniu, że jest w pliku aplikacji. Wersja 1.1.0 działa bez niego jak dotąd.
- Test `tests/status-bar.test.mjs` najpierw padał, teraz 9/9. Pełna bramka `--strict-deps`: PASS (24.12, 03:13).
- **Do sprawdzenia na telefonie po zainstalowaniu 1.2.0:** ciemna paleta, potem wejście do Panelu i powrót: pasek zmienia kolor razem z ikonkami na górze.

## 24.12.2026, 02:55 — Panel: widoczna godzina i bateria (na telefonach od 24.12, 09:12)

- **Uwaga ze zrzutów budującego (02:50 i 02:51):** w Panelu białe ikonki telefonu (godzina, zasięg, bateria) ginęły na jasnym tle. Teraz na jasnych ekranach właściciela i masażysty są ciemne, a u klienta dalej zależą od wybranych kolorów.
- **Dolny pasek z przyciskiem** („+ Sprzedaj karnet”, „Zapisz”) ma pełne tło. Wcześniej prześwitywał przez nie tekst z listy.
- Nowy test pilnuje listy jasnych ekranów, więc następny ekran Panelu nie powtórzy tego błędu. Same ikonki da się obejrzeć tylko na telefonie.
- **Zostaje do wersji 1.2.0:** jasny pasek z przyciskami telefonu na dole ciemnych ekranów. Rysuje go system, a zmiana wymaga nowego pliku aplikacji.

## 24.12.2026, 02:37 — Strona bez daty 7 stycznia

- Z regulaminu i z zasad bonów i karnetów zniknęło zdanie, że osoby ze starszym kontem nowe zasady obowiązują od 7 stycznia 2027 r. Strona mówi teraz to samo, co robi aplikacja. Reszta strony bez zmian. Za zgodą budującego.
- Opublikowane z tego komputera komendą z `site.yml`. Wszystkie 13 plików (12 podstron i `app-version.json`) porównane na żywo z repo, zgodne; linki do strony z aplikacji otwierają właściwe podstrony.
- Dobrze wiedzieć: zaraz po publikacji główny adres jeszcze chwilę pokazywał stary tekst. Adres bez ukośnika na końcu (`/regulamin`) otwiera stronę główną, dlatego linki podajemy z ukośnikiem (`/regulamin/`).
- **Wpis w Aktualnościach poprawiony** za zgodą budującego, bez powiadomienia dla klientów: tytuł „Nowy regulamin Sauny Zapiecek”, zamiast akapitu z datą „Regulamin już obowiązuje. Jeśli się z nim nie zgadzasz, możesz usunąć konto w aplikacji.”, a adres regulaminu ma ukośnik na końcu. W żadnym tekście w bazie nie ma już tej daty. E-mail z 23.12 do 6 osób z kontem ją zawierał i tego nie da się zmienić.

## 24.12.2026, 02:35 — Poprawki po audycie na telefonach

- **Co widać po aktualizacji:** gdy odwołujemy wizytę po terminie, Panel pyta, kto rezygnuje, bo od tego zależy, czy bon albo wejście wraca. Przy odwołanym wydarzeniu jest lista „Do obdzwonienia”. W karcie klienta widać odwołania w ostatniej chwili. Przy słabej sieci powtórzone kliknięcie nie sprzeda drugiego bonu ani karnetu. Pełna lista: wpis z 23.12, wieczór.
- **Aktualizacja na telefony (OTA)**, za zgodą budującego, na kanał `preview`, wersja 1.1.0, commit `cefc8a9`, po pełnej bramce PASS i próbach ekranów w przeglądarce. Grupa: f06caf49-69f4-457f-b4eb-2c41cc0b7b69; poprzednia (do wycofania): e88b2099-5da6-4f90-8541-6bbd6bdf6ef0.
- **Paczka** zbudowana od czystego stanu i sprawdzona przed wysłaniem (Android 5,55 MB, żywa baza, nowe napisy, bez „7 stycznia”). Po wysłaniu pobrana tak, jak robi to telefon: zgodna co do bajta, razem z obrazkami.
- **Awaria** = aplikacja się nie otwiera, klient nie może zarezerwować masażu albo Panel nie odwołuje wizyty → `npx eas-cli@latest update:rollback f06caf49-69f4-457f-b4eb-2c41cc0b7b69`. Baza działa też ze starszą aplikacją.
- **Próba na telefonie budującego, 02:40–02:45, konto klienta:** aktualizacja doszła, logowanie Google działa, bony, karnety i zmiana kolorów też. Wszystkie zapytania do bazy bez błędów. O 02:50 na koncie właściciela otworzyły się Panel, Bony i Karnety, też bez błędów. Karta klienta na telefonie jeszcze niesprawdzona.
- **Facebook (rozwiązane, patrz koniec akapitu):** dwie próby o 02:41 otworzyły stronę Facebooka, ale Facebook nie odesłał z powrotem do aplikacji. Od publikacji aplikacji w Meta (23.12, 18:15) nie było żadnego udanego logowania Facebookiem, wszystkie wcześniejsze były przed nią. Zrzut z 02:46 pokazuje stronę Facebooka z napisem „Feature Unavailable: Facebook Login is currently unavailable for this app”. To blokada po stronie Meta, nie błąd aplikacji: przycisk otwiera właściwą, zatwierdzoną aplikację Meta. Zrzut z panelu Meta (03:07): `email` i `public_profile` mają stan „Ready to publish”, a dostęp jest już podniesiony, więc to nie jest przyczyna. Przyczyna nieznana, być może Meta jeszcze coś sprawdza po publikacji. Sprawę ma drugi wątek (logowanie Facebookiem). 24.12 po 03:00 budujący zobaczył na Facebooku kontrolę bezpieczeństwa, która się nie skończyła. **Rozwiązane 24.12, 03:11:** logowanie Facebookiem znowu działa (słowa budującego i nowe logowanie w bazie), blokada po stronie Meta puściła sama, bez zmian w aplikacji, bazie i panelu. Zostaje próba kogoś bez roli w aplikacji Meta.
- **Wersja 1.2.0 do sklepu** (nowsze biblioteki i ikony) przeszła pełną bramkę i czeka na gałęzi `wersja-1.2.0`. Do `main` wejdzie dopiero przy budowaniu nowego pliku.

## 24.12.2026, 02:11 — Poprawki bazy z audytu (0088–0090) wgrane na żywo

- **Co działa od teraz, bez aktualizacji telefonów:** masaż i wydarzenie klient odwoła w aplikacji najpóźniej 3 godziny przed, później bon albo wejście z karnetu przepada (Paweł może je oddać przyciskiem „Cofnij”). Gdy odwołamy albo przeniesiemy wydarzenie, klienci dostaną wiadomość. Czasu masażu, za który ktoś zapłacił, nie da się skasować. Reszta listy: wpis niżej.
- **Ekrany weszły osobno, o 02:35 (wpis wyżej):** na przykład pytanie w Panelu, kto rezygnuje, i lista gości do obdzwonienia.
- **Przebieg:** za zgodą budującego, po świeżej kopii z 23:17 (suma kontrolna zgodna) i zapasie starych funkcji. 0088 weszła 23.12 między 23:18 a 23:21, 0089 i 0090 24.12 między 02:09 a 02:11. W przerwie nikt niczego innego nie wgrał.
- **Kontrola po wgraniu:** żywa baza jest taka sama jak baza z testów: treść 80 zmienionych i nowych funkcji, dostępy wszystkich 610 funkcji, wyzwalacze, ograniczenia, indeksy, kolumny i reguły dostępu. Liczby rezerwacji bez zmian, automaty bez błędów, doradca Supabase nie zgłasza żadnej nowej funkcji pomocniczej.
- **Próba na żywo** (wycofana, bez śladu): listy bonów i karnetów, goście wydarzenia i automaty działają, a ostatni moment na odwołanie biletu wypada 3 godziny przed. Samego odwołania przez klienta na żywo nie sprawdzono, bo nie było żadnej przyszłej wizyty klienta z kontem; na bazie z testów działa.
- **Cofnięcie:** `supabase/rollback/0088-0090_2_cofnij.sql`. Działa, dopóki nie wejdzie następna migracja (0092 i dalsze); potem trzeba najpierw zdecydować, co z nią. Zapas (schemat `zapas`) usunąć po tygodniu bez kłopotów, za zgodą.
- **Czerwona bramka na GitHubie po pushu z 23.12:** padł jeden test (`refund-text`), bo czekał na godzinę w polskiej strefie, a serwer GitHuba liczy w UTC. Aplikacja była w porządku. Test sam ustawia teraz polską strefę i przechodzi także w UTC.
- **Płatności online:** Paweł przysłał zrzuty ze swojego telefonu. Ekran się otwiera, PayU i Przelewy24 są wyłączone, a przy poczcie jest „Poczta działa”.

## 23.12.2026, wieczór — Poprawki po audycie bezpieczeństwa: baza (0088–0090) i ekrany (baza i ekrany na żywo od 24.12)

Plan A i B1–B5 z `docs/AUDYT-BEZPIECZENSTWA-2026-12-23.md`. Zostają B6–B10, bo czekają na decyzje, i wersja 1.2.0 do sklepu.

**Co się zmienia dla klienta**

- **Zasada 3 godzin działa także dla wydarzeń.** Masaż i wydarzenie odwoła się w aplikacji najpóźniej 3 godziny przed. Później aplikacja prosi o telefon, a bon i wejście z karnetu nie wracają. Tak samo jest przy zdejmowaniu bonu z wizyty i przy usunięciu konta tuż przed wizytą. Gdy to my przeniesiemy wydarzenie, goście mają co najmniej 24 godziny na oddanie biletu.
- **Wiadomość o odwołanym i przeniesionym wydarzeniu.** Do tej pory nikt jej nie dostawał, choć Panel mówił co innego.
- **Koniec „jutro” wysyłanego rano w dniu wizyty** i dwóch przypomnień naraz o porannym masażu. Odwołana wizyta wycofuje przypomnienia, które czekały na wysyłkę.
- **Zgubiona odpowiedź nie robi drugiego bonu ani karnetu.** Telefon wysyła numer zapisu, a powtórka oddaje wynik pierwszego. Gdy zapis się udał, a nie wczytała się tylko lista, aplikacja nie mówi już „Nie udało się”.
- **Po zerwanej sieci aplikacja sprawdza, jak jest naprawdę**, zanim coś powie: przy rezerwacji, odwołaniu, prośbie o wynajem oraz zapłacie bonem i dukatami. Gdy nie da się tego ustalić, mówi „Nie wiemy” i gdzie to sprawdzić. Na odpowiedź bazy czeka najwyżej 30 sekund, a na logowanie poniżej minuty, a nie bez końca.
- Przyciski przy wizycie czekają na koniec zapisu, więc szybkie drugie dotknięcie niczego nie wysyła. Gdy wizytę opłacono albo odwołano wcześniej na innym telefonie, aplikacja mówi, jak jest, zamiast „Nie udało się”.
- Rezerwacja wydarzenia wysyła tyle biletów, ile widać na ekranie. Wcześniej szła liczba ustawiona przy innym wydarzeniu.
- Po zmianie konta na tym samym telefonie Wynajem i Forum nie pokazują danych poprzedniej osoby. Gość, który zaloguje się w trakcie pisania, nie traci formularza ani szkicu.
- „Zapłać dukatami” pokazuje saldo tego portfela, z którego się płaci, także u masażysty. Tekst przed zapłatą mówi, że dukaty wracają również po późnym odwołaniu.
- **Sauna z pakietu nie płaci się dwa razy.** Gdy klient późno zrezygnuje z masażu, a wieczór w saunie z tego pakietu już trwa, dopłaca tylko tyle, ile nie pokrył bon, który przepadł. Kwota liczy się od nowa, gdy zmieni się liczba osób, a przepadłego bonu nie da się oddać, dopóki ten wieczór jest rozliczony. Gdy wieczór rozliczono za 0 zł, zanim odwołano masaż, po „Cofnij rozliczenie” kosztuje tyle co zwykle.
- **Drugi taki sam karnet albo bon** po zerwanej sieci: gdy poprzednie zamówienie jednak doszło i jest zapłacone, aplikacja to mówi, a następne dotknięcie zamawia nowe.
- **Bez internetu ekrany mówią prawdę**, także Wiadomości, Powiadomienia i Forum. Zamiast „Nie ma takiego bonu”, „Wkrótce nowe wydarzenia” albo pustej skrzynki jest powód i przycisk „Spróbuj ponownie”. „Nie ma” pojawia się dopiero po odpowiedzi bazy. Artykuł otwarty z powiadomienia wczytuje się, nawet gdy jest nowszy niż lista w telefonie.
- **Wizyta na dziś:** gdy do początku zostało mniej niż 3 godziny, ekran mówi to przed rezerwacją i przed zapłatą bonem, karnetem lub dukatami, zamiast obiecywać bezpłatne odwołanie.
- **„Zadzwoń” dzwoni.** Numer jest przy wizycie po terminie, przy bonie, karnecie, wynajmie i na dole Konta. Zmienia go właściciel: Panel → Teksty aplikacji, „Telefon do nas”.
- Karta wizyt mówi „po 7 opłaconych wizytach”, tak jak liczy ją baza. Wcześniej było „co 7. wizyta”.
- Bez sieci widać ostatnie dane z informacją o błędzie. Wylogowanie i usunięcie konta naprawdę czyszczą telefon.

**Co się zmienia dla właściciela i masażysty**

- **„Kto odwołuje?”** Przy późnym odwołaniu Panel pyta: „My odwołujemy” (bon i wejście wracają) albo „Klient zrezygnował” (nie wracają i liczy się to w historii klienta). Termin podaje baza, ta sama, która potem decyduje. W karcie klienta jest liczba późnych odwołań. Nikt nie jest blokowany samoczynnie, a bon i wejście, które przepadły, właściciel może oddać przyciskiem „Cofnij”.
- **Lista do telefonu** przy zmianie i odwołaniu wydarzenia: wszyscy, do których wiadomość nie dojdzie na czas, z numerem. Gdy przy odwołaniu padnie sieć, drugie dotknięcie „Odwołaj” oddaje tę samą listę i nikogo nie powiadamia drugi raz. Lista jest też na ekranie odwołanego wydarzenia, dopóki jego termin nie minie.
- Po zerwanej sieci ponowne „Zapisz” nie tworzy drugiego takiego samego wydarzenia, a „Dopisz gościa” nie zajmuje miejsc drugi raz.
- **Bon na 60 minut zostaje bonem na 60 minut.** Czasu masażu, za który ktoś zapłacił, nie da się skasować, tylko wyłączyć. Oferta na wyłączony czas znika ze sprzedaży, a Panel mówi dlaczego.
- Bonu i karnetu, którym opłacono przyszłe wizyty, nie da się anulować przed odwołaniem tych wizyt. Przy anulowaniu widać, ile najwyżej oddać.
- Po zerwanej sieci Panel sam sprawdza w historii bonu i karnetu, czy realizacja doszła, i podaje saldo z bazy.
- Przecinek w cenach działa wszędzie („79,50”), a „1.200” nigdzie nie zapisze się jako 1,20 zł. Skasowana cena nie zostaje swoją pierwszą cyfrą ani zerem, a przy liczbie, której nie da się odczytać, pole od razu to mówi.
- Formularze zapisują tylko to, co ktoś zmienił, więc dwie osoby nie nadpisują sobie pracy.
- Usunięcie masażysty odłącza jego konto i kalendarz Google, a wpisy o wizytach znikają z Google.

**Konta i forum**

- Podpowiedź przy łączeniu konta masażysty kieruje do „Kontynuuj z Google”. Wcześniej mówiła o logowaniu przez WhatsApp, którego nie ma.
- Klient nie podpisze się nazwą „Zapiecek”, także z kropkami, łącznikami i podobnymi literami. Nazwiska takie jak „Brzoza-Piechota” przechodzą.
- Zmiana hasła wyłącza powiadomienia na innych telefonach. Limit nowych kont z jednego adresu: 20 na godzinę zamiast 5, żeby wspólne Wi-Fi w Zapiecku nie blokowało gości.

**Bez daty 7 stycznia (decyzja budującego 23.12)**

- Zasada 3 godzin działa od razu po wgraniu 0088, także dla osób z kontem. Z regulaminu i zasad bonów w `site/` zniknęło zdanie „obowiązuje Cię od 7 stycznia 2027 r.”. Na stronie od 24.12, 02:37.
- Datę dopisała sesja od płatności, bo punkt 15 regulaminu obiecuje osobom z kontem 14 dni wyprzedzenia. E-mail z tą datą już wyszedł i nie da się go cofnąć. Wpis w Aktualnościach dalej ją podaje, do poprawienia w Panelu albo za zgodą.

**Kody SMS (gotowe w kodzie, jeszcze nie działają)**

- Wysyłka przestawiona na obecny adres bramki na telefonie Pawła. Kroki do włączenia: `docs/16-logowanie-sms.md`.

**Przygotowanie do sklepu (działa dopiero w nowym pliku aplikacji)**

- Raporty o awariach wychodzą z telefonu dopiero po zgodzie w Koncie. Domyślnie wyłączone.
- Plik ze sklepu ma własny kanał aktualizacji `store`, żeby nie dostawał próbnych wersji. Aplikacja nie prosi już o dostęp do wszystkich plików w telefonie.

**Sprawdzone**

- Nowe testy bazy: `visits_events_fixes.sql`, `accounts_forum_fixes.sql`, `vouchers_passes_fixes.sql`. Każdy pada bez swojej migracji. Wszystkie testy bazy razem: 3610 sprawdzeń, jeden znany błąd tego komputera („duplikat nazwy”), wyścigi 4 na 4.
- Ekrany: 58 plików testów, kontrola typów i eksport na Androida bez błędu; w przeglądarce przeklikane 146 sprawdzeń (podgląd, demo, tryb klienta) i 20 sprawdzeń zasad właściciela, wszystkie dobre.
- Bazę i ekrany sprawdzili jeszcze raz osobni sprawdzający, którzy szukali dziur, a każde znalezisko próbowano obalić. Ostatnia kontrola przed wgraniem dała pięć drobnych uwag (dwie o cenie sauny z pakietu, trzy o cofaniu), wszystkie poprawione i z próbą.
- Stara aplikacja 1.1.0 działa z nową bazą: 308 wywołań porównanych, żadna funkcja, parametr ani klucz odpowiedzi nie znika.

**Przy wgrywaniu**

- 0087 i 0091 (płatności, wyłączone dla wszystkich) są na żywo od 23.12, 21:46. Teraz kolej na 0088, 0089, 0090, a dopiero potem aktualizację telefonów. Nowa aplikacja wymaga nowej bazy. Wynik jest taki sam bez względu na to, czy 0091 weszła przed 0088–0090, czy po nich (sprawdzone lokalnie).
- 0090 poprawia trzy funkcje z 0087 (`order_voucher`, `order_pass`, `app_pass_shop`), dlatego idzie po niej i sama tego pilnuje. Próba 23.12: kopia w stanie żywej bazy, osiem części po kolei, każda poniżej pół sekundy; wynik identyczny z bazą z testów.
- Gdy ktoś akurat coś zapisuje, wgrywana część czeka na wolną chwilę najwyżej kilkanaście sekund i nie zatrzymuje innych (zmierzone: ktoś obok czyta i zapisuje bez przerwy, najdłużej 0,3 s). Gdy się nie doczeka, nic nie zmienia i wystarczy ją powtórzyć.
- **Cofnięcie:** tuż przed wgraniem puścić `supabase/rollback/0088-0090_1_zapas.sql` (zapisuje stare funkcje w ukrytym schemacie `zapas`), a w razie kłopotów `0088-0090_2_cofnij.sql`. Przećwiczone po każdej z ośmiu części: baza wraca do stanu sprzed wgrania w ułamku sekundy, zostają tylko puste kolumny i cztery indeksy, a potem da się wgrać wszystko ponownie. Cały stary zestaw testów przechodzi na bazie po cofnięciu (3202 sprawdzenia). Między zapasem a ostatnią częścią nie wgrywać nic innego. Starych migracji nie wgrywać zamiast tego, bo stare i nowe wersje funkcji stanęłyby obok siebie. Gdy telefony mają już nową aplikację, najpierw cofnąć aktualizację.
- Siedem funkcji na żywo różni się od plików tylko komentarzami (`admin_delete_event_type`, `admin_move_event_type`, `admin_save_loyalty_settings`, `auth_send_sms`, `submit_review`, `submit_venue_inquiry`, `therapist_save_loyalty`). Przy porównaniu skrótów to nie błąd.
- Każdą migrację wgrywa się raz. 0088 i 0090 dzielić na części na granicach `-- =====`, z funkcją `pg_temp.patch` na początku każdej części.
- Na żywo nie ma zapisanych własnych zasad odwołania ani imion dłuższych niż 80 znaków (odczyt 23.12), więc zadziałają domyślne 3 godziny.
- Po wgraniu: w Panelu odłączyć konto osoby wyłączonej przed tą poprawką (jest jedna).

## 23.12.2026, 21:56 — Płatności online wgrane do bazy i na telefony, wyłączone do czasu kont u operatorów

- **Klient nie widzi zmiany:** bon i karnet dalej zamawia się z zapłatą na miejscu. „Zapłać teraz” (BLIK, Google Pay, karta) pojawi się dopiero, gdy Paweł włączy operatora w Panelu, a do tego potrzebne jest konto PayU (czekamy na ich odpowiedź).
- **Właściciel** ma w Panelu nowy ekran „Płatności online”. Oba przełączniki (PayU i Przelewy24) są na „Wyłączone”.
- **Poprawiony tekst przy bonach:** zniknęło „Bonu nie można wymienić na gotówkę” i „wieczory w saunie”. Teraz zgadza się z regulaminem na stronie.
- **Baza** (za zgodą budującego, po świeżej kopii z 21:41): migracja 0087 w czterech częściach i 0091. Wszystkie 41 zmienionych funkcji zgadza się z kodem, tabela wpłat jest zamknięta dla telefonów, automat co 5 minut działa. Migracje 0088–0090 z audytu nie są wgrane i nie mają z tymi wspólnych funkcji.
- **Serwer płatności** (funkcja `payments`): pliki zgodne z kodem, bez logowania lub sekretu odmawia, na wezwanie z bazy odpowiada 200.
- **Aktualizacja na telefony (OTA)** na kanał `preview`, wersja 1.1.0, commit `cc9a165`, po pełnej bramce PASS i po wyczyszczeniu cache Metro (paczka web 3,6 MB, Android 5,7 MB). Grupa: e88b2099-5da6-4f90-8541-6bbd6bdf6ef0; poprzednia (do wycofania): ed2e460c-5f56-4ae0-bae6-4bf8311b6410.
- **Awaria** = aplikacja się nie otwiera albo nie da się zamówić bonu lub karnetu → `npx eas-cli@latest update:rollback e88b2099-5da6-4f90-8541-6bbd6bdf6ef0`. Baza działa też ze starszą aplikacją.
- **Jeszcze niesprawdzone:** poczta z potwierdzeniami (właściciel zobaczy stan w Panelu → Płatności online) oraz prawdziwa płatność, powiadomienia od operatora i zwrot, bo do tego trzeba kluczy.

## 23.12.2026, wieczór — Krótka instrukcja dla Claude (`CLAUDE.md`)

- **Po co:** instrukcja miała 81 tysięcy znaków. Tak długi tekst gorzej działa, a najważniejsze zasady były dopiero na jego końcu.
- **Teraz ma niecałe 9 tysięcy znaków.** Na górze są zasady, których nie wolno łamać, potem sposób pracy, układ kodu, decyzje i adresy.
- **Nic nie zginęło:** cały stary tekst jest słowo w słowo w `docs/24-szczegoly-techniczne.md`, ze spisem, czego gdzie szukać.
- **Poprawione, bo było nieaktualne albo sprzeczne:** zmiany w żywej bazie tylko po zgodzie budującego (stary tekst mówił „rób sam”), opisy zapisów kodu po polsku, stan płatności online i logowania, kody SMS tylko z telefonu Pawła.
- **W aplikacji, w bazie i na stronie nic się nie zmieniło.**

## 23.12.2026, 21:30 — Nowy regulamin i cennik na żywo, klienci zawiadomieni

- **Strona www opublikowana** (commit 78e916f): nowy regulamin, zasady bonów i karnetów, polityka prywatności, cookies, usuwanie danych, reklamacje i cennik. Wszystkie 12 podstron porównane na żywo z repo, zgodne. Cennik wczytuje ceny z bazy.
- **Dzień wcześniej niż w planie, na polecenie budującego.** Dokumenty mają datę 24.12.2026 i tak zostaje: osób z kontem nowe zasady dotyczą od 7.01.2027, więc mają na zapoznanie 15 dni zamiast 14.
- **Aktualności w aplikacji:** jeden wpis „Nowy regulamin Sauny Zapiecek od 7 stycznia 2027”, krótsza wersja. Bez powiadomienia na telefon.
- **E-mail** z saunazapiecek@gmail.com do 6 osób z kontem, adresy w ukrytej kopii.
- **Do zrobienia przed 7.01.2027:** wgrać 0088 (zasada 3 godzin w aplikacji). Stary tekst przy bonach („Bonu nie można wymienić na gotówkę”) poprawia dopiero 0087. Bon „Rytuał Zapiecek” na wyłączoną usługę i opisy bonów z „wieczorami w saunie” czekają na Pawła.

## 23.12.2026, wieczór — Płatności online: Przelewy24 jako drugi operator (w kodzie; nic nie jest na żywo)

- **Przelewy24 obok PayU.** Klient przy bonie i karnecie wybiera BLIK, Google Pay, kartę albo inny sposób. Gdy właściciel włączy obu operatorów, klient wybiera też, przez kogo płaci. BLIK jest pierwszy na liście.
- **Panel → Płatności online:** każdy operator ma osobny przełącznik (Wyłączone, Tylko dla mnie, Dla wszystkich) i osobny stan połączenia. Stan poczty jest w osobnej karcie. Awaria jednego operatora nie zasłania już drugiego.
- **Bon uruchamia się dopiero, gdy nasz serwer sprawdzi wpłatę w Przelewy24 i ją zatwierdzi.** Rozpoczętej płatności nie da się tam zamknąć, więc przed drugą próbą serwer pyta, czy pierwsza nie jest opłacona. Gdyby klient zapłacił dwa razy, druga wpłata trafia do „Do wyjaśnienia” z przyciskiem zwrotu.
- **Dokumenty na stronie** (regulamin, bony i karnety, polityka prywatności, cookies, usuwanie danych) wymieniają od razu obu operatorów, żeby nie zawiadamiać klientów drugi raz, gdy Przelewy24 ruszą.
- **Migracja 0091** (tylko w kodzie): ustawienie `p24`, wyłączone na start. Wgrywana po 0087 i po poprawkach z audytu 0088–0090.
- **Przegląd przed zapisaniem:** poprawione wszystkie potwierdzone uwagi. Najważniejsze dwie: spóźniona wpłata, której zapis akurat się nie udał (serwer pyta teraz o nią jeszcze 3 dni), i zwrot, o którym operator zamilkł (po 3 dniach właściciel może go zamknąć sam). Zmieniony też tekst, który mógł namówić klienta do drugiej zapłaty.
- **Sprawdzone:** baza 3202 sprawdzenia bez nowych błędów (ten sam jeden znany FAIL w app_api.sql), funkcja serwerowa 61, płatności w aplikacji 28, szybka bramka PASS, odnośniki na stronie działają, Panel i zakup przeklikane w przeglądarce.
- **Czego nie da się sprawdzić bez konta:** prawdziwa strona Przelewy24, BLIK i Google Pay na telefonie, ich powiadomienia i zwroty. To będzie próba „Tylko dla mnie”.

## 23.12.2026, 18:15 — Logowanie przez Facebooka: Meta zatwierdziła, aplikacja opublikowana

- Meta zatwierdziła `email` i `public_profile` 23.12 o 01:03, niecałe dwie godziny po wysłaniu. O 18:15 budujący kliknął Publish, status w panelu Meta: „Published”.
- **Publikację blokował wpis Android** w ustawieniach aplikacji Meta: Meta sprawdza stronę w Google Play, a aplikacji tam jeszcze nie ma. Wpis usunięty, dodany Website `https://sauna-zapiecek.expo.app/`. Logowanie idzie przez przeglądarkę, więc wpis Android nie jest potrzebny. Można go dodać z powrotem, gdy aplikacja będzie publicznie w Google Play.
- Przycisk Facebooka w aplikacji był już widoczny. Bez zmian w kodzie i w bazie.
- **Do sprawdzenia:** jedno logowanie kontem Facebook bez roli w aplikacji Meta. Dotąd w bazie jest tylko konto budującego, które działało też przed publikacją.

## 23.12.2026 — Płatności online: część prawna (w kodzie; nic nie jest na żywo ani na stronie)

- **Przed zapłatą klient widzi**, co dokładnie kupuje, kto sprzedaje, że ma 14 dni na rezygnację, co trafia do PayU i linki do dokumentów. Przy płatności online zaznacza zgodę na regulamin, a baza zapisuje jej wersję i czas. Bez zgody płatność się nie zacznie. „Na miejscu” działa jak dotąd, bez pola zgody.
- **E-mail z potwierdzeniem zakupu** z pełną treścią regulaminu, zasad bonów i karnetów oraz reklamacji. Wychodzi z saunazapiecek@gmail.com, zwykle w ciągu kilku minut. Kodu bonu w nim nie ma. Gdy poczta nie działa, serwer próbuje 5 razy, a potem zawiadamia właściciela. W Panelu widać stan poczty i przycisk „Wyślij potwierdzenie jeszcze raz”.
- **Dokumenty na stronie** (regulamin, bony i karnety, polityka prywatności, usuwanie danych, cookies): dopisana płatność online przez PayU, w tym BLIK, e-mail z potwierdzeniem i to, jakie dane dostaje PayU. Wersja z 24 grudnia, dla kont założonych wcześniej od 7 stycznia 2027. Z zapasowej tabeli cennika (widocznej bez połączenia z bazą) zszedł bon „Rytuał Zapiecek”, bo usługa jest wyłączona. Zwykły cennik pokazuje go nadal, dopóki Paweł nie ukryje bonu w Panelu.
- **Regulamin bonu** (tekst domyślny) nie mówi już „nie można wymienić na gotówkę” ani o wieczorach w saunie, bo to przeczyło prawu do zwrotu i ofercie. Własny tekst właściciela zostaje nietknięty.
- **Karnet u masażysty** opłaca się tylko na miejscu, tak jak bon. Dotąd dało się go zamówić przelewem na konto Zapiecka.
- **Poprawki z audytu w kodzie płatności:** kilka zabezpieczeń na wypadek błędów operatora, podwójnych wpłat i zwrotów bez kluczy.
- **Przegląd przed zapisaniem:** 20 potwierdzonych uwag, żadna nie groziła utratą pieniędzy, wszystkie do tej zmiany poprawione albo zapisane jako warunek startu. Najważniejsza: potwierdzenie bonu „masaż + sauna” nie wspominało o saunie.
- **Sprawdzone:** baza 3175 sprawdzeń bez nowych błędów (jeden znany FAIL w `app_api.sql`, ten sam co przed zmianą), funkcja serwerowa 42, płatności w aplikacji 26, szybka bramka PASS, odnośniki na stronie działają, zakup przeklikany w przeglądarce w ciemnych i jasnych kolorach.
- **Niesprawdzone, bo wymaga wdrożenia:** prawdziwy e-mail z Gmaila i powiadomienia od PayU.
- **Do zrobienia przed włączeniem dla wszystkich:** lista warunków oraz podział „Paweł, księgowa, prawnik” w `docs/22-platnosci-online.md`.

## 23.12.2026 — Strona www: cennik bonów i karnetów (`/cennik/`; w kodzie, jeszcze nieopublikowany)

- Nowa strona z cenami, ważnością i sposobem zakupu. Do tej pory ceny były tylko w aplikacji, a operator płatności ogląda stronę sprzedawcy.
- **Ceny pobierają się same z aplikacji:** po zmianie w Panelu strona pokazuje nową cenę od razu, bez poprawiania strony. Gdy pobranie się nie uda, widać ceny z podaną datą i zdanie, że najnowsze są w aplikacji.
- BLIK, karta i gotówka na miejscu są opisane od razu. Zdanie o zapłacie w aplikacji pojawi się samo, gdy Paweł włączy płatności online dla wszystkich.
- Odnośnik do cennika jest na stronie głównej i w stopce każdej strony. Strona „Cookies” mówi o połączeniu z bazą; żadne cookies się przy tym nie zapisują.
- Sprawdzone w przeglądarce na telefonie i szerokim ekranie: prawdziwa oferta, brak sieci, błąd serwera, pusta oferta, karnety, bon u masażysty, długie nazwy i próba wstrzyknięcia kodu w nazwie. 254 odnośniki na 12 stronach bez błędu.
- Do decyzji Pawła: bon „Rytuał Zapiecek” jest w sprzedaży, a sam rytuał jest wyłączony z oferty. Cennik pokazuje to, co aplikacja.

## 23.12.2026, 13:36 — Strona www: komplet dokumentów (regulamin, bony, reklamacje, forum, cookies) i nowa polityka prywatności

- **Nowe strony** na https://sauna-zapiecek.expo.app: regulamin aplikacji i usług (`/regulamin/`), zasady bonów i karnetów (`/bony-i-karnety/`), reklamacje i zwroty z formularzem odstąpienia od umowy (`/reklamacje/`), zasady forum i opinii (`/zasady-forum/`), cookies i pamięć telefonu (`/cookies/`). Polityka prywatności i usuwanie danych napisane od nowa. Każda strona ma tę samą stopkę z linkami i danymi firmy.
- **Po co:** Google Play, reklamy na Facebooku, Instagramie, w Google i na YouTube oraz polskie prawo wymagają tych dokumentów. Firma w dokumentach: PG HORYZONT Sp. z o.o.
- **Najważniejsza zasada (decyzja budującego):** masaż i wydarzenie klient odwołuje najpóźniej 3 godziny przed, później wpłata przepada; wyjątki są w regulaminie, punkt 7.
- **Strona główna i pobieranie:** dopisany telefon, „Strefa saun” zamiast pojedynczych wieczorów, bez obietnicy Dukatów, iPhone „w planach”. Generator `tools/site-download.mjs` ma te same teksty.
- **Nie opublikowane:** standardy ochrony małoletnich (projekt czeka na decyzję Pawła).
- **Jak opublikowane:** z tego komputera, z gałęzi `dokumenty-strony` (`eas deploy --prod --export-dir <site>`, ta sama komenda co w `site.yml`); wszystkie 14 plików na żywo porównane z zatwierdzonymi, identyczne. Kolejne publikacje jak dotąd przez `site.yml` z `main`, ale dopiero gdy ta gałąź jest scalona i wypchnięta, inaczej wróci stara strona.
- **W aplikacji nic się nie zmieniło.** Co trzeba w niej poprawić, żeby robiła dokładnie to, co mówią dokumenty, jest spisane w `0_SPIS.md`, punkty 7a–7d (do zrobienia przed Google Play).

## 23.12.2026 — Płatności online za bony i karnety: PayU z BLIK-iem, Google Pay i kartą (w głównej wersji kodu; nic nie jest na żywo)

- **Klient** przy bonie albo karnecie Zapiecka wybiera „Zapłać teraz” (BLIK jest pierwszy, pod nim Google Pay, karta i inny sposób), płaci na stronie PayU i wraca do aplikacji. Bon lub karnet uruchamia się sam. „Na miejscu” i „Przelewem” zostają jak były. Bony i karnety masażystów dalej płaci się na miejscu.
- **Właściciel** ma w Panelu nowy ekran „Płatności online”: Wyłączone / Tylko dla mnie (próba) / Dla wszystkich, czas na zapłatę, ostatnie wpłaty oraz listę „Do wyjaśnienia” (podwójna wpłata, wpłata po anulowaniu, anulowany opłacony bon) z przyciskiem „Oddaj pieniądze”. Przy karnecie aplikacja podpowiada wartość niewykorzystanych wejść.
- **Bezpieczeństwo:** kwotę podaje baza, a o tym, że zapłacono, decyduje tylko odpowiedź PayU na pytanie naszego serwera. Zgubione potwierdzenia sprawdza automat co 5 minut. Karty ani kodu BLIK aplikacja nigdy nie widzi. Klucze będą tylko w Supabase.
- **Przegląd kodu przed zapisaniem:** ok. 20 potwierdzonych błędów, żaden krytyczny, wszystkie poprawione. Najważniejsze: druga strona płatności otwiera się dopiero, gdy PayU zamknie pierwszą (inaczej dało się zapłacić dwa razy); opłaconego przed chwilą bonu nie da się anulować z nieodświeżonego ekranu; zwrot w panelu PayU zapisuje się z prawdziwą kwotą; zwrot wpłaty, której PayU nie zna, od razu mówi, co zrobić, zamiast wisieć „w trakcie”; płatności dla wszystkich nie da się włączyć w podglądzie, który nie może sprawdzić konta PayU.
- Przy okazji: ekran bonu i karnetu nie mówi już przez chwilę „Nie ma takiego bonu”, zanim aplikacja rozpozna zalogowaną osobę.
- **Sprawdzone:** nowe testy bazy `payments.sql` 145 ok, wszystkie testy bazy razem 3143 ok (jedyny FAIL to znany „duplikat nazwy” w `app_api.sql`), funkcja serwerowa 32 OK, próby równoległe bez podwójnych opłaceń, pełna bramka PASS. W środowisku testowym PayU: płatność, odrzucony i ponowiony BLIK, druga próba, zwrot. Ekrany przeklikane w przeglądarce.
- **Po dołączeniu do głównej wersji (`98b579e`)** sprawdzone jeszcze raz: pełna bramka PASS, funkcja serwerowa 32 OK, wszystkie testy bazy 3143 ok i ten sam jeden znany FAIL.
- **Niesprawdzone, bo wymaga wdrożenia:** powiadomienia wysyłane przez PayU na nasz adres, automat w żywej bazie, powrót do aplikacji na prawdziwym telefonie i Google Pay.
- **Przed startem:** konto PayU na firmę (Paweł), regulamin i ceny na stronie, wgranie migracji `0087`, funkcji i strony powrotu, klucze wpisane w Supabase, aktualizacja OTA (bez nowego APK). Kroki: `docs/22-platnosci-online.md`. Następna partia: Przelewy24.

## 22.12.2026, 23:50 — Porządki w Supabase: codzienna kopia poza Supabase znów działa, migracja 0086 (wydajność: polityki RLS i indeksy)

- **Kopia poza Supabase:** od 18.12 nie było żadnej, bo zadanie w aplikacji Claude zniknęło z listy. Dziś zrobiona od ręki (`zapiecek-baza-2026-12-22-2320.json.gz`, 45 KB, w `kopie-bazy\` na komputerze budującego i na Dysku Google w folderze „Sauna Zapiecek — kopie bazy”, komplet 16 zdjęć) i założone na nowo zadanie `zapiecek-kopia-bazy`: codziennie o 10:01, gdy komputer budującego jest włączony. Nowa droga bez przeglądarki: eksport z bazy przez łącznik → `supabase/tools/save-backup.mjs` (suma SHA-256 policzona w bazie, nic nie przechodzi przez czat) → Dysk przez odwołanie do pliku. Zostaje 60 ostatnich kopii. Opis w `docs/15-kopia-bazy.md`. Pierwszy automatyczny bieg (23.12 po 10:00) może raz zapytać o zgody na łączniki.
- **Migracja `0086_performance_hints.sql` na żywo (23:47):** dwa rodzaje uwag advisora wydajności, które wisiały od audytu 18.12. 13 polityk RLS własnych danych (rezerwacje i ich pozycje, zgody, profil, uwagi zdrowotne, oceny, zdarzenia lojalnościowe, ustawienia i tokeny powiadomień, skrzynka, lista oczekujących) liczy `auth.uid()` raz na zapytanie zamiast dla każdego wiersza; te same wiersze dozwolone i zabronione co dotąd. Indeks na każdym z 67 kluczy obcych, które go nie miały. Bez zmian w danych, w API i w aplikacji.
- Kontrola: test `supabase/tests/performance_0086.sql` 8 ok (bez 0086: 3 FAIL), 19 sąsiednich testów bez FAIL (m.in. accounts, settings, push, loyalty, client_flags, booking_rules, one_login, forum, privacy_fixes, security_2026_12_02, rules_followups, rental_rules; app_api ze znanym 1 FAIL; rezerwacje 22 odrzucenia). Na żywo: 0 polityk z gołym `auth.uid()`, 0 kluczy obcych bez indeksu, rodzaje poleceń polityk bez zmian; próba jako klient w wycofanym bloku: 1 z 25 rezerwacji (własna) i tylko własny profil. Advisor wydajności: zostały „brak klucza głównego” (2 tabele pomocnicze: `dukat_spend_parts`, `massage_breaks`; do rozważenia) i „nieużywane indeksy” (nowe, nie miały jeszcze pracy). Advisor bezpieczeństwa bez zmian (te same 4 rodzaje i liczby); ochrona przed wyciekłymi hasłami wymaga planu Pro.
- Poza tym: Paweł sprawdził dzisiejsze wydanie na telefonie i zatwierdził; uwaga 4 (panel masażysty) oznaczona jako zrobiona w ramach „edycji na maxa”, do potwierdzenia przez Pawła, bo zdjęcia z tej uwagi nigdy nie doszły. Duży audyt bezpieczeństwa zaplanowany na środę 24.12.

## 22.12.2026, 23:12 — Logowanie przez Facebooka: zgłoszenie wysłane do Meta

- Budujący wysłał App Review aplikacji Meta „Sauna Zapiecek” (App ID 1757954362717301) o `email` i `public_profile`. Status: „Review in progress”; Meta podaje, że większość zgłoszeń sprawdza w 20 dni.
- Poprawka logowania sprawdzona na telefonie budującego po aktualizacji z 22:32: dwa logowania (22:44 i 22:58) bez fałszywego błędu. Drugie już po zmianie App Secret w Meta i Supabase.
- **Do decyzji Meta przycisk Facebooka musi zostać widoczny** (`settings.login.hidden` = `["phone"]`), bo tester Meta go szuka. Klienci bez roli w aplikacji Meta widzą po dotknięciu „aplikacja nieaktywna”; Google i e-mail działają.
- Po zgodzie Meta: w panelu Meta kliknąć **Publish** i sprawdzić logowanie kontem Facebook bez roli w aplikacji.

## 22.12.2026, 22:32 — Na żywo: migracje 0077–0079 i 0081–0085 oraz aktualizacja na telefony (partie 8–12 „edycji na maxa”, poprawki zasad 0083, uwagi Pawła nr 44–47, logowanie Google i Facebook)

- Za zgodą budującego („lecimy wsio”, potem „Wgrywaj”) wgrane na żywą bazę po kolei, po świeżych kopiach (nr 18 z 21:03 i nr 19 z 22:22, obie ze statusem ok): 0077 ceny wg dnia, 0078 klienci, 0079 współwłaściciele i raporty, 0081 zasoby, 0082 bony masażysty, 0083 dziesięć poprawek zasad, 0084 bon „masaż + wejście na saunę”, 0085 wynajem niezależny od godzin pracy sauny i prośby do 22:00 (0080 było na żywo od popołudnia). Większe pliki w częściach po 12–18 KB na granicach `-- =====`: 0077 (2), 0078 (2), 0081 (2), 0082 (3), 0084 (2), 0085 (2); łącznik ani razu nie zerwał połączenia.
- Kontrola po wgraniu: wszystkie testy bazy na lokalnej kopii ze wszystkimi 86 migracjami bez błędów (m.in. rules_followups 34, voucher_packages 101, therapist_vouchers 175, price_rules 122, client_flags 133, owners_reports 85, resources 102, rental_rules 55, sauna_hours 74, private_sauna 50, sauna_events 117, closures 90; app_api 63 i znany 1 FAIL; rezerwacje 22 zamierzone odrzucenia). Treść i uprawnienia wszystkich 552 funkcji takie same jak lokalnie; różni się 7 starszych funkcji i tylko komentarzami, jak przy poprzednich wydaniach. Security Advisor: te same 4 rodzaje uwag i te same liczby co przed wgraniem, żadna funkcja wewnętrzna nie jest dostępna z aplikacji. Próby na żywo w wycofanych transakcjach: zapis reguły ceny, limitu nieobecności, nowego zasobu, godzin sauny i godziny „Prośby na jutro do”; odczyty katalogu, cennika wynajmu, raportu, listy klientów, właścicieli i sklepu bonów. Po próbach baza bez śladów; jedyna zmiana danych to numeracja gabinetów 1 i 2 (0081).
- **Aktualizacja na telefony (OTA)** o 22:32 na kanał `preview` (wersja 1.1.0) z commita `852db5c`, po pełnej bramce RESULT: PASS i wyczyszczeniu cache Metro (paczka web 3,5 MB, Android 5,6 MB, z tekstami nowych ekranów). Grupa: ed2e460c-5f56-4ae0-bae6-4bf8311b6410; poprzednia (do wycofania): 00c47897-e7f3-42d9-96b3-8e19475fc950. Zawiera partie 8–12 (ceny wg dnia, klienci, współwłaściciele i raporty, zasoby, bony masażysty, bon z sauną), poprawki zasad 0083, uwagi Pawła 44–47 (kalendarz wynajmu z powodami, wynajem bez ograniczenia godzinami pracy, prośby do 22:00) oraz dwie poprawki logowania Google i Facebooka (`5bf640f`, `852db5c`).
- Awaria = aplikacja nie otwiera się, klient nie może zarezerwować masażu ani wysłać prośby o wynajem albo Panel nie otwiera nowych ekranów → `npx eas-cli@latest update:rollback ed2e460c-5f56-4ae0-bae6-4bf8311b6410` (wraca do grupy 00c47897). Baza działa też ze starszą aplikacją, bo nowe klucze są opcjonalne.
- **Reguły cen (0077) właściciel może włączać od teraz** (Panel → Oferta i ceny → „Ceny wg dnia”). Telefon z tą aktualizacją pokazuje cenę z regułą przy godzinie; telefon bez niej pokazałby zwykłą cenę, a baza zapisałaby cenę z regułą. Dlatego najpierw aktualizacja na telefonie Pawła: zamknąć aplikację całkiem i otworzyć (najwyżej 2 razy), na dole Konta „Wersja 1.1.0 · aktualizacja 22.12.2026 22:32”.
- Do sprawdzenia na telefonie Pawła: Panel → Oferta i ceny → „Ceny wg dnia” (nowa reguła, podgląd ceny na wąskim ekranie i przy dużej czcionce); Panel → Klienci → „Klienci” (lista, karta klienta, „Pobierz listę (CSV)” i polskie litery w Excelu); Panel → Treści → „Współwłaściciele” (zaproszenie prawdziwego konta Google); Panel → Klienci → „Raporty”; Panel → Oferta i ceny → „Zasoby” (dodanie gabinetu i czy widać go w Masażu); masażysta: Panel → „Moje bony”; właściciel: bon z przełącznikiem „Z wejściem na saunę tego samego dnia” i podziałem kwoty; Wynajem: podpisy „za późno” / „wydarzenie” / „zajęte” / „nieczynne” pod dniami i godziny z całego cennika na jutro (nie tylko 17–20); Panel → Sauna na wyłączność → „Prośby na jutro do” 22:00; Masaż z wyłączoną „Dowolną osobą” (Panel → Przerwy i godziny) od razu wybiera pierwszą osobę; logowanie Google wraca do aplikacji bez fałszywego błędu.
- Po drodze: tryb auto dwa razy zablokował wgrywanie (odblokował budujący), łącznik Supabase prosił o potwierdzenie migracji z `drop`/`delete` (0077 część 1, 0079), raz okno wygasło po 10 minutach i wywołanie poszło drugi raz. Plik `0077_price_rules.sql` ma końce linii CRLF, więc porównanie treści funkcji robi się po usunięciu znaku powrotu karetki. Folder `kopia-robocza-poprawki-0083` jest po scaleniu zbędny.
- Zostały: partia 13 (role recepcja i menedżer) i płatności online (przypomnienie 23–24.12), potem nowy APK 1.2.0.

## 22.12.2026 — Logowanie: koniec fałszywego „Nie udało się zalogować” (w kodzie; na telefony w następnej OTA)

- **Co było:** po powrocie z Facebooka albo Google aplikacja kończyła logowanie w dwóch miejscach naraz. Kod działa tylko raz, więc drugie miejsce mogło pokazać błąd, choć klient był już zalogowany.
- **Stary błąd wracał:** gdy aplikacja wystartowała od linku z błędem, pokazywała ten sam błąd przy każdym następnym logowaniu, aż do jej zamknięcia. Teraz liczy się tylko bieżące logowanie (`authReturnUrl`, test 26).
- **Teraz** oba miejsca dostają wynik tej samej próby. Gdy logowanie trwa ponad 5 minut, zamiast „OAuth state has expired” jest „Logowanie trwało za długo. Spróbuj jeszcze raz.”
- **Facebook:** pierwsze logowanie z telefonu przeszło 22.12 o 21:50. Do zgody Meta (App Review) wejdą tylko osoby z rolą w aplikacji Meta; pozostali widzą „aplikacja nieaktywna”.
- Technicznie: `src/backend.ts` (`oncePerCode`, `authReturnMessage`), test `tests/backend.test.mjs` 23–25. Bez zmian w bazie. Bramka szybka PASS.

## 22.12.2026 — Uwagi Pawła nr 46–47: wynajem niezależny od godzin pracy sauny, prośby do 22:00 dnia poprzedniego (w kodzie; migracja 0085 jeszcze nie na żywo)

- **Co zgłosił Paweł (22.12, 21:08):** „Przed wydarzeniami mogłem wcześniej wynająć saunę dużą i jacuzzi oraz małą. Nie trzeba blokować całego dnia przed wydarzeniem. Saunę można wynająć do godziny 22.00 na następny dzień. Przykład: jest 22.12, godzina 21:30 — mogę wynająć saunę na 23.12 na każdą godzinę, jeśli jest wolna, a ja jej nie zablokowałem sam tego dnia”.
- **Godziny pracy sauny dla gości nie ograniczają już wynajmu na wyłączność** (cofa to zasadę z 22.12 rano, uwagi 40–42). Klient wynajmie saunę w godzinach wynajmu z Panel → Sauna na wyłączność (ogólne i na dni tygodnia). Blokują tylko: wydarzenie w swoim czasie (nie cały dzień), potwierdzony wynajem, zamknięcie (święta) i dzień zamknięty ręcznie przełącznikiem „Sauna czynna” w Panel → Godziny pracy sauny → dzień. Dzień zamknięty tylko w zwykłym tygodniu nie blokuje wynajmu; podpis przy takim dniu mówi, jak go zablokować.
- **Nowa zasada wyprzedzenia:** prośby na dany dzień przyjmujemy do godziny z Panelu (domyślnie 22:00) dnia poprzedniego; na dziś nie. Np. 22.12 o 21:30 można prosić o 23.12 na każdą wolną godzinę, o 22:05 najwcześniej o 24.12. Ustawienie: Panel → Sauna na wyłączność → **„Prośby na jutro do”** (zamiast „Wyprzedzenie” w godzinach).
- **Klient, Wynajem:** dni „za późno” i zdanie pod kalendarzem mówią o nowej zasadzie („Prośby o wynajem przyjmujemy najpóźniej dzień wcześniej, do 22:00. Na ten dzień jest już za późno — wybierz inny dzień.”); podpis pod godzinami wymienia godzinę graniczną. Dzień zamknięty ręcznie to „nieczynne”.
- **Panel → Godziny pracy sauny** (tydzień i pojedynczy dzień): podpisy mówią, że te godziny są dla gości, a wynajem ma osobne godziny; zniknęło ostrzeżenie o „wynajmie poza godzinami” przy zmianie godzin dnia (już niepotrzebne).
- Stare aplikacje: dostają z bazy wyliczone „wyprzedzenie”, więc pokazują godziny od najwcześniejszego dozwolonego dnia.
- Technicznie: migracja `0085_rental_rules.sql`: nowe wersje `rental_defaults` (klucz `cutoffTime`, 22:00), `admin_save_rental_settings` (walidacja GG:MM), `submit_private_sauna` (reguła cutoff zamiast `minHoursAhead`; godziny ogólne, limit dni i limity próśb bez zmian), `block_rental_on_event` (bez sprawdzania godzin pracy sauny; wydarzenia, zamknięcia, dni tygodnia i dni zamknięte ręcznie zostają), `app_rental` (bez „czasu poza godzinami pracy” w zajętych; dodatkowo `cutoffTime` i wyliczone `minHoursAhead`). Test `supabase/tests/rental_rules.sql` 55 ok (bez 0085: 44 FAIL); dopasowane oczekiwania w `sauna_hours.sql` (74 ok), `private_sauna.sql` (50), `resources.sql` (102), `rental_options.sql` (41); regresja m.in. `closures` 90, `rules_followups` 34, `audit_fixes` 58, `promotions` 48, `sauna_events` 117 — 0 FAIL (`app_api`: znany 1). Aplikacja: `src/rental.ts` (`cutoffTime`, `firstRentalDay`, `earliestRentalStart`, demo bez godzin gości), `src/sauna.ts` (`demoClosedByHand`; usunięte `rentalsOutside` i `demoOpenHours`), `app/(tabs)/wynajem.tsx`, `app/admin/wylacznosc.tsx`, `app/admin/sauna.tsx`, `app/admin/wieczor.tsx`; testy `rental.test.mjs` 39 OK (także w innych strefach czasu), `sauna.test.mjs` 51 OK. Przegląd adwersaryjny SQL i aplikacji (Opus): 1 uwaga istotna (podpis w zwykłym tygodniu) poprawiona; przeklikane w trybie przykładowym (5 ekranów). Bramka szybka PASS, pełna PASS. **Kolejność wydania:** najpierw 0085 na żywo, potem OTA — stara baza dalej oddaje noce jako zajęte.

## 22.12.2026 — Uwagi Pawła nr 44–45: kalendarz Wynajmu mówi, dlaczego dnia nie da się wybrać (w kodzie; na telefony w następnej OTA)

- **Co zgłosił Paweł (22.12, 18:10–18:21):** w zakładce Wynajem 22, 23, 24 i 26 grudnia miały „brak”, choć w Panel → Godziny pracy sauny te dni były czynne. Sprawdzenie na żywej bazie: 22 i 23 — każda godzina była bliżej niż ustawione „Wyprzedzenie 24 h”; 26 — wydarzenie na cały wieczór; 24 — przy obecnych ustawieniach ma wolne godziny, więc najpewniej zakładka pokazywała dane z chwili wejścia. Ekran o żadnym z tych powodów nie mówił.
- **Klient, Wynajem → 3. Dzień i godzina:** pod numerem dnia zamiast „brak” jest powód: **„za późno”**, **„wydarzenie”**, **„zajęte”** (potwierdzony wynajem), **„nieczynne”** (sauna zamknięta tego dnia albo dzień tygodnia bez wynajmu), **„za krótko”** (sauna czynna krócej niż czas wynajmu); „zamknięte” przy zamknięciach jak dotąd. Pod kalendarzem jedno zdanie dla wybranego dnia, np. „Prośby o wynajem przyjmujemy najpóźniej 24 h przed terminem — na ten dzień jest już za późno. Wybierz inny dzień.”
- **Świeże dane:** po powrocie do aplikacji z tła (ponad minutę) na zakładce Wynajem godziny pracy i zajęte terminy pobierają się ponownie (wejście na zakładkę robiło to już wcześniej). Gdy cennika nie da się wczytać (np. brak sieci), jest komunikat i „Spróbuj ponownie” zamiast wiecznego „Wczytuję cennik…”.
- Zasadę wyprzedzenia zmieniła tego samego wieczoru uwaga nr 47 (wpis wyżej): „Prośby na jutro do”, domyślnie 22:00.
- Technicznie: bez zmian w bazie. `src/rental.ts`: `dayReason` (wydarzenie rozpoznaje po liście z `app_events`, czas poza godzinami pracy po odcinkach sięgających północy, które `app_rental` oddaje jako zajęte), `dayReasonText`, `DAY_REASON_LABEL`, `refreshRentalIfStale`, `error` w stanie; `app/(tabs)/wynajem.tsx`. Test `tests/rental.test.mjs` (sprawdzenia 33–34 z danymi jak u Pawła 22.12). Bramka szybka i pełna PASS; przeklikane w przeglądarce w trybie przykładowym.

## 22.12.2026 — Edycja na maxa, partia 12b: bon „masaż + wejście na saunę” z podziałem kwoty (w kodzie; migracja 0084 jeszcze nie na żywo)

- **Decyzja Pawła** (22.12, 18:00, uwaga nr 43): „Jeśli pakiet jest masaż plus wejście na saunę to ja decyduję ile bonów idzie za masaż a ile za saunę”.
- **Właściciel: Panel → Bony → Oferta bonów**, bon na masaż:
  - Przełącznik **„Z wejściem na saunę tego samego dnia”**.
  - Dwa zwykłe pola: **„Za masaż (zł)”** i **„Za saunę (zł)”**. Domyślnie za saunę wpisuje się cena wejścia × liczba osób, a reszta idzie za masaż. **„Przywróć domyślny podział”** wraca do tego wyliczenia.
  - Suma musi równać się cenie bonu. Inaczej bon się nie zapisze.
  - Gdy wejście na saunę nie ma jeszcze ceny, ekran o tym mówi, a za saunę podpowiada 0 zł.
  - Na liście oferty taki bon ma dopisek „z sauną”.
- **Masażysta:** w „Moje bony” widzi podział, ale nie zmienia ceny, liczby osób ani podziału. Nazwę, opis, masaż i ważność dalej zmienia sam.
- **Utarg:** karta utargu właściciela pokazuje, ile z bonów i karnetów sprzedali masażyści i ile z ich bonów jest za saunę. Masażysta w „Mój utarg” widzi tylko swoją część, bez części za saunę.
- **Klient:**
  - W sklepie, przy zamówieniu i w „Moje bony” widzi opis „masaż + wejście na saunę tego samego dnia” z liczbą osób. Kwot podziału nie widzi.
  - Gdy zapłaci takim bonem za masaż, aplikacja zapisuje mu też wieczór w saunie tego dnia za 0 zł.
  - Gdy wieczór jest pełny, zamknięty albo jest wtedy wydarzenie, płatność bonem nie przejdzie. Nic się nie zmienia, a bon zostaje do użycia innego dnia.
  - Odwołanie masażu odwołuje też wejście na saunę i oddaje bon. Tak samo działa odwołanie samego wejścia: odwołuje też masaż.
  - Rezygnacja z płatności bonem zwalnia wejście, a masaż zostaje do zapłaty na miejscu. Aplikacja mówi o tym przed potwierdzeniem.
- **Zasady:**
  - Realizacja w recepcji (po kodzie) zużywa cały bon i nie zapisuje wieczoru. Ekran o tym przypomina: klienta trzeba dopisać do listy gości. Masażysta prosi o to właściciela.
  - Pieniądze liczą się w dniu zapłaty za bon: część za masaż masażyście, część za saunę Zapieckowi. Bon Zapiecka z sauną w całości zostaje w Zapiecku.
  - Dukaty za zakup bonu masażysty: część za masaż do portfela masażysty, część za saunę do portfela Zapiecka. Anulowanie bonu zabiera jedne i drugie.
  - Sprzedany bon pamięta swój podział. Późniejsza zmiana oferty go nie rusza.
  - Gdy obsługa cofnie użycie bonu, którym klient zapłacił w aplikacji, wejście na saunę też się odwołuje. Jeśli wieczór już się zaczął, wejście zostaje w zwykłej cenie.
  - Stary bon bez podziału działa jak dotąd.
- Technicznie: migracja `0084_voucher_packages.sql`: kolumny `evening`, `massage_part`, `sauna_part` w `voucher_offers` i `vouchers` oraz `vouchers.evening_booking_id` (z indeksem); baza pilnuje, że suma części równa się cenie i że sauna jest tylko przy bonie na usługę. Podziału nie da się odczytać wprost z tabeli `voucher_offers` (uprawnienia do kolumn), więc każda nowa kolumna w tej tabeli wymaga osobnego uprawnienia. Nowe wersje: `vouchers_set_provider`, `voucher_json`, `voucher_offer_json`, `admin_voucher_offers`, `therapist_voucher_offers`, `voucher_offer_save` (nowy parametr `p_owner`), `admin_save_voucher_offer`, `therapist_save_voucher_offer`, `pay_booking_with_voucher`, `unpay_booking_voucher`, `voucher_undo_core`, `vouchers_loyalty`, `revenue_json` (nowy klucz `vouchersSaunaFromTherapists`). Nowa funkcja wewnętrzna `voucher_release_evening`. W `admin_edit_booking` poprawiony jeden warunek: przeniesiony wieczór z pakietu zostaje za 0 zł. Masaż i wieczór łączy `promotion_group` bez `promotion_id`.
- Testy bazy: `supabase/tests/voucher_packages.sql` 101 ok, 0 FAIL (bez 0084: 55 FAIL). W `run_local.sh` blok `t64` (sam blok nie był jeszcze uruchamiany). Sąsiednie testy bez FAIL: therapist_vouchers 175, vouchers 126, voucher_pay_reviews 36, audit_fixes 58, promotions 48, therapist_wallets 32, therapist_passes 18, loyalty 94, owners_reports 85, owner_edit 46, sauna_events 117; app_api 63 ok i 1 znany FAIL („duplikat nazwy odrzucony”). `rezerwacje.sql` daje oczekiwane 22 odrzucenia. 0084 nie była sprawdzana razem z 0083 (inna sesja); nie zmienia pięciu funkcji, które 0083 poprawia.
- Aplikacja: `src/vouchers.ts` (test `tests/vouchers.test.mjs` 64 OK), `src/voucher-pay.ts` (`tests/voucher-pay.test.mjs` 18 OK), `src/voucher-ui.tsx`, `src/loyalty.ts`, `src/guests.tsx`, ekrany `admin/bon-rodzaj.tsx`, `admin/bony-oferta.tsx`, `admin/bon.tsx`, `admin/lojalnosc.tsx`, `admin/rezerwacja.tsx`, `moje-bony.tsx`, `bony.tsx`, `bon-zamow.tsx`, `bon.tsx`, `utarg.tsx`, `(tabs)/konto.tsx`. Bramka szybka PASS, pełna uruchomiona przed commitem.
- Przeklikane w trybie przykładowym jako właściciel, przy szerokości 412 px: nowy bon z sauną dla 1 i 2 osób, domyślny i ręczny podział, zła suma, powrót do domyślnego podziału, ponowne otwarcie bonu, podgląd oferty Ani w „Moje bony”, sklep, zamówienie, karta bonu z przejściem do masażu, karta bonu w Panelu. Poprawki po przeklikaniu (przypomnienie o saunie w recepcji, przecinek w cenie, dopisek „z sauną”) sprawdziły tylko testy i bramka.
- Nieklikane: płatność bonem i rezygnacja z niej, teksty odwołania pakietu, widok z konta masażysty, przycisk „Wykorzystaj” oraz nowe linie w karcie utargu. Ekranów nie sprawdzano jeszcze razem z prawdziwą bazą.
- Partia 12b to ostatnia partia planu w tej edycji. Partia 13 (recepcja i menedżer) i płatności są odłożone decyzją budującego z 22.12.
- Do zrobienia: 0084 w następnym wydaniu, za zgodą budującego, po kolei po 0077, 0078, 0079, 0081 i 0082, po `select public.backup_tick()` i przed OTA. Na telefonie sprawdzić: zamówienie bonu z sauną, zapłatę nim za masaż i wieczór w „Moje wizyty”, odwołanie wizyty i powrót bonu.
- Znane drobiazgi:
  - Gdy właściciel przeniesie masaż na inny dzień, wejście na saunę zostaje w starym dniu. Trzeba je przenieść osobno.
  - Gdy właściciel zwiększy liczbę osób przy takim wejściu, dodatkowe osoby też mają 0 zł.
  - Gdy obsługa rozliczy wejście na saunę przed masażem, a masaż zostanie potem odwołany, bon wraca w całości, a wejście zostaje za darmo. Tak samo działają pakiety z promocji.
  - Po rozliczeniu samego wejścia klient nie zrezygnuje z płatności bonem. Komunikat mówi wtedy, że wieczór „już się zaczął”, choć mógł się jeszcze nie zacząć.
  - Gdy właściciel wpisze podział ręcznie, a potem zmieni liczbę osób, wpisane kwoty zostają. Do wyliczenia wraca „Przywróć domyślny podział”.
  - Gdy obsługa cofa użycie bonu dokładnie wtedy, gdy klient rezygnuje z płatności, jedna strona może zobaczyć błąd po angielsku („deadlock detected”). Dane i pieniądze zostają poprawne. Bardzo mało prawdopodobne.
  - Przy zwolnionym wejściu w uwagach rezerwacji pojawia się „Bon zwrócony”.
  - Część za saunę widać w karcie utargu, ale nie w „Raportach”.
  - W trybie przykładowym karta bonu po oznaczeniu zapłaty dalej pokazywała „Czeka na płatność”, aż do wejścia w „Bony” (starsze zachowanie).
  - Test SQL nie obejmuje kilku przypadków (np. brak ceny sauny, rozliczenie obu części, usunięcie konta z pakietem). Przegląd sprawdził je osobno, bez błędów. Limit miejsc na klienta, blokadę klienta i masaż z promocji opłacony takim bonem sprawdzono tylko w kodzie.

## 22.12.2026 — Edycja na maxa, partia 12a: własne bony masażysty (w kodzie; migracja 0082 jeszcze nie na żywo)

- **Masażysta: Panel → „Moje bony”** (nowy ekran i kafelek):
  - **Oferta:** własne bony na kwotę albo na swój masaż, z ceną, opisem i ważnością. Bon można edytować, ukryć, pokazać w sklepie i usunąć.
  - **„Sprzedaj bon”:** bon z oferty albo **„Inny bon”** (dowolna kwota lub masaż), opłacony od razu albo później.
  - **„Do opłacenia”:** zamówienia klientów. Masażysta zaznacza, jak klient zapłacił, albo anuluje nieopłacone zamówienie. O zamówieniu z aplikacji dostaje powiadomienie.
  - **„Znajdź bon po kodzie”:** sprawdzenie kodu, **„Wykorzystaj”** (bon na kwotę także w częściach) i **„Cofnij ostatnie użycie”**.
  - Niżej listy: aktywne, nagrody z karty wizyt tej osoby oraz wykorzystane i wygasłe.
- **Klient:** w sklepie i na karcie bonu widzi dopisek **„u: Ania”**. Za taki bon płaci tylko na miejscu, bez przelewu. **„Wykorzystaj”** na karcie bonu otwiera rezerwację masażu u tej osoby. Aplikacja proponuje zapłatę tym bonem tylko przy wizycie u niej.
- **Właściciel:** ten sam ekran dla każdej osoby otwiera przycisk **„Bony tej osoby”** w karcie masażysty. W ofercie bonów jest wybór **„U kogo”** (Zapiecek albo konkretna osoba). Listy bonów pokazują „u: …” i mają filtr „Czyje”. „Sprzedane bony” w utargu właściciela obejmują też bony masażystów. Baza podaje ich część osobno, ale ekran jeszcze jej nie pokazuje. Masażysta widzi w „Mój utarg” swoje sprzedane bony i karnety, osobno od kwoty za wizyty.
- **Zasady:**
  - Bon masażysty działa tylko na masaże u tej osoby, nie na saunę ani wydarzenia.
  - Dukaty za zakup trafiają do portfela tej osoby.
  - Opłacony bon anuluje albo przedłuża tylko właściciel.
  - Gdy właściciel wyłączył samodzielne zmiany, masażysta bony tylko ogląda.
  - Masażysta z wyłączonym profilem nie sprzedaje, nie zapisuje oferty i nie oznacza zapłaty. Może dalej realizować bony i anulować nieopłacone zamówienia, żeby obsłużyć klientów.
  - Bon na masaż, którego ta osoba już nie robi, sam znika ze sklepu i wraca, gdy znów go włączy.
  - Sprzedane bony zostają przypisane do masażysty, także gdy odejdzie. Dopiero całkowite usunięcie osoby z bazy robi z nich bony Zapiecka, a jej oferta idzie do archiwum.
- Technicznie: migracja `0082_therapist_vouchers.sql`: kolumna `voucher_offers.provider_id`, indeksy `voucher_offers_provider` i `vouchers_provider`; wyzwalacze `vouchers_set_provider` (bon przejmuje osobę z oferty) i `vouchers_notify_provider` (powiadomienie o zamówieniu); wspólne funkcje dla właściciela i masażysty: `voucher_offer_save`, `voucher_sell_core`, `voucher_paid_core`, `voucher_redeem_core`, `voucher_undo_core`; pomocnicze `voucher_offer_open`, `voucher_seller`, `voucher_check_massage`, `voucher_assert_provider`. API masażysty: `therapist_voucher_offers`, `therapist_save_voucher_offer`, `therapist_voucher_offer_action`, `therapist_vouchers`, `therapist_sell_voucher`, `therapist_mark_voucher_paid`, `therapist_find_voucher`, `therapist_redeem_voucher`, `therapist_undo_voucher_redemption`, `therapist_cancel_voucher`. Nowe wersje: `voucher_json`, `voucher_offer_json`, `app_voucher_shop`, `admin_save_voucher_offer`, `admin_sell_voucher`, `admin_mark_voucher_paid`, `admin_redeem_voucher`, `admin_undo_voucher_redemption`, `order_voucher`, `vouchers_loyalty`, `revenue_json` (nowe klucze `vouchersSoldTherapists`, `passesSoldTherapists`), `providers_archive_own`.
- Testy bazy: `supabase/tests/therapist_vouchers.sql` 175 ok, 0 FAIL (bez 0082: 76 FAIL); przed poprawkami po przeglądzie było 148 ok i 72 FAIL. W `run_local.sh` blok `t63` (sam blok nie był jeszcze uruchamiany). Sąsiednie testy bez FAIL: vouchers 126, voucher_pay_reviews 36, therapist_wallets 32, therapist_passes 18, loyalty 94, owners_reports 85, passes 73; tylko przed poprawkami: automation_texts 98, client_flags 133, resources 102, therapist_stage2 60, privacy_fixes 27 oraz app_api 63 ok i 1 znany FAIL („duplikat nazwy odrzucony”). 10 równoczesnych realizacji po 50 zł z bonu 200 zł: przeszły dokładnie 4 (sprawdzone przed poprawkami).
- Aplikacja: `src/vouchers.ts` (test `tests/vouchers.test.mjs` 56 OK), `src/voucher-pay.ts` (`tests/voucher-pay.test.mjs` 15 OK), `src/app-config.ts` (`tests/app-config.test.mjs` 9 OK), `src/voucher-ui.tsx`, `src/loyalty.ts`, `src/admin-ui.tsx`, ekrany `moje-bony.tsx` (nowy), `bony.tsx`, `bon-zamow.tsx`, `bon.tsx`, `masaz.tsx`, `utarg.tsx`, `(tabs)/panel.tsx`, `admin/masazysta.tsx`, `admin/bon-rodzaj.tsx`, `admin/bony.tsx`, `admin/bon.tsx`, `admin/bony-oferta.tsx`, `admin/bon-nowy.tsx`, `tests/prelaunch.cjs`. Bramka szybka PASS, pełna uruchomiona przed commitem.
- Przeklikane w trybie przykładowym jako właściciel, przy szerokości 412 px: dodanie, ukrycie, pokazanie i usunięcie bonu w ofercie, sprzedaż „Innego bonu” bez zapłaty i oznaczenie zapłaty, anulowanie zamówienia, szukanie po kodzie (także cudzy i nieznany kod), wykorzystanie części i całości, cofnięcie, nagroda z karty, zamówienie bonu Ani w sklepie, „Wykorzystaj” → masaż u Ani, „U kogo”, filtr „Czyje”, „Bony tej osoby”. Nieklikane: widok z konta masażysty, sprzedaż opłacona od razu i sprzedaż bonu z oferty, PDF i WhatsApp. Ekranów nie sprawdzano jeszcze razem z prawdziwą bazą.
- Partia 12a powstała na agentach Opus, tak jak 7–11.
- Do zrobienia: 0082 w następnym wydaniu, za zgodą budującego, po kolei po 0077, 0078, 0079 i 0081, po `select public.backup_tick()` i przed OTA. Na telefonie sprawdzić: całą drogę z konta masażysty (oferta, sprzedaż, zapłata, kod, realizacja), powiadomienie masażysty o zamówieniu, PDF z „u: Ania”.
- Znane drobiazgi:
  - Limit szukania po kodzie to 20 błędnych kodów na godzinę; poprawne się nie liczą. Licznik jest wspólny z „Dostałeś bon?” i kodem polecającym, gdzie limit to 10. Dlatego 10 pomyłek przy szukaniu blokuje tej osobie także tamte dwa pola, najdłużej na godzinę.
  - Przypomnienie o kończącym się bonie dalej proponuje „masaż albo wieczór w saunie”, także przy bonie masażysty.
  - Domyślny regulamin bonów mówi o saunie i wydarzeniach. Przy zamówieniu bonu masażysty stoi nad nim zdanie „tylko przy masażu u: Ania”, więc oba teksty sobie przeczą.
  - „Wykorzystaj” wybiera osobę i masaż, ale nie długość. Karta bonu podpowiada wtedy, który czas wybrać.
  - Gdy bon na masaż zniknie ze sklepu, bo osoba go już nie robi, w „Moje bony” dalej ma podpis „w sklepie”.
  - Właściciel nie zapisze bonu na masaż osoby z wyłączonym profilem. Komunikat mówi, że trzeba ją najpierw włączyć.
  - „Inny bon” w Panel → Bony → sprzedaż jest zawsze bonem Zapiecka. Bon masażysty spoza oferty właściciel sprzedaje przez „Bony tej osoby”.
  - Kafelek „Moje bony” zostaje u masażysty także wtedy, gdy właściciel wyłączy bony w „Funkcje aplikacji”.
  - Po anulowaniu zamówienia w „Moje bony” wiersz znika bez komunikatu.
  - Na liście bonów właściciela nagroda z karty pokazuje „u: Ania” dwa razy.
  - Przycisk przedłużenia bonu ma napis „+6 miesiące” zamiast „+6 miesięcy” (starszy błąd).
  - Tryb przykładowy liczy nagrodę z karty do sprzedanych bonów i nie chowa bonów na masaże, których osoba już nie robi.

## 22.12.2026 — Dziesięć drobnych poprawek zasad rezerwacji i wynajmu (w kodzie; migracja 0083 jeszcze nie na żywo)

Błędy z przeglądu 22.12. Większość widać dopiero, gdy właściciel zmieni ustawienia w **Panel → Przerwy i godziny**.

- **„Najdalej naprzód”** działa także na liście dni w Masażu i w kalendarzu promocji (dotąd stałe 14 i 61 dni). Aplikacja pokazuje najwyżej 60 dni naprzód, bo tyle baza oddaje za jednym razem; ekran o tym mówi.
- **„Miejsca w jednej rezerwacji”** ustawia też licznik biletów w Wydarzeniach (dotąd stałe 20).
- **Promocja dla grupy** większej niż ten limit da się zarezerwować: liczy się liczba osób, którą właściciel wpisał w promocji. Limit dalej pilnuje zwykłych biletów, a jedna osoba nie zbierze promocjami na jeden termin więcej miejsc niż ten limit albo liczba osób z promocji.
- **Wyłączona „Dowolna osoba”:** Masaż od razu wybiera pierwszą osobę, która robi dany masaż, także po zmianie masażu albo języka. Promocja prosi o wybór i niczego nie zaznacza sama.
- **„Cofnij zmiany”** w „Przerwach i godzinach” cofa też przełączniki.
- **Termin odwołania pakietu:** gdy właściciel włączył pilnowanie terminu, odwołanie sauny albo wydarzenia z pakietu nie omija już terminu masażu. Klient widzi wtedy „Odwołanie: zadzwoń” przy obu częściach.
- **Konto** odświeża „Odwołaj” od razu, gdy z bazy przyjdą zasady (znalezione przy klikaniu: po szybkim wejściu w Konto przycisk mógł zostać, choć baza i tak odmawiała).
- **Wynajem do 24:00:** „Wynajem do” sięga północy, także w godzinach na dni tygodnia (dotąd 23:30).
- **Telefon w innej strefie czasowej** pokazuje i wysyła godziny wynajmu w czasie polskim.
- **Godziny pracy sauny:** po zamknięciu dnia tygodnia komunikat mówi, ile dni ustawionych ręcznie zostaje otwartych i jak je zamknąć. Same się nie zamykają.
- Technicznie: `0083_rules_followups.sql` podmienia fragmenty aktualnych funkcji (`session_book` z nowym ostatnim parametrem `p_max`, `book_promotion`, `cancel_booking`, `app_my_bookings` + `packageMassageStart`, `admin_save_sauna_settings` zwraca `keptWithGuests` i `keptByHand`) i dodaje wewnętrzną `booking_massage_start`. Nie przepisuje ich w całości, więc nie cofa 0061 ani 0078. Wchodzi czysto i przed 0077–0079, i po nich, z tym samym wynikiem. Starsza aplikacja działa z nową bazą, a nowa aplikacja ze starszą.
- Testy: `rules_followups.sql` 34 ok (bez 0083: 20 FAIL), cały zestaw bazy razem z 0077–0081: 58 plików, 2661 ok i 1 znany FAIL („duplikat nazwy odrzucony”); trzy próby równoległe w pętli powłoki dają na tym komputerze fałszywe wyniki, jak dotąd, a próba 30 zapisów na 23 miejsca wyszła dobrze. Nowe testy w `rental`, `sauna` i `rules` najpierw padały, teraz przechodzą. Pełna bramka PASS.
- Klikanie: nowy `mobile/tests/rules-screens.cjs` przechodzi prawdziwą aplikację na lokalnej bazie (klientka, klientka w Nowym Jorku, właściciel): 20 OK, a stara wersja na tej samej bazie 14 FAIL. Punkt o promocji dla grupy naprawia sama baza, więc w tym teście przechodzi w obu wersjach.
- Gałąź `poprawki-0083` scalona z `main` 22.12 wieczorem (po uwagach 44–45; w Wynajmie powody dni liczą się już w czasie polskim). Do zrobienia: wgrać 0077–0079 i 0081–0084 po zgodzie i po świeżej kopii bazy, potem OTA. Na telefonie sprawdzić: Masaż z wyłączoną „Dowolną osobą” i komunikat po zamknięciu dnia tygodnia.
- Znane: podgląd wynajmu przy edycji w Panelu i godziny wizyt w Koncie dalej liczą się w strefie telefonu (w Polsce bez różnicy).

## 22.12.2026 — Edycja na maxa, partia 11: zasoby — gabinety, sauny i jacuzzi w Panelu (w kodzie; migracja 0081 jeszcze nie na żywo)

- **Panel → Oferta i ceny → „Zasoby”** (nowy ekran i kafelek), dwie listy:
  - **Gabinety masażu:** dodawanie, nazwa, pojemność, czas sprzątania, kolejność strzałkami ↑↓, **„Ukryj”** i **„Przywróć”**. Przy gabinecie widać liczbę przyszłych wizyt. Nowy gabinet od razu jest zablokowany w terminach już przyjętych wynajmów całego obiektu.
  - **Sauny i inne** (np. jacuzzi, balia): dodawanie, nazwa, pojemność, kolejność, ukrywanie i przywracanie. Widać, z którym pakietem wynajmu są powiązane.
- **Panel → Sauna na wyłączność:** w każdym pakiecie jest wybór **„Który zasób?”**. Powiązanie służy opisowi. Wynajem dalej blokuje całą strefę saun, a cena i liczba osób dalej wynikają z pakietu.
- **Klient:** widzi nowe nazwy gabinetów w rezerwacji i w planie. Kolejność gabinetów jest taka jak w Panelu. Katalog zwraca też listę saun; na ekranie Wynajem nic się na razie nie zmienia. Domyślny podpis pod przyciskiem masażu nie mówi już „2 gabinety”, bo ich liczba może się zmienić.
- **Zasady:** nie da się ukryć gabinetu z przyszłymi wizytami, najpierw trzeba je przenieść albo odwołać. Zawsze zostaje przynajmniej jeden gabinet. Całego obiektu i strefy saun nie da się ukryć. Ukrycie sauny odpina ją od pakietu, a przywrócenie nie przywraca powiązania. Limit osób na wieczór w saunie dalej ustawia się w „Godziny pracy sauny”. Czas sprzątania dotyczy tylko gabinetów.
- Migracja nie dodaje żadnych saun ani jacuzzi. Właściciel dopisuje je sam w Panelu.
- Technicznie: migracja `0081_resources.sql`: kolumna `resources.sort`; funkcje właściciela `admin_resources`, `admin_save_resource`, `admin_move_resource`, `admin_archive_resource`; nowe wersje `admin_save_rental_settings` (pole `resourceId` w pakiecie) i `app_catalog` (gabinety wg `sort`, nowy klucz `saunas`); wewnętrzne `resource_renumber`, `resource_number`, `resource_name_taken`. Test `supabase/tests/resources.sql` 102 ok, 0 FAIL (bez 0081: 50 FAIL), w `run_local.sh` blok `t62` (sam blok nie był jeszcze uruchamiany). Sąsiednie testy bez FAIL: closures 90, massage_breaks 52, private_sauna 47, rental_options 41, rental_owner_add 37, sauna_hours 79, booking_rules 43, price_rules 122, therapist_stage2 60, owners_reports 85, client_flags 133; app_api 63 ok i 1 znany FAIL („duplikat nazwy odrzucony”); `rezerwacje.sql` daje ten sam wynik z 0081 i bez niej. Aplikacja: `src/resources.ts` (test `tests/resources.test.mjs` 18 OK), `src/rental.ts` (`tests/rental.test.mjs` 32 OK), `src/catalog.ts` (`tests/catalog.test.mjs` 22 OK), `src/panel-layout.ts`, `src/app-config.ts`, ekrany `admin/zasoby.tsx` (nowy), `admin/wylacznosc.tsx`, `(tabs)/panel.tsx`, `tests/prelaunch.cjs`. Bramka szybka PASS, pełna uruchomiona przed commitem.
- Przeklikane w trybie przykładowym jako właściciel, przy szerokości 412 px: kafelek, dodanie gabinetu, sauny i jacuzzi, zmiana nazwy, kolejność, ukrycie i przywrócenie, odmowa ukrycia gabinetu z wizytą, błędne nazwy i liczby, pytanie „Porzucić zmiany?”, powiązanie pakietu z sauną i jego odpięcie po ukryciu, nazwa gabinetu w podsumowaniu masażu (bez wysyłania rezerwacji). Odmowy ukrycia ostatniego gabinetu nie da się tam wywołać, pilnują jej testy. Ekranów nie sprawdzano jeszcze razem z prawdziwą bazą.
- Partia 11 powstała na agentach Opus, tak jak 7–10. Wersja sprzed poprawek po przeglądzie trafiła do `main` jako „fable” (`6043e54`); commit partii 11 dodaje poprawki i dokumenty.
- Do zrobienia: 0081 w następnym wydaniu, za zgodą budującego, po kolei po 0077–0079, po `select public.backup_tick()` i przed OTA (0080 jest już na żywo). Na telefonie sprawdzić: dodanie gabinetu i czy widać go w Masażu, ukrycie i przywrócenie, powiązanie pakietu, długie nazwy na osi gabinetów w Panelu.
- Znane drobiazgi:
  - Wizyta wpisana przez właściciela bez masażysty nie liczy się do „przyszłych wizyt” gabinetu, więc taki gabinet da się ukryć. Przegląd nie znalazł w aplikacji miejsca, które tak zapisuje wizytę.
  - Rezerwacja zrobiona dokładnie w chwili ukrywania gabinetu może jeszcze do niego trafić. Bardzo mało prawdopodobne.
  - Kolejność saun i „innych” w katalogu dla klienta i w wyborze „Który zasób?” może różnić się od listy w „Zasobach”, bo numeracja jest osobna dla każdego rodzaju. Z tego samego powodu strzałki przesuwają tylko w obrębie rodzaju.
  - Wizyta dodawana przez masażystę (`therapist_add_visit`) dostaje wolny gabinet wg nazwy, a nie wg kolejności z Panelu.
  - Komunikat „są jeszcze 1 wizyt” ma złą odmianę (także przy 2–4).
  - Znaczek „Ukryty” jest w rodzaju męskim także przy saunach.
  - Długie nazwy gabinetów na osi w Panelu są ucinane do dwóch linii, więc dwie podobne nazwy mogą wyglądać tak samo.
  - Gdy cennik wynajmu się nie wczyta, „Zasoby” pokazują skróty pakietów zamiast ich nazw.
  - Jeśli właściciel ma zapisany własny podpis pod przyciskiem masażu, klient dalej widzi ten zapisany. Nie sprawdzono, czy taki jest na żywej bazie.
  - Baza nie sprawdza, czy nazwa zasobu jest zwykłym tekstem. Z ekranu aplikacji nie da się wysłać niczego innego.
  - Test SQL nie obejmuje kilku przypadków (np. odpięcie kilku pakietów naraz, kolejność saun, zmiany w tej samej chwili). Część z nich przegląd sprawdził osobno; kolejności saun nie.

## 22.12.2026 — Edycja na maxa, partia 10: współwłaściciele z Panelu i raporty z zakresem dat (w kodzie; migracja 0079 jeszcze nie na żywo)

- **Panel → Treści → „Współwłaściciele”** (nowy ekran i kafelek): lista właścicieli z datą ostatniego logowania, przy Tobie znaczek **„Ty”**, przy pozostałych **„Odbierz dostęp”** (z pytaniem). Niżej zaproszenia i ich stan: czeka na pierwsze logowanie przez Google albo Facebooka, albo zablokowane, bo konto założono e-mailem i hasłem (takie konto nie może zostać właścicielem). Zaproszenie można wycofać przyciskiem **„Cofnij zaproszenie”**.
- **Zaproszenie:** wpisuje się adres e-mail konta Google albo Facebooka, a aplikacja pyta o potwierdzenie. Kto ma już takie konto w aplikacji, zostaje właścicielem od razu. Aplikacja nie wysyła e-maila, więc tej osobie trzeba powiedzieć samemu.
- **Panel → Klienci → „Raporty”** (nowy ekran i kafelek): zakres Dziś, Ten tydzień, Ten miesiąc, Poprzedni miesiąc albo Własny (najwyżej rok naraz). Karty:
  - **Utarg na miejscu** (wg daty rozliczenia): suma, za co, sposób płatności i masażyści z paskami; pod spodem liczba nierozliczonych wizyt.
  - **Utarg po dniach**: przy zakresie dłuższym niż miesiąc 10 najlepszych dni.
  - **Klienci**: nowi, powracający i rezerwacje bez konta.
  - **Obłożenie masażystów**: godziny pracy, zajęte i puste, osobno masaże poza grafikiem.
  - **Promocje**: liczba rezerwacji i utarg.
  - **Bony i karnety** (wg daty zapłaty i użycia): sprzedane i wykorzystane.
  - **Wynajmy na wyłączność** (wg terminu wynajmu): liczba i kwota.
- **Zasady współwłaścicieli:** odebranie dostępu działa od razu. Zawsze zostaje przynajmniej jeden właściciel, a sobie dostępu odebrać nie można. Razem z dostępem znika zaproszenie, więc ta osoba nie wróci do roli przy następnym logowaniu. Kto jest połączony z kartą masażysty, zostaje masażystą.
- **Zasady raportów:** utarg liczy się w dniu rozliczenia, bony i karnety w dniu zapłaty albo użycia, wynajem w dniu terminu. Nowy klient to ten, którego pierwsza rozliczona wizyta wypada w wybranym okresie. Obłożenie liczy się tylko do tej chwili i według dzisiejszych godzin tygodniowych, także za dawne okresy. Puste godziny obejmują przerwy między masażami.
- Technicznie: migracja `0079_owners_reports.sql` (same nowe funkcje, bez zmian w tabelach i starszych funkcjach): `admin_owners`, `admin_cancel_owner_invite`, `admin_revoke_owner` (blokada przed równoczesnym odbieraniem, zasada ostatniego właściciela), `admin_report` (używa `revenue_json`, więc sumy są takie same jak w `admin_revenue`); wewnętrzne `first_identity_email`, `report_minutes`, `provider_work_spans`; zapraszanie dalej przez `admin_invite_owner` (0030). Test `supabase/tests/owners_reports.sql` 85 ok, 0 FAIL (bez 0079: 29 FAIL), w `run_local.sh` blok `t61`. Sąsiednie testy bez FAIL: one_login 23, review_fixes 29, accounts 21, login_takeover 18, password_signup 13, therapist_wallets 32, loyalty 94, promotions 48, client_flags 133, price_rules 122, automation_texts 98, owner_tools 30; app_api 63 ok i 1 znany FAIL („duplikat nazwy odrzucony”). Aplikacja: `src/owners.ts` (test `tests/owners.test.mjs` 13 OK), `src/reports.ts` i `src/reports-api.ts` (test `tests/reports.test.mjs` 19 OK), `src/panel-layout.ts`, ekrany `admin/wlasciciele.tsx` i `admin/raporty.tsx` (nowe), `tests/prelaunch.cjs`. Bramka szybka PASS, pełna uruchomiona przed commitem.
- Przeklikane w trybie przykładowym jako właściciel, przy szerokości 412 px: oba kafelki, zaproszenie (zły adres, nowy adres, ten sam drugi raz, ktoś, kto już jest właścicielem), cofnięcie zaproszenia, odebranie dostępu, wszystkie zakresy dat i błędne daty. Ekranów nie sprawdzano jeszcze razem z prawdziwą bazą.
- Partia 10 powstała na agentach Opus, tak jak 7–9. Wersja sprzed przeglądu trafiła do `main` jako „fable” (`b5bf408`), a poprawki po przeglądzie jako drugi „fable” (`f367f96`), oba przez commit w GitHub Desktop; commit partii 10 dodaje dokumenty.
- Do zrobienia: 0079 w następnym wydaniu, po kolei po 0071–0078, po `select public.backup_tick()` i przed OTA. Potrzebna osobna zgoda budującego na 0077–0079, bo dzisiejsza obejmowała 0071–0076. Na telefonie sprawdzić: zaproszenie prawdziwego konta Google, odebranie dostępu, przewijanie raportu, długie zakresy dat.
- Znane drobiazgi:
  - Wykorzystane bony obejmują też bony-nagrody z karty wizyt, a sprzedane nie. Ekran tego nie tłumaczy.
  - Ukryty albo nieaktywny masażysta, który ma wpisane godziny tygodniowe, jest w obłożeniu z wynikiem 0 %.
  - Wynajem rozliczony także przez „Rozlicz” jest i w utargu („Inne”), i w wynajmach, więc tych dwóch kwot nie należy dodawać.
  - Zajętość z kalendarza Google zmniejsza godziny pracy w obłożeniu.
  - Gdy właściciel w tej samej chwili odbiera dostęp jedynemu drugiemu właścicielowi i usuwa własne konto, może nie zostać żaden właściciel. Bardzo mało prawdopodobne, do naprawienia przez connector.
  - Data, której nie ma (np. 31.02.2026), daje podpowiedź o zapisie daty zamiast informacji, że takiego dnia nie ma.
  - W trybie przykładowym promocje, bony, karnety, wynajmy i liczba nierozliczonych wizyt są takie same w każdym zakresie, który nie jest w przyszłości.
  - Test SQL nie obejmuje kilku rzadkich przypadków (np. różny e-mail w profilu i w logowaniu, rozliczenie o 23:30, granica roku). Przegląd sprawdził te trzy osobno i wyniki były dobre.

## 22.12.2026 — Na żywo: migracje 0071–0076 i aktualizacja na telefony (partie 2–7 „edycji na maxa” i uwagi Pawła nr 39–42)

- Za zgodą budującego wgrane na żywą bazę migracje 0071–0076 (0075 i 0076 w dwóch częściach, bo łącznik zerwał jedną próbę; ta próba nic nie zmieniła) i o 16:48 wysłana aktualizacja na kanał `preview` (wersja 1.1.0, commit `a4f58e6`).
- **Decyzja budującego o nr 42:** godziny pracy sauny ograniczają wynajem na wyłączność, także w zwykłym tygodniu, ale nie ograniczają wydarzeń i nocy saunowych. Klient widzi tylko godziny, w których sauna pracuje, a baza odrzuca prośbę poza nimi. Właściciel wpisuje wynajem i wydarzenia o dowolnej porze. Wynajmy potwierdzone wcześniej zostały bez zmian (25.12, 1.01, 2.01).
- **Skutek na dziś:** Paweł ma w zwykłym tygodniu głównie 17:00–23:00 (czwartek 11:00–15:00, poniedziałek od 11:00), a godziny wynajmu kończą się o 22:00, więc klienci wynajmą saunę zwykle między 17:00 a 22:00. Żeby wynajem był możliwy wcześniej, wystarczy wpisać całodzienne godziny w Panel → Godziny pracy sauny.
- Kontrola po wgraniu: kopia bazy z 22.12, 02:23 UTC; treść funkcji i uprawnienia takie same jak w testach (7 starszych funkcji różni się tylko komentarzami, jak wcześniej); Security Advisor pokazuje te same rodzaje uwag co wcześniej; próba zmiany godzin i zamknięcia na żywo w wycofanej transakcji; publiczne funkcje aplikacji odpowiadają.
- Grupa OTA: 00c47897-e7f3-42d9-96b3-8e19475fc950; poprzednia (do wycofania): 772b11d5-cabc-4964-b601-3bf5bb7e3d9b. Awaria = aplikacja nie otwiera się albo klient nie może zarezerwować masażu lub wysłać prośby o wynajem → `npx eas-cli@latest update:rollback 00c47897-e7f3-42d9-96b3-8e19475fc950`. Baza działa też ze starszą aplikacją.
- Do sprawdzenia na telefonie: zamknąć aplikację całkiem i otworzyć (najwyżej 2 razy), na dole Konta „Wersja 1.1.0 · aktualizacja 22.12.2026”; Panel → Godziny pracy sauny → dowolny dzień → własne godziny; Konto → Moje wizyty → „Usuń” przy odwołanym wynajmie; Wynajem → godziny danego dnia.
- **Nie są na żywo:** 0077 (ceny wg dnia, partia 8) i 0078 (klienci, partia 9). Są w `main`, więc przed następną aktualizacją z `main` trzeba je najpierw wgrać, za osobną zgodą.
- **Poprawka po przeglądzie, na żywo od 22.12, 17:05 (migracja 0080, za zgodą budującego):** poszerzenie godzin zwykłego tygodnia mogło nałożyć dzień z zapisanymi gośćmi na potwierdzony wynajem na wyłączność. Przy zmianie jednego dnia baza tego pilnowała, przy zapisie tygodnia nie. Teraz odmawia i podaje dzień oraz godziny wynajmu. Nie wymaga aktualizacji na telefonach. Przed wgraniem żaden przyszły dzień nie miał gości, więc nic się nie nałożyło. Test `sauna_hours.sql` 79 ok (bez 0080: 3 × FAIL). Kontrola na żywo: treść funkcji i uprawnienia takie same jak w testach, te same rodzaje uwag Security Advisor; próba w wycofanej transakcji (z gośćmi i wynajmem 13:00–16:00 poszerzony piątek odrzucony, bez gości, przy niezmienionym tygodniu i po ustawieniu własnych godzin dnia przyjęty), po niej dni, godziny i rezerwacje bez zmian. Wgrana przed 0077–0079, które dalej czekają na osobną zgodę.

## 22.12.2026 — Edycja na maxa, partia 9: klienci u właściciela — lista, notatki, etykiety, nieobecności, blokada, eksport CSV (w kodzie; migracja 0078 jeszcze nie na żywo)

- **Panel → Klienci → „Klienci”** (nowy ekran i kafelek): lista wszystkich klientów z kontem. Szuka się po imieniu, telefonie albo e-mailu. Filtry: Wszyscy, VIP, Zablokowani, Nieobecności, Nowi (30 dni), Nieaktywni (90 dni) i każda własna etykieta. Przy osobie widać liczbę wizyt, ostatnią i następną wizytę, nieobecności i początek notatki.
- **Karta klienta** (dotknięcie osoby na liście): prywatna **notatka właściciela** (do 2000 znaków), **etykiety** (VIP jednym dotknięciem i własne, do 15), lista ostatnich 30 rezerwacji z przyciskami **„Nieobecność”** i **„Cofnij”** oraz przełącznik **„Zablokuj rezerwacje online”** z powodem, który widzi tylko właściciel. Portfel, dukaty i dane klienta zostają na tej samej karcie.
- **Blokada po nieobecnościach** (przycisk „Blokada po nieobecnościach i eksport” nad listą): przełącznik „Blokuj rezerwacje po nieobecnościach”, pole „Po ilu nieobecnościach” (1–20) i własny komunikat dla klienta. Domyślnie wyłączona.
- **„Pobierz listę (CSV)”**: plik do Excela i Arkuszy Google. Zapisują się osoby z wybranego filtra i szukania.
- **Klient:** gdy jest zablokowany, przy próbie rezerwacji masażu, wieczoru, wydarzenia, promocji albo zapisu na listę oczekujących widzi komunikat właściciela. Reszta aplikacji działa jak dotąd, także bony, karnety i zapytania o wynajem. Notatki, etykiet i powodu blokady klient nie widzi.
- **Zasady:** nieobecność można zaznaczyć dopiero po godzinie rozpoczęcia wizyty i przed jej rozliczeniem. Karnet, bon ani dukaty nie wracają same; żeby je oddać, trzeba cofnąć nieobecność i odwołać rezerwację. Cofnięcie nieobecności nie zdejmuje blokady. Odblokowanie zaczyna licznik od nowa. Liczą się tylko klienci z kontem. Pakiet masaż + wieczór to dwie rezerwacje, więc może dać dwie nieobecności. Kont właściciela i masażystów automat nie blokuje. Wizyty wpisane ręcznie przez obsługę nie podlegają blokadzie.
- „Nieobecność” jest też na ekranie zmiany rezerwacji: przy masażach z Planu dnia oraz przy gościach wieczorów i wydarzeń z listy gości.
- Technicznie: migracja `0078_client_flags.sql`: tabela `client_flags` (RLS bez reguł, bez dostępu z API), ustawienia `settings->'clients'` (`noShowLimit`, `blockedMessage`); API właściciela `admin_clients`, `admin_export_clients`, `admin_client_flags`, `admin_save_client_flags`, `admin_save_client_settings`, `admin_mark_no_show`; wewnętrzne `client_settings`, `client_blocked_check`, `client_is_blocked`, `client_no_show_count`, `client_labels`, `client_rows`; `app_me` + `blocked` i `blockedMessage`; `client_blocked_check` dopisane do `book_appointment`, `book_sauna_evening`, `book_session`, `book_promotion` i `join_waitlist`. Test `supabase/tests/client_flags.sql` 133 ok, 0 FAIL (bez 0078: 62 FAIL), w `run_local.sh` blok `t60`. Sąsiednie testy bez FAIL: therapist_clients 91, booking_rules 43, owner_edit 46, promotions 48, loyalty 94, one_login 23, price_rules 122, automation_texts 98; przed ostatnimi poprawkami w 0078 także sauna_events 117, passes 73, vouchers 126, staff_notify 18; app_api 63 ok i 1 znany FAIL („duplikat nazwy odrzucony”, taki sam bez 0078); `rezerwacje.sql` daje ten sam wynik z 0078 i bez niej. Aplikacja: `src/client-flags.ts` (test `tests/client-flags.test.mjs` 27 OK), `src/client-flags-api.ts`, `src/guests.tsx`, `src/panel-layout.ts`, ekrany `admin/klienci.tsx` (nowy), `admin/klient.tsx`, `admin/rezerwacja.tsx`, `admin/wydarzenie.tsx`, `tests/prelaunch.cjs`. Bramka szybka PASS, pełna uruchomiona przed commitem. Przeklikane w trybie przykładowym jako właściciel; wejście w „Nieobecność” z Planu dnia i z listy gości nie było klikane, bo w danych przykładowych nie ma tam gości.
- Partia 9 powstała na agentach Opus, tak jak 7 i 8. Pierwsza wersja, sprzed poprawek po przeglądzie, trafiła do `main` w commicie `5b9f65e` („fable”), razem z roboczym skryptem `supabase/run-one-p9.tmp.sh`; commit z poprawkami usuwa ten skrypt z repozytorium.
- Do zrobienia: 0078 w następnym wydaniu, po kolei po 0071–0077, po `select public.backup_tick()` i przed OTA. Na telefonie sprawdzić: udostępnianie pliku CSV na Androidzie, polskie litery po otwarciu w Excelu, przewijanie długiej listy, nieobecność i blokadę na prawdziwym koncie.
- Znane drobiazgi:
  - Nieobecności gościa bez konta nie da się cofnąć w aplikacji (okienko o tym uprzedza). Wieczoru z minionego dnia nie da się potem otworzyć, żeby go odwołać.
  - Po cofnięciu nieobecności karta może pokazać „Zablokowano automatycznie … po 1 nieobecności”, bo tekst bierze obecny licznik, a nie ten z chwili blokady.
  - Po odblokowaniu nie liczą się nieobecności z wizyt sprzed odblokowania, a karta tego nie tłumaczy.
  - „Nieaktywni” obejmują też nowe konta bez żadnej wizyty.
  - Telefony z „+48” mają w pliku CSV apostrof na początku (ochrona przed formułami).
  - Bardzo długa etykieta z szerokich liter wychodzi poza ekran.
  - Nieobecność na trwającym wieczorze albo wydarzeniu zwalnia miejsca. Cofnięcie nie sprawdza limitu, więc może być o kilka osób za dużo. Liczba wolnych miejsc na ekranie odświeża się dopiero po ponownym wczytaniu.
  - Powiadomienie o wolnym miejscu z listy oczekujących może dostać także zablokowany klient.
  - Podpis na ekranie karnetu nie mówi, że najpierw trzeba cofnąć nieobecność.
  - W trybie przykładowym każda karta klienta pokazuje portfel „Ala Nowak”.
  - Wielkości polskich liter w filtrze etykiet po stronie bazy nie da się sprawdzić lokalnie (baza testowa ma ustawienie językowe `C`).

## 22.12.2026 — Edycja na maxa, partia 8: ceny zależne od dnia tygodnia, okresu i godzin (w kodzie; migracja 0077 jeszcze nie na żywo)

- **Panel → Oferta i ceny → „Ceny wg dnia”** (nowy ekran i kafelek; także z karty osoby i z jej cennika): właściciel układa reguły cen dla całego Zapiecka albo dla wybranego masażysty, np. „weekend +20 zł”, „poniedziałki −10 %”, „24–26.12 +50 zł”, „18:00–22:00 +10 zł”. W regule ustawia się nazwę, drożej albo taniej, kwotę albo procent, dni tygodnia, okres od–do, godziny od–do oraz czego dotyczy: wszystkich masaży, jednego masażu albo jednego czasu. Pod spodem widać podgląd, np. „170 zł → 190 zł”. Regułę można wyłączyć bez usuwania: ma wtedy znaczek **„Wyłączona”**, a po końcu okresu **„Zakończona”**. Błędna data, godzina albo kwota = jasny komunikat i brak zapisu.
- **Masażysta → „Moje ceny wg dnia”** (kafelek w panelu masażysty i link z „Moje masaże i ceny”): takie same reguły dla swoich masaży. Reguły Zapiecka widzi tylko do odczytu. Gdy właściciel wyłączył samodzielne zmiany, masażysta tylko ogląda.
- **Klient:** gdy w wybranym dniu działa reguła, przy każdej godzinie widzi jej cenę („16:00 · 190 zł”), a podsumowanie pokazuje cenę z regułą dla wybranej godziny. Gdy w ciągu najbliższych 14 dni działa jakaś reguła dla tego masażu, pod zwykłą ceną jest podpis „To zwykła cena. W niektóre dni lub godziny może być inna — zobaczysz ją przy wyborze godziny.”
- **Która reguła działa:** zawsze najwyżej jedna, reguły się nie sumują. Najpierw liczą się reguły masażysty, a reguły Zapiecka dopiero, gdy żadna jego reguła nie pasuje. Potem wygrywa reguła dokładniejsza: jeden czas, potem jeden masaż, potem wszystkie masaże. Dalej reguła z datami przed regułą bez dat, a na końcu nowsza. Cena po procencie jest zaokrąglana do pełnych złotych; kwota jest dodawana dokładnie. Godzina „do” już się nie liczy: przy 16:00–19:00 masaż o 19:00 ma zwykłą cenę. Bez reguł wszystkie ceny zostają takie jak dziś.
- **Przeniesienie wizyty na inny dzień nie zmienia ceny** (jak w promocjach); właściciel może ją zmienić ręcznie. Przy dodawaniu wizyty w panelu cena z regułą wpisuje się sama, z podpisem, która to reguła; cena wpisana ręcznie zostaje.
- Technicznie: migracja `0077_price_rules.sql`: tabela `price_rules` (RLS, odczyt publiczny, zapis tylko funkcjami), `provider_price_at` (zwykła cena + jedna reguła), pomocnicze `price_rule_matches`, `price_rule_rank`, `price_rule_json`, `price_rules_of`, `price_rule_save`, `price_rule_delete`, `price_rule_keys`; API `therapist_price_rules` / `therapist_save_price_rule` / `therapist_delete_price_rule` i `admin_price_rules` / `admin_save_price_rule` / `admin_delete_price_rule`; nowe wersje `book_appointment` (z 0072) i `app_catalog` (z 0074, klucz `priceRules`), poprawione liczenie ceny w `admin_edit_massage` (z 0049), `therapist_edit_visit` i `therapist_add_visit` (z 0061). Test `supabase/tests/price_rules.sql` 122 ok, 0 FAIL (bez 0077: 69 FAIL), w `run_local.sh` blok `t59`; sąsiednie testy bez FAIL: therapist_prices 20, booking_rules 43, therapist_stage2 60, owner_edit 46, promotions 48, closures 90, therapist_clients 91, audit_fixes 58, loyalty 94, security_2026_12_02 14; app_api 63 ok i 1 znany FAIL („duplikat nazwy odrzucony”, taki sam bez 0077); `rezerwacje.sql` daje ten sam wynik z 0077 i bez niej. Aplikacja: `src/price-rules.ts` (ta sama logika co w bazie, test `tests/price-rules.test.mjs` 32 OK), `src/price-rules-api.ts`, `src/catalog.ts` (`priceRules`, `priceForAt`), `src/session.ts` (cennik i reguły odświeżają się po powrocie do aplikacji), `src/panel-layout.ts`, ekrany `ceny-dni.tsx`, `masaz.tsx`, `wizyta.tsx`, `cennik.tsx`, `admin/masazysta.tsx`, `(tabs)/panel.tsx`. Losowe porównanie ceny z aplikacji i z bazy: 3357 przypadków, 0 różnic. Bramka szybka PASS, pełna uruchomiona przed commitem. Przeklikane w trybie przykładowym jako właściciel; ostatnie trzy poprawki po przeklikaniu (zmiana osoby w adresie `?id=`, podpis przy zwykłej cenie, węższe przyciski dni) sprawdziła już tylko bramka szybka.
- Partia 8 powstała na osobnej gałęzi `edycja-partia-8`, w osobnej kopii roboczej (worktree), gdy partia 7 i poprawki Pawła (0075) były łączone w `main`.
- Do zrobienia: 0077 na żywo (0071–0076 już są), po `select public.backup_tick()` i przed OTA. **Ważne przy wdrożeniu: reguły włączać dopiero po OTA, bo stara aplikacja pokazuje zwykłą cenę, a baza zapisze cenę z regułą.** Na telefonie sprawdzić: godziny z cenami na wąskim ekranie i przy dużej czcionce, ekran z konta masażysty, „wstecz” Androida w edycji reguły.
- Znane drobiazgi: reguły (także wyłączone) da się odczytać przez API bez logowania (same reguły cen, bez danych klientów); przy obniżce dokładnie 100 % komunikat mówi „nie może być większa niż 100 %”, choć 100 % też jest odrzucane; karta masażu („od 170 zł”) i przyciski długości pokazują zwykłą cenę (celowo, przy długościach jest podpis); nazwę z samych tabulatorów aplikacja odrzuci, ale baza ją przyjmie (`btrim`); `therapist_price_rules` nie odrzuca nieznanych kluczy; dane młodsze niż ok. 1–2 minuty nie są odświeżane, więc regułę zmienioną przed chwilą otwarta aplikacja może pokazać z opóźnieniem; brak osobnego testu SQL na kolejność kilku reguł tego samego masażysty i na granice doby w niedziele zmiany czasu.
- Środowisko: `expo export` z drugiego worktree dawał pustą paczkę, prawdopodobnie przez wspólny cache Metro w `%TEMP%\metro-cache` (`node_modules` jako junction); działa z osobnym `TEMP`/`TMP`. Przed każdą OTA sprawdzić, że paczka ma ok. 3,3 MB (tyle miał dobry eksport web, zepsuty 1,2 MB) i zawiera teksty ekranów, np. „Ceny wg dnia”.

## 22.12.2026 — Uwagi Pawła nr 39–42: „Usuń” przy odwołanych wynajmach, godziny pracy sauny na każdy dzień (na żywo i na telefonach od 22.12)

- **Klient, Konto → Moje wizyty (nr 39):** przy wynajmie odwołanym albo odrzuconym jest przycisk **„Usuń”** (z pytaniem). Wynajem znika tylko z listy klienta; właściciel widzi go dalej w Zapytaniach. Gdy właściciel wróci do takiej prośby (np. ją przyjmie), klient znów ją widzi, także po późniejszym odwołaniu.
- **Panel → Godziny pracy sauny (nr 40–42, dawniej „Sauna” / „Wieczory w saunie”):** godziny zwykłego tygodnia wpisuje się ręcznie (np. 10:00 i 24:00), z przyciskiem „Wszystkie dni jak…”. Niżej **każdy dzień osobno** na miesiąc naprzód (i „Pokaż kolejny miesiąc”): dotknięcie dnia otwiera jego własne godziny, przełącznik zamyka albo otwiera ten jeden dzień, „Wróć do zwykłych godzin” cofa zmianę.
- Klienci wynajmą saunę na wyłączność tylko w godzinach pracy sauny, w zwykłym tygodniu i w dniu z własnymi godzinami (w granicach godzin wynajmu, które ustawia się osobno; na ekranie jest do nich przycisk). Wydarzeń i nocy saunowych te godziny nie ograniczają, a właściciel wpisze wynajem o dowolnej porze.
- Ze zwykłego dnia zniknęło **„Dopisz gościa”**: gości dopisuje się przy wydarzeniu albo nocy saunowej (przycisk „Przejdź do wydarzeń”). Goście już zapisani na dany dzień (np. z promocji) są dalej widoczni, można ich zmienić, rozliczyć i odwołać. Napisy „wieczór otwarty” zniknęły z tych ekranów.
- Zabezpieczenia: przy zmianie godzin aplikacja ostrzega o zapisanych gościach i o potwierdzonym wynajmie poza nowymi godzinami; baza nie pozwoli rozciągnąć dnia z gośćmi na godziny wynajmu na wyłączność ani wpisać na dziś godzin, które już minęły.
- Pola godzin (także grafik i przerwy): samo „9” wpisane w miejsce „17:00” to teraz 9:00, wcześniej było po cichu ignorowane.
- Technicznie: migracja `0075_sauna_hours.sql` (`venue_inquiries.client_hidden_at`, `hide_my_rental`, wyzwalacz `venue_inquiries_client_reopened`; `sessions.own_hours`, `admin_set_sauna_hours`, `sauna_open_hours`; nowe wersje `app_my_rentals` (0059), `app_sauna_evenings` + `ownHours` (0007), `admin_save_sauna_settings` (0007), `admin_set_sauna_evening` (0007, tylko teksty), `block_rental_on_event` i `app_rental` (0073)); test `supabase/tests/sauna_hours.sql` 75 ok (bez 0075 pada), sąsiednie testy bez nowych FAIL. Aplikacja: `src/sauna.ts` (`setHours`, `hoursOf`, `hoursText`, `rentalsOutside`; godziny w czasie polskim także na telefonie w innej strefie), `src/sauna-hours-ui.tsx`, `src/slots.ts` (`typedHM`), `src/closures.ts` (`warsawHM`, `warsawAt`), `src/rental.ts` (`canRemove`, `hideMyRental`), ekrany `admin/sauna.tsx`, `admin/wieczor.tsx`, `(tabs)/konto.tsx`. Przegląd kodu z weryfikacją: 14 uwag, wszystkie poprawione. Bramka szybka PASS; przeklikane na lokalnej bazie testowej (klient i właściciel).
- Do zrobienia: `tests/e2e.cjs` szuka jeszcze starych napisów z panelu sauny („Zapisz ustawienia”, „Dopisz gościa”).

## 22.12.2026 — Edycja na maxa, partia 7: teksty automatycznych wiadomości właściciela i własne teksty masażysty (na żywo i na telefonach od 22.12)

- **Panel → Powiadomienia → „Edytuj teksty wiadomości”** (albo nowy kafelek „Teksty wiadomości”): właściciel zmienia tytuł i treść 18 automatycznych wiadomości do klientów: potwierdzenia, przypomnienia, zmiana i odwołanie wizyty przez masażystę, lista oczekujących, wolne miejsca, „Dawno Cię nie było”, bony, karnety, opinie, dukaty, urodziny. W tekst wstawia się pola w klamrach, np. `{imie}`, `{kiedy}`, `{masaz}`; pod spodem widać podgląd i licznik znaków. Jest „Przywróć domyślny”, a przy wiadomościach, które da się wyłączyć, przełącznik (czasem wspólny dla kilku, jest o tym podpis). Literówka w polu albo za długi tekst = jasny komunikat i brak zapisu.
- **Nowy automat „Potwierdzenie rezerwacji”** (masaż i bilet): klient dostaje wiadomość od razu po rezerwacji. **Domyślnie wyłączony**, włącza go właściciel. Przy rezerwacji późnym wieczorem (od 21:50) wiadomość podaje konkretny dzień zamiast „jutro”, bo klient przeczyta ją dopiero rano.
- **Masażysta → Moje wiadomości do klientów** (nowy ekran i kafelek; właściciel: karta osoby → „Wiadomości do klientów”, z `?id=`): własne teksty 5 wiadomości o swoich masażach i przełącznik **„Używaj moich tekstów”**. Kolejność: tekst masażysty (gdy włączony), potem tekst właściciela, potem domyślny. Notatka masażysty przy zmianie albo odwołaniu wizyty zawsze dociera do klienta, także gdy własny tekst nie ma pola `{wiadomosc}`.
- Oba ekrany pytają „Porzucić zmiany?”, gdy wychodzi się bez zapisu. Dopóki nikt nic nie zmieni, wiadomości są co do znaku takie jak dziś (porównane na bazie z migracją i bez niej). Własne nazwy „dukatów” z Panel → Teksty aplikacji działają teraz też w wiadomościach z bazy.
- Technicznie: migracja `0076_automation_texts.sql` (0075 należy do poprawek Pawła z innej sesji): `automation_text_defaults`, różnice w `locations.settings->'automations'`, `admin_automation_texts` / `admin_save_automation_texts`, kolumna `providers.messages`, `therapist_messages` / `therapist_save_messages`, wyzwalacz `bookings_client_confirm`, `pl_dukaty` czyta `dukaty.one/few/many` z `settings->'texts'` (nie z marki), nowe wersje `push_run_automations`, `voucher_run_reminders`, `pass_run_reminders`, `review_run_requests`, `loyalty_run`, `visit_tell`, `push_automation_on`, `admin_set_push_automation`, `admin_push_overview`. Test `supabase/tests/automation_texts.sql` 98 ok (bez 0076: 61 FAIL), w `run_local.sh` blok `t58`; sąsiednie testy bez FAIL: push 56, staff_notify 18, vouchers 126, passes 73, loyalty 94, therapist_wallets 32, voucher_pay_reviews 36, booking_rules 43, closures 90, therapist_clients 91, therapist_stage2 60. Aplikacja: `src/automation-texts.ts` (test 22 OK, pilnuje zgodności z migracją), `src/message-editor.tsx`, `src/leave-guard.ts` (pytanie przy wyjściu), `src/admin-ui.tsx` (`Field` z opcjonalnym `count`), `src/push.ts`, `src/panel-layout.ts`, ekrany `admin/teksty-automatow.tsx`, `moje-wiadomosci.tsx`, `admin/push.tsx`, `admin/masazysta.tsx`, `(tabs)/panel.tsx`. Bramka szybka i pełna PASS (znane ostrzeżenie `expo install --check` nie blokuje); przeklikane w trybie przykładowym jako właściciel.
- Od partii 7 agenci budujący i sprawdzający pracują na Opusie (decyzja budującego, 22.12).
- Do zrobienia: na telefonie sprawdzić „wstecz” Androida z niezapisanym tekstem i ekran z konta masażysty.
- Poza zakresem, na później (partia „W1a-b”): wiadomości jednorazowe nadal mają stałe teksty — bon gotowy i wykorzystany, karnet, dodane dukaty, polecenie, zmiany właściciela w `admin_edit_booking` / `admin_edit_massage`. Powiadomień dla obsługi też nie da się edytować.
- Znane drobiazgi: szablony masażystów (`providers.messages`) da się odczytać przez API bez logowania (same teksty, bez danych klientów); przypomnienie dzień przed i lista oczekujących nadal mogą w nocy ułożyć tekst z „jutro”, który wyjdzie rano (tak jest od 0012); przełącznik „Wolne miejsca dziś wieczorem” jest widoczny z podpisem, że klienci nie rezerwują teraz pojedynczych wieczorów; własne teksty „Bon czeka” i „Na karnecie czekają wejścia” nie mają osobnego testu wysyłki.

## 22.12.2026 — Edycja na maxa, partia 6: galeria, certyfikaty, specjalizacje i języki masażysty; prywatne notatki o klientach i stali klienci (na żywo i na telefonach od 22.12)

- **Masażysta → Mój profil** (właściciel: karta osoby → „Profil dla klientów”, z `?id=`): cztery nowe karty — **Galeria** (do 30 zdjęć), **Certyfikaty i szkolenia** (nazwa, rok, zdjęcie; do 20), **Specjalizacje** (krótkie hasła, do 15) i **Języki** (lista 11 języków). Klient widzi to na karcie masażysty (specjalizacje, „Mówi po polsku i angielsku”, certyfikaty z miniaturami, galeria), a przy wyborze masażu pojawia się wiersz **„Język masażysty”** — po wybraniu języka zostają tylko osoby, które nim mówią (także przy „Dowolna osoba”).
- **Masażysta → Moi klienci** (nowy ekran i kafelek w panelu masażysty; właściciel: Panel → Klienci → „Klienci masażystów” albo karta osoby → „Klienci i notatki”): osoby, które były u tej osoby na masażu, z liczbą wizyt, ostatnią i następną wizytą, szukaniem i filtrem „Stali”. **Stały klient od N wizyt** to pole liczbowe (domyślnie 5). Przy każdym kliencie **prywatna notatka** (do 2000 znaków), którą widzi tylko masażysta — właściciel zobaczy ją dopiero, gdy masażysta włączy „Pokaż notatki właścicielowi” (tego przełącznika właściciel nie zmieni sam).
- Technicznie: migracja `0074_therapist_profile_clients.sql` (kolumny `providers.gallery`, `certificates`, `specialties`, `languages` z walidacją w `profile_certificates` / `profile_specialties` / `profile_languages`; nowe wersje `therapist_save_profile`, `app_catalog`, `therapist_unused_photos` (zdjęcia galerii i certyfikatów nie są sprzątane); tabele `provider_client_notes` i `provider_client_prefs` bez dostępu z API; funkcje `therapist_clients`, `therapist_client_note`, `therapist_save_client_prefs`); test `supabase/tests/therapist_clients.sql` 91 ok (bez 0074: 55 FAIL), sąsiednie testy bez FAIL. Aplikacja: `src/therapist-extras.ts` (test 10 OK), `src/clients.ts` (test 14 OK), `src/catalog.ts`, `src/media.ts` (kadry `gallery` i `document`), ekrany `profil.tsx`, `masazysta.tsx`, `masaz.tsx`, nowy `moi-klienci.tsx`, kafelki w `(tabs)/panel.tsx` i `src/panel-layout.ts`, przycisk w `admin/masazysta.tsx`. Bramka szybka i pełna PASS; przeklikane w trybie przykładowym.
- Drobiazg na później: zdjęcie z `site/` podpięte do profilu masażysty nie jest jeszcze chronione przed sprzątaniem w `admin_unused_photos`.

## 22.12.2026 — Edycja na maxa, partia 5: zamknięcia i święta z komunikatem, godziny wynajmu na dni tygodnia (na żywo i na telefonach od 22.12)

- **Panel → Zamknięcia i święta** (nowy kafelek w grupie „Oferta i ceny”): zamknięcie całego obiektu, samych gabinetów albo sauny i wydarzeń, od–do (całe dni), **komunikat dla klientów** (do 200 znaków) i notatka dla siebie. Gdy w tym czasie są już rezerwacje, aplikacja je wylicza („2 masaże, 1 bilet, 1 wynajem”) i zapisuje dopiero po „Zapisz mimo to” — przeniesienie albo odwołanie zostaje w rękach właściciela. Minione zamknięcia widać jeszcze 30 dni (tylko do usunięcia).
- **Klient:** baner z datami i słowami właściciela na Start (najbliższe zamknięcie w ciągu 14 dni), w Wydarzeniach i w Wynajmie; przy masażu dni zamknięte są wyszarzone jako „nieczynne” (dotknięcie pokazuje komunikat); baza odrzuca rezerwację masażu, bilet i prośbę o wynajem w zamkniętym terminie z tym komunikatem (także bez logowania). Właściciel rezerwuje i dodaje gości zawsze — np. własne wydarzenie w święta.
- **Panel → Sauna na wyłączność → Godziny na dni tygodnia:** każdy dzień ma ogólne godziny, dopóki właściciel go nie zmieni: dzień można wyłączyć („nie wynajmujemy”) albo zawęzić godziny (w granicach ogólnych, co 30 min). Klient widzi godziny danego dnia w zakładce Wynajem („Wynajem w sobotę: 12:00–20:00”, dni wyłączone jako „nieczynne”), a baza odrzuca prośbę poza nimi.
- Poprawka w migracji 0072 (jeszcze nie na żywo): `session_book` wrócił do wersji z 0064 — przy wydarzeniu z ukrytą liczbą miejsc klient znów widzi „Wolnych miejsc jest mniej, niż wybrano” zamiast liczby (partia 4 przepisała starszą wersję z 0056). Test `review_fixes.sql` dopasowany do komunikatu „Masaże rezerwujemy najwyżej N dni do przodu”.
- Technicznie: migracja `0073_closures.sql` (tabela `closures` z RLS bez reguł, `closure_hit`, `closure_text`, wyzwalacze `resource_reservations_closure_block` i `booking_items_closure_block`, `block_rental_on_event` z 0067 + zamknięcia + `rental_check_day_hours`, `app_closures`, `admin_closures`, `admin_save_closure` (błąd `ZC001` bez `force`), `admin_delete_closure`, nowe wersje `app_availability` (0072 + blokady gabinetów), `app_rental` (0067 + `hoursByDay` + zamknięcia w `busy`), `rental_defaults`, `admin_save_rental_settings` (walidacja `hoursByDay`, brak klucza = bez zmian, dni przycinane do ogólnych godzin)); test `supabase/tests/closures.sql` 90 ok (bez 0073 pada: 49 FAIL), sąsiednie testy bez nowych FAIL. Aplikacja: `src/closures.ts` (czas Warszawy liczony bez `Intl`, test `tests/closures.test.mjs` 16 OK), `src/closure-ui.tsx` (baner), `app/admin/zamkniecia.tsx`, kafelek w `src/panel-layout.ts`, `src/session.ts` (zamknięcia odświeżane przy starcie i po powrocie do aplikacji), `src/rental.ts` (`hoursByDay`, `hoursFor`, `startTimes` z dniem, test `tests/rental.test.mjs` 28 OK), ekrany `admin/wylacznosc.tsx`, `(tabs)/wynajem.tsx`, `masaz.tsx`, `(tabs)/index.tsx`, `(tabs)/wydarzenia.tsx`; `src/admin-ui.tsx` (licznik znaków w polu nie wychodzi poza kartę, kompaktowe steppery mają pole dotyku 48 dp). Bramka szybka i pełna PASS; przeklikane w trybie przykładowym (Pixel 7).

## 22.12.2026 (noc) — Edycja na maxa, partia 4: zasady rezerwacji jako pola, wolne i limity masażysty (na żywo i na telefonach od 22.12)

- **Panel → Przerwy i godziny („Dla wszystkich”)** ma trzy nowe pola, które dotąd były wpisane na stałe: **Najdalej naprzód** (dni; było 180), **Zaplanowane masaże na klienta** (było 8), **Miejsca w jednej rezerwacji** na wydarzenie (było 20) — oraz dwa przełączniki: **„Klient może wybrać „Dowolna osoba””** (wyłączone = klient zawsze wskazuje konkretną osobę) i **„Odwołania pilnuje aplikacja”** (po oknie „Bezpłatne odwołanie” klient nie odwoła sam w aplikacji, tylko dostanie prośbę o telefon; właściciel odwołuje zawsze). Domyślnie wszystko jak dotąd.
- **Masażysta → Moje wolne i limity** (nowy ekran, kafelek w panelu masażysty; właściciel: Panel → „Wolne masażystów” albo karta osoby → „Wolne i limity tej osoby”): urlop i dni wolne (od–do, powód) — przez te dni klienci nie widzą tej osoby; wolne na dni z umówionymi wizytami aplikacja odrzuca („najpierw przenieś albo odwołaj”); zajęte godziny z kalendarza Google widać na tej samej liście (tylko do odczytu). Własne zasady: **Najpóźniej przed wizytą** (minuty; puste = jak w Zapiecku) i **Najwyżej wizyt dziennie** (puste = bez limitu; po komplecie klienci widzą następny dzień).
- Technicznie: migracja `0072_booking_rules.sql` (`massage_rules` + `admin_save_massage_rules` z nowymi kluczami, `providers.rules`, `therapist_rules`, `therapist_save_rules`, `therapist_time_off_add/remove`, `therapist_time_offs`, `app_availability` + `rules.therapists`, nowe wersje `book_appointment` (0065 → limity z pól, własne wyprzedzenie i limit dzienny), `cancel_booking` (0049 → pilnowane okno) i `session_book` (0056 → miejsca z pola)); test `supabase/tests/booking_rules.sql` 43 ok, sąsiednie `massage_breaks.sql` 52, `sauna_events.sql` 117, `audit_fixes.sql` 58, `event_rental.sql` 19 bez FAIL. Aplikacja: `src/massage-rules.ts` (nowe klucze, `leadFor`), `src/slots.ts` (`therapistRules` w `freeSlots`: własne wyprzedzenie i komplet dzienny), `src/availability.ts` (wolne i zasady, także w trybie przykładowym), `src/time-off.ts` (daty „24.12.2026”), `src/session.ts` (termin odwołania wg okna), ekrany `wolne.tsx`, `przerwy.tsx`, `masaz.tsx`, `promocja.tsx`, `panel.tsx`, `admin/masazysta.tsx`, kafelek „Wolne masażystów”. Testy `tests/rules.test.mjs` 7 OK; bramka szybka i pełna PASS; przeklikane w trybie przykładowym.

## 22.12.2026 (noc) — Edycja na maxa, partia 3: formularz rezerwacji, wygląd bonu i regulamin karnetu, własna nazwa „Dukaty” (na żywo i na telefonach od 22.12)

- **Panel → Formularz rezerwacji:** oświadczenie zdrowotne przy masażu i osobno przy wydarzeniach / saunie — każde z przełącznikiem i własną treścią (puste = dotychczasowy tekst). Własne pytania przy rezerwacji (najwyżej 10): tekstowe albo do zaznaczenia, wymagane albo nie, przy masażu, wydarzeniach albo obu; kolejność strzałkami. Klient widzi je w kroku „Przed masażem” (wymagane z gwiazdką), a odpowiedzi trafiają do uwag wizyty, więc masażysta i właściciel widzą je w Planie dnia. Przy wydarzeniach i promocjach na razie tylko oświadczenie (pytania czekają na pole uwag przy biletach).
- **Panel → Oferta bonów → Wygląd bonu (PDF i druk):** logo na bonie (własne z Marki albo baner z aplikacji) z przełącznikiem, nagłówek (domyślnie „BON PODARUNKOWY”), stopka (nazwa z Marki dopisuje się sama), kolor ramki i napisów (paleta albo własny #RRGGBB). Zapis razem z ustawieniami bonów.
- **Panel → Karnety w ofercie → Regulamin karnetu:** własny tekst; klient rozwija go w sklepie z karnetami nad listą. Puste = bez regulaminu.
- **Panel → Teksty aplikacji → Program lojalnościowy:** własna nazwa punktów w trzech formach („1 dukat / 2 dukaty / 5 dukatów”) i nazwa programu w nagłówkach. Komunikaty z bazy (powiadomienia) nadal mówią „dukaty” — to partia 7.
- Technicznie: te same funkcje `app_config()` / `admin_save_config()` z 0071 (migracja jeszcze nie na żywo, więc rozszerzona w tym samym pliku) o sekcje `bookingForm` (`config_clean_booking_form`: 10 pytań, id `a-z0-9-`, treść 1–120, rodzaj text/yesno, miejsce masaz/wydarzenia/oba) i `documents` (`config_clean_documents`: nagłówek 40, stopka 200, kolor `#RRGGBB`, regulamin 2000); test `supabase/tests/app_config.sql` 55 ok (bez 0071 pada). Aplikacja: `src/booking-form.ts` (test `tests/booking-form.test.mjs` 6 OK), `src/app-config.ts` (sekcje, nazwy dukatów w tekstach), `src/voucher-ui.tsx` (`voucherLook`: logo z aplikacji w base64 na telefonie, własne z sieci), `src/loyalty.ts` (`dukaty()` z nazwami właściciela), `src/loyalty-ui.tsx`, ekrany `admin/formularz.tsx`, `admin/bony-oferta.tsx`, `admin/karnety-oferta.tsx`, `karnety.tsx`, `masaz.tsx`, `wydarzenia.tsx`, `promocja.tsx`, kafelek „Formularz rezerwacji” w Panelu. Bramka szybka i pełna PASS; przeklikane w trybie przykładowym: pytanie dodane w Panelu widać przy masażu, karta wyglądu bonu, regulamin karnetu.
- Do sprawdzenia na telefonie po OTA: wysłanie PDF bonu z logo (Moje bony → bon → Wyślij PDF) — w podglądzie przeglądarka nie generuje PDF.

## 22.12.2026 (noc) — Edycja na maxa, partia 2: teksty aplikacji, marka i logo, przełączniki funkcji (na żywo i na telefonach od 22.12)

- **Panel → Teksty aplikacji:** nazwy zakładek na dole (Start, Wydarzenia, Wynajem, Masaż, Blog, Konto, Panel), powitanie na Start (mały napis, powitanie, napis pod nim) i nagłówki ekranów (Masaż z dużym przyciskiem i podpisem, Wydarzenia, Wynajem, Blog z kartą Forum i listą Wiedza, Konto). Puste pole = tekst domyślny (widać go jako podpowiedź), „Przywróć domyślny” przy każdym polu, zapis jednym przyciskiem.
- **Panel → Marka i logo:** nazwa obiektu i hasło (domyślnie „Sauna Zapiecek · Para z Serca”), własne logo z telefonu (szeroki kadr) albo powrót do logo Zapiecka, tło ramki z logo (krem / ciemne / jak w aplikacji) z podglądem, przełącznik „Logo u góry Startu”, zdjęcie na Start pod logo (16:9) z własnym przełącznikiem.
- **Panel → Funkcje aplikacji:** osiem przełączników: Wydarzenia, Sauna na wyłączność, Blog, Forum, Bony, Karnety, Program lojalnościowy, Promocje. Wyłączona część znika klientom od razu: zakładka z paska na dole, karty i skróty ze Startu, karty w Koncie, pozycje w zakładce Masaż, karta Forum w Blogu, kafelki w Panelu; kto wejdzie z linku albo powiadomienia, widzi kartę „ta część jest teraz wyłączona” z przyciskiem na Start. Dane (bony, karnety, dukaty, wpisy) zostają.
- Trzy nowe kafelki w grupie „Treści i wygląd”. Ustawienia aplikacja pamięta w telefonie, więc zakładki i logo są właściwe od pierwszego rysowania, a z bazy odświeża je przy każdym starcie. Stara baza (bez 0071) i tryb przykładowy działają jak dotąd.
- Technicznie: migracja `0071_app_config.sql` (`app_config()` publiczna; `admin_save_config(sekcja, p)` tylko dla właściciela, z walidacją: klucze tekstów `a.b`, długości 300 / 60 / 80, pliki tylko z kosza `media` pod `site/`, tło logo z listy, przełączniki tak/nie, nieznane pola odrzucane), test `supabase/tests/app_config.sql` 37 ok (bez 0071 pada). Aplikacja: `src/app-config.ts` (domyślne wartości, odczyt odporny na śmieci, `featureForRoute`), `src/boot-store.ts`, `src/config-ui.tsx`, `src/brand-ui.tsx` (`BrandBanner`, `BrandHero`), `src/media.ts` (`pickAndUploadBrandImage`, kadr 8:3 dla logo), ekrany `admin/teksty.tsx`, `admin/marka.tsx`, `admin/funkcje.tsx`; zmiany w `(tabs)/_layout.tsx`, `index.tsx`, `konto.tsx`, `rezerwuj.tsx`, `wiedza.tsx`, `wydarzenia.tsx`, `wynajem.tsx`, `bony.tsx`, `karnety.tsx`, `lawka.tsx`, `portfel.tsx`, `panel.tsx`, `src/panel-layout.ts`, `src/home.ts`, `src/session.ts`. Test `tests/app-config.test.mjs` 8 OK; bramka szybka i pełna PASS; przeklikane w trybie przykładowym.

## 21.12.2026 — Aktualizacja OTA: układanie kafelków Panelu, link masażysty, logo mandali — wysłana na telefony

- Za zgodą budującego ok. 23:20 wysłana na kanał `preview` (wersja 1.1.0, commit `8743ba4`): partia 1 „edycji na maxa” (Panel → „Ułóż”, Mój profil → „Mój link do rezerwacji”) i baner z logo mandali na Start i przy logowaniu. Bez zmian w bazie.
- Grupa OTA: 772b11d5-cabc-4964-b601-3bf5bb7e3d9b; poprzednia (do wycofania): 6ffea86a-4414-4c14-a336-b6bfd11139db. Awaria = Start albo Panel nie otwiera się lub kafelki nie reagują → `npx eas-cli@latest update:rollback 772b11d5-cabc-4964-b601-3bf5bb7e3d9b`.
- Do sprawdzenia na telefonie: zamknąć aplikację całkiem i otworzyć (najwyżej 2 razy); na dole Konta „Wersja 1.1.0 · aktualizacja 21.12.2026 23:…”; nowe logo na Start; Panel → „Ułóż” → przypnij i przesuń kafelek, zamknij i otwórz aplikację — układ zostaje; masażysta: Mój profil → „Udostępnij link” otwiera okno udostępniania.
- Strona `/u/` (cel linku masażysty) będzie działać po pushu i publikacji strony (workflow `site.yml`).

## 21.12.2026 — Logo mandali w aplikacji: baner na Start i przy logowaniu (w kodzie, nie na telefonach)

- Na prośbę budującego („użyj tego logo, zobaczymy jak wygląda na telefonie”): baner u góry Startu i na karcie logowania pokazuje logo mandali „Sauna Zapiecek · Para z Serca” — mandala po lewej, napisy po prawej, na kremowym tle logo. Ramka banera ma kolor tła logo (nie zależy od palety), z cienką linią z palety.
- Ikona aplikacji i ekran startowy zostają stare: to pliki w `app.json`, czyli nowy APK (po 1.2.0).
- Technicznie: `grafiki/zrodla/baner-logo-mandala.py` (poza repo) składa `mobile/assets/images/logo-banner.png` (900 × 337) z `grafiki/logo-mandala-2026-12-21/logo-kremowe.png` (ten sam plik, który przysłał budujący); `BRAND.cream` w `src/theme.ts`, `src/brand-ui.tsx`. Inne logo = podmiana pliku i koloru `BRAND.cream`. Bramka pełna PASS, podgląd Startu i logowania sprawdzony w przeglądarce.

## 21.12.2026 — Edycja na maxa, partia 1: układanie kafelków Panelu i link masażysty „u Ani” (w kodzie, nie na telefonach)

Plan całej listy „edycja na maxa” (co właściciel i masażyści ustawiają sami) z kolejnością partii: `docs/21-edycja-na-maxa.md`.

- **Panel właściciela → „Ułóż”** (obok „Szukaj w Panelu”): każdy kafelek dostaje strzałki ◀ ▶, które przesuwają go w jego grupie, i „Przypnij”, które daje go na górę do nowej grupy „Przypięte” (tam „Odepnij” wraca na miejsce). „Przywróć domyślny układ” cofa wszystko po pytaniu, „Gotowe” kończy. Układ zapamiętuje ten telefon, tak jak zwinięcie grup. Czerwona etykieta „1 nowe” liczy się w grupie, w której kafelek jest teraz; gdy wszystkie kafelki „Dziś” są przypięte, liczniki dnia i najbliższe wydarzenie zostają na górze. Przy szukaniu układanie jest wyłączone.
- **Masażysta → Mój profil → „Mój link do rezerwacji”:** link `https://sauna-zapiecek.expo.app/u/?t=…&n=Ania` z przyciskami „Udostępnij link” (WhatsApp, Instagram, SMS; w przeglądarce okienko z linkiem do skopiowania) i „Otwórz stronę”. Właściciel ma to samo na profilu każdej osoby (Panel → Masażyści → osoba → profil). Klient z aplikacją trafia od razu na kartę tej osoby w Masażu; bez aplikacji widzi stronę z „Pobierz na Androida”. Otwieranie linku https prosto w aplikacji bez pytania (App Links) będzie dopiero w APK 1.2.0 (wpis w `app.json`).
- Technicznie: `src/panel-layout.ts` (`applyLayout`, `togglePin`, `moveTile`, `parseLayout`, klucz `zapiecek.panel.layout.v1`), `app/(tabs)/panel.tsx` (tryb „Ułóż” z animacją `LayoutAnimation`, w nim kafelek jest zwykłym pudełkiem bez przycisku), `src/booking-link.ts`, `app/profil.tsx`, nowa strona `site/u/index.html` (Android: `intent://` z powrotem na `/pobierz/`, inne telefony: `saunazapiecek://masaz?t=…`; parametry wstawiane jako tekst, id tylko gdy wygląda jak uuid). Testy `tests/panel.test.mjs` 30 OK, `tests/booking-link.test.mjs` 5 OK; bramka szybka i pełna PASS. Przeklikane w trybie przykładowym (412 × 915): Ułóż → przypnij „Bony” → przesuń „Powiadomienia” → Gotowe → odświeżenie zachowuje układ → Przywróć domyślny; profil Ani z linkiem i okienkiem „Twój link”; strona `/u/` z przeglądarką Androida daje `intent://…`, a złe id i HTML w imieniu są nieszkodliwe. Bez zmian w bazie.
- Do zrobienia: push, aktualizacja na telefony (po pytaniu, czy nie koliduje z buildem 1.2.0) i publikacja strony (workflow `site.yml`) — bez niej link `/u/` daje 404.

## 21.12.2026 — Aktualizacja OTA z uwagami 32–38 wysłana na telefony

- **Uwaga 32:** właściciel może odwołać masaż w Planie dnia („Zmień termin / dane” → „Odwołaj wizytę”) i napisać klientowi powód.
- **Uwaga 33:** w Panelu → Zapytania o wynajem można usuwać z listy stare zapytania (odrzucone, odwołane, minione), pojedynczo albo wszystkie zamknięte naraz.
- **Uwaga 34:** w Panelu → Wydarzenia można usuwać z listy minione i odwołane wydarzenia, pojedynczo albo wszystkie naraz; bilety, utarg i dukaty zostają.
- **Uwaga 35:** Panel właściciela ma zwijane grupy z nagłówkami, pole „Szukaj w Panelu” i dwie kolumny kafelków także przy dużej czcionce.
- **Uwaga 36:** w zakładce Wynajem „Moje prośby” pokazują tylko prośby w toku, bez odrzuconych, odwołanych i minionych.
- **Uwaga 37:** Paweł wpisuje z telefonu wynajem sauny na wyłączność dla klienta, który zadzwonił („+ Wpisz wynajem”), a termin od razu się blokuje.
- **Uwaga 38:** na karcie masażysty jest przycisk „Grafik tej osoby”, a w Panelu kafelek „Grafik masażystów”.
- Migracje 0068, 0069 i 0070 wgrane na żywą bazę o ok. 22:00 po świeżej kopii bazy (kosz `backups`, plik `zapiecek-baza-2026-12-21.json.gz`, 21:57).
- Grupa OTA: 6ffea86a-4414-4c14-a336-b6bfd11139db, poprzednia do wycofania: 6acb0fcc-6d7c-479a-9c90-350f275779f1 (wysłana ok. 22:10 na kanał `preview`, wersja 1.1.0, commit `2176a33`).
- Na prawdziwym telefonie jeszcze nie sprawdzone.

## 21.12.2026 — Wynajem wpisany z telefonu przez właściciela (w kodzie, migracja 0070 jeszcze nie na żywo) (wysłane 21.12 ok. 22:10, zob. wpis wyżej)

- **Uwaga Pawła nr 37** („dodać możliwość zablokowania sauny klientowi, który zadzwonił i zarezerwował saunę”): w Panel → Zapytania o wynajem na górze przycisk „+ Wpisz wynajem”. Paweł wpisuje dzień i godziny, co jest wynajęte (z jego cennika), liczbę osób, witki, imię, telefon i notatkę; cena podpowiada się z cennika i można wpisać inną. „Zablokuj termin” od razu zajmuje strefę saun, a wynajem jest w planie dnia i na liście „Przyjęte” z dopiskiem „wpisane przez Zapiecek”.
- Dalej działa jak każdy przyjęty wynajem: zmiana, odwołanie, plan dnia, kalendarz Google. Klient nie ma konta, więc wiadomość z aplikacji do niego nie idzie; Paweł dzwoni.
- Lista zapytań przy saunie na wyłączność pokazuje cenę ustaloną z klientem (gdy jest), a bez niej cenę wg cennika.
- Technicznie: migracja `0070_owner_rental.sql` (`admin_add_rental(p jsonb)`: wiersz w `venue_inquiries` ze statusem `accepted` i `source_key = 'owner'`, rezerwacja `confirmed`, `rental_take_term`, `rental_booking_sync`; `admin_inquiries` + `byOwner`), `addRental` w `src/owner.ts`, ekran `app/admin/wynajem-nowy.tsx`. Testy: `supabase/tests/rental_owner_add.sql` 37 ok (bez 0070 pada), sześć starych testów wynajmu 0 FAIL, `owner.test.mjs` 27 OK, `rental.test.mjs` 21 OK. Bramka szybka i pełna PASS; przeklikane w trybie przykładowym (Pixel 7): lista → „+ Wpisz wynajem” → formularz (błąd telefonu, cena z cennika i własna) → „Przyjęte”, szczegóły, plan dnia.
- Do zrobienia: wgrać migrację 0070 (po zgodzie budującego), potem aktualizacja na telefony. Bez 0070 przycisk na telefonie da błąd „nie ma funkcji”, więc najpierw baza, potem OTA.

## 21.12.2026 — Panel właściciela: grupy z nagłówkami, zwijanie, szukanie, dwie kolumny (w kodzie, nie na telefonach) (wysłane 21.12 ok. 22:10, zob. wpis wyżej)

- **Uwaga Pawła nr 35** („uporządkować panel właściciela, żeby był łatwiejszy w obsłudze, bardziej przejrzysty”): kafelki są w czterech grupach z nagłówkami: „Dziś” (liczniki dnia, Plan dnia, Powiadomienia, Zapytania o wynajem, Bony, Karnety, najbliższe wydarzenie), „Oferta i ceny”, „Klienci”, „Treści i wygląd”. Kalendarz Google stał się kafelkiem w „Oferta i ceny”. Gabinety i „Do zrobienia” zostają pod grupami.
- Nagłówek pokazuje liczbę kafelków i czerwoną etykietę, gdy coś czeka (np. „2 nowe”: nowe zapytania, bony i karnety do opłacenia). Dotknięcie nagłówka zwija albo rozwija grupę, a telefon to zapamiętuje. Na początek otwarta jest tylko „Dziś”; grupa, w której coś czeka, sama otwiera się przy wejściu w Panel.
- Na górze pole „Szukaj w Panelu” (z × do wyczyszczenia): szuka w nazwach i podpisach kafelków ze wszystkich grup, bez względu na wielkie litery i polskie znaki.
- Dwie kolumny kafelków także przy dużej czcionce w telefonie; podpisy krótsze, najwyżej 2 linie; kafelki w rzędzie równej wysokości.
- Technicznie: `src/panel-layout.ts` (grupy, szukanie, stan zwinięcia; test `tests/panel.test.mjs` 21 OK), `app/(tabs)/panel.tsx`, `TileGrid` w `src/admin-ui.tsx` (opcja `maxScale`: mnożnik czcionki w liczeniu kolumn najwyżej ×1,2, tekst rośnie dalej). Zapis zwinięcia: AsyncStorage, klucz `zapiecek.panel.v1`. Bez zmian w bazie. Bramka szybka i pełna PASS; przeklikane w trybie przykładowym (Pixel 7). Prawdziwa duża czcionka systemowa sprawdzona tylko przybliżeniem w przeglądarce (tekst ×1,5 na 360 dp).
- Do zrobienia: aktualizacja na telefony i próba u Pawła z jego dużą czcionką.

## 21.12.2026 — Wynajem: tylko aktywne prośby w zakładce; grafik masażysty z karty i z Panelu (w kodzie, nie na telefonach) (wysłane 21.12 ok. 22:10, zob. wpis wyżej)

- **Uwaga Pawła nr 36:** w zakładce Wynajem „Moje prośby” pokazują tylko prośby w toku: czekające na odpowiedź i potwierdzone, dopóki termin się nie skończył. Odrzucone, wycofane, odwołane i minione znikają z zakładki. Gdy nic nie jest w toku, sekcji nie ma; gdy coś ukryto, pod spodem jest linijka „Historia Twoich próśb: Konto → Moje wizyty ›”, która otwiera Konto.
- **Uwaga Pawła nr 38:** na karcie masażysty (Panel → Masażyści → osoba) jest przycisk „Grafik tej osoby”: otwiera grafik od razu z tą osobą (u osób, które przyjmują klientów). W Panelu kafelek „Grafik masażystów” obok „Przerwy i godziny”; osobna karta o tej nazwie niżej w Panelu zniknęła, żeby nie było dwóch takich samych wpisów.
- Technicznie: `activeRentals` w `src/rental.ts` (test `tests/rental.test.mjs` 20 OK), `app/(tabs)/wynajem.tsx`; `app/admin/masazysta.tsx`, `app/grafik.tsx` (parametr `id` wybiera osobę na starcie), `app/(tabs)/panel.tsx`. Bez zmian w bazie. Bramka szybka i pełna PASS; oba miejsca przeklikane w trybie przykładowym (rozmiar Pixel 7).
- Do zrobienia: aktualizacja na telefony.

## 21.12.2026 — Usuwanie starych wydarzeń z listy w Panelu (w kodzie, migracja 0069 jeszcze nie na żywo) (wysłane 21.12 ok. 22:10, zob. wpis wyżej)

- **Uwaga Pawła nr 34:** w Panelu → Wydarzenia, w części „Minione i odwołane (30 dni)”, przy każdej karcie jest czerwone „Usuń z listy” (z pytaniem przed usunięciem), a nad tą częścią „Usuń wszystkie minione (liczba)”. Po usunięciu aplikacja mówi „Usunięto”, a karta znika. Nadchodzące wydarzenia wyglądają jak dotąd.
- Nadchodzącego wydarzenia nie da się usunąć z listy: najpierw trzeba je odwołać (bez biletów znika od razu, z biletami zostaje jako odwołane).
- „Usuń z listy” tylko chowa wydarzenie w Panelu. Wiersz zostaje w bazie, bo są do niego podpięte bilety, utarg i dukaty; klienci minionych i odwołanych i tak nie widzą.
- Technicznie: migracja `0069_events_hide.sql` (kolumna `sessions.hidden_at`, `admin_hide_event`, `admin_hide_old_events` w oknie 30 dni jak lista, `app_events` bez ukrytych: wersja z 0064 i jeden warunek więcej); `hideEvent`, `hideOldEvents` w `src/sauna.ts` (też w trybie przykładowym); ekran `app/admin/wydarzenia.tsx`. Testy: `supabase/tests/events_hide.sql` 20 ok (bez 0069: 11 FAIL), `sauna_events.sql` 117 ok, `event_types.sql` 33 ok, `event_photos.sql` 20 ok, `tests/sauna.test.mjs` 41 OK; bramka szybka i pełna PASS; ekran przeklikany w trybie przykładowym.
- Do zrobienia: wgrać 0069 na żywą bazę (po zgodzie budującego), potem aktualizacja na telefony.

## 21.12.2026 — Usuwanie starych zapytań o wynajem (w kodzie, migracja 0068 jeszcze nie na żywo) (wysłane 21.12 ok. 22:10, zob. wpis wyżej)

- **Uwaga Pawła nr 33:** w Panelu → Zapytania o wynajem przy odrzuconych, odwołanych i przyjętych, które już się odbyły, jest czerwone „Usuń” (z pytaniem przed usunięciem). W filtrze „Zamknięte” nad listą jest „Usuń wszystkie zamknięte (liczba)”; ten filtr pokazuje teraz też wynajmy, których termin minął („Przyjęte — termin minął”). To samo „Usuń zapytanie” jest na dole ekranu jednego zapytania.
- Nowych, z wysłaną ofertą i przyjętych na przyszły termin nie da się usunąć: najpierw trzeba je odrzucić albo odwołać.
- „Usuń” tylko chowa zapytanie z listy właściciela. Wiersz zostaje w bazie, bo do wynajmu są podpięte kalendarz Google, wiadomości do klienta i blokada terminu; klient dalej widzi swoje wynajmy.
- Technicznie: migracja `0068_inquiries_hide.sql` (kolumna `venue_inquiries.hidden_at`, `admin_hide_inquiry`, `admin_hide_closed_inquiries` w oknie 180 dni jak lista, `admin_inquiries` bez ukrytych, pomocnicza `inquiry_hideable` bez dostępu z aplikacji); `canHideInquiry`, `hideInquiry`, `hideClosedInquiries` w `src/owner.ts` (tryb przykładowy dostał też niepowtarzalne numery zapytań); ekrany `app/admin/zapytania.tsx` i `app/admin/zapytanie.tsx`. Testy: `supabase/tests/inquiries_hide.sql` 22 ok (bez 0068: 14 FAIL), `inquiries.sql`, `private_sauna.sql`, `rental_options.sql`, `rental_notices.sql` bez błędów z 0068, `tests/owner.test.mjs` 22 OK; bramka szybka i pełna PASS.
- Do zrobienia: wgrać 0068 na żywą bazę (po zgodzie budującego), potem aktualizacja na telefony.

## 21.12.2026 — Odwołanie masażu z powodem także u właściciela (w kodzie, jeszcze nie na telefonach) (wysłane 21.12 ok. 22:10, zob. wpis wyżej)

- **Uwaga Pawła nr 32:** masażysta od 18.12 może odwołać wizytę i napisać klientowi powód. Teraz to samo może właściciel: Plan dnia → „Zmień termin / dane” → na dole „Odwołanie wizyty”. Jest tam przełącznik „Powiadom klienta” (domyślnie włączony), pole „Powód dla klienta” (do 300 znaków, klient zobaczy go w wiadomości) i przycisk „Odwołaj wizytę”. Przed odwołaniem aplikacja pyta jeszcze raz.
- Przy kliencie bez konta zamiast przełącznika jest przypomnienie, żeby do niego zadzwonić. Przy wizycie z pakietu promocji okienko mówi, co odwoła się razem z nią.
- Technicznie: `app/admin/rezerwacja.tsx` woła istniejące `cancelVisit` z `src/visits.ts` (funkcja bazy `therapist_cancel_visit`, bez migracji); `app/plan.tsx` przekazuje `walkIn`; `Btn` w `src/admin-ui.tsx` przyjmuje `accessibilityLabel`; nowy test `tests/visits.test.mjs`.

## 21.12.2026 — Bramka przed wysyłką i hooki (na komputerze, bez zmian na telefonach)

- **Dlaczego:** przez trzy tygodnie poprawki trafiały na telefony bez automatycznego sprawdzenia, więc błędy wychodziły dopiero u Pawła. Od teraz nic nie idzie na telefony bez „RESULT: PASS”.
- **Bramka** `mobile/tools/gate.mjs`: `node tools/gate.mjs` robi typecheck, wszystkie testy, zgodność bibliotek z Expo i próbny eksport paczki na Androida; `--fast` to sam typecheck i testy. Skróty: `npm run gate`, `npm test`, `npm run typecheck`.
- **Hooki Claude Code** (`.claude/settings.json` w repo i w folderze nadrzędnym): po każdej edycji pliku `.ts`/`.tsx` typecheck z błędami zwracanymi od razu; `eas update`, `eas build`, `build_run` i `workflow_run` zablokowane bez świeżego PASS z pełnej bramki (do 90 minut, ten sam kod).
- **Skill `zapiecek-dev`**: pętla pracy nad jednym zadaniem, znane pułapki, definicja „gotowe”. `zapiecek-wydanie` odsyła do bramki.
- Technicznie: `tools/gate-lib.mjs`, `hook-typecheck.mjs`, `hook-release-guard.mjs`; znacznik `.expo/gate-pass.json` poza gitem. Bez zmian w bazie i bez OTA.
- **GitHub Actions** (`.github/workflows/bramka.yml`): ta sama bramka uruchamia się na GitHubie po każdym pushu na `main`. Czerwony znaczek przy commicie znaczy, że coś poszło bez sprawdzenia. Niezgodne wersje bibliotek tylko ostrzegają (`--strict-deps` włączymy przy APK 1.2.0).
- **Nowe skille Claude** (sama wiedza dla Claude w `.claude/skills`, aplikacja bez zmian): z `expo/skills` (wersja 1.17.11, commit 759923e) 10 brakujących: `expo-overview`, `expo-project-structure`, `expo-native-ui`, `expo-design-system`, `expo-data-fetching`, `expo-animation`, `expo-dev-client`, `eas-update-insights`, `eas-simulator`, `eas-hosting`; z `callstackincubator/agent-device` (9394a5f) `agent-device` i `dogfood`; z `software-mansion-labs/skills` (c957b4e) `react-native-best-practices-swm`; z `vercel-labs/agent-skills` (18e8440) `vercel-react-native-skills` (w ich README „react-native-guidelines”).

## 20.12.2026 — Aktualizacja OTA 1.1.0 wysłana na telefony

- Poszła zmiana z zamkniętym dniem w Wynajmie i palety Mandala (kanał preview, wersja 1.1.0, bez nowego APK, stare logo bez zmian). Grupa OTA: 6acb0fcc-6d7c-479a-9c90-350f275779f1. Poprzednia grupa do wycofania: 5f3464a2-2926-4f26-b0dd-e0d1abb95c80.

## 20.12.2026 — Zamknięty dzień blokuje wynajem na wyłączność (migracja 0067, włączone)

- **Uwaga Pawła:** 24.12 sauna jest zamknięta w Panelu, a wynajem na wyłączność był dostępny. Teraz dzień zamknięty ręcznie jest w Wynajmie niedostępny przez całą dobę, a prośba na taki dzień jest odrzucana.
- Dni wolne tylko według stałego grafiku tygodniowego działają jak dotąd. Potwierdzone wynajmy zostają, a Paweł może przyjąć wcześniejszą prośbę mimo zamknięcia.
- Technicznie: `0067_rental_closed_days.sql`, test `rental_events.sql` 24 ok (bez migracji 3 FAIL), pozostałe testy wynajmu bez błędów. Bez aktualizacji na telefony.

## 19.12.2026 — Kolory z mandali (migracja 0066 na żywo, aktualizacja na telefony jeszcze niewysłana)

- **Uwaga Pawła:** kolory aplikacji według mandali. W Wyglądzie dochodzą dwie palety: „Mandala” (złoto i błękit na czerni) i „Mandala jasna”. Obecne kolory nikomu się same nie zmienią, Paweł wybiera w Panel → Wygląd.
- **Kolejność:** najpierw migracja, potem aktualizacja na telefony, na końcu wybór palety. Telefon bez aktualizacji pokaże przy nowej palecie domyślne „Drewno i bursztyn”.
- Technicznie: `src/theme.ts` (nowy drugi kolor palety dla kart promocji), migracja `0066_mandala_theme.sql`, testy `theme.test.mjs` i `theme.sql`.

## 19.12.2026 — Krótki opis promocji na Start (włączone)

- **Uwaga Pawła:** karta promocji pokazuje dwie linijki opisu i „Czytaj więcej”. Cały opis jest po wejściu w promocję. Tak samo w Aktualnościach i w profilu masażysty.
- Technicznie: tylko `src/promo-ui.tsx`, bez zmian w bazie. Aktualizacja na telefony: grupa 5f3464a2-2926-4f26-b0dd-e0d1abb95c80 (powrót: e2dd6c9d-8289-432f-a8be-764cbcc17c3b).

## 19.12.2026 — Napis „Panel” w dolnym pasku (włączone)

- Na zrzucie Pawła zakładka „Panel” była ucięta do „Pa…”. Wcześniejsze poprawki paska objęły wszystkie zakładki oprócz niej. Teraz ma tyle miejsca, ile potrzebuje, a przy dużej czcionce napis się zmniejsza zamiast ucinać.
- Technicznie: tylko `app/(tabs)/_layout.tsx`. Ta sama aktualizacja co krótki opis promocji.

## 19.12.2026 — Ocena wizyty: „Nie tym razem” i znikanie ocenionych (włączone)

- **Uwaga Pawła:** na ekranie „Oceń wizytę” jest przycisk „Nie tym razem”, który zamyka ekran bez oceny. Zastąpił „Wróć”, bo robi to samo. Po wysłaniu oceny przycisk znów nazywa się „Wróć”.
- **Uwaga Pawła:** zakończona wizyta znika z „Moich wizyt”, gdy klient ją oceni. Nieoceniona zostaje jak dotąd, najwyżej dobę od rozpoczęcia.
- Technicznie: `app/opinia.tsx`, `hideReviewed` w `src/reviews.ts`, `src/session.ts`, test `reviews.test.mjs` 3 ok, bez zmian w bazie. Aktualizacja na telefony: grupa e2dd6c9d-8289-432f-a8be-764cbcc17c3b (powrót: 7dcae135-2be0-4c40-84ca-1acaf29e512f).

## 19.12.2026 — Przerwa między masażami i własne czasy (włączone)

- **Uwaga Pawła:** po każdym masażu masażysta ma 30 minut przerwy. Masaż 60 min o 12:00 → następny od 13:30, 90 min o 12:00 → następny od 14:00.
- **Wszystko edytowalne:** Panel → Przerwy i godziny. Paweł ustawia przerwę ogólną, co ile minut pokazywać godziny, wyprzedzenie, sprzątanie gabinetów i godziny bezpłatnego odwołania. Każdy masażysta ma własną przerwę i osobną po wybranym zabiegu (np. reiki 3 h).
- **Bez szablonów:** długość masażu i godziny pracy wpisuje się z klawiatury (masaż 5–480 minut).
- Przerwa dotyczy rezerwacji klientów. Paweł i masażysta mogą wpisać wizytę bliżej, aplikacja tylko zapyta.
- Poprawione przy okazji: ucięte dni w kalendarzu przy dużej czcionce i niewypełnione „[X] h” przy rezerwacji.
- Technicznie: migracja `0065_massage_breaks.sql`, test `massage_breaks.sql`, ekran `app/przerwy.tsx`, `src/massage-rules.ts`, `src/time-input.tsx`. Migracja na żywo 19.12, aktualizacja na telefony: grupa 7dcae135-2be0-4c40-84ca-1acaf29e512f (powrót: 093d4e36-d390-478d-a46e-1746a7b4fe7f).

## 19.12.2026 — Cztery poprawki do następnego APK (przygotowane, jeszcze nie wysłane)

- **Awarie:** nowa wersja sama zgłosi, że się wywróciła, razem z miejscem w kodzie. Wysyła tylko błędy, bez statystyk oraz bez imienia, telefonu i rezerwacji.
- **Ekran błędu po polsku:** „Coś poszło nie tak” z przyciskiem „Spróbuj ponownie” zamiast angielskiego czarnego ekranu.
- **Osobny kanał dla klientów:** próbna aktualizacja trafi najpierw tylko na telefon budującego.
- **Kopia w chmurze Google** nie zabierze już sesji logowania, więc na nowym telefonie trzeba się po prostu zalogować. Przy przenoszeniu danych bezpośrednio z telefonu na telefon niektóre modele i tak ją skopiują.
- **Tylko szyfrowane połączenia**, także na Androidzie 7 i 8.
- Polski ekran błędu dojdzie na obecne telefony z najbliższą zwykłą aktualizacją. Reszta zadziała dopiero w nowym pliku APK (1.2.0). Zwykłe aktualizacje nadal można wysyłać; po pierwszej sprawdzić, że wersja 1.1.0 startuje.
- Cztery poprawki przejrzało niezależnie trzech sprawdzających i czwarty, który próbował obalić ich uwagi. Potwierdzone uwagi są poprawione, w tym kolejność wydania: najpierw próba na telefonie budującego, potem strona dla klientów.
- Technicznie: `src/crash-reports.ts`, `src/error-screen.tsx`, profil `clients` w `eas.json`, `expo-observe` i `expo-build-properties`, workflow `update-clients.yml`, test `tests/release.test.mjs` 18 ok. Polityka prywatności dopisana w `site/`, nieopublikowana.

## 18.12.2026 — Poprawki po audycie (włączone)

- **Usunięcie konta** kasuje też imię, telefon, e-mail i wiadomość z próśb o wynajem. Przy potwierdzonym przyszłym wynajmie kontakt znika dzień po terminie, żeby Paweł wiedział, kto przyjedzie.
- **Ukryta liczba miejsc** na wydarzeniu jest ukryta także poza ekranem. Paweł widzi ją jak dotąd.
- **Notatki obsługi** do rezerwacji: klient ich nie odczyta i nie nadpisze.
- **Zakładanie konta:** sprawdzanie, czy ktoś ma konto, liczy się do limitu 5 prób na godzinę.
- **Kopie:** nowa kopia ma liczniki i listę zdjęć, zdjęcia są pierwszy raz skopiowane. Cztery kopie odtworzone na próbę bez błędu.
- Technicznie: migracja `0064_privacy_fixes.sql`, test `privacy_fixes.sql` 27 ok, cała paczka 44 pliki bez nowych błędów, narzędzia `supabase/tools/`. W aplikacji: komunikat o zajętym adresie i pewniejsze wyłączanie powiadomień po wylogowaniu. Aktualizacja na telefony: grupa `093d4e36-d390-478d-a46e-1746a7b4fe7f` (powrót: `a6492a27-49c5-4221-8827-5f3b8b48340e`). Do sprawdzenia na telefonie: zakładanie konta na zajęty adres, logowanie Google, powiadomienia po wylogowaniu bez internetu.

## 18.12.2026 — Pełny audyt, drugi przebieg (bez zmian w aplikacji)

- Sprawdzone po migracji 0063: żywa baza, logowanie, plik APK, funkcje serwerowe, testy. Gość bez konta nie odczyta danych klientów.
- Do poprawy przed Google Play: po usunięciu konta zostają imię, telefon i e-mail w zapytaniach o wynajem (Z7). Reszta to drobiazgi (Z3, Z8–Z11).
- Szczegóły: `docs/AUDYT-BEZPIECZENSTWA-2026-12-18.md`. Serena (narzędzie do kodu) zna teraz projekt `zapiecek`.

## 18.12.2026 — Bezpieczniejsze logowanie (włączone)

- **Cudzy e-mail:** jeśli ktoś obcy założył konto na czyjś adres, traci do niego dostęp, gdy prawdziwa osoba wejdzie przez Google albo Facebooka. Zakładanie konta bez maila potwierdzającego zostaje.
- **Masażyści:** konto z e-mailem i hasłem musi raz wejść przez Google na ten sam adres, zanim Paweł je powiąże. Dwa konta już powiązane są z Google, więc nic się dla nich nie zmienia.
- **Obcy link** nie zaloguje już telefonu na cudze konto.
- Baza: migracja `0063_login_takeover.sql`, test `login_takeover.sql` 18 ok (bez migracji 9 FAIL). Cała paczka: 43 pliki bez nowych błędów, testy równoległe 4/5/23/5 zgodnie z oczekiwaniem, `tsc` i 15 plików JS przechodzą, paczka Android się buduje. Wgrane na żywo 18.12.2026, próba na żywej bazie z wycofaniem zgodna z oczekiwaniem. Aktualizacja na telefony: grupa `a6492a27-49c5-4221-8827-5f3b8b48340e` (powrót: `f9306053-8796-4d7f-b1c7-b2fcc84efdde`). Do sprawdzenia na telefonie: logowanie Google i konto założone hasłem, a potem otwarte przez Google.

## 18.12.2026 — Audyt bezpieczeństwa i nowy skill (bez zmian w aplikacji)

- Nowy skill `zapiecek-audyt`: sprawdza plik APK, bazę, logowanie i klucze. Własny skaner APK działa bez Javy i Android SDK.
- Pierwszy audyt: `docs/AUDYT-BEZPIECZENSTWA-2026-12-18.md`. Baza i APK w dobrym stanie. Do poprawy przed szerszym udostępnieniem: zakładanie konta na cudzy e-mail (Z1) i link logujący na cudze konto (Z2). Poprawki opisane wyżej.
- W tym samym pliku tabela: co mamy, czego brakuje i co dodać przed sprzedażą innym salonom.

## 18.12.2026 — Stały link do pobrania aplikacji (włączone)

- **Strona pobierania** https://sauna-zapiecek.expo.app/pobierz/ prowadzi do nowego APK (1.1.0, versionCode 3, 47 MB), który leży na stałe w Supabase. Link z Expo wygasałby 24.12, ten nie wygasa.
- Plik ma ten sam podpis co poprzedni. Kto ma już aplikację, nie musi nic robić.
- Technicznie: migracja `0062_apk_bucket.sql` (publiczny kosz `apk`, z aplikacji nikt tam nie pisze), funkcja `publish-apk` (kopiuje jeden plik o znanej sumie SHA-256, niczego nie nadpisuje), `tools/site-download.mjs` przyjmuje też adres z kosza. Strona opublikowana przez `eas deploy` z tego komputera. Darmowy Supabase ma limit 50 MB na plik i miesięczny limit transferu.

## 18.12.2026 — Masażysta rządzi u siebie, etap 2 (włączone)

- **Wizyty:** w planie dnia masażysta zmienia termin, masaż, cenę i gabinet swojej wizyty, odwołuje ją i wpisuje klienta z telefonu. Aplikacja podpowiada wolne godziny, a poza grafikiem pyta o zgodę. Klient z kontem dostaje wiadomość, Paweł też wie o zmianie.
- **Moje promocje:** własna promocja na swój masaż z ceną, dniami, datami, limitem i zdjęciami. Klient widzi ją na Start i w profilu masażysty, a rezerwuje tylko u tej osoby.
- **Granice:** masażysta nie rusza cudzych wizyt, pakietów z sauną ani cen z promocji Zapiecka. Przełącznik „Sam zarządza swoją ofertą” wyłącza całość. Paweł widzi i zmienia wszystko, może też wpisać klienta dowolnej osobie.
- Baza: migracja `0061_therapist_visits_promotions.sql`, test `therapist_stage2.sql` 60 ok (bez migracji 24 FAIL). Zmiany jednej linijki w długich funkcjach robi `pg_temp.patch` na ich ostatniej wersji. Przejście w przeglądarce 16 OK. Wgrane na żywo 18.12.2026, aktualizacja na telefony: grupa `f9306053-8796-4d7f-b1c7-b2fcc84efdde` (powrót: `dee9c88d-aa19-4d6c-b71a-3a4379d1fe3b`).
- **APK:** nowy plik 1.1.0 (versionCode 3) tylko dla prawdziwych telefonów, o połowę mniejszy. Numer wersji bez zmian, więc stare i nowe telefony dostają te same aktualizacje.

## 18.12.2026 — Wynajem: więcej ustawień dla Pawła (włączone)

- **Własne teksty:** Panel → Sauna na wyłączność → „Wiadomości do klienta o wynajmie”. Paweł pisze tytuł i treść potwierdzenia, zmiany, odmowy i odwołania, każdą włącza albo wyłącza i widzi podgląd. Termin, cenę, osoby i pozycje aplikacja wstawia sama.
- **Przy jednym wynajmie:** wybór „Jak w ustawieniach”, „Wyślij” albo „Nie wysyłaj” i dopisek od siebie.
- **„Zmień wynajem”:** potwierdzony wynajem można poprawić bez odwoływania: dzień, godziny, co jest wynajęte, osoby, witki, cena, imię i telefon. Baza pilnuje innych wynajmów i wydarzeń, a przy odmowie stary termin zostaje.
- Baza: migracja `0060_rental_owner_options.sql`, test `rental_options.sql` 41 ok (bez migracji 34 FAIL). Starsza aplikacja działa dalej. Przejście w przeglądarce 18 OK. Wgrane na żywo 18.12.2026, aktualizacja na telefony: grupa `dee9c88d-aa19-4d6c-b71a-3a4379d1fe3b` (powrót: `25ce3a09-320a-4f18-bc34-cba5f7fa4f51`).

## 18.12.2026 — Klient dowiaduje się o odmowie i odwołaniu wynajmu (włączone)

- **Wiadomość do klienta:** gdy Paweł odrzuci prośbę o saunę na wyłączność albo odwoła potwierdzony wynajem, klient z kontem dostaje powiadomienie i wiadomość w aplikacji. Wcześniej wiedział tylko o potwierdzeniu.
- **Panel → Zapytania:** Paweł może dopisać własny tekst (do 300 znaków). Odmowa najpierw pyta o potwierdzenie. Gdy klient nie ma konta, Panel podpowiada, żeby zadzwonić.
- **Konto klienta:** odwołany wynajem nie znika, tylko ma napis „Odwołane przez Zapiecek”.
- Baza: migracja `0059_rental_client_notices.sql`, test `rental_notices.sql` 26 ok (bez migracji 16 FAIL). Starsza aplikacja działa dalej. Przejście w przeglądarce 9 OK. Wgrane na żywo 18.12.2026, aktualizacja na telefony: grupa `25ce3a09-320a-4f18-bc34-cba5f7fa4f51` (powrót: `cd6d38e4-6568-4f7c-9b11-0f060f4be2a3`).

## 18.12.2026 — Więcej w „Moich wizytach” (włączone)

- **Uwaga Pawła nr 24:** w Konto → „Moje wizyty” jest przycisk „Wynajem na wyłączność”, obok „Masaż” i „Wydarzenia”. Przyciski widać zawsze, także gdy klient ma już wizyty.
- **Uwaga nr 25, wynajmy wśród wizyt:** klient widzi termin, cenę i stan swojego wynajmu, a prośbę może wycofać, zanim Paweł ją potwierdzi. Wycofane i minione znikają z listy.
- **Promocje:** pod przyciskami są skróty do aktywnych promocji (najwyżej 3).
- Baza bez zmian. Test `rental.test.mjs` (nowy przypadek 19) i przejście w przeglądarce 15 OK. Aktualizacja na telefony: grupa `cd6d38e4-6568-4f7c-9b11-0f060f4be2a3` (powrót: `53173e10-325c-4856-8c2d-29c08946aba0`).

## 18.12.2026 — Masażysta rządzi u siebie, etap 1 (włączone)

- **Uwaga Pawła nr 22, własne masaże:** w „Moje masaże i ceny” masażysta dodaje swój masaż (nazwa, opisy, zdjęcia, kilka czasów z cenami, kategoria, oznaczenie), zmienia go, kopiuje, chowa, układa i usuwa. Klient rezerwuje go tylko u tej osoby.
- **Masaże Zapiecka:** masażysta pisze własny opis i dodaje własny czas. Widać je tylko u niego.
- **Uwaga nr 23, tło profilu:** jak w aplikacji, jasne, ciemne albo w kolorze masażysty. Napisy same dobierają się do tła.
- **Paweł** widzi i poprawia wszystko, a przy masażyście ma przełącznik „Sam zarządza swoją ofertą”. Przy masażach Zapiecka może też dodać zdjęcia.
- Masażysta nie zmieni masaży innej osoby ani wspólnych. Usunięty masażysta: jego masaże idą do archiwum.
- Baza: migracja `0058_therapist_own_services.sql`, test `own_services.sql` 49 ok (bez migracji 18 FAIL). Wgrane na żywo 18.12.2026, aktualizacja na telefony: grupa `53173e10-325c-4856-8c2d-29c08946aba0` (powrót: `65fad230-0256-4a4d-86b3-83dec6ce0c8d`).

## 18.12.2026 — Promocje: więcej ustawień dla Pawła (włączone)

- **Kilka cen w jednej promocji**, np. „1 osoba 250 zł” i „Para 450 zł”. Klient wybiera wariant, a karta na Start pokazuje „od 250 zł” i wszystkie ceny.
- **Wydarzenie w pakiecie:** promocja może zawierać bilet na każde nadchodzące wydarzenie, na wybrane rodzaje albo na wybrane wydarzenia. Wieczór w saunie działa jak dotąd.
- **Kiedy jest masaż:** w dowolny dzień, tego samego dnia albo tego samego dnia przed sauną. Wtedy klient widzi tylko pasujące godziny.
- **Ostrzeżenie** przy zapisie, gdy tytuł albo opis mówi o masażu, a masaż nie jest wybrany.
- Odwołanie jednej części pakietu odwołuje drugą, jak dotąd. Wariant jest w notatce rezerwacji.
- Baza: migracja `0057_promotion_options.sql`, test `promotion_options.sql` 31 ok (bez migracji 10 FAIL). Starsza aplikacja nie kasuje nowych ustawień, a przy takiej promocji prosi o ponowne otwarcie aplikacji. Wgrane na żywo 18.12.2026, aktualizacja na telefony: grupa `53173e10-325c-4856-8c2d-29c08946aba0` (powrót: `65fad230-0256-4a4d-86b3-83dec6ce0c8d`).

## 18.12.2026 — Od razu do najbliższego wydarzenia (włączone)

- **Uwaga Pawła nr 17:** przycisk „Zarezerwuj miejsce na wydarzenie” na ekranie Sauna otwiera Wydarzenia z już rozwiniętym najbliższym wydarzeniem. Tak samo karta „Najbliższe wydarzenie” na Start i stare linki do „Wieczoru w saunie”.
- Zwykłe wejście w zakładkę Wydarzenia jest bez zmian. Baza bez zmian. Aktualizacja na telefony: grupa `65fad230-0256-4a4d-86b3-83dec6ce0c8d` (powrót: `1f062528-4daf-4c4a-a1e2-6e2e28a61b3d`).

## 18.12.2026 — O wydarzeniu w czasie wynajmu decyduje Paweł (włączone)

- **Uwaga Pawła nr 16:** gdy sauna jest wynajęta, aplikacja nie blokuje już dodania wydarzenia, tylko pyta „Dodać wydarzenie mimo to?” i podaje godziny wynajmu. Tak samo przy zmianie terminu i przy „Powiel za tydzień”.
- **Po zgodzie** klienci widzą wydarzenie normalnie i kupują bilety, a wynajem zostaje. W Panelu przy wydarzeniu jest dopisek „W tym czasie sauna jest też wynajęta”. Klienci tego dopisku nie widzą.
- Baza: migracja `0056_event_during_rental.sql`, test `event_rental.sql` 19 ok. Starsza aplikacja nadal dostaje odmowę z godzinami wynajmu. Wgrane na żywo 18.12.2026, aktualizacja na telefony: grupa `1f062528-4daf-4c4a-a1e2-6e2e28a61b3d` (powrót: `e8daf15f-b8ec-4158-94e2-af1ba4fadb26`).

## 18.12.2026 — Wynajem nie koliduje z wydarzeniami (włączone)

- **Uwaga Pawła nr 14:** w zakładce Wynajem nie da się już wybrać godzin, które zachodzą na wydarzenie. Dotyczy wszystkich saun, jacuzzi i pakietów.
- **Wynajem znów działa na każdy dzień:** zniknęła reguła z 12.12, że prośbę można wysłać tylko na dzień z zamkniętym wieczorem. Wynajem blokują teraz wydarzenia i potwierdzone wynajmy, a prośbę dalej potwierdza Paweł.
- **Panel:** aplikacja nie przyjmie wynajmu w czasie wydarzenia ani nie zapisze wydarzenia na wynajęty termin i mówi, z czym jest kolizja.
- Baza: migracja `0055_rental_vs_events.sql` (usuwa wyzwalacz z 0039), test `rental_events.sql` 19 ok (bez migracji 11 FAIL). Wgrane na żywo 18.12.2026, aktualizacja na telefony: grupa `e8daf15f-b8ec-4158-94e2-af1ba4fadb26` (powrót: `e0ddb948-3082-428c-8d1a-dfd57b640272`).

## 18.12.2026 — Ukryta liczba wolnych miejsc na wydarzeniach (włączone)

- **Uwaga Pawła nr 13:** klient nie widzi już „Zostało 20 z 25 biletów”, tylko „Są wolne miejsca”, a pod koniec „Ostatnie miejsca” (najwyżej 20% miejsc, max 5). Przy komplecie dalej „Brak miejsc” i lista oczekujących. Tak samo na Start.
- **Przełącznik w Panel → Wydarzenie:** „Pokazuj klientom liczbę wolnych miejsc”, domyślnie wyłączony. Powielenie wydarzenia zachowuje ustawienie. Gotowa wiadomość o nowym wydarzeniu nie podaje liczby miejsc, gdy jest ukryta.
- Baza: migracja `0054_hide_free_seats.sql`, test `hide_seats.sql` 8 ok (bez migracji 6 FAIL). Starsza aplikacja działa dalej i nie zmienia ustawienia przy zapisie. Wgrane na żywo 18.12.2026, aktualizacja na telefony: grupa `e0ddb948-3082-428c-8d1a-dfd57b640272` (powrót: `9041eb07-2c49-4a6c-be99-73dc4bfd96e6`).

## 17.12.2026 — Przygotowanie do Google Play (włączone)

- **Polityka prywatności w aplikacji:** link na dole Konta i na ekranie logowania (wymóg Google). Strona www opisuje teraz faktyczny stan: forum, Kalendarz Google, SMS, sposób ochrony danych.
- **Zasady forum:** przed pierwszym wpisem klient akceptuje zasady, raz na konto, data zostaje w bazie (migracja `0053_forum_rules_acceptance.sql`, test `forum_rules.sql` 9 ok). Czytać można bez tego. Właściciela nie pytamy.
- **Forum:** przy zgłoszeniu jest powód „Zgłaszam tę osobę”, a „Nie pokazuj mi tej osoby” nazywa się „Zablokuj u mnie tę osobę”.
- **Klawiatura:** nie powinna już zasłaniać pól na dole ekranu (cała aplikacja naraz), a pasek zakładek chowa się przy pisaniu. Do sprawdzenia na telefonie.
- **Błąd startu:** ekran otwarty od razu po uruchomieniu (np. z powiadomienia) potrafił pokazać dane przykładowe i opcje właściciela na forum. Teraz ekrany czekają na połączenie z bazą.
- **Uprawnienie „wyświetlanie nad innymi aplikacjami”** usunięte (zadziała od nowego APK).
- Włączone 17.12 ok. 21:50: migracja 0053 (funkcje zgodne z kodem), strona www i aktualizacja OTA na kanale preview: grupa 9041eb07-2c49-4a6c-be99-73dc4bfd96e6 (powrót: 0cb2e7a5-3335-414d-8b01-d07fba52aeae).

## 17.12.2026 — Audyt zadań 1–4 i nowe uwagi Pawła (włączone)

- **Promocje:** po „Zarezerwuj” klient widzi kalendarz tylko z dniami wyznaczonymi przez właściciela (osobno dni masażu i wieczory). Karta promocji z Aktualności pokazuje wszystkie aktywne promocje.
- **Pakiet masaż + wieczór** odwołuje się w całości, a aplikacja o tym uprzedza.
- **Powiadomienia właściciela:** można usunąć jedną wiadomość z historii albo wyczyścić całą. Zaplanowane zostają.
- **Wiadomości klienta:** można usunąć jedną albo wszystkie.
- **Osobne powiadomienia** dla właściciela i dla masażystów, każde z własnym przełącznikiem.
- **Forum:** pole edycji nie gubi już klawiatury po każdej literze.
- **Rezerwacje:** masażysta dostaje wiadomość o zmienionej lub przepisanej wizycie, a klient nowe przypomnienie po zmianie terminu.
- Pełna lista błędów i testów: `docs/AUDYT-WYNIKI-2026-12-17.md`. Migracje 0049–0052 wgrane na żywą bazę, 34 zmienione funkcje zgodne z kodem. Aktualizacja OTA na kanale preview: grupa 0cb2e7a5-3335-414d-8b01-d07fba52aeae (powrót: 286e47a6-c77a-490f-829c-0db4af76fedd).
- **Sauna (uwagi z 18:45 i 18:59):** klient nie kupuje już pojedynczego wieczoru w saunie. W zakładce Masaż, na ekranie Sauna, na Start, w Koncie i w artykułach są teraz wydarzenia, a stary adres `/sauna` przenosi do wydarzeń. Wieczór można dać tylko w promocji.
- **Codzienne powiadomienie „Dziś wieczorem jest jeszcze miejsce” jest wyłączone** (migracja 0052), bo reklamowało wieczór, którego klient już nie kupi. Włączenie z powrotem: `select admin_set_push_automation('last_minute', true)`.

## 17.12.2026 — Ławka: właściciel może edytować wpisy (włączone)

- Uwaga Pawła „brakuje funkcji — edytuj”: przy każdym temacie i odpowiedzi na Ławce właściciel ma przycisk „Edytuj”.
- W temacie zmienia tytuł, treść i dział, w odpowiedzi — treść. Wpis dostaje dopisek „edytowano”.
- Zwykli użytkownicy nie mają edycji (decyzja budującego). Filtr wulgaryzmów i limity długości działają jak przy pisaniu.
- Baza: migracja `0040_forum_owner_edit.sql` (kolumny `edited_at`, funkcja `admin_forum_edit`), wgrana na żywo i sprawdzona w cofniętej transakcji; Security Advisor bez nowych uwag. Aktualizacja OTA na kanale preview (grupa 4f69a4ab-a768-4118-80d0-b3bc578b0592).
- **Rezerwacje (migracje 0041, 0042):** w Planie dnia przy masażu jest „Zmień termin / dane”: nowy dzień i godzina, inny masażysta, inny gabinet, imię i notatka. Na liście gości wieczoru i wydarzenia jest „Zmień”: liczba osób, imię, notatka, a dla wieczoru także przeniesienie na inny dzień. Baza pilnuje dyżurów, nakładania terminów i wolnych miejsc; klient dostaje powiadomienie. Rozliczonej rezerwacji i opłaconej karnetem nie zmienia się (trzeba cofnąć rozliczenie albo odwołać).
- **Powiadomienia:** zaplanowaną, jeszcze niewysłaną wiadomość można poprawić (tytuł, treść, termin), a nie tylko odwołać.
- **Klient:** w portfelu klienta jest „Popraw dane klienta” (imię, telefon, data urodzenia).
- Sprawdzone na żywej bazie w cofniętej transakcji (przesunięcie, zmiana gabinetu i masażysty, konflikt, przeszłość, poza dyżurem, osoby, przeniesienie wieczoru, powiadomienie, klient).
- Audyt 17.12: nocna kopia bazy działa (ostatnia 17.12, status ok), crony aktywne, wszystkie tabele z RLS. Uwagi: kopii nie ma poza Supabase (Dysk ma stan z 12.12), link do APK wygasa 24.12, wyłączona ochrona przed wyciekłymi hasłami, kilka drobnych uwag wydajności (polityki RLS z `auth.uid()` bez `select`, ok. 40 kluczy obcych bez indeksu), 5 aktywnych telefonów z powiadomieniami.
- **Masaż i cena (migracja 0043):** w „Zmień termin / dane” jest karta „Masaż i cena”: inny rodzaj masażu, inny czas trwania i własna cena wizyty. Bufor sprzątania przesuwa się razem z wizytą, baza sprawdza dyżur masażysty i nakładanie się na inne rezerwacje. Po zmianie masażu cena idzie za cennikiem (u masażysty — jego cena), chyba że właściciel wpisze własną. Rozliczonej wizyty i opłaconej karnetem nie zmienia się. Sprawdzone w cofniętej transakcji na żywej bazie.
- **Promocje (migracja 0044, uwaga Pawła „edytuj promocje”):** Panel → Promocje. Właściciel sam tworzy dowolną liczbę promocji: tytuł, opis, cena całego pakietu, masaż i czas (albo sam wieczór), wieczory w saunie (każdy w okresie albo wybrane daty) z liczbą osób, daty od–do (po terminie znikają same), limit użyć (puste = bez limitu, zmienia kiedy chce), dukaty tak/nie, widoczność, kopiowanie i usuwanie (z rezerwacjami → archiwum). Klient widzi karty na Start i rezerwuje pakiet jednym ruchem (masaż + wieczór naraz albo wcale), cena = cena promocji. Baza pilnuje limitu, dat i wieczorów spoza promocji. Przetestowane lokalnie (`promotions.sql`, 48 ok) i na żywej bazie (uprawnienia).
- **Rodzaje wydarzeń (migracja 0045, uwaga Pawła nr 3 „dodawanie rodzajów i wydarzeń”):** Panel → Rodzaje wydarzeń. Właściciel sam dodaje rodzaje (np. Joga w saunie, Wieczór kakao), zmienia nazwę, opis, domyślny czas i cenę, oświadczenie zdrowotne, ukrywa, układa kolejność i usuwa (z historią → archiwum; z nadchodzącymi wydarzeniami nie da się usunąć). Ekran „Nowe wydarzenie” ma skrót „+ Nowy rodzaj / zarządzaj rodzajami”, a wybór rodzaju podpowiada czas i cenę. Powielanie wydarzenia na kolejny tydzień było już wcześniej. Test lokalny `event_types.sql` 33 ok. **Audyt tego zadania (migracja 0046):** (1) krótki opis ma w bazie limit 120 znaków, nie 160 — poprawione; (2) przełącznik oświadczenia zdrowotnego nic nie robił (aplikacja prosi o nie przy każdym wydarzeniu) — usunięty z formularza, nowy rodzaj domyślnie je wymaga; (3) opis rodzaju nie był nigdzie widoczny — teraz podpowiada się w opisie nowego wydarzenia (razem z czasem i ceną, także dla pierwszego rodzaju na liście); (4) „Powiel za tydzień” liczyło dni w milisekundach i przez zmianę czasu (marzec, październik) przesuwało godzinę — teraz liczy baza w czasie lokalnym; (5) dopisane testy: archiwum rodzaju z historią, nazwa po archiwizacji, zmiana czasu.
- **Program lojalnościowy bez sztucznych limitów (migracja 0048, uwaga Pawła „10 dukatów = 10 zł, jeżeli 1 zł to 1 dukat”):** właściciel (i masażysta w swoim programie) wpisuje dowolne liczby zamiast klikać +/−: dukaty za 1 zł, wartość 100 dukatów (żeby 1 dukat = 1 zł, wpisz 100; wcześniej ekran kończył się na 50 zł), wymiana od, ważność, wizyty na karcie, wartość i ważność nagrody, prezenty w dukatach. Pod polem widać przeliczenie („1 dukat = … zł, klient dostaje z powrotem …% wartości”). Baza odrzuca tylko liczby, które nie mogą działać: zero lub ujemne, więcej niż 100% ceny płatne dukatami, karta krótsza niż 2 wizyty. Obecne ustawienia nie zostały zmienione, wartość 100 dukatów = 10 zł zostaje, dopóki Paweł jej nie zmieni. Testy: `loyalty.sql` 94 ok, `therapist_wallets.sql` 32 ok.
- **Karta wpisu z ekranu Start (uwaga Pawła „jak wybieram promocję, wrzuca mnie do wyboru masażu — to błąd, należy stworzyć nową kartę”):** dotknięcie karty aktualności/promocji albo jej przycisku otwiera najpierw kartę ze szczegółami (`app/aktualnosc.tsx`: pełny opis), a dopiero stamtąd przycisk prowadzi do rezerwacji. Nowe Promocje (Panel → Promocje) mają własną kartę od początku.
- **Zdjęcia wydarzeń, rodzajów i promocji (migracja 0047, uwaga Pawła nr 4 „dodawanie zdjęć do wydarzeń”):** w formularzu wydarzenia, rodzaju wydarzenia i promocji jest sekcja „Zdjęcia”: dodawanie z telefonu, zmiana kolejności (pierwsze = okładka), usuwanie, do 30 zdjęć na pozycję. Zdjęcia rodzaju podpowiadają się w każdym nowym wydarzeniu tego rodzaju (można je tam zmienić). Klienci widzą okładkę na karcie wydarzenia i promocji, a po rozwinięciu galerię; panel pokazuje miniaturę. Powielenie wydarzenia i kopia promocji zachowują zdjęcia. **Minione i odwołane wydarzenia** właściciel też poprawia: nazwę, opis, cenę i zdjęcia (termin, limit i rodzaj zostają jak były). Test `event_photos.sql` 20 ok.
- **Nazwa „Forum”:** w aplikacji (Start, Blog, Panel, lista paneli ekranu głównego, ekrany forum) Ławka nazywa się teraz po prostu „Forum”, żeby było jasne, co to jest (krótka nazwa mieści się na przycisku). Teksty zapisane w bazie (zasady, powitalny wpis, tytuły powiadomień „na Ławce”) właściciel może zmienić sam w Panelu → Forum i przyciskiem „Edytuj”.
- **Testy SQL uruchamiane lokalnie:** na tym komputerze stoi PostgreSQL (17.12 serwer + psql 16.2 w `C:\Users\User\pgtools`, port 5499). Wynik pełnej paczki: wszystkie pliki przechodzą poza `app_api.sql` (1 FAIL z powodu ustawienia lokalnej bazy `--locale=C`, w Supabase działa) i testów równoległych na Windows. `private_sauna.sql` poprawiony pod 0039.
- Panel edycji masażysty — osobno, później.

## 12.12.2026 — pierwsze poprawki od Pawła (włączone)

- Ekran główny: właściciel ustawia kolejność paneli, ukrywa je i dodaje własne (Panel → Ekran główny).
- Anulowanie bonu i karnetu: przycisk potwierdzenia nazywa się „Zatwierdź anulowanie”.
- Wydarzenie zajmuje wieczór: nie ma wtedy wejść na saunę ani próśb o wynajem.
- Przycisk „Sauna”: opis i zdjęcia pisane przez właściciela (Panel → Opis sauny) oraz rezerwacje.
- Cena na każdy wieczór osobno i powielanie cen na następny tydzień.
- Sprawdzone: typy, testy aplikacji i funkcji, próbna wersja web. Migracji w bazie nie dało się przetestować na komputerze.
- Wynajem na wyłączność tylko w dniu, w którym właściciel zamknie wieczór, w godzinach tego dnia.
- Baza (migracje 0037-0039) włączona 12.12. Aktualizacja na telefony wysłana 12.12 ok. 15:45 z komputera budującego (kanał preview, 1.1.0).

## 12.12.2026 — sprawdzenie przed testami: można dawać

- Pełne sprawdzenie aplikacji, bazy i strony przed oddaniem testerom i Pawłowi: wszystko działa, blokerów brak
  (wynik: `docs/19-audyt-2026-12-12.md`). Nocna kopia bazy zrobiona i sprawdzona.
- Ekran logowania: tekst pod przyciskami nie wspomina już Facebooka ani telefonu, gdy są ukryte.
- Poprawione uruchamianie testów bazy na komputerze (bez wpływu na żywą bazę).

## 11.12.2026 wieczorem — na jutrzejsze testy: tylko Google i e-mail

- Na czas testów (12.12) ekran logowania pokazuje tylko **Google** i **e-mail**. Facebook czeka na publikację przez Meta,
  a telefon na bramkę SMS u Pawła. Oba przyciski można włączyć z powrotem jednym poleceniem w bazie, bez nowej wersji aplikacji.
- Plan na jutro (audyt, opis techniczny, wiadomość dla testerów): `docs/17-przekazanie-2026-12-12.md`.

## 11.12.2026 — logowanie numerem telefonu (przygotowane)

- Klient będzie mógł wejść **numerem telefonu**: dostaje SMS z kodem, wysłany z telefonu Pawła (abonament no limit,
  bez opłat za SMS-y). Przycisk jest na samym dole ekranu logowania i bez koloru — najpierw Facebook, Google i e-mail.
- Zabezpieczenia: tylko polskie numery, limity kodów na numer i na godzinę.
- Część w aplikacji i na serwerze gotowa i sprawdzona; zostało zainstalowanie aplikacji-bramki na telefonie Pawła
  i włączenie w Supabase — instrukcja `docs/16-logowanie-sms.md`. Do tego czasu przycisk się nie pokazuje.

## 11.12.2026 — logowanie przez Facebook, „Wyloguj” na górze Konta

- **„Kontynuuj z Facebookiem” włączone** — aplikacja Meta „Sauna Zapiecek” (App ID 1411466367521075) założona przez budującego,
  e-mail i profil publiczny, adres powrotu Supabase, polityka i usuwanie danych, ikona; Facebook włączony w Supabase
  (sprawdzone z bazy). Publikacja w Meta odblokuje się po pierwszym próbnym logowaniu.
- **Konto:** przycisk „Wyloguj” także na górze, przy imieniu (wcześniej tylko na samym dole i łatwo go było przeoczyć).

## 11.12.2026 — automatyczna kopia bazy co noc

- **Co noc o 3:23 baza sama robi kopię wszystkich danych** (klienci, rezerwacje, bony, karnety, dukaty, forum…)
  i odkłada ją do prywatnego schowka w Supabase. Trzymamy ostatnie 35 kopii. Każda jest sprawdzana sumą kontrolną.
- Pierwsza kopia zrobiona i sprawdzona 11.12.2026 (12 KB po spakowaniu).
- Następny krok: ta sama kopia także na Google Drive (raz trzeba dać zgodę przy komputerze).
- Szczegóły i jak przywrócić: `docs/15-kopia-bazy.md`.

## 11.12.2026 — aktualizacja na telefonach, pierwsze prawdziwe powiadomienie

- **Aktualizacja automatyczna poszła** (logo na Start i przy logowaniu, równy pasek, Panel przy dużej czcionce,
  ekrany Kalendarza Google) — telefony z wersją 1.1 pobiorą ją same przy uruchomieniu.
- **Powiadomienia działają do końca:** wysłane próbne powiadomienie na telefon budującego — Expo i Google (Firebase)
  potwierdziły przyjęcie („ok”). Wiadomość jest też w skrzynce w aplikacji.
- Strona pobierania i plik wersji sprawdzone (odpowiadają, wersja 1.1.0).

## 11.12.2026 — równy pasek zakładek, poprawka publikowania aktualizacji

- **Pasek na dole:** napisy w jednej linii — gdy się nie mieszczą, same się lekko zmniejszają (zamiast „Wydarzen…”),
  „Panel” już się nie łamie, a „Start” i „Blog” stoją równo z resztą (wcześniej kilka punktów niżej).
- **Panel:** liczniki u góry („dyżurów dochodzących”) przechodzą do drugiego rzędu zamiast łamać słowo.
- **Aktualizacje automatyczne:** wieczorna publikacja 10.12 nie poszła — serwer Expo użył za starego Node.js.
  Ustawiony najnowszy obraz serwera; aktualizacja wysłana ponownie.

## 10.12.2026 — Panel czytelny przy dużej czcionce w telefonie

- **Logo w aplikacji:** robocze logo (piec z sercem, „SAUNA Zapiecek · Para z Serca”) na górze ekranu Start
  i nad logowaniem — zawsze na ciemnym brązie Zapiecka, w każdej palecie kolorów.
- **Kafelki Panelu same dobierają liczbę kolumn** do szerokości ekranu i wielkości czcionki ustawionej w telefonie:
  przy dużej czcionce są jeden pod drugim zamiast łamać słowa w pół („Sau na”, „Wyd arze nia”).
- **Pasek zakładek na dole ma stałą wielkość napisów** (jak paski systemowe) — „Wydarzenia” i „Panel” już się nie rozjeżdżają.
- Przychodzi automatyczną aktualizacją (bez nowego pliku do instalacji).

## 10.12.2026 — wersja 1.1 gotowa do pobrania + robot kalendarza działa

- **Wersja 1.1 do zainstalowania:** https://sauna-zapiecek.expo.app/pobierz/ — instaluje się na miejsce starej
  (jedna ikona), nowa ikona z sercem, na dole ekranu Konto „Wersja 1.1.0”. Od tej wersji poprawki przychodzą same.
- **Ekrany kalendarza Google** (Panel → Kalendarz Google, Panel → Mój kalendarz Google) wysłane automatyczną aktualizacją.
- **Robot kalendarza Google działa:** Google przyjął jego klucz. Teraz Paweł i masażyści udostępniają mu swoje
  kalendarze (instrukcja `docs/13-kalendarz-google.md`, kroki 2–3).

## 10.12.2026 — kalendarz Google w obie strony (gotowy po stronie serwera)

- **Wizyty same trafiają do Kalendarza Google** — Pawła (masaże, wieczory w saunie z liczbą gości, wydarzenia, wynajmy — każdy rodzaj do wyłączenia)
  i każdego masażysty (jego masaże), w ciągu 1–2 minut. Odwołanie albo zmiana w aplikacji poprawia kalendarz.
- **Zajęte godziny z kalendarza masażysty blokują rezerwacje** u niego w aplikacji (lekarz, urlop) — aplikacja bierze tylko godziny, bez treści.
- **Bez danych o zdrowiu w Google:** w kalendarzu jest usługa, imię klienta i telefon; uwagi zostają w aplikacji.
- Działa przez „robota” Google, któremu Paweł i masażyści udostępniają kalendarz — bez weryfikacji przez Google.
- W aplikacji: **Panel → Kalendarz Google** (Paweł) i **Panel → Mój kalendarz Google** (masażysta) — przyjdą automatyczną aktualizacją.
- **Zostało:** jednorazowe utworzenie robota w Google Cloud (instrukcja `docs/13-kalendarz-google.md`, krok 1) i udostępnienie kalendarzy.

## 10.12.2026 — wersja 1.1: automatyczne aktualizacje i numery wersji

- **Powiadomienia na telefonie:** podłączony Firebase (usługa Google do powiadomień) — działają od wersji 1.1, także bez Google Play.
- **Robocze logo i ikona aplikacji:** piec („zapiecek”), w nim żar w kształcie serca, nad nim para — „Para z Serca”.
  Pełne logo z napisem **SAUNA Zapiecek** i mottem **Para z Serca** jest na ekranie startowym aplikacji i na stronie www;
  na małej ikonie telefonu sam znak (Android podpisuje ją nazwą „Sauna Zapiecek”). Gotowe pliki: `brand/logo-robocze/`
  (`logo-pelne-ciemne.png` — np. na profil Facebooka/Instagrama).
  Także ekran startowy i strona www. Gdy będzie prawdziwe logo, podmienimy (pliki w `brand/logo-robocze/`).
- **Stały link do pobrania:** https://sauna-zapiecek.expo.app/pobierz/ — zawsze najnowsza wersja, z instrukcją instalacji.
  Można go dać do posta, na kod QR i na recepcję.
- **„Jest nowa wersja”:** gdy do instalacji będzie nowy plik, aplikacja sama to powie i otworzy stronę pobierania.
- **Numery wersji:** każda nowa wersja do instalacji ma kolejny numer (1.1, 1.2…). Widać go na dole ekranu **Konto**.
  Nowa wersja instaluje się na miejsce starej — zawsze jest jedna ikona.
- **Automatyczne aktualizacje:** po zainstalowaniu wersji 1.1 większość poprawek przychodzi sama, bez nowego pliku.
  Aplikacja sprawdza nowości przy otwarciu i po dłuższej przerwie (10 min). Nigdy nie przeładowuje się w trakcie
  wpisywania ani po krótkim wyjściu z aplikacji (np. po kod z WhatsAppa). Na dole Konta widać datę ostatniej aktualizacji.
- Nowy plik do instalacji będzie potrzebny tylko przy dużych zmianach (np. nowe uprawnienia telefonu) — wtedy kolejny numer.
- **Strona www działa:** https://sauna-zapiecek.expo.app (strona główna, polityka prywatności, usuwanie danych).
- **Logowanie przez Google opublikowane** — działa dla wszystkich klientów, nie tylko dla testerów.

## 10.12.2026 — nowa wersja aplikacji na telefon (jedno logowanie)

- Plik do instalacji (Android, ważny do 24.12.2026): https://expo.dev/artifacts/eas/aKYT92DxKHV0h7_rnp3qOQt-7DHNr2Y0FyVnd-L6x-A.apk
- Nowy ekran logowania: **„Kontynuuj z Google”** (na razie dla 3 testerów) i **e-mail z hasłem** (od razu w środku, bez maila).
  Facebook i WhatsApp pojawią się same, gdy je włączymy.
- **Sprawdzone na prawdziwym telefonie:** budujący aplikację zalogował się przez Google (homestuffeco@gmail.com) i od razu ma
  uprawnienia admina. To pierwsze prawdziwe konto w aplikacji.
- **Kto jest kim:** aplikację buduje homestuffeco@gmail.com (do niego wszystkie sprawy: co nie działa, co zmienić).
  Właścicielem Sauny Zapiecek jest **Paweł** — loguje się przez Google na **saunazapiecek@gmail.com** i od razu ma panel właściciela.

## 10.12.2026 — logowanie przez Google włączone + strona www Sauny Zapiecek

- **Google włączony** (razem przy komputerze): projekt „Sauna Zapiecek” w Google Cloud, klient logowania, klucze wklejone w Supabase.
  Sprawdzone z bazy — Supabase widzi Google jako włączony.
- Na razie Google jest w trybie **testowym**: logować się mogą 3 Twoje konta (testerzy). Wystarczy do testów, dopóki aplikacji nie ma w sklepach.
- **Strona Sauny Zapiecek:** https://sauna-zapiecek.expo.app — strona główna (sauny, masaże, wydarzenia, wynajem, kontakt),
  **polityka prywatności** i **jak usunąć konto i dane**. Wymagają ich Google i Facebook (a później Google Play i App Store).
  Strona stoi na darmowym hostingu Expo, ja ją aktualizuję. Kontakt na stronie: saunazapiecek@gmail.com (Twoja decyzja).
- Zostało jedno kliknięcie w Google: wpisać adresy strony w „Elementy marki” i „Opublikuj aplikację”
  (instrukcja: `docs/12-logowanie-ustawienia-wlasciciela.md`, krok 2). Wtedy przez Google wejdą wszyscy klienci.

## 10.12.2026 — konto e-mailem działa bez Twojego klikania

- Zakładanie konta e-mailem z hasłem robi teraz sama baza: klient wpisuje imię, e-mail i hasło i **od razu jest zalogowany**.
  Nie ma żadnego maila ani przełącznika w Supabase, a Ty nic nie musisz ustawiać.
- Sprawdzone na prawdziwym serwerze: konto testowe założone, zalogowane, a złe hasło odrzucone. Konto testowe potem usunięte.
- Ochrona: najwyżej 5 nowych kont na godzinę z jednego internetu i 60 łącznie. Jeden adres e-mail = jedno konto.
- Wyjaśnione: Twoja przeglądarka loguje się na stare konto Supabase (stary projekt „saunazapiecek”), a aplikacja działa na drugim
  (organizacja „Paweł”). Na razie nie trzeba go szukać. Przyda się dopiero do włączenia Google, Facebooka i maili do „Nie pamiętam hasła”.

## 10.12.2026 — jedno logowanie dla wszystkich

- **Jeden ekran logowania** dla klientów, masażystów i Ciebie. Są 4 drogi: **Facebook, Google, WhatsApp albo e-mail z hasłem**.
  Klient sam wybiera, wchodzi od razu i nie dostaje żadnych maili potwierdzających.
- **E-mail z hasłem:** imię, adres i hasło na jednym ekranie — i od razu jesteś w środku. „Nie pamiętam hasła” wysyła kod na e-mail,
  kiedy włączysz wysyłkę maili (instrukcja `docs/12-logowanie-ustawienia-wlasciciela.md`, krok 4).
- **WhatsApp:** numer telefonu, kod w wiadomości WhatsApp i od razu w środku. Za pierwszym razem aplikacja raz pyta o imię.
- **Ochrona przed drugim kontem:** aplikacja pamięta, którą drogą ktoś logował się na tym telefonie.
  - Przed wejściem inną drogą pyta: „Ostatnio logowałeś się tu przez Facebooka — inną drogą powstanie drugie, osobne konto. Czy tego chcesz?”.
  - Jeśli i tak powstało nowe, puste konto, proponuje powrót do poprzedniego.
- **Twoje konto admina:** saunazapiecek@gmail.com. Panel dostajesz od razu po pierwszym zalogowaniu przez Google na ten adres.
  To zabezpieczenie: ktoś obcy, kto wpisze Twój adres z własnym hasłem, nie dostanie panelu.
- **Masażyści** logują się tak samo jak klienci. W Panel → Masażyści → Konto do logowania wpisujesz ich e-mail albo numer telefonu (WhatsApp).
- Drogi, których jeszcze nie włączyłeś, aplikacja ukrywa. Instrukcja włączenia krok po kroku: `docs/12-logowanie-ustawienia-wlasciciela.md`
  (najważniejszy jest krok 1 — jeden przełącznik w Supabase).

## 10.12.2026 — nowa wersja na telefon (Android)

- Plik do zainstalowania: https://expo.dev/artifacts/eas/A1zXUoOvcza_Sy1PBsXympeVrSPkaLw7cckyZXujU1c.apk (link ważny do 24.12.2026).
- W tej wersji wszystko z feedbacku klienta z 08.12: zakładka „Panel” dla obsługi, kolory aplikacji, profil masażysty ze zdjęciem,
  jego masaże i ceny, rozliczanie i utarg masażysty, osobne dukaty u każdego masażysty, karnety u masażysty, sauna na wyłączność
  z cennikiem, nowe menu i forum „Ławka”.

## 10.12.2026 — forum „Ławka”

- **Ławka** to miejsce, gdzie goście Zapiecka rozmawiają ze sobą. Wejście: zakładka **Blog → „Ławka — rozmowy gości”**
  albo skrót „Ławka 💬” na ekranie Start.
- **8 działów:** Pierwszy raz w saunie, Ceremonie i zapachy, Masaże, Saunowanie a zdrowie, Wydarzenia, Domowe SPA,
  Pomysły dla Zapiecka, Luźne rozmowy. W każdym jest już **temat na start od „Sauna Zapiecek”**, a powitanie „Przedstaw się 👋” jest przypięte.
- Czytać może każdy. Pisać mogą osoby zalogowane, podpisane imieniem i pierwszą literą nazwiska („Anna K.”) —
  nigdy e-mailem ani telefonem. Masażyści mają przy podpisie oznaczenie „masażysta”, Ty piszesz jako „Sauna Zapiecek”.
- Kiedy ktoś odpowie w Twoim temacie albo w rozmowie, w której pisałeś, dostajesz powiadomienie.
- **Porządek pilnuje się sam:**
  - wulgaryzmy są blokowane, a linki może wstawiać tylko Zapiecek;
  - można napisać najwyżej 3 nowe tematy na dobę i 20 odpowiedzi na godzinę;
  - każdy może dotknąć „Zgłoś” — gdy wpis zgłoszą 3 różne osoby, znika sam i czeka na Twoją decyzję;
  - każdy może też wybrać „Nie pokazuj mi tej osoby”.
- **Twoja moderacja:** Panel → Ławka. Tam widzisz zgłoszenia i decydujesz: ukryj / zostaw / zablokuj autora na 7 dni.
  Możesz też odblokować osobę, zmienić zasady i działy oraz dopisać własne słowa zakazane.
  W samym temacie możesz go przypiąć, zamknąć albo ukryć dowolny wpis.
- Usunięcie konta usuwa też wpisy tej osoby na Ławce.

## 10.12.2026 — sauna na wyłączność i nowe menu (według kartki klienta)

- **Nowe menu na dole ekranu** w kolejności z kartki: **Start · Wydarzenia · Wynajem · Masaż · Blog · Konto**
  (obsługa ma jeszcze „Panel”).
  - „Wydarzenia” to teraz **Wydarzenia saunowe** — na górze codzienny wieczór w saunie 17–23, pod nim noce saunowe i ceremonie.
  - „Masaż” (dawne „Rezerwuj”): duży przycisk „Zarezerwuj masaż”, nasi masażyści ze zdjęciami, karnety i bony.
  - „Wiedza” nazywa się teraz „Blog”.
- **Sauna na wyłączność** (zakładka „Wynajem”) z cennikiem z kartki właściciela:
  - **duża sauna sucha:** 240 zł za 3 h do 4 osób, każda kolejna osoba +60 zł, 11. osoba gratis, najwyżej 15 osób, witki zawsze gratis;
  - **mała sauna mokra:** 250 zł do 6 osób, witki 2 szt. za 50 zł i każda kolejna 10 zł; w komplecie (6 osób) 4 h i witki bez limitu gratis;
  - **jacuzzi:** 300 zł bez względu na liczbę osób.
- Klient zaznacza, co chce wynająć, liczbę osób i witek, wybiera dzień i godzinę — **cena liczy się sama** — i wysyła prośbę o termin.
  Zajęte terminy są wyszarzone. W „Moich prośbach” widzi status: czeka / potwierdzone / wycofane.
- Właściciel dostaje powiadomienie, w Panelu → Zapytania o wynajem widzi prośbę z pozycjami i ceną, a „Zablokuj termin”
  ma już wpisany termin z prośby. **Blokuje się tylko strefa saun** — masaże w gabinetach można dalej rezerwować.
  Klient dostaje powiadomienie „Sauna na wyłączność potwierdzona”. Wynajem widać w Planie dnia.
- **Cennik zmieniasz sam:** Panel → Sauna na wyłączność — ceny, godziny, osoby, witki, komplet, ukrywanie, nowe pozycje
  (np. domek, ognisko), godziny wynajmu (teraz 10–23) i wyprzedzenie (teraz 24 h). Czas jacuzzi ustawiłem na 3 h — popraw, jeśli jest inaczej.

## 09.12.2026 — karnety u masażysty („mały kraj”, krok 5 — ostatni)

- **Każdy masażysta może sprzedawać swoje karnety:** Panel → „Moje karnety”. Wybiera masaż (tylko te, które robi),
  czas albo „każdy czas”, liczbę masaży, cenę (podpowiedź „5 w cenie 4” liczona z jego cennika) i ważność.
  Może karnet ukryć, pokazać albo usunąć (sprzedane karnety zostają ważne).
- **Zamówienia przychodzą do masażysty:** dostaje powiadomienie, a po zapłacie oznacza karnet jako opłacony
  (gotówka / karta / BLIK / przelew) — klient od razu dostaje „Karnet gotowy”. Widzi też aktywne karnety swoich klientów.
- **Karnet u masażysty działa tylko u tej osoby.** W sklepie klient widzi dopisek „Karnet u: Ania”. Przy rezerwacji
  „Zapłać karnetem” pojawia się tylko przy wizycie u tej osoby, a gdy klient wybrał „Dowolna osoba”, aplikacja podpowiada:
  „Masz karnet u: Ania — wybierz tę osobę”. Bazy nie da się oszukać — karnet Ani nie zapłaci za masaż u kogoś innego.
- Dukaty za zakup takiego karnetu trafiają do portfela u tego masażysty.
- Właściciel dalej widzi i obsługuje wszystkie karnety (Panel → Karnety), a dodając karnet w ofercie może wybrać „U kogo”.
- Karnety Zapiecka (sauna, wydarzenia, masaż u każdego) działają jak dotąd.

## 09.12.2026 — masażysta rozlicza swoje wizyty, osobne dukaty („mały kraj”, kroki 3–4)

- **Masażysta sam rozlicza swoje masaże:** w swoim Planie dnia dotyka „Rozlicz” (kwota i sposób płatności).
  Widzi też **swój utarg**: Panel → „Mój utarg” (dziś, 7 dni, miesiąc). Właściciel widzi utarg całości
  i osobno każdego masażysty (Panel → Program lojalnościowy → Utarg).
- **Osobne portfele dukatów:** Zapiecek (sauna, wydarzenia, bony, karnety, powitanie, urodziny, polecenia)
  i każdy masażysta osobno. Dukaty za masaż u Ani są „u Ani” i płaci się nimi tylko za masaże u Ani.
- **Masażysta sam ustala zasady swojego programu:** Panel → „Moje dukaty” (włączony/wyłączony, ile dukatów za 1 zł,
  ile warte, do jakiej części ceny, ważność, karta wizyt i nagroda). Na start zasady są takie jak w Zapiecku,
  więc dla klientów nic się nie zmienia, dopóki masażysta czegoś nie zmieni.
- Nagroda z karty wizyt masażysty to bon ważny tylko u niego.
- Klient widzi w „Moim portfelu” swoje dukaty i karty wizyt u każdego masażysty.

## 09.12.2026 — własne ceny masażystów („mały kraj”, krok 2)

- **Każdy masażysta ma swój cennik:** Panel → „Moje masaże i ceny”. Zaznacza, które masaże robi, w jakim czasie
  (np. tylko 60 min, bez 90 min) i wpisuje swoją cenę. Puste pole = cena Zapiecka. Opisy masaży zostają wspólne.
- Klient widzi cenę konkretnej osoby: na profilu masażysty, przy wyborze czasu („150 zł” albo „150–170 zł”,
  gdy wybrał „Dowolna osoba”) i w podsumowaniu. Na liście masaży „od …” liczy się z cen wszystkich masażystów.
- Cena zapisuje się w chwili rezerwacji — późniejsza zmiana cennika nie rusza już umówionych wizyt.
  Bon, dukaty i rozliczenie same liczą się od ceny masażysty.
- Właściciel może poprawić cennik każdej osoby: Panel → Masażyści → (osoba) → „Masaże i ceny tej osoby”.

## 09.12.2026 — profil masażysty („mały kraj”, krok 1)

- **Każdy masażysta ma swój profil:** zdjęcie, zdjęcie w tle, imię, krótki opis, „O mnie” i własny kolor
  (tło profilu i przycisk „Zarezerwuj u…”). Pod spodem jego masaże z cenami — dotknięcie otwiera rezerwację u niego.
- **Masażysta uzupełnia profil sam:** zakładka Panel → „Mój profil”. Właściciel może poprawić każdy profil:
  Panel → Masażyści → (osoba) → „Otwórz profil”.
- Klienci znajdą profile w zakładce Rezerwuj → „Nasi masażyści” i na ekranie masażu („Poznaj: … — profil”).
- Zdjęcia trafiają do bezpiecznego schowka: każdy masażysta może wgrać zdjęcia tylko do swojego profilu.
  W podglądzie na claude.ai zdjęć nie da się wysłać — działa to w aplikacji na telefonie.

## 08.12.2026 — pierwszy feedback klienta

- **Zakładka „Panel” na dole ekranu.** Widzą ją tylko właściciel i masażyści po zalogowaniu — klienci nie.
  Wyróżniona kolorem, żeby nie trzeba było jej szukać. Wcześniej wejście do panelu było na samym dole Konta.
- **Panel masażysty.** Masażysta po zalogowaniu ma swoją zakładkę „Panel” z planem dnia i grafikiem.
- **Konto:** na górze duży przycisk „Panel właściciela” / „Panel masażysty”. Osoba niezalogowana widzi
  „Logowanie dla obsługi” — właściciel i masażyści logują się tym samym formularzem co klienci.
- **Powiadomienie o każdej nowej i odwołanej rezerwacji** — do masażysty (jego wizyty) i do właściciela
  (masaże, wieczory w saunie, bilety na wydarzenia). Kto sam zrobił rezerwację, nie dostaje powiadomienia.
  W nocy wiadomość czeka do 7:00. Właściciel wyłącza każdy rodzaj osobno: Panel → Powiadomienia → „Dla Ciebie i masażystów”.
- **Kolory aplikacji.** Właściciel wybiera paletę dla wszystkich klientów: Panel → Wygląd. Do wyboru 7 gotowych
  (Drewno i bursztyn, Noc saunowa, Las, Kamień i miedź oraz jasne: Róż pudrowy, Lawenda, Len i szałwia)
  albo własny kolor z dowolnego kodu, np. z palety marki. Aplikacja sama pilnuje czytelności napisów.
  **Każdy klient może też ustawić własne kolory na swoim telefonie:** Konto → Wygląd.
- Notatki klienta przepisane i rozpisane na etapy: `docs/11-feedback-klienta-2026-12-08.md`.

## 03.12.2026 — program lojalnościowy „Dukaty”

- 1 zł = 1 dukat, 100 dukatów = 10 zł rabatu. Karta wizyt: 7 opłaconych, 8. gratis.
- Przycisk „Rozlicz” po wizycie, utarg dnia, kampanie sezonowe, polecenia, urodziny, powitanie.
- Nowa wersja na telefon (APK) z Dukatami.

## 02.12.2026 — bezpieczeństwo, logowanie, płatność bonem, opinie

- Audyt bezpieczeństwa bazy: aplikacja zapisuje dane wyłącznie przez sprawdzone funkcje.
- Logowanie kodem z e-maila bez hasła, „Nie pamiętam hasła”, przygotowane logowanie Google i Facebook.
- „Zapłać bonem” przy rezerwacji. Prośba o opinię po wizycie (gwiazdki + link do Google).

## 01.12.2026 — przegląd i poprawki

- Poprawki błędów znalezionych w przeglądzie (m.in. przejęcie konta masażysty, grafik na styku dyżurów).
- Symulacja testów Google Play na 3 telefonach. Nowa wersja na telefon (APK).

## 30.11.2026 — bony podarunkowe i karnety

- Bony na kwotę i na usługę: sprzedaż w recepcji i w aplikacji, kod, PDF, WhatsApp, realizacja w częściach.
- Karnety (np. 5 masaży taniej): płatność karnetem przy rezerwacji, „odbij wejście” w recepcji.
- Pierwsza wersja na telefon z Androidem (APK).

## 29.11.2026 — start aplikacji

- Rezerwacja masażu (wolne godziny dla 2 gabinetów i masażystów), wieczór w saunie 17–23, wydarzenia z biletami.
- Panel właściciela: oferta masaży, masażyści, kategorie, sauna, wydarzenia, plan dnia, lista zadań, zapytania o wynajem.
- Aktualności, Wiedza (artykuły), powiadomienia push z automatami (przypomnienia, wolne miejsca, „dawno Cię nie było”).
- Konta klientów, masażystów i właściciela; usuwanie konta.
