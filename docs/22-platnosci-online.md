# Płatności online: jak działają i jak je włączyć

Stan na 23.12.2026, 21:56: PayU i Przelewy24 są w bazie, na serwerze i na telefonach, ale **oba wyłączone**, więc klient ich nie widzi. Brakuje kont u operatorów i kluczy. PayU sprawdzone na komputerze i w ich środowisku testowym, Przelewy24 na razie tylko na komputerze (środowisko testowe dają dopiero po założeniu konta).
Operatorzy: PayU i Przelewy24, każdy z osobnym przełącznikiem w Panelu. Wystarczy jeden; gdy właściciel włączy obu, klient wybiera. Obejmuje karnety Zapiecka; karnety masażystów dalej płaci się na miejscu. Bonów od 24.12.2026 w aplikacji nie ma, choć baza nadal umie je rozliczyć.

## Jak to działa dla klienta

1. Przy karnecie wybiera „Zapłać teraz”: BLIK, Google Pay, karta albo inny sposób. Może też jak dotąd wybrać „Na miejscu” albo „Przelewem”.
   Przed zapłatą widzi, kto sprzedaje, że ma 14 dni na rezygnację, i linki do dokumentów. Przy płatności online zaznacza zgodę na regulamin. Baza zapisuje, którą wersję i kiedy zaakceptował.
2. Otwiera się bezpieczna strona operatora (PayU albo Przelewy24). Po wybraniu BLIK-a powinna pokazać sam BLIK (do sprawdzenia przy próbie na prawdziwym koncie). Numeru karty ani kodu BLIK nigdy nie widzi ani nasza aplikacja, ani nasza baza.
3. Po zapłacie wraca do aplikacji. Karnet uruchamia się sam i przychodzi powiadomienie.
   Dostaje też e-mail z potwierdzeniem zakupu i pełną treścią regulaminu, zasad karnetów oraz reklamacji. Prawo wymaga takiego potwierdzenia, sam link nie wystarcza.
4. Nieopłacone zamówienie „Zapłać teraz” anuluje się samo po 48 godzinach (liczba do zmiany w Panelu).

## Jak to działa dla właściciela

Panel → „Płatności online”:
- **Do wyjaśnienia**: wpłaty, z którymi trzeba coś zrobić (podwójna, po anulowaniu, inna kwota, anulowany opłacony karnet). „Oddaj pieniądze” zleca zwrot u operatora, który przyjął wpłatę, „Załatwione inaczej” tylko zdejmuje wpłatę z listy.
- **Wyłączone / Tylko dla mnie (próba) / Dla wszystkich**, osobno dla PayU i dla Przelewy24. „Dla wszystkich” da się włączyć dopiero przy działających kluczach prawdziwego konta.
- Czas na zapłatę i lista ostatnich wpłat.
- Stan poczty i przy każdej wpłacie informacja, czy potwierdzenie zakupu wyszło. Gdy nie wyjdzie po 5 próbach, właściciel dostaje powiadomienie. „Wyślij potwierdzenie jeszcze raz” jest przy wpłacie na ekranie karnetu.

Zwrot za opłacony karnet: otworzyć go w Panelu, anulować, a potem oddać pieniądze w „Do wyjaśnienia”. Aplikacja podpowiada wartość niewykorzystanej części, a kwotę wpisuje właściciel.

Jedną wpłatę oddaje się z jednego miejsca. Kto zaczął zwrot w panelu operatora, oddaje tam także resztę, a w aplikacji wybiera „Załatwione inaczej”. Aplikacja sama dopisze, ile razem oddano.

## Zasady bezpieczeństwa

- O tym, że zapłacono, decyduje wyłącznie odpowiedź operatora na pytanie naszego serwera. Telefon klienta i powiadomienie od operatora są tylko sygnałem, żeby zapytać.
- Kwotę bierze baza z zamówienia, nie telefon.
- Zgubione potwierdzenia sprawdza automat co 5 minut (`zapiecek-payments`).
- Klucze PayU i Przelewy24 są tylko w Supabase → Edge Functions → Secrets. Nigdy w repo, na Dysku ani w czacie.
- Klucze testowe nie przyjmą zamówienia od zwykłego klienta, nawet gdy płatności są ustawione na „Dla wszystkich”. Przy kluczach testowych prawdziwe wpłaty czekają nietknięte.
- Na serwer wpisujemy tylko klucze **własnego** testowego punktu PayU, nigdy publicznego z ich dokumentacji. Klucze publiczne zna każdy, więc każdy mógłby wysłać nam podpisane powiadomienie.
- Hasło do poczty to „hasło aplikacji” Google tylko dla tej funkcji. Gdy wycieknie, kasuje się je na koncie Google bez zmiany głównego hasła. Adres klienta nie trafia do dziennika funkcji.
- Druga strona płatności PayU za to samo zamówienie otwiera się dopiero, gdy PayU zamknie pierwszą. Przelewy24 nie umie zamykać rozpoczętej płatności, więc serwer najpierw pyta, czy poprzednia nie jest opłacona. Gdyby klient mimo to zapłacił dwa razy, druga wpłata trafia do „Do wyjaśnienia” z przyciskiem zwrotu. Gdy wpłata czeka na wyjaśnienie, klient nie zapłaci kolejny raz.
- „Dla wszystkich” włącza się w aplikacji na telefonie, nie w podglądzie, bo podgląd nie sprawdzi konta operatora.

## Warunki przed „Dla wszystkich”

1. Nowe dokumenty są na stronie, a aplikacja z tą samą datą (`DOCS_VERSION` w `mobile/src/config.ts`) jest na telefonach. Test `mobile/tests/payments.test.mjs` pilnuje zgodności dat w repo.
2. Regulamin obiecuje osobom z kontem 14 dni wyprzedzenia, wiadomość w aplikacji i e-mail o zmianie. Tego samego dnia idą więc: nowe strony, wpis w Aktualnościach i e-mail do ukrytej kopii (UDW), bez żadnej promocji. (Daty 7 stycznia już nie ma: decyzja budującego z 23.12.2026 wieczorem, zasady obowiązują od razu.) Dokumenty najlepiej opublikować, zanim Paweł zarejestruje się w PayU.
3. Poczta w Panelu pokazuje „Poczta działa”. Bez niej potwierdzenie trzeba wysyłać klientowi ręcznie po każdym zakupie.
4. W ofercie jest co najmniej jeden karnet, a Paweł sprawdził jego cenę i opis. Stan z 24.12.2026: karnetów w ofercie jest zero, więc nie ma czego opłacić online ani pokazać w cenniku. Bony są w Panelu wyłączone (Panel → Funkcje aplikacji, w wersji 1.1.0), bo starsza aplikacja nadal umie je sprzedać.
   Funkcja `payments` jest wdrożona na nowo z repo. Ta na serwerze szuka zasad pod starym adresem `/bony-i-karnety/`, a tam jest teraz tylko przekierowanie, więc nie wyśle potwierdzenia zakupu.
5. Księgowa odpowiedziała, jak ująć przedpłaty: kasa czy zwolnienie, paragon dla klienta, który płaci z domu, VAT od karnetów, faktury przez KSeF od 1.01.2027.
6. Próba „Tylko dla mnie” przeszła w całości: zakup, e-mail, karnet, anulowanie, zwrot.
7. Pytanie o wizytę przed końcem 14 dni na zwrot jest na żywo: baza `0092` i nowe ekrany (`mobile/src/early-use.ts`). Zasady na stronie już je obiecują, a bez potwierdzenia klient może po masażu zażądać zwrotu całości. W kodzie gotowe od 24.12.2026. Zostaje: zgoda budującego, wgranie 0092 (0088–0090 są na żywo od 24.12.2026), aktualizacja telefonów i publikacja polityki prywatności (dopisana data potwierdzenia; w dniu publikacji ustawić tę samą datę we wszystkich dokumentach i w `DOCS_VERSION`). Przy wizycie dopisanej albo rozliczonej w recepcji pyta obsługa, bo tam aplikacja niczego nie zapisuje. Tak samo przy karnecie sprzedanym przez telefon i wpisanym w Panelu: kupujący ma 14 dni jak przy zakupie w aplikacji, ale baza nie odróżnia takiej sprzedaży od sprzedaży na miejscu.
8. Numer konta do zwykłych przelewów zostaje pusty. Potwierdzenie e-mailem wychodzi samo tylko po płatności online, więc po zwykłym przelewie trzeba by je wysyłać ręcznie.

## Włączenie krok po kroku

### 1. Konto PayU (robi Paweł, na firmę)
Kroki dla Pawła z linkami są w osobnym dokumencie „Płatności online: instrukcja dla Pawła” (Claude Docs i PDF w folderze głównym). Tu tylko to, co ważne dla nas. Sprawdzone na stronach PayU 23.12.2026.
- **Kolejność ma znaczenie:** od rejestracji jest 30 dni na opłatę 29 zł, pierwszą prawdziwą płatność klienta i weryfikację. Inaczej PayU może dobrać 170 zł. Paweł rejestruje się dopiero wtedy, gdy krok 2 (serwer) jest zrobiony, a aplikacja czeka tylko na klucze. Promocja do 31.01.2027 i tylko z linku `partnerId=d09890lm`.
- Przed rejestracją Paweł pyta PayU na piśmie: czy wystarcza sprzedaż w samej aplikacji (ich poradnik wymaga na stronie panelu zakupu z przyciskiem typu „Zamawiam i płacę”), czy wystarcza adres `sauna-zapiecek.expo.app`, co z wpłatami czekającymi ponad 5 dni i czy Google Pay włącza się sam.
  Do pytania dołącza zrzuty zakupu z aplikacji i pyta też, czy wystarczy zdanie z linkiem zamiast osobnego pola zgody na regulamin PayU.
- PayU sprawdza stronę: opis i cena każdej pozycji (strona `/cennik/`), regulamin z danymi firmy, zwroty i reklamacje, osobna polityka prywatności z PayU S.A. wśród odbiorców danych.
- W panelu PayU: sklep i punkt płatności typu **REST API**; **automatyczny odbiór płatności włączony** (bez niego wpłaty czekają na ręczne przyjęcie, a karnet się nie uruchomi).
- **Do końca weryfikacji** (ok. 5 dni roboczych od pierwszej prawdziwej płatności): razem najwyżej 2500 zł, tylko BLIK i przelewy, bez kart, Google Pay i wypłat. Wpłata ma u nich stan „Oczekuje na odbiór”, u nas zamówienie czeka i karnet się nie uruchamia. Tak ma być, bo przy odmowie pieniądze wracają do klienta.
- Prowizja: 1,10% przez 3 miesiące, potem 1,49%, do tego 0,32 zł (BLIK) albo 0,30 zł (karta, przelew). Zwrot jest bez opłaty, ale prowizja nie wraca. Zwroty idą z pieniędzy leżących w PayU, więc wypłaty lepiej ustawić co kilka dni niż codziennie.

### 1a. BLIK i Przelewy24
- **BLIK** nie ma osobnego konta: daje go operator. Zwykły BLIK (strona operatora) działa bez dodatkowych ustawień. Kod wpisywany w naszej aplikacji wymagałby zgłoszenia do PayU i osobnego punktu płatności.
- **Google Pay** jest na stronie operatora. Otwieramy ją w przeglądarce telefonu (`openAuthSessionAsync`), a nie w WebView, więc osobna konsola Google najpewniej nie jest potrzebna. Do sprawdzenia przy próbie.
- **Przelewy24** dopiero po starcie PayU: 59 zł wraca tylko przy 10 płatnościach w 2 miesiące od startu umowy. Kod jest gotowy (migracja 0091).
- Przelewy24, niepewne: salony masażu są w ich umowie (OWU 2.0, Załącznik A, poz. 4) na liście zakazów dla kart. BLIK i przelewy tym zakazem nie są objęte. Paweł pyta przed rejestracją.
- Przelewy24, o co poprosić ich na piśmie przy zakładaniu konta: (1) czy w polu „Adres IP” wolno wpisać `%`, bo nasz serwer nie ma stałego adresu; (2) o włączenie Google Pay i kart; (3) o włączenie usługi podglądu zwrotów (`refund/by/orderId`), bez której wynik zwrotu znamy tylko z ich powiadomienia; (4) o konto testowe (Moje konto → SANDBOX).
- W panelu Przelewy24 zostawić **wyłączone** przypomnienia e-mail z linkiem do dokończenia płatności: klient mógłby zapłacić za anulowane zamówienie.
- Przelewy24, jak to działa u nas: strona płatności żyje 15 minut i otwiera się raz, więc po powrocie klient zaczyna nową próbę. Próba bez wpłaty kończy się po 2 godzinach, ale przez 3 dni serwer pyta o nią jeszcze co 2 godziny, bo pieniądze mogą przyjść później. Wpłata zatwierdzona dopiero przez nasz serwer (`verify`); bez tego Przelewy24 odda ją klientowi po 30 dniach. Spóźniona wpłata i tak zostanie zaksięgowana albo trafi do wyjaśnienia. Kluczy nie zdejmować w ciągu 3 dni od ostatniej próby.
- Zwrot w Przelewy24 idzie z ich salda, a prowizja nie wraca. „Za mało środków” przy zwrocie jest więc normalne: trzeba doładować saldo w ich panelu i ponowić. Gdy o zwrocie nie ma wieści przez 3 dni, Panel prosi o sprawdzenie go u operatora i pozwala wybrać „Załatwione inaczej”.
- Przelewy24 wymaga na stronie zdjęcia przy ofercie, a po starcie znaków metod płatności w stopce. Nazwa operatora i dane PayPro S.A. są już w regulaminie, zasadach karnetów, polityce prywatności, cookies i usuwaniu danych (dopisane 23.12, żeby nie zawiadamiać klientów drugi raz).

### 2. Serwer: ZROBIONE 23.12.2026 (baza 21:45, funkcja 21:49, strona 21:30)
Kroki zostają na wypadek następnych zmian.
1. Kopia bazy (`select public.backup_tick(true)`), potem migracje `0087_online_payments.sql` i `0091_przelewy24.sql` (0088–0090 z audytu wchodzą osobno, po nich: 0090 poprawia trzy funkcje z 0087, `order_voucher`, `order_pass` i `app_pass_shop`, i bez 0087 się nie wgra poprawnie), w częściach do 20 KB na granicach `-- =====`, porównanie md5 funkcji i `get_advisors`.
2. Funkcja `payments` z `supabase/functions/payments`, wdrożona bez sprawdzania JWT (`verify_jwt = false`), bo sama sprawdza każdego, kto ją woła.
3. Strona powrotu `site/platnosc/` i nowe dokumenty opublikowane razem ze stroną www. Dzień publikacji = data wersji na stronach i `DOCS_VERSION`. Dzisiejsze pliki mają 24.12.2026, bez osobnej daty dla osób z kontem. Przy innym dniu trzeba zmienić datę na wszystkich stronach i `DOCS_VERSION`.
4. Dopiero potem jakakolwiek OTA z `main`. Bez migracji 0087 ekrany działają jak dotąd, ale Panel nie pokaże płatności.

### 3. Klucze (wpisuje budujący w Supabase → Edge Functions → Secrets)

| Nazwa | Skąd |
|---|---|
| `PAYU_ENV` | `sandbox` na próby, `production` na żywo |
| `PAYU_POS_ID` | „Id punktu płatności (pos_id)” |
| `PAYU_CLIENT_ID` | „Protokół OAuth – client_id” |
| `PAYU_CLIENT_SECRET` | „Protokół OAuth – client_secret” |
| `PAYU_SECOND_KEY` | „Drugi klucz (MD5)” |
| `P24_ENV` | `sandbox` na próby, `production` na żywo |
| `P24_MERCHANT_ID` | numer konta sprzedawcy (merchantId) |
| `P24_POS_ID` | numer sklepu (posId), tylko gdy jest inny niż numer sprzedawcy |
| `P24_API_KEY` | „Klucz do raportów” (klucz API) |
| `P24_CRC` | klucz CRC |
| `MAIL_PASSWORD` | hasło aplikacji do saunazapiecek@gmail.com (wpisane 23.12; kroki niżej na wypadek zmiany) |

Potwierdzenia wychodzą z saunazapiecek@gmail.com i tam wracają odpowiedzi klientów. Adres jest wpisany w kodzie (`CONTACT` w `receipt.ts`), więc do ustawienia zostaje samo hasło aplikacji:
1. Na koncie saunazapiecek@gmail.com włączyć weryfikację dwuetapową (bez niej Google nie pokazuje haseł do aplikacji).
2. Wejść na https://myaccount.google.com/apppasswords, wpisać nazwę „Zapiecek potwierdzenia” i utworzyć hasło (16 znaków).
3. Wkleić je w Supabase → Edge Functions → Secrets jako `MAIL_PASSWORD`. Odstępy nie przeszkadzają. Nie wysyłać go nikomu ani nie zapisywać w pliku.

Zmiana głównego hasła do konta Google unieważnia hasła do aplikacji. Wtedy Panel pokaże, że Gmail nie przyjmuje hasła, i trzeba utworzyć nowe.

Gmail przyjmuje ok. 500 wiadomości dziennie, a z Supabase działa tylko port 465 (25 i 587 są zablokowane).

### 4. Próba i start
1. Aktualizacja aplikacji: ZROBIONE 23.12.2026, 21:56 (sama OTA, bez nowego APK).
2. Panel → „Tylko dla mnie (próba)”. Właściciel kupuje najtańszy karnet prawdziwym BLIK-iem, sprawdza go, anuluje i oddaje sobie pieniądze.
3. Claude sprawdza w dzienniku funkcji, że powiadomienie z PayU dostało odpowiedź 200. Wpis „bad signature” oznacza zły `PAYU_SECOND_KEY`: płatności działają, ale potwierdzenia przychodzą dopiero z automatu co kilka minut. W Przelewy24 zły `P24_CRC` wychodzi od razu: płatność się nie otworzy.
4. Dopiero potem „Dla wszystkich”.
5. Po starcie dodać na stronie głównej znak PayU z linkiem. Strona `/cennik/` pokaże płatność online sama po włączeniu „Dla wszystkich”.

Do PayU trafia: adres e-mail i adres IP kupującego, kwota, nazwa i numer zamówienia. Adresu IP nie zapisujemy w bazie, a IPv6 zamieniamy na 127.0.0.1, bo PayU go nie przyjmuje.

### Publikacja dokumentów: ZROBIONE 23.12.2026, 21:30 (strona, Aktualności i e-mail do 6 osób)
Data wersji w dokumentach i `DOCS_VERSION` zostają 24.12.2026. Datę 7.01.2027 dla osób z kontem budujący kazał usunąć 23.12 wieczorem; niżej zostaje treść, która wyszła tego dnia, więc nie wysyłać jej drugi raz bez poprawki. Mówi też o bonach i ma stary adres zasad: teraz to `/karnety/`. Strona i wpis w Aktualnościach są poprawione na żywo od 24.12. Kroki na następny raz:
1. Strona: workflow `site.yml` z `main`. Potem sprawdzić na żywo datę w regulaminie, cennik i odnośniki.
2. Aktualności w aplikacji: ten sam tytuł, krótsza treść (baza przyjmuje najwyżej 1000 znaków), „Krótka wersja” poniżej.
3. E-mail z saunazapiecek@gmail.com do osób z kontem (23.12.2026 było ich 6), adresy tylko w polu UDW, pełna treść poniżej. Adresy brać z bazy w dniu wysyłki i nie zapisywać ich w repo.

Temat i tytuł: **Nowy regulamin Sauny Zapiecek od 7 stycznia 2027**

> Dzień dobry,
>
> mamy nowy regulamin aplikacji i usług Sauny Zapiecek oraz zasady bonów i karnetów. Przygotowujemy płatność online i chcemy, żeby wszystkie zasady były w jednym miejscu.
>
> Najważniejsze:
> - Masaż lub wydarzenie odwołasz bez kosztów najpóźniej 3 godziny przed rozpoczęciem. Później wpłacone pieniądze przepadają.
> - Bon lub karnet zamówiony w aplikacji możesz oddać w ciągu 14 dni od zapłaty.
> - Gdy uruchomimy płatność online, za bon lub karnet zapłacisz w aplikacji: BLIK-iem, kartą, Google Pay albo przelewem online. Płatność obsłuży PayU albo Przelewy24, a potwierdzenie zakupu przyślemy e-mailem.
> - W polityce prywatności opisaliśmy, jakie dane dostaje wtedy operator płatności.
>
> Regulamin obowiązuje Cię od 7 stycznia 2027 r. Jeśli wcześniej kupisz coś z płatnością online, zaakceptujesz go przy zakupie. Jeśli się nie zgadzasz, możesz do tego czasu usunąć konto w aplikacji.
>
> Regulamin: https://sauna-zapiecek.expo.app/regulamin/
> Bony i karnety: https://sauna-zapiecek.expo.app/bony-i-karnety/
> Polityka prywatności: https://sauna-zapiecek.expo.app/polityka-prywatnosci/
>
> Masz pytania? Odpisz na tę wiadomość albo zadzwoń: 793 463 105.
>
> Sauna Zapiecek

Krótka wersja do Aktualności:

> Mamy nowy regulamin oraz zasady bonów i karnetów. Najważniejsze:
>
> • Masaż lub wydarzenie odwołasz bez kosztów najpóźniej 3 godziny przed rozpoczęciem. Później wpłacone pieniądze przepadają.
> • Bon lub karnet zamówiony w aplikacji możesz oddać w ciągu 14 dni od zapłaty.
> • Gdy uruchomimy płatność online, zapłacisz w aplikacji BLIK-iem, kartą, Google Pay albo przelewem online. Płatność obsłuży PayU albo Przelewy24.
>
> Regulamin obowiązuje Cię od 7 stycznia 2027 r. Jeśli wcześniej kupisz coś z płatnością online, zaakceptujesz go przy zakupie. Jeśli się nie zgadzasz, możesz do tego czasu usunąć konto w aplikacji.
>
> Całość: sauna-zapiecek.expo.app/regulamin
> Pytania? Zadzwoń: 793 463 105.

### Zmiana regulaminu w przyszłości
Nowa treść na stronie, nowa data na stronie i `DOCS_VERSION` idą tego samego dnia. E-mail z potwierdzeniem bierze treść z aktualnej strony, więc przy różnych datach funkcja nie wyśle potwierdzenia i zawiadomi właściciela. Starą wersję stron trzeba zachować (jest w historii repo), żeby wysłać ją ręcznie komuś, kto kupił wcześniej.

**Czeka na następną wersję regulaminu** (wycofane 24.12.2026 decyzją budującego, żeby regulamin został taki jak na żywej stronie). Punkt o uwagach przed masażem, po słowach „więc zmianę zgłoś telefonicznie lub na miejscu.”, dopisać:

> Usuniesz je w Koncie, a 30 dni po wizycie znikną same.

To samo mówi już polityka prywatności (punkty 4 i 9), a robi baza 0095 z nowymi ekranami.

### Zanim włączymy logowanie numerem telefonu
Konto założone numerem telefonu nie ma adresu e-mail, więc przy zakupie trzeba o niego zapytać. Dziś takie potwierdzenie kończy się powiadomieniem dla właściciela.

## Kto co ma do zrobienia (przegląd prawny 23.12.2026)

To przegląd przepisów zrobiony przez Claude, nie opinia prawnika.

**Paweł decyduje:**
- jakie karnety mają być w ofercie i za ile;
- co z karnetem po terminie ważności: przepada czy da się go przedłużyć albo rozliczyć;
- kto sprzedaje masaże masażystów: firma czy masażysta we własnym imieniu (od tego zależą paragony, umowy i regulamin);
- zgody na promocje włączone z góry: prawo chce, żeby klient włączył je sam, a kara może być wysoka (Prawo komunikacji elektronicznej, art. 398, 400 i 446). Nie blokuje to PayU, ale dotyczy aplikacji już dziś;
- czy po zwrocie pieniędzy oddawać też rabat z Dukatów użyty przy zakupie;
- powiedzieć o umowie z PayU drugiej osobie z zarządu.

**Pytania do księgowej:**
- czy sprzedaż karnetów online wymaga kasy, czy łapie się na zwolnienie dla płatności bezgotówkowych (rozporządzenie Dz.U. 2024 poz. 1902, poz. 42; obowiązuje do 31.12.2027);
- jak klient, który płaci z domu, dostanie paragon i w jakim terminie;
- kiedy powstaje VAT: przy sprzedaży karnetu czy przy wizycie; co z wejściami, które przepadły;
- czy „Rytuał Zapiecek” z peelingiem nie jest usługą kosmetyczną (wtedy bez zwolnienia z kasy);
- faktury dla firm przez KSeF od 1.01.2027;
- ewidencja zwrotów i reklamacji; jakie zestawienie z wpłat online jest potrzebne co miesiąc;
- rozliczenia z masażystami i czy aplikacja podlega raportowaniu DAC7 (termin: koniec stycznia, zapytać w pierwszej połowie stycznia).

**Prawnik, jeśli Paweł będzie z niego korzystał:** przepadek karnetu po terminie, umowy z masażystami, sposób ogłoszenia zmian regulaminu osobom z kontem, czy firma jako mikroprzedsiębiorca jest zwolniona z ustawy o dostępności.

**Zostaje w aplikacji (osobne zadania, `0_SPIS.md` 7b):** akceptacja regulaminu przy zakładaniu konta; najniższa cena z 30 dni przy promocjach.

### Wyłączenie awaryjne
Panel → „Płatności online” → „Wyłączone”. Działa od razu, bez aktualizacji aplikacji. Rozpoczęte płatności dokończą się normalnie, a klient z niezapłaconym zamówieniem może przejść na płatność na miejscu.

## Dla programisty

- Baza: `0087_online_payments.sql` i `0091_przelewy24.sql` (tabela `online_payments`, ustawienia w `locations.settings->'payments'`). Funkcja: `payments.ts` (logika), `operator.ts` (wspólny interfejs), `payu.ts` i `p24.ts` (operatorzy), `receipt.ts` (treść e-maila z potwierdzeniem), `index.ts` (Deno, poczta przez `nodemailer`).
- Aplikacja: `src/payments.ts`, `src/pay-ui.tsx`, `src/pay-admin-ui.tsx`, `app/platnosc.tsx`, `app/admin/platnosci.tsx`.
- Testy: `supabase/tests/payments.sql`, `supabase/tests/payments.test.mjs`, `mobile/tests/payments.test.mjs`.
- Stara aplikacja działa z nową bazą, a nowa ze starą (brak `payOnline` = ekrany jak dotąd).
