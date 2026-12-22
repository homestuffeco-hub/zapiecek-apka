# 04 — Otwarte pytania do właściciela

Claude Code: zadaj je (po kilka naraz, prostym językiem) zanim napiszesz pierwszą migrację. Odpowiedzi zapisz w sekcji „Decyzje”.

## Obiekt
1. Ile jest pokoi do masażu, ile saun (jakie: fińska, parowa, infrared…), jakie inne strefy (balia, odpoczynek)?
2. Godziny otwarcia, dni zamknięte, czy są dni/godziny specjalne (np. tylko dla kobiet, strefa tekstylna)?
3. Sauna: wejścia na określony czas (np. 3 h) czy bez limitu czasu? Ile osób maksymalnie naraz?

## Zewnętrzni terapeuci i wynajem
4. Czy zewnętrzny terapeuta płaci Ci za wynajem pokoju (stawka za godzinę / blok), a z klientem rozlicza się sam?
5. Czy klienci zewnętrznych terapeutów też rezerwują przez Twoją aplikację? Czy terapeuta ma być widoczny w aplikacji jak Twój pracownik?
6. Wynajem całego obiektu: na zapytanie z Twoją akceptacją? Minimalny czas, cennik?

## Zasady
7. Zasady odwołania wizyty (do ilu godzin bezpłatnie)? Co z no‑show?
8. Rezerwacja potwierdzana od razu czy przez Ciebie?
9. Minimalny wiek, wymagane oświadczenie zdrowotne?

## Kalendarz i narzędzia
10. Jakiego konta Google używasz do kalendarza (firmowe Google Workspace czy prywatne Gmail)?
11. Czy obecnie korzystasz z Booksy lub innego systemu? Trzeba przenieść klientów/rezerwacje?
12. Czy masz już konto Apple Developer / Google Play Console?

## Marka
13. Nazwa aplikacji w sklepach (np. „Sauna Zapiecek”)? Domena strony / adres e‑mail do wysyłek?

---
## Decyzje
(uzupełniaj: data — decyzja)
- 2026-11-29 — Stack: Expo + Supabase (UE) + Google Calendar API. Bez płatności online w v1.
- 2026-11-29 — Nie bazujemy na Cal.com/LibreBooking; własny silnik rezerwacji.
- 2026-11-29 — Obiekt (potwierdził właściciel): 2 gabinety masażu; Ania na etacie (stałe godziny), Siergiej i Darek dochodzą i sami otwierają grafik; sauna mokra 8 miejsc, sucha 15 miejsc.
- 2026-11-29 — Sauna = jedno wejście na cały wieczór 17:00–23:00 (sauny, basen, prysznice, domki, leżaki, ognisko), bez tur. Cenę, limit osób i dni otwarcia właściciel ustawia sam w Panel → Sauna (start: limit 23, codziennie, cena pusta).
- 2026-11-29 — Zapisy przez aplikację na wieczór do 2 h przed końcem; jedna rezerwacja klienta do 20 osób (większa grupa — zapytanie o wynajem); pełny wieczór → lista oczekujących. [do potwierdzenia: godzina zamknięcia zapisów]
- 2026-11-29 — Wydarzenia (noce saunowe, ceremonie, warsztaty) dodaje właściciel w panelu: data, godzina, czas trwania, liczba miejsc, cena biletu; rezerwacje telefoniczne właściciel dopisuje w aplikacji, żeby limit się zgadzał.
- 2026-11-29 — Zgody marketingowe (push/SMS/e-mail) domyślnie włączone — decyzja właściciela.
- 2026-11-29 — Push to najważniejszy kanał (właściciel: „rozbuduj do maksa”). Klient wybiera, jak często (wszystkie / 3 / 2 / 1 w tygodniu) i o czym (wydarzenia, wolne miejsca dziś, promocje, zdjęcia i filmy z wieczorów, artykuły, przypomnienie o odpoczynku) — domyślnie wszystko; właściciel ustawia to klientom na ich telefonach. Język przyjacielski, jak do znajomych. Bez nocnych powiadomień (9–21, przypomnienia 7–22). Przypomnienia o wizytach zawsze. Później: grupa WhatsApp (na razie przycisk „Wyślij też na WhatsApp”).
- 2026-11-30 — Bony podarunkowe (przed świętami): na kwotę (100/200/300 zł albo dowolna 50–2000 zł) i na usługę (masaż relaksacyjny 60 min, Rytuał Zapiecek; właściciel dodaje kolejne, np. „Wieczór w saunie dla dwojga”, gdy ustawi cenę sauny). Bez płatności online: klient zamawia w aplikacji i płaci na miejscu albo przelewem, właściciel zaznacza „opłacony” — dopiero wtedy klient widzi kod. Ważność 6 miesięcy od dnia płatności [DO POTWIERDZENIA], bon na kwotę można dzielić na kilka wizyt, nie wymienia się na gotówkę. Do potwierdzenia przez właściciela: ważność, numer konta do przelewów (właściciel wpisuje sam w Panel → Bony → Oferta i ustawienia), regulamin bonu.
- 2026-11-30 — Przegląd kodu: właścicielem zostaje tylko konto z zaproszenia (adres e-mail wpisany przez Claude), nie „pierwsze konto”. Limity chroniące grafik przed nadużyciem [DO POTWIERDZENIA]: masaż w aplikacji najpóźniej 30 min przed, najdalej pół roku do przodu, najwyżej 8 zaplanowanych masaży na klienta, najwyżej 20 miejsc jednego klienta na ten sam wieczór/wydarzenie; klient nie odwołuje w aplikacji wizyty, która już się zaczęła.
- 2026-11-30 — Karnety: imienne (konto w aplikacji albo imię i telefon), na wieczór w saunie / masaż z określonym czasem / rodzaj wydarzenia. Klient płaci nimi przy rezerwacji w aplikacji („Zapłać karnetem”), 2 osoby = 2 wejścia; odwołana rezerwacja oddaje wejścia; w recepcji właściciel „odbija wejście”. Bez płatności online (na miejscu albo przelewem). Startowo: karnet 5 masaży relaksacyjnych 60 min za 765 zł (piąty o połowę taniej) [cena DO POTWIERDZENIA]. Karnet na saunę (np. 5 wejść w cenie 4, ważny 3 miesiące) właściciel dodaje po ustawieniu ceny wieczoru.
- 2026-12-02 — Płacenie bonem przy rezerwacji w aplikacji + prośba o opinię Google po wizycie (przycisk Google dla każdego, bez nagród za opinię — zasady Google). Czeka: link do opinii z Profilu Firmy w Google.
- 2026-12-02 — Program lojalnościowy „Dukaty”: 1 zł zapłacony na miejscu = 1 dukat, 100 dukatów = 10 zł rabatu (od 100 dukatów, najwyżej połowa ceny wizyty, nigdy na gotówkę); jedna karta wizyt dla masażu i sauny — 7 opłaconych wizyt, 8. gratis (bon „Wizyta gratis” do 100 zł); dukaty ważne 12 miesięcy, potem przepadają; powitanie, urodziny i polecenia — kwoty ustawia właściciel ręcznie w Panelu; kampanie sezonowe ustawia właściciel (martwy sezon hojniej, zima zwykłe zasady). Nagroda dopiero po rozliczeniu wizyty przez właściciela („Rozlicz”). Opis: `docs/10-program-lojalnosciowy-2026-12-02.md`.
- 2026-12-08: Feedback klienta (`docs/11-feedback-klienta-2026-12-08.md`): zakładka Panel dla obsługi; powiadomienia o rezerwacjach do właściciela i masażysty; palety kolorów (właściciel dla wszystkich, klient na swoim telefonie). „Mały kraj” masażysty: każdy własne ceny i czasy, własne zasady dukatów (portfele osobne: Zapiecek i każdy masażysta), masażysta rozlicza swoje wizyty i widzi swój utarg, właściciel widzi wszystko; powitanie/urodziny/polecenia tylko od Zapiecka. Sauna na wyłączność: duża sucha 240 zł / 3 h / do 4 os., +60 zł każda kolejna, 11. gratis, max 15, witki zawsze gratis; mała mokra 250 zł do 6 os., przygotowanie 2 witek 50 zł, każda kolejna 10 zł, przy komplecie (6 os.) 4 h i witki bez limitu gratis; jacuzzi 300 zł bez względu na liczbę osób. Wieczór w saunie 17–23 zostaje, godziny ustawia właściciel. Forum „Ławka” — robimy (z moderacją).
- 2026-12-22 — Godziny pracy sauny ograniczają wynajem na wyłączność (zwykły tydzień i dni z własnymi godzinami), ale nie ograniczają wydarzeń i nocy saunowych. Dotyczy próśb klientów; właściciel wpisuje wynajem o dowolnej porze. Migracja 0075.
