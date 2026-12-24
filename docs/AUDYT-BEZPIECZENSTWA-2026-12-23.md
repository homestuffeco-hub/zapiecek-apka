# Audyt bezpieczeństwa i gotowości produkcyjnej (23.12.2026)

**Werdykt:** obca osoba nie dostanie się do danych klientów żadną drogą, którą znamy (0 znalezisk krytycznych, 0 wysokich), ale aplikacja nie jest jeszcze gotowa do sklepu: z 23 rzeczy średnich większość trzeba poprawić przed pierwszym plikiem dla Google.

Najpilniejsze: usunięty masażysta zachowuje dostęp do swoich klientów (Z13), odwołanie wydarzenia nie zawiadamia gości (Z14), a przy słabym zasięgu aplikacja mówi „Nie udało się”, choć rezerwacja jest zapisana (Z16). Jedną drogę powrotu po przejęciu konta (Z24) trzeba jeszcze wykluczyć w panelu Supabase.

Audyt był samym odczytem. Niczego nie zmieniono w kodzie, w bazie ani w Expo. Poprawki czekają na decyzję, propozycja planu jest na końcu.

## Zakres i metoda

- **Badany stan:** commit `3c7ed18` (22.12.2026), żywa baza z migracjami do `0086`, plik `zapiecek-1.1.0-3`, aktualizacja OTA `ed2e460c`. Zmiany po tym commicie nie są objęte.
- **Jak:** niezależne przeglądy w obszarach (uprawnienia bazy, pieniądze, dane klientów, migracje 0065–0086, logowanie, wydanie i sekrety, zgodność aplikacji z bazą, Google Play, ekrany Panelu, ekrany klienta i masażysty, testy regresji), potem osobna próba obalenia każdego znaleziska, a dla najcięższych druga. Krytyk wskazał luki i na tej podstawie poszła druga runda: czas i północ, pieniądze na ekranach, wydarzenia, forum i powiadomienia, treści.
- **Próby** tylko na lokalnej kopii bazy (PostgreSQL 17, wszystkie migracje). Żywa baza: 187 zapytań agentów, wszystkie `select`.
- **Jedno odstępstwo od zasad:** agent od logowania użył raz na żywej bazie funkcji `first_identity_email()` wewnątrz zapytania liczącego. Funkcja tylko czyta, wynikiem była jedna liczba, nic się nie zmieniło. Zasada mówiła jednak „bez wywoływania funkcji”.
- **Modele:** przeglądy uprawnień, pieniędzy, danych klientów, migracji 0065–0073, logowania, wydania, zgodności i sklepu robił Fable 5.2. Migracje 0075–0086, testy, ekrany, wszystkie weryfikacje i całą drugą rundę robił Opus 5.6 (skończył się limit Fable).
- **Numery:** ciąg dalszy z 18.12 (tam było do Z11). W nawiasie numer roboczy z przeglądu.
- **Gdzie poprawka:** **BAZA** = nowa migracja 0087+, **OTA** = aktualizacja bez nowego pliku, **PLIK** = nowy APK/AAB, **RĘCZNIE** = ustawienie w panelu.

## Do zrobienia dziś, bez programowania

Sprawdzone na żywej bazie 23.12.2026 o 11:59. Punkty 1–3 po pytaniu do Pawła.

1. **Karnet za 765 zł** (jedyny widoczny w sklepie) nazywa się „5 masaży relaksacyjnych 60 min”, a jest podpięty pod „Wieczór w saunie” i ma 6 wejść. Klient nie zapłaci nim za masaż. Sprzedanych: 0. Panel → Karnety → Karnety w ofercie: poprawić albo ukryć.
2. **Promocja „Witki, świeca i para”**, wariant „1 osoba” za 300 zł, zajmuje 2 miejsca, tak jak „Para”. Panel → Promocje → liczba osób 1.
3. **Bon „Rytuał Zapiecek” za 280 zł** jest w sprzedaży, a sam masaż jest ukryty, więc klient nie zarezerwuje go w aplikacji. Ukryć ofertę albo włączyć masaż.
4. **Nie pokazywać** ukrytych karnetów „Mokra Środa” (250 zł) i „Niedzielny Chill” (400 zł), dopóki nie zmieni się im rodzaju. Są na „Wieczór w Saunie”, a wszystkie nadchodzące wydarzenia mają rodzaj „Noc saunowa”, więc nie zadziałają.
5. **Zanim Paweł odwoła albo przeniesie wydarzenie:** najpierw wiadomość do grupy „Uczestnicy”, potem zmiana. Do gości wpisanych bez konta zadzwonić. Dziś bilety mają dwa najbliższe wydarzenia: 23.12 (1 rezerwacja z kontem) i 26.12 (1 rezerwacja bez konta).
6. **Święta:** własne godziny dnia nie ograniczają już wynajmu. Jeśli 24–26.12 i 1.01 nie ma być wynajmu, trzeba zamknąć te dni w Panelu.
7. **Panel Supabase → Authentication:** „manual linking” wyłączone, „Confirm email” włączone (patrz Z24).

## Znaleziska średnie

### Z12. Klient odwołuje wizytę już rozliczoną albo trwający wieczór i odzyskuje karnet, bon i dukaty (b-1)
**Waga: średnia. Status: POTWIERDZONE** (odtworzone lokalnie). **Gdzie: BAZA + OTA.** Pieniądze.

- **Dowód:** `cancel_booking` (`0072_booking_rules.sql:345`, linia 362) nie sprawdza, czy wizyta jest rozliczona, a granicą wieczoru jest „2 godziny przed końcem”. Przycisk: `mobile/src/massage-rules.ts:95`, `mobile/app/(tabs)/konto.tsx:78`.
- **Skutek:** darmowe wejście, a przyjęta wpłata znika z utargu. Dziś zwykłym przyciskiem da się tak odwołać tylko wizytę rozliczoną z góry. Waga wróci do wysokiej, gdy ruszą płatności online albo pakiety z wieczorem.
- **Poprawka:** odmowa dla klienta, gdy wizyta jest rozliczona albo się zaczęła i jest opłacona karnetem, bonem, dukatami lub w pakiecie. Połączyć z ustaloną zasadą „najpóźniej 3 godziny przed”. Przycisk ma wtedy znikać.
- **Sprawdzenie:** test SQL: karnet, trwający wieczór, odwołanie jako klient. Dziś przechodzi i wejście wraca, po poprawce błąd. Drugi: rozliczenie 60 zł, potem odwołanie ma odmówić.

### Z13. „Usunięty” masażysta zachowuje dostęp do danych swoich klientów (a1-1, va1-1)
**Waga: średnia. Status: POTWIERDZONE** (odtworzone lokalnie). **Gdzie: BAZA.**

- **Dowód:** `admin_delete_therapist` (`0005_app_api.sql:408`) przy osobie z historią ustawia tylko `active = false`, a powiązanie z kontem zostaje. `my_provider_id()` nie patrzy na `active`. Na żywo jest jedna wyłączona osoba z powiązanym kontem.
- **Skutek:** była osoba z obsługi widzi imiona, telefony, e-maile i uwagi swoich klientów, może też zmieniać i odwoływać ich wizyty. Przy usuwaniu właściciel nie dostaje ostrzeżenia o przyszłych wizytach tej osoby.
- **Poprawka:** przy usuwaniu odłączyć konto. Roli nie zmieniać bezwarunkowo, bo właściciel będący masażystą straciłby Panel. Gdy są przyszłe wizyty, odmówić z ich liczbą i datą.
- **Sprawdzenie:** test SQL: po usunięciu `therapist_clients()` ma zwrócić „To konto nie jest kontem masażysty”, dziś oddaje listę.
- **Do Pawła:** czy ta jedna wyłączona osoba ma mieć dostęp. Jeśli nie, w Panelu jest „Odłącz” i można to zrobić od razu.

### Z14. Odwołanie albo przeniesienie wydarzenia: goście z biletami nic nie dostają (n3-1, n4-1, n4-2)
**Waga: średnia. Status: POTWIERDZONE** (odtworzone lokalnie, dwa niezależne przeglądy). **Gdzie: BAZA + OTA.**

- **Dowód:** `admin_remove_event` (`0007_sauna_events.sql:566`) i `admin_save_event` (`0056_event_during_rental.sql:54`) nie wysyłają wiadomości. Ekran mówi za to „Klienci widzą, że wydarzenie zostało odwołane” (`mobile/app/admin/wydarzenie.tsx:159`).
- **Skutek:** bilet po cichu znika z Konta, klient przyjeżdża na darmo albo o starej godzinie. Po odwołaniu znika też lista gości z telefonami, więc nie ma jak ich obdzwonić.
- **Poprawka:** wiadomość do każdej osoby przed odwołaniem, wiadomość i nowe przypomnienie po zmianie terminu, lista osób bez konta do obdzwonienia, prawdziwy tekst na ekranie.
- **Sprawdzenie:** test SQL: 2 rezerwacje, zmiana daty → 2 wiadomości i nowe przypomnienia; odwołanie → 2 wiadomości. Dziś 0.

### Z15. Wersja ze sklepu zaproponuje pobranie pliku spoza sklepu (e-1, g-1)
**Waga: średnia, naprawić przed pierwszym plikiem do sklepu. Status: POTWIERDZONE** (kod, dwie weryfikacje). **Gdzie: PLIK.**

- **Dowód:** `mobile/src/app-updates.ts:68-100` nie odróżnia wersji ze sklepu; `mobile/eas.json` daje wersji ze strony i ze sklepu ten sam kanał `production`.
- **Skutek:** gdy na stronie pojawi się nowszy numer niż w sklepie, klient ze sklepu zobaczy „Pobierz” prowadzące do pliku APK. Według zasad Google aplikacja ze sklepu ma się aktualizować tylko przez sklep, więc grozi to jej cofnięciem. Pierwszego wgrania to nie zatrzyma, bo numery będą równe.
- **Poprawka:** osobny kanał `store` dla wersji sklepowej, na nim wyłączone okno „Pobierz”, kanał podpięty do gałęzi `production` (inaczej sklep nie dostanie aktualizacji OTA). Do tego czasu nie podnosić `latest` ani `min` na stronie.
- **Sprawdzenie:** nowy przypadek w `mobile/tests/release.test.mjs`: dziś pada, po poprawce przechodzi.

### Z16. Zapis się udał, a ekran mówi „Nie udało się” (d2-1, vd2-2)
**Waga: średnia. Status: POTWIERDZONE** (próba na kodzie aplikacji). **Gdzie: OTA.**

- **Dowód:** po udanym zapisie aplikacja pobiera świeże dane i błąd tego pobrania traktuje jak błąd zapisu: `mobile/src/availability.ts:52,110,134,139`, `sauna.ts:235,255,391,437,454`, `vouchers.ts:211,240`, `passes.ts:135,171`, `catalog.ts:208,218,295`.
- **Skutek:** przy słabym zasięgu klient rezerwuje drugi raz, a właściciel tworzy drugie takie samo wydarzenie. Przepadają też uwagi do masażu.
- **Poprawka:** błąd pobrania po zapisie pomijać, jak już robi to wynajem.
- **Sprawdzenie:** test JS: zapis udany, następne pobranie z błędem sieci → funkcja ma oddać numer rezerwacji. Dziś rzuca błąd.

### Z17. Chwilowy brak sieci przy starcie i zalogowany wygląda na wylogowanego (d2-3, d1-11, vd2-1)
**Waga: średnia. Status: POTWIERDZONE** (próba na prawdziwym `session.ts`). **Gdzie: OTA + próba na telefonie.**

- **Dowód:** `mobile/src/session.ts:72-90` przy błędzie kasuje konto ze stanu, a linia 114 kasuje sam błąd. Przy okazji start pobiera wszystko trzy razy (51 zapytań zamiast 19).
- **Skutek:** klient widzi logowanie zamiast Konta, właścicielowi znika Panel i otwarty formularz.
- **Poprawka:** przy błędzie zostawić poprzednie konto tej samej osoby, pokazać „Brak połączenia” z ponowieniem, wczytywać dane raz.
- **Sprawdzenie:** test JS: pytanie o konto pada raz → błąd widoczny, a po powrocie do aplikacji konto wraca.

### Z18. Długie uwagi do masażu przepadają bez słowa (d2-5, vd1-1)
**Waga: średnia. Status: POTWIERDZONE** (odtworzone lokalnie). **Gdzie: OTA.**

- **Dowód:** `mobile/app/masaz.tsx:158` pomija każdy błąd zapisu uwag, pole (linia 265) nie ma limitu, a baza przyjmuje 500 znaków. Przy 501 znakach wizyta się zapisuje, uwag brak, klient widzi „Zarezerwowano”.
- **Skutek:** masażysta nie wie o ciąży, urazie czy alergii, choć klient to wpisał.
- **Poprawka:** licznik znaków razem z odpowiedziami na pytania, sprawdzenie przed rezerwacją, komunikat, gdy zapis uwag się nie uda.
- **Sprawdzenie:** 600 znaków → prośba o skrócenie przed rezerwacją; zerwana sieć w tym kroku → jasny komunikat.

### Z19. Jedyny widoczny karnet jest podpięty pod saunę, a nazwa mówi o masażu (n2-1)
**Waga: średnia. Status: POTWIERDZONE na żywo. Gdzie: RĘCZNIE dziś + OTA.** Pieniądze.

- **Dowód:** żywa baza, `pass_offers`: opis w części „Do zrobienia dziś”. Przyczyna: `mobile/app/admin/karnet-rodzaj.tsx:40` zmienia usługę, a zostawia starą nazwę.
- **Skutek:** klient płaci 765 zł za karnet, którego aplikacja nie przyjmie za masaż.
- **Poprawka:** poprawić ofertę w Panelu; w kodzie zmieniać nazwę razem z usługą albo pytać przed zapisem.
- **Sprawdzenie:** odczyt oferty z bazy; na ekranie zmiana usługi podmienia nazwę lub pyta.

### Z20. Imię bez limitu długości (a2-5, va2-1)
**Waga: średnia. Status: POTWIERDZONE** (odtworzone; część o imieniu z konta PRAWDOPODOBNA). **Gdzie: BAZA.**

- **Dowód:** `book_appointment` (`0077_price_rules.sql:405`) i `session_book` (`0072_booking_rules.sql:438`) zapisują imię dowolnej długości; w próbie przeszło 5 mln znaków.
- **Skutek:** jedna osoba może zapchać bazę, Panel i plan dnia. Powiadomienie powyżej 4 KB jest odrzucane, więc obsługa nie dowie się o takiej wizycie.
- **Poprawka:** limit 80 znaków z polskim komunikatem w obu funkcjach, obcinanie imienia z konta i w powiadomieniach.
- **Sprawdzenie:** test SQL: 81 znaków → odmowa, 80 → zapis.

### Z21. Usunięcie konta o spreparowanym imieniu psuje wiadomości wszystkich (f-1)
**Waga: średnia. Status: POTWIERDZONE** (odtworzone lokalnie). **Gdzie: BAZA.**

- **Dowód:** `0064_privacy_fixes.sql:76` i `:17` podmieniają imię usuniętej osoby na „Konto usunięte” w skrzynkach wszystkich ludzi.
- **Skutek:** ktoś zakłada konto o imieniu „na Ciebie”, usuwa je i psuje treść przypomnień u wszystkich klientów. Danych ani pieniędzy nie zyskuje, ale cofnąć da się tylko z kopii.
- **Poprawka:** podmieniać tylko w skrzynkach obsługi, nigdy u klientów.
- **Sprawdzenie:** test SQL: wiadomość innej klientki zostaje bez zmian, a imię znika z wiadomości właściciela.

### Z22. Współwłaściciel może odebrać dostęp głównemu właścicielowi (f-2)
**Waga: średnia. Status: POTWIERDZONE** (odtworzone lokalnie). **Gdzie: BAZA.** Decyzja Pawła i budującego.

- **Dowód:** `admin_revoke_owner` (`0079_owners_reports.sql:73-96`) pilnuje tylko „nie sobie” i „nie ostatniemu”, nikogo nie zawiadamia. Na żywo jest 2 właścicieli.
- **Skutek:** zaproszona osoba albo ktoś, kto przejął jej konto Google, zostaje jedynym właścicielem. Powrót tylko przez ręczną zmianę w bazie.
- **Poprawka:** znacznik głównego właściciela, którego nikt nie odłączy z aplikacji, i wiadomość przy każdym zaproszeniu i odebraniu dostępu.
- **Sprawdzenie:** test SQL: współwłaściciel odbiera dostęp głównemu → błąd.

### Z23. Limit zakładania kont e-mailem da się obejść i zablokować nim rejestrację innym (c-2, c-8)
**Waga: średnia. Status: POTWIERDZONE** (odtworzone lokalnie). **Gdzie: BAZA.**

- **Dowód:** `register_with_password` (`0064_privacy_fixes.sql:315-322`) liczy próby bez blokady, a zalogowanego liczy po koncie zamiast po adresie IP. W próbie 20 wywołań naraz dało 20 kont przy limicie 5.
- **Skutek:** jedna osoba przez godzinę blokuje wszystkim zakładanie konta e-mailem. Google i logowanie na istniejące konta działają dalej.
- **Poprawka:** blokada na czas liczenia, zawsze po adresie IP (IPv6 po sieci /64), wspólny limit podniesiony, kasowanie starych wpisów z adresami IP.
- **Sprawdzenie:** 20 równoległych wywołań → najwyżej 5 kont.

### Z24. Po przejęciu konta obcy może mieć drogę powrotu (c-1)
**Waga: średnia. Status: DO SPRAWDZENIA** (zależy od panelu Supabase). **Gdzie: RĘCZNIE + BAZA.**

- **Dowód:** `0063_login_takeover.sql:16-29` kasuje hasło i sesje, ale nie cudze konto Google dopięte wcześniej.
- **Skutek:** przy włączonym „manual linking” obcy, który założył konto na cudzy adres, może zostawić sobie wejście. Przy wyłączonym (tak jest domyślnie w Supabase) waga spada do niskiej.
- **Poprawka:** sprawdzić dwa przełączniki w panelu, w bazie kasować też inne dopięte tożsamości, a po zmianie hasła telefony zapisane do powiadomień.
- **Sprawdzenie:** dwa nowe przypadki w `supabase/tests/login_takeover.sql`.

### Z25. Na forum każdy może podpisać się „Zapiecek” i wysłać tekst na cudze telefony (n3-2)
**Waga: średnia. Status: POTWIERDZONE** (odtworzone lokalnie). **Gdzie: BAZA.**

- **Dowód:** `set_my_name` (`0030_one_login.sql:157`) sprawdza tylko długość, `forum_reply` (`0049_audit_fixes.sql:986`) wkleja podpis i 80 znaków wpisu do powiadomienia.
- **Skutek:** wiarygodne oszustwo, np. „Zapiecek: wpłać na numer…”. Dziś na forum jest 0 wpisów klientów.
- **Poprawka:** powiadomienie o odpowiedzi klienta bez podpisu i bez treści („Ktoś odpowiedział w temacie …”), do tego zablokowany podpis zawierający „zapiec”.
- **Sprawdzenie:** test SQL: konto „Zapiecek” odpowiada, powiadomienie nie zawiera ani nazwy, ani treści.

### Z26. Rezerwacja po 22:00: rano w dniu wizyty przychodzi „jutro” (n1-1)
**Waga: średnia. Status: POTWIERDZONE** (odtworzone lokalnie). **Gdzie: BAZA.**

- **Dowód:** słowo „jutro” powstaje przy zapisie, a wysyłka czeka do 7:00: `0076_automation_texts.sql:427,475`, `0050_notifications_feedback.sql:169`. Na żywo jeszcze nie wystąpiło, najpóźniejsza rezerwacja była o 21:54.
- **Skutek:** klient albo masażysta może przyjść dzień za późno.
- **Poprawka:** tekst układać dopiero w godzinach wysyłki. Przymiarka przeszła cały zestaw testów (2998 ok, bez nowych błędów).
- **Sprawdzenie:** test SQL z zegarem 22:30 → rano treść „dziś o 10:00”.

### Z27. Jedno odwołanie wizyty może zatrzymać wszystkie powiadomienia (n2-3)
**Waga: średnia. Status: POTWIERDZONE** (odtworzone lokalnie). **Gdzie: BAZA, przed włączeniem programu dukatów.**

- **Dowód:** `loyalty_run` zapisuje wygaśnięcie dukatów z kluczem, który nie może się powtórzyć. Gdy klient odwoła wizytę opłaconą dukatami, które w międzyczasie wygasły, każdy kolejny obieg wysyłki kończy się błędem.
- **Skutek:** nikt nie dostaje przypomnień ani wiadomości o rezerwacjach, a błędu nikt nie widzi. Dziś program jest wyłączony, więc na żywo to nie grozi.
- **Poprawka:** dopisywać do istniejącego wpisu zamiast tworzyć drugi, a każdy automat osłonić, żeby błąd jednego nie zatrzymywał reszty.
- **Sprawdzenie:** test SQL z tymi krokami: dziś błąd, po poprawce wysyłka działa.

### Z28. Po cofnięciu rozliczenia wizyty z kompletem pieczątek nie da się jej rozliczyć ponownie (b-3)
**Waga: średnia. Status: POTWIERDZONE** (odtworzone lokalnie). **Gdzie: BAZA, przed włączeniem programu dukatów.** Pieniądze.

- **Dowód:** `admin_settle_booking` (`0026_therapist_wallets.sql:264`) wstawia pieczątkę bez sprawdzenia, czy już jest; `loyalty_undo_booking` (`0021_loyalty.sql:380`) ją zostawia.
- **Skutek:** poprawa pomyłki w kwocie kończy się angielskim błędem, wizyta nie wchodzi do utargu.
- **Poprawka:** jeden warunek „jeśli pieczątki jeszcze nie ma”. Przymiarka: test programu 94 ok.
- **Sprawdzenie:** rozlicz, cofnij, rozlicz ponownie → przechodzi i jest jedna pieczątka.

### Z29. Usunięcie czasu masażu zmienia sprzedane bony w ważne na każdy czas (n4-3)
**Waga: średnia. Status: POTWIERDZONE** (odtworzone lokalnie). **Gdzie: BAZA, przed sprzedażą bonów i karnetów na masaż.** Pieniądze.

- **Dowód:** `0058_therapist_own_services.sql:260,423` kasuje czas, a bony i karnety mają wtedy puste pole, które znaczy „każdy czas” (`0015_vouchers.sql:21,43`, `0017_passes.sql:18,43`).
- **Skutek:** bon „60 minut” płaci za 120 minut; w próbie różnica 150 zł na sztuce. Na żywo sprzedanych jest 0.
- **Poprawka:** czas użyty w bonie, karnecie albo ofercie tylko wyłączać, nie kasować. Zmiana liczby minut tworzy nowy czas.
- **Sprawdzenie:** po usunięciu czasu bon nadal odmawia dłuższego masażu.

### Z30. Cennik wynajmu: po usunięciu pozycji nie da się dodać nowej (d1-1)
**Waga: średnia. Status: POTWIERDZONE** (odtworzone kodem aplikacji na lokalnej bazie). **Gdzie: BAZA.**

- **Dowód:** `admin_save_rental_settings` (`0085_rental_rules.sql`) nadaje klucz z numeru miejsca na liście, więc trafia na zajęty. Na żywo klucze są dziś dokładnie w takim układzie.
- **Skutek:** Paweł widzi „Dwie pozycje mają ten sam klucz” i nie zapisze cennika.
- **Poprawka:** losowy klucz dla nowej pozycji.
- **Sprawdzenie:** test SQL: 6 pozycji, usuń czwartą, dodaj nową → zapis przechodzi.

### Z31. Karta masażysty i przełączniki cofają zmiany z innych ekranów (d1-2, vd1-2, n4-7)
**Waga: średnia. Status: POTWIERDZONE** (odtworzone kodem aplikacji). **Gdzie: OTA, docelowo BAZA.**

- **Dowód:** `mobile/app/admin/masazysta.tsx:26,66` zapisuje kopię z chwili otwarcia. Ten sam wzorzec: `wiedza.tsx:17`, `aktualnosci.tsx:20-21`, `rodzaje-wydarzen.tsx:82`, lista masażystów.
- **Skutek:** wraca wyłączony masaż albo stary opis, klienci rezerwują coś, czego ta osoba nie robi.
- **Poprawka:** przed zapisem pobrać świeże dane i nałożyć tylko zmienione pola. Później baza ma zmieniać tylko pola, które dostała (najpierw migracja, potem aplikacja).
- **Sprawdzenie:** wyłącz masaż w podekranie, wróć, zapisz kartę → masaż zostaje wyłączony.

### Z32. Link „u Ani” nie wybiera osoby, gdy aplikacja była zamknięta (d2-4, d2-8)
**Waga: średnia. Status: POTWIERDZONE** (próba na prawdziwym ekranie). **Gdzie: OTA.**

- **Dowód:** `mobile/app/masaz.tsx:56-61` czyta osobę z linku raz, zanim wczyta się lista. Przez chwilę widać też „Brak masaży w ofercie”.
- **Skutek:** klient z Instagrama masażystki rezerwuje u kogoś innego.
- **Poprawka:** pokazać „Wczytuję…”, a formularz tworzyć dopiero z gotową listą.
- **Sprawdzenie:** na telefonie: zamknąć aplikację, kliknąć link, ma być zaznaczona ta osoba.

### Z33. Nie ma konta dla sprawdzających z Google (g-3)
**Waga: średnia. Status: POTWIERDZONE** (na żywo 0 kont z hasłem). **Gdzie: RĘCZNIE.**

- **Dowód:** Google musi wejść na konto bez SMS i bez Google. Takie konto da się założyć w aplikacji („Nowe konto”), sprawdzone lokalnie.
- **Skutek:** bez konta możliwe odrzucenie. Rezerwacje sprawdzających zajmą prawdziwe terminy, a Paweł dostanie o nich powiadomienia.
- **Poprawka:** konto na adres, który nie jest kontem Google ani Facebook; uprzedzić Pawła i masażystów; notatka po angielsku z prośbą „please do not press Delete account”.
- **Sprawdzenie:** logowanie tymi danymi na czystym telefonie, powtarzane po każdym wgraniu.

### Z34. Facebook jest pierwszym przyciskiem logowania (g-4)
**Waga: średnia. Status: PRAWDOPODOBNE** i być może nieaktualne: budujący pisał 23.12, że Meta zaakceptowała aplikację. **Gdzie: RĘCZNIE, ewentualnie OTA.**

- **Dowód:** `mobile/src/login-ui.tsx:19`; na żywo ukryty jest tylko telefon. Według wpisu z 22.12 osoby bez roli w aplikacji Meta widziały błąd.
- **Skutek:** pierwszy przycisk, w który stuka nowy klient, może nie działać.
- **Poprawka:** opublikować aplikację w panelu Meta i zalogować się zwykłym kontem, które nie ma tam żadnej roli. Jeśli się nie uda, przesunąć przycisk pod Google i e-mail.
- **Sprawdzenie:** taka właśnie próba na telefonie.

## Drobne (waga niska)

Sprawdzenie każdej poprawki wygląda tak samo: test SQL albo JS odtwarza opisany przypadek, najpierw bez poprawki (ma paść), potem z nią. Status to POTWIERDZONE, chyba że napisano inaczej.

### Pieniądze i nagrody

| Nr | Co | Dowód | Poprawka | Gdzie |
|---|---|---|---|---|
| b-2 | Świeże konto z urodzinami „dziś” dostaje dukaty od ręki | `0076:629`, `0021_loyalty.sql:702` | urodziny dopiero po 1 rozliczonej wizycie | BAZA |
| b-4 | Masażysta rozlicza przyszłą wizytę za 1 grosz i uruchamia nagrody Zapiecka | `admin_settle_booking`, próba lokalna | najwcześniej w dniu wizyty, próg liczony od ceny | BAZA |
| b-5 | Karnety, cennik i dukaty masażysty nie słuchają wyłącznika właściciela; przelew za jego karnet idzie na konto Zapiecka | `0027:192,232`, `0025:103`, `0049:840` | te same kontrole co przy bonach, bez przelewu, zmiana trzech ekranów | BAZA + OTA |
| b-6 | Kopia promocji z sauną omija limit sprzedaży | `0061:341` | masażyście odmówić kopiowania i pokazywania promocji z sauną; ukrywanie zostawić | BAZA |
| b-9 | Kupujący może zapłacić bonem, który obdarowany dodał już do swojego konta | `0084_voucher_packages.sql:303` | po dodaniu bonu płaci tylko obdarowany, a aplikacja nie podsuwa go kupującemu | BAZA |
| n2-2 | Na żywo: wariant „1 osoba” zajmuje 2 miejsca | `promotions.options` | poprawić w Panelu | RĘCZNIE |
| vn2-1 | Na żywo: dwa ukryte karnety podpięte pod zły rodzaj wydarzenia | `pass_offers` | nie pokazywać przed poprawą | RĘCZNIE |
| n4-4 | Sklep sprzedaje bony i karnety na ukryty masaż; na żywo jedna oferta za 280 zł | `0082:97`, `0017:212,235` | w Panelu dziś; w bazie kontrola masażu | RĘCZNIE, BAZA |
| n2-4 | „Podwójne dukaty” nie działają na masaże, choć szablon to obiecuje | `kampania.tsx:23,64-69` | poprawić teksty | OTA |
| n2-5 | Ukryty próg wymiany 100 dukatów: przy „1 dukat = 1 zł” klient nie zapłaci za masaż poniżej 200 zł | `moje-dukaty.tsx:50-51` | pokazać pole „Wymiana od” | OTA |
| n2-6 | „Cofnij” przy bonie po cichu odwołuje wieczór, a po rozliczeniu oddaje bon | `bon.tsx:155-157` | odmowa po rozliczeniu, wiadomość do klienta, jasny tekst | BAZA + OTA |
| n2-7 | „Anuluj (zwrot pieniędzy)” nie mówi, ile oddać, i nie widzi przyszłych rezerwacji | `karnet.tsx:140-142`, `bon.tsx:166-168` | pokazać kwotę, odmówić przy przyszłych rezerwacjach | BAZA + OTA |
| n2-8 | Zgubiona odpowiedź i powtórka tworzą drugi bon albo karnet lub zdejmują drugie wejście | próba na prawdziwych ekranach | numer zapisu, który nie może się powtórzyć; na teraz tekst „sprawdź listę” | BAZA + OTA |
| n2-9 | Karnetem na zwykłą saunę klient nie zapłaci w aplikacji, choć ekrany to obiecują | `sauna.ts:219`, `karnet-rodzaj.tsx:71` | poprawić teksty albo ukryć ten wybór | OTA |
| n2-10 | „Każdy czas” zostawia nazwę „60 min” i płaci też za najdroższy masaż | `karnet-rodzaj.tsx:37,82` | zmienić nazwę i ostrzec | OTA |
| n2-11 | Po przedłużeniu bonu lub karnetu nie ma już przypomnień o końcu ważności | klucze `vx30:`, `px14:` | data ważności w kluczu wiadomości | BAZA |
| n4-6 | Pusta cena wydarzenia to cena rodzaju, nie „do ustalenia” | `wydarzenie.tsx:234` | poprawić tylko podpowiedź | OTA |
| d1-4, vd1-3 | „49,50” w cenniku wynajmu zmienia się w 4950 zł; „12,50” w polach całkowitych w 130 | `wylacznosc.tsx:18-19`, `admin-ui.tsx:125-143` | poprawne czytanie przecinka | OTA |
| d1-5 | Cena z przecinkiem w zapytaniu o wynajem jest odrzucana razem z notatką | `zapytanie.tsx:87` | zamiana przecinka na kropkę | OTA |
| d1-6 | Dwa szybkie dotknięcia „+ pieczątka” dają dwie pieczątki i mogą wydać nagrodę | `klient.tsx:53,99-100` | blokada przycisku | OTA |

### Rezerwacje, sauna, wydarzenia

| Nr | Co | Dowód | Poprawka | Gdzie |
|---|---|---|---|---|
| a2-1 | Dwie rezerwacje naraz omijają limit dzienny i limit masaży klienta | `0077:360,371,399` | blokada przed liczeniem | BAZA |
| a2-4 | Wyłączenie funkcji chowa tylko ekran, baza dalej przyjmuje zapisy i nalicza dukaty | `0071:110-126` | opisać to w Panelu, dukaty wyłączać w programie | OTA |
| a2-8 | Ostrzeżenie przy zamknięciu nie liczy wynajmu całego obiektu | `0073_closures.sql:242-244` | doliczyć | BAZA |
| a3-1 | Zmiana zwykłego tygodnia zmienia godziny dni, na które są już goście | `0080:68-110` | dni z gośćmi zostawić bez zmian | BAZA |
| a3-2 | Klient może poprosić o wynajem w dniu, w którym są już goście wieczoru | `0085:227,294-302` | po pytaniu do Pawła: pokazać te godziny jako zajęte; skutek uboczny: jeden gość blokuje wynajem na cały wieczór | BAZA |
| d1-3, d2-11 | Pytania „Wydarzenia” w formularzu nigdy się nie pokażą | `formularz.tsx:85-86`, `masaz.tsx:73` | dodać do wydarzeń albo ukryć wybór | OTA |
| d1-7 | Wynajmu z ukrytą pozycją cennika nie da się zmienić | `rental-edit.tsx:62-105` | pokazać też ukrytą, gdy jest wybrana | OTA |
| d2-6 | Lista oczekujących zapisuje liczbę osób z innego wydarzenia | `wydarzenia.tsx:105` | zapytać o liczbę osób | OTA |
| d2-7 | Zajęta godzina zostaje na liście po odmowie | `masaz.tsx:166-167` | odświeżyć listę | OTA |
| d2-12 | Drobne obietnice niezgodne z działaniem | `masaz.tsx:164,250`, `wynajem.tsx:96` | poprawić teksty | OTA |
| n1-2 | Po nocnym odwołaniu lub przeniesieniu wychodzi stare przypomnienie | `0072:345`, `0049:342` | wycofać czekające wiadomości | BAZA |
| n1-3 | „Plan dnia” i „Utarg” po nocy w tle pokazują wczoraj | `plan.tsx:52`, `utarg.tsx:31-34` | odświeżyć przy powrocie | OTA |
| n4-9 | „Powiel” i „Duplikuj” dotknięte dwa razy robią dwie kopie | `wydarzenie.tsx:138,249`, `masaz.tsx:45,80` (Panel) | blokada przycisku | OTA |

### Dane klientów i konta

| Nr | Co | Dowód | Poprawka | Gdzie |
|---|---|---|---|---|
| c-3 | Przez godzinę po odzyskaniu konta stary dostęp może znów dopisać telefon obcego do powiadomień | `0012_push.sql:583` | sprawdzać, czy sesja istnieje | BAZA |
| c-4, vc-1 | Link może pokazać dowolny tekst na ekranie logowania; błąd Facebooka po angielsku | `backend.ts:282,308-312,320` | stały polski tekst | OTA |
| c-6 | Zmiana hasła o nic nie pyta (PRAWDOPODOBNE) | `konto.tsx:37-56` | kolejność: działająca poczta, pole na kod, na końcu przełącznik „Secure password change”. Sam przełącznik dziś zablokowałby zmianę hasła | RĘCZNIE + OTA |
| c-7, vf-1 | Po usunięciu konta telefon pokazuje imię i zapętla „Wróć do poprzedniego konta” | `login-memory.ts:10,25-30,66-90` | czyścić pamięć po usunięciu konta | OTA |
| f-3 | Na opłaconym bonie zostają podpis i życzenia usuniętej osoby | `0064:61,113` | nie kasować od razu, bo obdarowany straci życzenia; czyścić po wykorzystaniu lub wygaśnięciu i dopisać zdanie na stronie usuwania danych | BAZA, strona |
| f-4 | Ślady usuniętej osoby w cudzych wiadomościach i tytułach na forum | `0029_forum.sql:537` | kasować powiadomienia o wpisach tej osoby, tytuł zamienić na „Temat usuniętej osoby”; nie podmieniać samego imienia w całym tekście (patrz Z21) | BAZA |
| f-5, c-9 | Adresy powiadomień i zaproszenia zostają po usunięciu konta | `0012_push.sql:415` | regularne czyszczenie | BAZA |
| f-6 | Właściciel odczyta prywatne notatki masażysty, podpinając jego profil pod siebie | `0074:266-305` | przy zmianie konta wyłączyć udostępnianie i zawiadomić odpiętą osobę, a napis na ekranie zmienić na prawdziwy; całkiem tej drogi to nie zamyka | BAZA + OTA |
| f-7 | Zablokowany klient zakłada nowe konto i rezerwuje | `0078:14-16,104-111` | na teraz zdanie w karcie klienta: „Blokada dotyczy tego konta”; trwała blokada to osobna decyzja | OTA |
| ve-1 | Masażysta po usunięciu konta dalej jest publiczny ze zdjęciami i dyplomami | `delete_my_account` | wyczyścić zdjęcia, zawiadomić właściciela | BAZA |
| n3-11, n2-12 | Notatka „tylko dla Ciebie” przy bonie i karnecie trafia przez API do masażysty | `0082:549` | oddawać tylko właścicielowi | BAZA |
| n3-12 | Treść słabej opinii i czasem e-mail widać na zablokowanym ekranie właściciela (PRAWDOPODOBNE) | `0020:296` | w powiadomieniu sama ocena | BAZA |

### Forum i powiadomienia

| Nr | Co | Dowód | Poprawka | Gdzie |
|---|---|---|---|---|
| va2-2 | Awaria Expo gubi na telefonie paczkę do 100 powiadomień; wiadomość zostaje w skrzynce aplikacji | `push_process_responses` | ponowić do 3 razy | BAZA |
| n3-3 | Powiadomień z forum nie da się wyłączyć | `powiadomienia.tsx:58,96-98` | osobny przełącznik forum | BAZA + OTA |
| n3-4 | Drugie zgłoszenie tego samego wpisu nie zawiadamia właściciela | `0029_forum.sql:334` | liczba wszystkich zgłoszeń w kluczu; tej samej osobie odpowiedzieć „już to sprawdziliśmy” | BAZA |
| n3-5 | Wpis usunięty przez autora wraca po „Zostaw — w porządku” | `0029:407`, `0040:22` | naprawdę usuwać treść | BAZA |
| n3-6 | Trzy świeże konta ukrywają każdy wpis; brak limitu zgłoszeń | `forum_report` | limit i ochrona wpisów Zapiecka | BAZA |
| n3-7 | Wiadomość zaplanowana na 21:00 wychodzi o 9:00 następnego dnia | `0012:117-121`, `push-nowa.tsx:149` | okno do 21:05 | BAZA |
| n3-8 | Brak sprawdzania potwierdzeń Expo, zwykły priorytet przypomnień (PRAWDOPODOBNE) | `0012:450` | odczyt potwierdzeń, wysoki priorytet | BAZA |
| n3-9 | Błąd jednego przełącznika cofa na ekranie także drugi | `settings.ts:59-69` | cofać tylko swoje pole | OTA |
| n3-10 | „Dostaną ją wszyscy zapisani” nie obejmuje gości bez konta | `push-nowa.tsx:43,63,110` | pokazać, do kogo zadzwonić | OTA |

### Ekrany

| Nr | Co | Dowód | Poprawka | Gdzie |
|---|---|---|---|---|
| d3-1, d2-2, vd3-1 | Bez internetu klient widzi angielski komunikat techniczny | `backend.ts:164` | rozpoznać „fetch failed” i podobne | OTA |
| d3-2, d1-12 | Zła odmiana liczb w 8 miejscach („Ważny 3 miesięcy”) | m.in. `bon-zamow.tsx:104`, `panel.tsx:164` | gotowa funkcja `plural` | OTA |
| d1-8 | Zła data urodzenia pokazuje angielski błąd | `klient.tsx:47` | sprawdzić datę przed wysłaniem | OTA |
| d1-9 | Większość formularzy Panelu gubi zmiany przy wyjściu | tylko 3 ekrany pytają | „Porzucić zmiany?” w reszcie | OTA |
| d1-10, d2-10, vd1-4 | Pierwsze dotknięcie „Rezerwuję” po wpisaniu uwag tylko chowa klawiaturę | `masaz.tsx:176`, `karnety-oferta.tsx:43`, `wynajem.tsx:165`, `wizyta.tsx:174` | jedno ustawienie listy | OTA |
| d2-9 | „Mój utarg” i „Wolne” mogą pokazać dane poprzedniego wyboru | `utarg.tsx:24`, `wolne.tsx:41-45` | odrzucać spóźnione odpowiedzi | OTA |
| n4-5 | Po nieudanym wczytaniu „Ekranu głównego” zapis kasuje własne panele (na żywo jest 1) | `home.ts:74-80`, `panele.tsx:20,57` | pokazać błąd i zablokować zapis | OTA |
| n4-8 | Tekst wpisany podczas wysyłania zdjęcia znika | `panele.tsx:30-37`, `o-saunie.tsx:23-26` | zapis funkcyjny stanu | OTA |

### Wydanie, sekrety, sklep

| Nr | Co | Dowód | Poprawka | Gdzie |
|---|---|---|---|---|
| g-2 | Pierwszy plik z nowym kodem natywnym, którego nikt nie uruchomił | brak builda po 18.12 | najpierw APK `preview` na telefon, potem AAB z tego samego commita | PLIK |
| g-7 | 11 bibliotek poniżej wersji oczekiwanych przez Expo | `expo install --check` | podnieść razem z numerem 1.2.0 | PLIK |
| g-8 | Zbędny dostęp do pamięci telefonu (dawne Z5) | `mobile/app.json:25` | dwa wpisy w `blockedPermissions` | PLIK |
| e-3, g-5 | Wersja ze sklepu nie zainstaluje się na obecną ze strony (PRAWDOPODOBNE) | certyfikat pliku, zasady Google | decyzja o kluczu, patrz plan | RĘCZNIE |
| e-4 | Klucz Firebase ze zrzutu ekranu z 10.12 nadal „do wymiany” (DO SPRAWDZENIA) | `CLAUDE.md` | nowy klucz → expo.dev → próbne powiadomienie → dopiero usunąć stary; usunąć też sekret `GOOLE_SA_KEY` | RĘCZNIE |
| e-5 | `.gitignore` nie chroni kluczy Google Play ani haseł podpisu | `git check-ignore` | dopisać wzory, także `sauna-zapiecek*.json` | repo |
| e-6 | Wysyłka OTA z Expo nie uruchamia testów | `.eas/workflows/*.yml` | dołożyć bramkę | repo |
| d3-3 | Bramka nie sprawdza zgodności aplikacji z bazą | `gate.mjs:46-64` | test nazw funkcji i argumentów | repo |
| e-7, g-6 | Polityka prywatności nie wspomina o zdjęciach, notatkach obsługi i adresie IP | `site/polityka-prywatnosci/index.html:26-35` | dopisać, wpisać „Diagnostics” w formularzu Google | strona |
| e-2 | Nikt nie dostaje sygnału, gdy kopia bazy przestanie działać | `0034_backup_nightly.sql:25-46` | data ostatniej udanej kopii w Panelu, na czerwono po 2 dniach; samo powiadomienie nie wystarczy, bo stanie razem z zadaniami w tle | BAZA + OTA |
| n4-11 | Instrukcja awaryjna pomija wgranie 4 funkcji serwerowych i adres projektu w bazie | `docs/15-kopia-bazy.md:30-35` | dopisać: wgranie funkcji, podmianę adresu, przestawienie codziennego zadania i kontrolę kopii | docs |

## Uwagi (bez ryzyka dziś albo do zapamiętania)

| Nr | Uwaga | Co z tym |
|---|---|---|
| a1-2, a2-3 | Ustawienia obiektu czyta każdy bez logowania. Dziś nie ma tam nic ukrytego | zamknąć, zanim Paweł wpisze numer konta do przelewów |
| a1-3 | Nowa funkcja bazy jest domyślnie dostępna z internetu | test pilnujący listy funkcji |
| a2-2, a3-4 | Wolne, zamknięcie i ukrycie gabinetu mogą minąć się z rezerwacją złożoną w tej samej chwili | rzadkie, później |
| a2-6 | Grafik bez dat omija limit 62 dni | jeden warunek w bazie |
| a2-7 | Wizytę bez przypisanej osoby klient odwoła także po terminie | przy Z12 |
| a2-9 | Masaż o 12:07 przejdzie, gdy ktoś woła bazę wprost | nie naprawiać |
| a3-3 | Zapis limitu osób i rezerwacja w tej samej chwili mogą dać angielski błąd | przy okazji |
| a3-5 | Dzień zamknięty w grafiku zostaje otwarty po odwołaniu ostatniego gościa | przy a3-1 |
| b-7 | Bony usuniętego masażysty stają się bonami Zapiecka | zapisana decyzja, zostaje |
| b-8 | Wartość dukatów użytych przy wizycie zmienia się razem z ustawieniem | nie zmieniać przelicznika po starcie programu |
| c-5 | Rola właściciela ufa także kontu Facebook | przyjmować tylko Google |
| d3-4 | Wizytę można ocenić, zanim się odbędzie | jeden warunek w bazie |
| d3-5 | 13 funkcji dostępnych w API, których aplikacja nie woła; wszystkie mają kontrolę | zostawić |
| e-8 | Role aplikacji mogą czytać kolejkę wysyłki, jeśli schemat `net` byłby wystawiony | sprawdzić w panelu, migracja nic nie da |
| e-9 | Nie ma jeszcze pliku AAB ani wersji 1.2.0 | plan niżej |
| f-8 | Gość czyta kilka zbędnych kolumn masażystów (dziś puste stawki) | przy a1-2; kolumny `profile_id` nie odbierać |
| f-9 | Plik CSV z klientami zostaje w pamięci telefonu właściciela | czyścić przy następnym eksporcie, nie od razu |
| g-9 | Konto osobiste w Google Play: test zamknięty z 12 osobami przez 14 dni, potem wniosek (zwykle do 7 dni) | plan niżej |
| n1-4 | „Za 2 godziny masaż” o 7:00 także na 7:30. Dziś najwcześniejszy dyżur jest o 10:00 | przy Z26 |
| n1-5 | Bon kupiony po północy ma datę poprzedniego dnia | przy okazji |
| n1-6 | Zły dzień końca wolnego przy zmianie czasu 28.03.2027 | przed marcem |
| n4-10 | Wydarzenie w dniu z gośćmi wieczoru zapisuje się bez ostrzeżenia | razem z a3-1 i a3-2, przed pierwszą promocją z wieczorem |

Drobiazgi bez numeru:

- **„Przywróć zalecane” w ustawieniach dukatów włącza też program** (`lojalnosc.tsx:141`). Nie dotykać przed zrobieniem B10 z planu.
- Limity zamówień bonów i karnetów da się przekroczyć przy zamówieniach w tej samej chwili.
- Link do ukrytego artykułu pokazuje „Wczytuję…” bez końca.
- Dziennik zadań w tle (`cron.job_run_details`) nie jest czyszczony, rośnie o ok. 90 MB rocznie.
- `bramka.yml` nie ma ograniczonych uprawnień (`permissions`).
- `publish-apk` ma na stałe wpisaną wersję 1.1.0 (3).
- Tabela `client_health_notes` nie jest używana. 15 funkcji bazy nie ma własnego testu.
- Wspólny limit SMS (60 na godzinę) przemyśleć przed włączeniem logowania telefonem.

## Fałszywe alarmy

Żadne całe znalezisko nie upadło, ale weryfikacja obaliła te części i tropy:

- **„Gość widzi ukryte masaże i nieaktywne osoby przez `app_catalog(true)`”**: nie. Próba jako gość: reguły bazy (RLS) ich nie oddają.
- **„Blokada sklepu” przy Z15**: nie zatrzyma pierwszego wgrania, bo numery wersji będą równe.
- **„Wysoka” przy Z12**: dziś zwykłym przyciskiem da się odwołać tylko wizytę rozliczoną z góry.
- **„Strefa czasowa serwera (UTC) coś psuje”**: cały zestaw testów w UTC dał ten sam wynik co w czasie polskim.
- **„Brak internetu pokazuje polski komunikat”** (tak twierdził jeden przegląd): nieprawda na telefonie, patrz d3-1.
- **Trzy z angielskich błędów w d3-1 i trzy miejsca w d3-2**: nieosiągalne z ekranu albo poprawne.
- **„Ukryte dane w ustawieniach obiektu” (a1-2)**: dziś nic takiego tam nie ma.
- **Bon sprzedany ręcznie (f-3)**: nie ma związku z kontem, więc usunięcie konta nie może go wyczyścić.
- **`bon-zamow.tsx` i `lawka-nowy.tsx` w d1-10**: przyciski działają poprawnie.
- **15 uwag `npm audit`**: tylko narzędzia budowania, nie trafiają na telefon. `npm audit fix --force` cofnąłby Expo.
- **`vouchers.sql:263` kończy się „permission denied”**: ochrona działa, to test wymaga przepisania.

Weryfikacja wskazała też poprawki, które by zaszkodziły, i zamieniła je na inne: cofanie roli usuniętemu masażyście (Z13), warunek `email_verified` (c-5), włączenie „Secure password change” (c-6), odebranie kolumny `profile_id` (f-8), migracja do e-8, druga wersja n4-6.

## Sprawdzone i dobre

- **Uprawnienia bazy:** 69 tabel, każda z RLS. Zapis wprost do tabeli odmówiony gościowi, klientowi i masażyście przy każdej z nich. 207 funkcji właściciela i masażysty odmawia gościowi i klientowi. 491 funkcji `security definer` ma stały `search_path`.
- **Izolacja:** klient widzi tylko swoje, masażysta tylko swoich klientów, właściciel zwykłą drogą nie czyta notatek masażysty. Gość nie odczytał żadnych danych klientów.
- **Żywa baza zgadza się z plikami migracji** (skróty treści 552 funkcji, reguł, uprawnień i indeksów; 7 znanych różnic tylko w komentarzach).
- **Podwójnych rezerwacji nie ma.** 30 osób na 23 miejsca → sprzedane 23. 10 realizacji bonu 200 zł po 50 zł → przeszły 4. Karnet na 5 wejść → 5. 500 dukatów → 5 płatności po 100. Wyścigi promocji, bonów masażysty i bonów „masaż + sauna” też poprawne.
- **Ceny liczy baza**, nie telefon. Zwroty po odwołaniu oddają karnet, bon i dukaty dokładnie raz.
- **Wolne godziny:** 1016 z 1016 godzin pokazanych w aplikacji baza przyjęła, z tą samą ceną. Zmiana czasu w marcu i październiku bez błędu.
- **Aplikacja i baza mówią tym samym językiem:** 283 wywołania, 275 funkcji, 0 rozjazdów.
- **Testy:** SQL 63 pliki, 2998 ok i 1 znany FAIL (polskie litery w lokalnej bazie); `tsc` 0 błędów; 32 z 32 plików testów aplikacji; funkcje serwerowe 14 z 14 i 11 z 11; 87 migracji od zera; paczka Android buduje się.
- **Logowanie:** główna droga przejęcia konta z 18.12 (Z1) i link z tokenami (Z2) nadal zamknięte. Na żywo 6 kont, żadne z hasłem, brak śladów ataku.
- **Plik 1.1.0 (3):** brak kluczy tajnych, bez debugowania, targetSdk 36, 26 z 26 bibliotek gotowych na 16 KB, ten sam certyfikat. Historia gita (272 commity): brak sekretów.
- **Kopie:** nocna z 23.12 `ok`, kopia poza Supabase z 23.12 10:44 jest na komputerze i na Dysku, 0 błędów zadań w tle w ostatniej dobie. Próba odtworzenia lokalnie: 64 z 64 tabel identyczne.
- **Expo nie trzyma żadnej bazy tej aplikacji**, tylko pliki i aktualizacje. Środowiska Expo nie mają żadnych zmiennych ani kluczy.

## Nie sprawdzono

- **Telefon:** nic nie było uruchamiane na urządzeniu. Klawiatura, linki, logowanie, powiadomienia, zdjęcia, TalkBack, duża czcionka, tryb samolotowy, instalacja 1.2.0 na 1.1.0.
- **Panel Supabase:** „manual linking”, „Confirm email”, limity logowania, poczta do „Nie pamiętam hasła”, lista adresów powrotu, wystawione schematy (`net` ma być niewidoczny), sekrety funkcji, dostawca telefonu.
- **Konta:** dwustopniowe logowanie i lista osób z dostępem w Expo, GitHub, Google, Supabase. Czy klucz Firebase wymieniono.
- **Meta:** czy zwykłe konto zaloguje się przez Facebook. **Play Console:** nie mamy wglądu.
- **Plik do sklepu** nie istnieje, więc jego uprawnień, podpisu i 16 KB nie dało się sprawdzić.
- **Funkcje serwerowe na żywo:** porównane tylko daty wdrożeń z datami commitów, nie sam kod.
- **Paczka OTA `ed2e460c`:** Expo oznacza ją jako wysłaną z nieczystego drzewa. To, że odpowiada commitowi `852db5c`, jest założeniem.
- **Ekrany** były czytane i częściowo uruchamiane bez telefonu, nie klikane. Nie wszystkie: po pierwszej rundzie około 80 z około 180 plików `mobile/` nie było otwartych, druga runda objęła ekrany pieniędzy, wydarzeń, treści i powiadomień.
- **Szybkość** przy dużej liczbie danych, dwóch właścicieli pracujących naraz, prawdziwa północ, brak limitu czasu zapytania na słabej sieci.
- **Odtworzenie kopii** w prawdziwym pustym projekcie Supabase (sprawdzone tylko lokalnie).

## Propozycja planu

Nic z tego nie jest zaczęte. Można wykreślać i przestawiać.

### A. Przed Google Play

| Krok | Co | Skąd | Gdzie |
|---|---|---|---|
| A0 | Poprawki w Panelu i dwa przełączniki w Supabase | „Do zrobienia dziś” | RĘCZNIE |
| A1 | Migracja 0087: dostęp usuniętego masażysty, wiadomości o odwołaniu i przeniesieniu wydarzenia, „jutro” po 22:00, limit imienia, psucie wiadomości, limit rejestracji, sprzątanie po przejęciu konta, podpis na forum, cennik wynajmu | Z13, Z14, Z20, Z21, Z23–Z26, Z30 | BAZA |
| A2 | Aktualizacja dla obecnych telefonów: „Nie udało się” po udanym zapisie, udawane wylogowanie, uwagi do masażu, link „u Ani”, karta masażysty, polskie błędy, klawiatura, pamięć po usunięciu konta, teksty przy wydarzeniach i karnetach | Z14, Z16–Z19, Z31, Z32, c-4, c-7, d1-10, d3-1 | OTA |
| A3 | Wersja 1.2.0: osobny kanał sklepu, uprawnienia, biblioteki, ikona, polityka prywatności, `.gitignore` | Z15, g-7, g-8, e-5, e-7 | PLIK |
| A4 | APK 1.2.0 na telefon budującego i lista prób, potem AAB z tego samego commita na testy wewnętrzne | g-2 | PLIK |
| A5 | Konto dla Google, próba Facebooka zwykłym kontem, wymiana klucza Firebase, formularze | Z33, Z34, e-4 | RĘCZNIE |

Kolejność A2 przed A3 ma znaczenie: po podniesieniu numeru do 1.2.0 telefony z 1.1.0 przestają dostawać aktualizacje.

**Klucz podpisu, do decyzji przed testem otwartym lub produkcją.** Polecam zostawić klucz Google, a na stronę dać plik pobrany z Play Console. Obecni użytkownicy raz odinstalują starą wersję i zalogują się tak samo; konto, rezerwacje i dukaty zostają. Potem strona i sklep mają ten sam podpis.

**Terminy Google:** testy wewnętrzne ruszają od razu po wgraniu pliku. Do wydania dla wszystkich konto osobiste potrzebuje testu zamkniętego z 12 osobami przez 14 dni bez przerwy, potem wniosku.

### B. Pieniądze, każda dziura osobno

| Kolejność | Dziura | Najprostsza naprawa | Gdzie | Pytanie do Pawła |
|---|---|---|---|---|
| B1 | Z12: odwołanie po rozliczeniu | odmowa po rozliczeniu, razem z zasadą 3 godzin | BAZA + OTA | nie, zasada jest ustalona |
| B2 | Z29: bon „60 min” staje się na każdy czas | czas wyłączać, nie kasować | BAZA | nie |
| B3 | n2-8: drugi bon po zgubionej odpowiedzi | numer zapisu + tekst „sprawdź listę” | BAZA + OTA | nie |
| B4 | d1-4, d1-5: przecinek w cenach | poprawne czytanie | OTA | nie |
| B5 | n2-6, n2-7: cofanie i anulowanie bonu lub karnetu | odmowa przy rozliczonych i przyszłych wizytach, kwota na ekranie | BAZA + OTA | nie |
| B6 | n4-4: sprzedaż na ukryty masaż | ukryć ofertę razem z masażem | BAZA | czy „Rytuał Zapiecek” jest ukryty celowo? |
| B7 | n2-9, n2-10, n4-6: teksty karnetów i cen | poprawić teksty | OTA | czy karnety na zwykłą saunę mają zostać? |
| B8 | b-9: kupujący płaci podarowanym bonem | po dodaniu bonu płaci tylko obdarowany | BAZA | czy tak ma być? |
| B9 | b-5, b-6: karnety, cennik i promocje masażysty | te same zasady co przy bonach | BAZA + OTA | czy wyłącznik ma zatrzymywać też cennik, karnety i dukaty masażysty? |
| B10 | Przed włączeniem dukatów: Z27, Z28, b-2, b-4, d1-6, n2-4, n2-5 | jeden pakiet | BAZA + OTA | urodziny dopiero po pierwszej wizycie? czy dukaty oddane po odwołaniu przez Zapiecek mają dostać nową ważność? |

Polecam zrobić B1–B5 razem z krokiem A, bo dotykają tych samych funkcji i ekranów. B10 może czekać, dopóki program dukatów jest wyłączony, ale nie wolno go włączyć wcześniej.

### C. Później

- **Decyzja:** kto jest głównym właścicielem, którego nikt nie odłączy z aplikacji (Z22). Do tego czasu nie zapraszać nowych współwłaścicieli.
- Przed wpisaniem numeru konta do przelewów: a1-2, a2-3.
- Przed pierwszą promocją z wieczorem w saunie: a3-1, a3-2, a3-5, n4-10. Pytanie do Pawła: czy chce dostawać prośby o wynajem w dniu, w którym są już goście.
- Zanim ruszy forum z klientami: n3-3 do n3-6.
- Powiadomienia: va2-2, n1-2, n3-7 do n3-10, n2-11. Alarm o kopii bazy: e-2.
- Porządek po usunięciu konta: f-3 do f-5, ve-1, c-3.
- **Podwójna rezerwacja wydarzenia po zerwanej sieci** (dopisane 24.12.2026). Baza zapisała bilet, a połączenie padło, zanim telefon dostał odpowiedź. Przeglądarka wysyła wtedy to samo jeszcze raz i powstaje drugi bilet, bo baza nie rozpoznaje powtórki. Odtworzone w przeglądarce na lokalnej bazie, na telefonie z Androidem nie sprawdzone. Na żywo zero przypadków, testerów Google Play nie blokuje. Poprawka: jedna zmiana w bazie i jedna w aplikacji.
- Reszta tabel „Drobne” i „Uwagi” przy okazji zmian w tych samych miejscach.
