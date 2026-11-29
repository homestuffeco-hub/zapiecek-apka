# 05 — Research USA: Mindbody, Boulevard, Mangomint, Vagaro, Zenoti

Data: 29.11.2026. Właściciel pracował wcześniej na Mindbody (sieć salonów kosmetycznych, kilka oddziałów) — to punkt odniesienia jakości.

## Ważne: kod
Mindbody, Boulevard, Mangomint, Vagaro i Zenoti to **zamknięte, komercyjne systemy** — ich kodu nie da się pobrać ani legalnie skopiować. Co możemy wykorzystać:
- **Mindbody Public API v6** (publiczna dokumentacja, 142 endpointy) — dobry **wzorzec modelu danych i nazewnictwa**. Podział na moduły: Appointment, Class, Client, Enrollment, Sale, Site, Staff, Payroll, Cross Site, **Pick A Spot** (wybór konkretnego miejsca), plus Webhooks (powiadomienia o zdarzeniach w czasie zbliżonym do rzeczywistego).
  - Docs: https://developers.mindbodyonline.com/ , webhooks: https://developers.mindbodyonline.com/WebhooksDocumentation
  - Nieoficjalna specyfikacja OpenAPI: https://jentic.com/apis/mindbodyonline.com/mindbodyonline
- Claude Code: przy projektowaniu tabel i RPC przejrzyj nazwy i relacje w Mindbody API (np. `bookableitems`, contracts/memberships, client visits) i zaadaptuj sprawdzone wzorce. **Nie kopiuj kodu SDK** — piszemy własny.

## Mindbody — co warto przenieść
- **Branded app** (aplikacja z logo obiektu): rezerwacja i zakup w kilka kliknięć, push do wszystkich z aplikacją (oferty, wydarzenia, automatyczne „tęsknimy”, odwołania zajęć).
- **Gamifikacja:** kamienie milowe, serie wizyt, „ile brakuje do kolejnego celu”.
- **Marketing oparty na zachowaniu:** każda wiadomość dopasowana do zachowania, statusu i historii klienta.
- **AI Concierge:** odpowiada na SMS-y, umawia wizyty, na nieodebrane połączenie odpisuje SMS-em. → u nas później: asystent AI w aplikacji / na Messengerze.
- **Członkostwa** z ekskluzywnymi benefitami i rabatami.
- **Uprawnienia per rola** — nie każdy pracownik widzi marketing i przychody.
- **Włączanie funkcji etapami** — start od rdzenia, potem marketing/retencja. (Zgodne z naszym MVP.)
- **Wiele lokalizacji** z jednego panelu (ważne, jeśli kiedyś drugi obiekt → model danych z `location_id` od początku).

## Boulevard
- **Precision Scheduling™** — kalendarz układa wizyty tak, by nie było dziur między nimi.
- **Sugerowane dodatki do usług** przy rezerwacji → wyższy paragon (upsell).
- **Bufory na sprzątanie / przygotowanie gabinetu** po usłudze — u nas obowiązkowe (zmiana pościeli, przewietrzenie, olejki).
- Planowanie zasobów (pokoje, sprzęt), check‑in, walk‑in, grupy; aplikacja dla personelu; ceny i czasy zależne od pracownika.
- Automatyczny program poleceń.

## Mangomint
- **Express Booking™** — wysyłasz SMS z linkiem, klient sam uzupełnia dane, akceptuje zasady odwołania, dodaje zdjęcia → rezerwacja gotowa. Link wygasa, żeby nie blokować terminu. **Idealne dla Ciebie, gdy ktoś dzwoni.**
- **Virtual Waiting Room** — klient melduje się z telefonu, terapeuta dostaje powiadomienie, a klient SMS „zapraszamy”.
- **Rezerwacja online bez logowania** (konto zakłada się w tle).
- **Booth‑renter payment routing** — rozliczenia z najemcami stanowisk → wzorzec dla zewnętrznych terapeutów.
- Formularze zintegrowane z rezerwacją, karnety i pakiety, karty podarunkowe, automatyczne ścieżki (flows), kampanie, oferty i rabaty, dwustronny SMS/czat.

## Vagaro
- Karta klienta: zdjęcia, notatki, **alergie**, historia wizyt, wydatki.
- Sklep online: karnety, pakiety, produkty, bony podarunkowe.
- **Formularze przy rezerwacji** (zdjęcia, podpisy, wywiad) — u nas: oświadczenie zdrowotne przed sauną / masażem.
- **Zarządzanie najmem stanowisk (booth rental)**, zajęcia grupowe, zaliczki.
- Wiele lokalizacji współdzielących klientów, formularze i karnety.
- Minus z opinii: dopłaty za podstawowe funkcje (formularze, SMS) — u nas wszystko w jednym.

## Zenoti
- Najważniejsza lekcja: aplikacje z logo obiektu często **nie łapią klientów**, bo logowanie jest niejasne → logowanie musi być banalne.

## Co dopisujemy do naszej specyfikacji (02)
1. Bufory czasu po usłudze per pokój/usługa (sprzątanie, przygotowanie).
2. „Express Booking” — link SMS od właściciela do dokończenia rezerwacji telefonicznej.
3. Wirtualna poczekalnia / check‑in z telefonu + powiadomienie terapeuty.
4. Sugerowane dodatki (upsell) przy każdej usłudze.
5. Karta klienta: alergie, przeciwwskazania, preferencje (siła masażu, olejek), notatki — **dane zdrowotne = szczególna kategoria RODO** (dostęp tylko terapeuta prowadzący + admin, szyfrowanie, zgoda).
6. Formularze/oświadczenia podpisywane w aplikacji przy rezerwacji.
7. Najem gabinetów dla zewnętrznych terapeutów z rozliczeniem (wzorzec booth rental).
8. Gamifikacja: serie wizyt, odznaki, „brakuje Ci X do…”.
9. Uprawnienia per rola + włączanie modułów etapami.
10. `location_id` w modelu danych od początku (przyszłe oddziały).
11. „Pick a spot” — opcjonalnie wybór miejsca na wydarzeniu (np. przy ceremonii).
12. Później: asystent AI odpowiadający klientom (wzór: Mindbody AI Concierge).

## Źródła
- https://www.mindbodyonline.com/business/beauty
- https://www.mindbodyonline.com/business/branded-app
- https://www.mindbodyonline.com/marketing/retention-tools
- https://www.mindbodyonline.com/business/education/blog/studios-salons-spas-customize-mindbody
- https://developers.mindbodyonline.com/WebhooksDocumentation
- https://providers.apievangelist.com/providers/mindbody/
- https://joinblvd.com/salon-software
- https://www.softwareadvice.com/retail/boulevard-profile/
- https://mangomint.com/features/express-booking
- https://www.mangomint.com/features/virtual-waiting-room
- https://www.mangomint.com/solutions/barbershop-software/
- https://apps.apple.com/us/app/vagaro-pro/id346778559
- https://martech.zone/vagaro-booking-payments-pos-directory/
- https://www.zenoti.com/blog/the-new-and-improved-mobile-app-for-your-customers
