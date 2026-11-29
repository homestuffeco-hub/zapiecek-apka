# 02 — Specyfikacja produktu (wersja robocza)

Status: szkic do potwierdzenia z właścicielem. Elementy oznaczone ❓ czekają na decyzję (docs/04).

## Role
| Rola | Kto | Co może |
|---|---|---|
| Klient | gość obiektu | rezerwuje, kupuje karnety/vouchery (bez płatności online w v1), dostaje push, czyta aktualności i edukację |
| Właściciel / admin | Ty | wszystko: kalendarz całego obiektu, usługi, ceny, promocje, push, wydarzenia, akceptacja wynajmu, to‑do, raporty |
| Pracownik (własny masażysta, recepcja) | zespół | swój grafik, swoje wizyty, check‑in klientów |
| Zewnętrzny terapeuta / masażysta | najemca gabinetu | rezerwuje pokój na blok godzin, prowadzi swoich klientów ❓, widzi tylko swoje dane |
| Firma / grupa | klient B2B | wysyła zapytanie o wynajem całego obiektu lub strefy |
| Saunamistrz | prowadzący ceremonie | przypisany do wydarzeń |

## Typy rezerwacji
1. **Wizyta** — klient + terapeuta + pokój + usługa (+ dodatki). Np. masaż 60 min.
2. **Sesja saunowa** — slot czasowy z limitem miejsc (np. 3 h, 12 miejsc). Licznik „zostało X miejsc”. Limit zmieniany na konkretny dzień.
3. **Wydarzenie** — noc saunowa, ceremonia zapachowa. Data, limit biletów, prowadzący, opis, zdjęcie. Bilet z QR.
4. **Najem pokoju** — zewnętrzny terapeuta rezerwuje gabinet na blok (np. wt 10–16). Stawka ❓. W jego bloku przyjmuje swoich klientów ❓.
5. **Wynajem całego obiektu / strefy** — na zapytanie → oferta → akceptacja właściciela → blokuje wszystkie zasoby podrzędne. Prywatny wynajem sauny konkuruje z pojedynczymi miejscami („co sprzeda się pierwsze”).
6. **Koszyk** — kilka pozycji w jednej rezerwacji (sauna + masaż + dodatek).

## Funkcje — klient
- Logowanie bez haseł (Apple / Google / kod SMS lub e‑mail)
- Ekran główny: aktualności, najbliższe wydarzenia, promocja dnia, „Twoja następna wizyta”
- Rezerwacja: wybór kategorii → usługa → (terapeuta) → termin → dodatki (upsell) → potwierdzenie
- Rezerwacje dla innej osoby (para, prezent)
- Moje rezerwacje: zmiana, odwołanie wg zasad, dodanie do kalendarza telefonu
- Lista oczekujących przy braku miejsc (auto‑powiadomienie gdy zwolni się miejsce)
- Karnety / pakiety / vouchery (v1: rezerwacja + płatność na miejscu; online później)
- Program lojalnościowy: pieczątki/serie wizyt, „brakuje Ci 2 wizyt do…”
- Edukacja: jak saunować, przeciwwskazania, opisy ceremonii, aromaty, masaże (artykuły + wideo)
- Oświadczenie zdrowotne / regulamin sauny przy pierwszej rezerwacji
- Bilet / wejście z kodem QR
- Powiadomienia push z kategoriami (wydarzenia / promocje / przypomnienia) — klient wybiera
- Opinia po wizycie (4–5★ → zaproszenie do Google; 1–3★ → prywatny feedback do właściciela)
- Polecenie znajomego (kod polecający)
- Konto: zgody RODO, usuń konto, eksport danych

## Funkcje — właściciel / panel
- Kalendarz całego obiektu: widok zasobów (pokoje, sauny) × czas, filtry per osoba
- Zarządzanie: zasoby, usługi, ceny (w tym szczyt / poza szczytem), dodatki, karnety, wydarzenia
- Grafiki pracowników, bloki najmu terapeutów zewnętrznych
- Zapytania B2B o wynajem: skrzynka, oferta, akceptacja
- Komunikacja: aktualności, push do segmentów (np. „byli na nocy saunowej”, „nie byli od 60 dni”), automaty
- Automaty: przypomnienie 24 h i 2 h, „tęsknimy” po X dniach, prośba o opinię, życzenia urodzinowe ❓
- Lista zadań (to‑do) właściciela, z terminami, opcjonalnie powiązana z wydarzeniem
- Check‑in (skan QR)
- Raporty: obłożenie saun, przychód szacunkowy, no‑show, najpopularniejsze usługi
- Synchronizacja z Google Calendar

## Funkcje — zewnętrzny terapeuta
- Własne konto, profil (zdjęcie, opis, specjalizacje) widoczny dla klientów ❓
- Rezerwacja bloku pokoju, podgląd wolnych pokoi
- Kalendarz swoich wizyt, podłączenie własnego Google Calendar (blokowanie zajętych terminów)
- Widzi tylko swoich klientów

## MVP (v1) vs później
**v1:** logowanie, aktualności + push, rezerwacja masażu, rezerwacja sauny (limit miejsc), wydarzenia, przypomnienia, lista oczekujących, panel z kalendarzem + to‑do, Google Calendar, RODO.
**v1.5:** koszyk i upsell, karnety i vouchery (płatne na miejscu), edukacja, opinie, QR check‑in.
**v2:** zewnętrzni terapeuci i najem pokoi, wynajem całego obiektu B2B, lojalność, polecenia, płatności online (Przelewy24/BLIK/Stripe), ceny szczyt/poza szczytem.
(Kolejność v2 do potwierdzenia — jeśli terapeuci zewnętrzni są od razu, model danych musi ich mieć od v1; i tak go projektujemy z nimi.)

## Zasady biznesowe do ustalenia ❓
- Zasady odwołania (np. bezpłatnie do 24 h)
- Czy rezerwacja wymaga akceptacji, czy jest od razu potwierdzona
- Wiek minimalny w saunie, strefa tekstylna / beztekstylna, dni tylko dla kobiet itp.
