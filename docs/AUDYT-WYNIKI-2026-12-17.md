# Wyniki audytu zadań 1–4 (17.12.2026)

Audytor: Claude (Opus 5.5), na podstawie `docs/AUDYT-ZADAN-1-4.md`. Właściciel projektu zlecił od razu poprawienie błędów.
Stan: **wdrożone 17.12.2026** — migracje `0049`–`0052` na żywej bazie, OTA grupa `0cb2e7a5-3335-414d-8b01-d07fba52aeae`.

## Znalezione i poprawione

### Ważne
| # | Zadanie | Co było nie tak | Poprawka |
|---|---|---|---|
| 1 | Forum | `app/lawka-temat.tsx`: wpis był komponentem tworzonym w każdym renderze, więc pole edycji montowało się od nowa po każdej literze (klawiatura się zamykała). Edycja praktycznie nie działała. | zwykła funkcja `renderEntry` |
| 2 | Promocje | Odwołanie jednej części pakietu zostawiało drugą: wieczór za 0 zł albo masaż w cenie całości. Po wejściu na saunę klient mógł odwołać masaż i nie zapłacić nic. | `bookings.promotion_group`, wyzwalacz `bookings_cancel_package`: odwołuje się cały pakiet; gdy jedna część już trwa, klient musi zadzwonić. Aplikacja uprzedza w okienku |
| 3 | Promocje | Bon na usługę (np. masaż 60 min) opłacał cały pakiet z sauną. | wyzwalacz `voucher_not_for_package` |
| 4 | Promocje | Ekran rezerwacji widział wieczory tylko z 14 dni, a właściciel wybiera z 60: wieczoru za 25 dni nie dało się zarezerwować. | `fetchEvenings`, do 61 dni |
| 5 | Promocje | Przeniesienie wieczoru z pakietu zmieniało cenę z 0 zł na zwykłą, a zmiana masażu kasowała cenę promocji. | rezerwacja z promocji zachowuje jej cenę |
| 6 | Promocje | Usunięcie w ofercie czasu masażu użytego w promocji kończyło się surowym błędem bazy. | klucz `on delete set null` i stan „masaż niedostępny” (klient takiej promocji nie widzi) |
| 7 | Program lojalnościowy | Po zdjęciu limitów (0048) dało się zapisać wartości, po których każde rozliczenie wizyty kończyło się błędem (np. ważność 2 000 000 000 miesięcy, nagroda ponad limit bonu). | same granice techniczne: `loyalty_check_bounds` |
| 8 | Rezerwacje | Po przepisaniu wizyty na innego masażystę nikt z obsługi o tym nie wiedział; po zmianie terminu nie przychodziło nowe przypomnienie. | `staff_change_notice`, `reset_booking_reminders` |
| 9 | Zdjęcia | Zdjęcia zapisywały się osobnym wywołaniem: przy błędzie zostawała promocja bez zdjęć, a ponowny zapis tworzył drugą. | klucz `photos` w tym samym zapisie |
| 10 | Zdjęcia | Tekst wpisany w czasie wysyłania zdjęcia znikał. | stan aktualizowany funkcyjnie, „Zapisz” czeka na wysyłkę |
| 11 | Wydarzenia | Zmiana rodzaju w nowym wydarzeniu zostawiała opis, cenę i zdjęcia poprzedniego rodzaju. | podpowiedzi się podmieniają, wpisany tekst zostaje |

### Drobne
- Promocja dla grupy, np. 100 zł na 3 osoby, kosztowała 99,99 zł. Teraz równo 100 zł.
- Wieczór z wydarzeniem był do wyboru w promocji, a baza go odrzucała. Przeniesienie rezerwacji na taki wieczór też jest teraz blokowane.
- Promocja z samym wieczorem nie pytała o przeciwwskazania.
- Promocja, której wszystkie wybrane wieczory minęły, dalej była „aktywna”.
- Minione wydarzenie z rodzajem w archiwum nie dało się poprawić.
- Nieistniejąca data (31 lutego) dawała angielski błąd bazy.
- Nieużywane zdjęcia zostawały w koszu. Teraz sprząta je aplikacja właściciela (`admin_unused_photos`, po dobie).
- Teksty z bazy mówiły „Ławka”, aplikacja „Forum”. Teraz wszędzie „Forum”.
- Migracja `0040_app_users` była tylko na żywej bazie. Dopisana do repo.

## Sprawdzone i poprawne
- 25 podmienianych funkcji na żywej bazie ma tę samą logikę co pliki w repo (4 różnią się tylko komentarzami).
- `admin_save_event` z 0047 względem 0007: walidacje, zasób i limit bez regresji.
- `dukat_earn`: uprawnienia i inne rodzaje wpisów bez zmian. Funkcje wewnętrzne nie są dostępne z API.
- Zasady Storage: do `site/` zapisuje tylko właściciel.
- Równoległość: promocja z limitem 3 i 12 prób naraz → 3; dukaty 500 i 10 × 100 → 5; bon 200 zł i 10 × 50 → 4; karnet na 5 wejść i 10 prób → 5.

## Testy
- SQL: cała paczka bez błędów w kodzie. Nowy plik `audit_fixes.sql` 58 ok. Jeden znany wyjątek: `app_api.sql` „duplikat nazwy” (lokalna baza ma `--locale=C`).
- Testy równoległe w `run_local.sh` na Windowsie nadal dają złe liczby przez pętlę powłoki; te same przypadki uruchomione inaczej przechodzą (wyżej).
- Aplikacja: `tsc` czysto, 15 plików testów JS przechodzi, paczki Android, iOS i web się budują.
- Przeklikane w Chrome (rozmiar Pixel 7, lokalna baza): forum, promocje, rezerwacja i odwołanie pakietu, rodzaje wydarzeń, wydarzenie i powielanie, powiadomienia, skrzynka klienta.

## Czego nie sprawdzono
- Prawdziwy telefon. W szczególności wysyłanie zdjęć z galerii i powiadomienia push.

## Do decyzji Pawła
- Cała cena pakietu jest przy masażu, więc utarg i dukaty idą do masażysty, także za część z sauną.

## Wdrożenie (zrobione 17.12.2026 w tej kolejności)
Na żywo wgrano krótszą wersję migracji 0049–0051 (same różnice, `pg_get_functiondef` + zamiana), z wynikiem identycznym jak pliki w repo (porównane sumy 34 funkcji i uprawnienia).
1. Migracje `0049`, `0050`, `0051` na żywą bazę (stara aplikacja działa z nową bazą).
2. Security Advisor i porównanie sum funkcji.
3. Aktualizacja OTA na telefony (nowa aplikacja potrzebuje nowej bazy).
