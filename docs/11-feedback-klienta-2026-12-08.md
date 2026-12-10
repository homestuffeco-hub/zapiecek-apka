# Pierwszy feedback klienta (08.12.2026)

Źródło: 3 zdjęcia odręcznych notatek klienta. Ogólna ocena: „bardzo się podoba, ale…”.
Status (10.12.2026): **wszystkie punkty zrobione** — szczegóły w `docs/HISTORIA-ZMIAN.md`.
Znak ❓ = nie udało się odczytać na pewno albo nie wiadomo, co klient miał na myśli.

## Odczyt notatek

### Kartka 1 (biała)
1. Wydarzenia saunowe
2. Sauna na wyłączność
3. Masaż — Ania, Siergiej (Darka nie ma na kartce ❓) — zdjęcie masażysty
4. Blog — wiedza
- informacje o masażyście
- możliwość wykupienia karnetów u każdego masażysty indywidualnie
- jakie masaże, cena, czas → kalendarz
- **dukaty od masażystów nie łączą się z dukatami sauny i innego masażysty**
- ustawienie kolorów ❓ (kolory aplikacji czy kolory masażystów w kalendarzu?)

### Kartka 2 (zeszyt)
- każdy masażysta ma mieć oddzielny panel administracyjny
- kalendarze nie mogą rezerwować klientów na dwa pokoje na tę samą godzinę ❓
- kalendarze mają „rozmawiać ze sobą”
- informację o rezerwacji wysłać do administratora i do masażysty
- administrator ma pełny dostęp do kalendarzy
- panel administracyjny osobny — do zarządzania sauną, masażami, kalendarzami i wszystkim, co się da ❓ (osobna aplikacja / strona na komputer?)
- „Pokoje” ❓ → Sauna: wydarzenia, kalendarz, wynajem prywatny; Masaże: każdy profil sam się opisuje i kontroluje razem z kalendarzem, klient może wystawić opinię; Oferta: wszystkie masaże i sauny
- Blog — artykuły; Forum (zakreślone, dopisek „to nie jest ważne” ❓)

### Kartka 3 (zeszyt) — cennik sauny na wyłączność
- rozpalenie (sauny ❓ której) 240 zł za 3 h do 4 osób, każda kolejna osoba 60 zł, 11. osoba gratis, max 15 osób
- jacuzzi 300 zł niezależnie od liczby osób
- mała sauna ❓ (mokra?) 250 zł do 6 osób max, +50 zł przygotowanie witek (2 szt.)
- czas do dyspozycji przy komplecie 4 h + witki gratis 2 szt. ❓ (komplet = 6 osób?)
- „każda 10 zł 1 sztuka” ❓ (każda dodatkowa witka 10 zł?)
- opisy masaży zostają — każdy masażysta może je dodać do swojego profilu
- w wydarzeniach możliwość ograniczenia liczby osób w panelu administracyjnym

## Odpowiedzi (08.12.2026)

- **„Pokoje” = gabinety masażu.** Czyli „kalendarze nie mogą rezerwować dwóch pokoi na tę samą godzinę” = dwóch masażystów nie dostanie
  tego samego gabinetu naraz — to już pilnuje baza.
- **Witki:** „nie, wszystkie witki gratis, nieograniczona ilość” — do potwierdzenia, czy chodzi o komplet (6 osób), a cena 10 zł/szt. bez kompletu.
- **Kolory:** właściciel wybiera paletę dla całej aplikacji (gotowe palety „z zewnątrz”); jeśli się da — każdy masażysta urządza
  „swój mały kraj” (kolory swojego profilu).
- **Panel administratora:** wyraźna zakładka do kliknięcia i zalogowania — teraz wejście jest na samym dole Konta i nie było go widać.
- **Forum:** jednak robimy — każdy, kto ma aplikację, może zabrać głos. Zaproponować działy i tematy na start.
- **Trzeci masażysta:** to nie Darek — imię poprawi właściciel albo sam masażysta w swoim profilu.
- **Cennik sauny na wyłączność (potwierdzony):** duża sauna sucha 240 zł / 3 h / do 4 osób, każda kolejna +60 zł, 11. osoba gratis,
  najwyżej 15, witki zawsze gratis; mała sauna mokra 250 zł do 6 osób, bez kompletu 2 witki 50 zł i każda kolejna 10 zł,
  w komplecie (6 osób) 4 h i witki bez limitu gratis; jacuzzi 300 zł bez względu na liczbę osób.
- **Codzienny wieczór w saunie 17–23 zostaje** — godziny ustawia właściciel w Panelu.
- **Kolory są bardzo ważne** („kobiety wybierają inne”) — palety dla całej aplikacji i dla każdego telefonu osobno.
- **Rób krok po kroku i zapisuj w historii** — `docs/HISTORIA-ZMIAN.md`.

## Co zrobione (08–10.12.2026)

| Punkt | Gdzie w aplikacji | Migracja |
|---|---|---|
| Wyraźne wejście do panelu | zakładka „Panel” (obsługa), Konto → „Logowanie dla obsługi” | — |
| Powiadomienie o rezerwacji do właściciela i masażysty | automatycznie | 0022 |
| Palety kolorów | Panel → Wygląd (dla wszystkich), Konto → Wygląd (mój telefon) | 0023 |
| Profil masażysty (zdjęcie, opis, kolor) | Panel → Mój profil, Masaż → Nasi masażyści | 0024 |
| Własne masaże i ceny masażysty | Panel → Moje masaże i ceny | 0025 |
| Rozliczanie i utarg masażysty, osobne dukaty | Panel → Mój utarg / Moje dukaty, Rozlicz w planie dnia | 0026 |
| Karnety u każdego masażysty | Panel → Moje karnety | 0027 |
| Sauna na wyłączność z cennikiem | zakładka „Wynajem”, Panel → Sauna na wyłączność | 0028 |
| Nowe menu wg kartki | Start · Wydarzenia · Wynajem · Masaż · Blog · Konto | — |
| Forum „Ławka” | Blog → Ławka, Panel → Ławka | 0029 |

## Decyzje: „mały kraj” masażysty (08.12.2026)

| Pytanie | Decyzja |
|---|---|
| Ceny masaży | **Każdy masażysta własna cena i czas.** Opisy masaży wspólne; masażysta w swoim panelu wybiera, które robi, i wpisuje swoją cenę. |
| Zasady dukatów u masażysty | **Każdy masażysta sam** (włącza/wyłącza, ile dukatów za 1 zł, karta wizyt, nagroda, kampanie). Właściciel widzi wszystko. |
| Rozliczanie wizyt i utarg | **Masażysta rozlicza swoje wizyty i widzi swój utarg; właściciel widzi utarg każdego.** |
| Powitanie, urodziny, polecenia | **Tylko od Zapiecka** (portfel sauny). Masażyści dają dukaty tylko za swoje wizyty. |
| Portfele dukatów | Osobne: Zapiecek (sauna, wydarzenia) i każdy masażysta. Nie łączą się. |
| Wygląd profilu | Masażysta sam: zdjęcie, opis, kolor, zdjęcie w tle, opisy zabiegów; kolor oznacza go też w kalendarzu. |

## Co z tego już jest w aplikacji (stan 08.12.2026)

| Prośba | Stan |
|---|---|
| Limit osób na wydarzeniu | **Jest** — Panel → Wydarzenia → „Liczba miejsc”. |
| Administrator widzi wszystkie kalendarze | **Jest** — Plan dnia właściciela, grafik wszystkich masażystów. |
| Dwie wizyty w jednym gabinecie / masażysta w dwóch miejscach naraz | **Pilnuje baza** (`no_overlap_resource`, `no_overlap_provider` w `0001_init.sql`). |
| Wolne godziny liczone razem dla wszystkich masażystów i 2 gabinetów | **Jest** (`freeSlots`). |
| Blog / Wiedza z artykułami | **Jest** (Wiedza, artykuły edytowane w Panelu). |
| Masażysta ma konto | **Częściowo** — widzi tylko swój grafik i swoje wizyty, nie edytuje profilu, cen ani masaży. |
| Opis masażysty | **Częściowo** — krótki opis (do 200 znaków) wpisuje właściciel. Kolumna na zdjęcie jest w bazie, w aplikacji brak. |
| Opinie | **Częściowo** — ocena po wizycie + link do Google; nie są pokazywane przy masażyście. |
| Wynajem prywatny | **Częściowo** — formularz zapytania o cały obiekt, bez cennika pakietów. |
| Karnety | **Są**, ale wspólne dla obiektu — nie przypisane do masażysty. |
| Dukaty | **Są**, ale jeden wspólny portfel. Na żywej bazie jest 0 wpisów dukatów, więc zmiana modelu teraz nic nie psuje. |
| Powiadomienie o nowej rezerwacji do właściciela i masażysty | **Brak** (właściciel dostaje tylko zamówienia bonów i karnetów). |
| Kolory | Robocze ze szkiców, nie kolory marki. |

## Najważniejszy wniosek

Klient chce, żeby **każdy masażysta był w aplikacji jak osobna mała firma**: własny profil ze zdjęciem, własne masaże
z ceną i czasem, własny kalendarz, własne karnety, własne dukaty i własny panel. Sauna (obiekt) to kolejna „firma”
z wydarzeniami, wynajmem na wyłączność i swoimi dukatami. Administrator widzi i zarządza wszystkim.
To przebudowa modelu podobna do wielodostępności (zadanie odkładane) — tylko w obrębie jednego obiektu.

## Proponowane etapy (do potwierdzenia)

0. Potwierdzić odczyt notatek (pytania ❓ wyżej).
1. Szybkie: powiadomienie o nowej rezerwacji do właściciela i masażysty; pokazać, gdzie jest limit osób na wydarzeniu.
2. Profil masażysty: zdjęcie, dłuższy opis, jego masaże z ceną i czasem, kalendarz, opinie.
3. Panel masażysty: sam edytuje profil, swoje masaże i ceny, grafik, rozlicza swoje wizyty, widzi swój utarg.
4. Karnety i dukaty osobno dla każdego masażysty i dla sauny.
5. Sauna na wyłączność: pakiety z cennikiem i kalkulatorem ceny, rezerwacja z kalendarza.
6. Nowy układ menu wg kartki 1: Wydarzenia saunowe, Sauna na wyłączność, Masaż, Blog — wiedza.
7. Kolory (marka) i osobny panel administratora (forma do ustalenia).
