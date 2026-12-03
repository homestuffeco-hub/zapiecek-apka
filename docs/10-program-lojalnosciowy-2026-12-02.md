# Program lojalnościowy „Dukaty” (02–03.12.2026)

Migracja `supabase/migrations/0021_loyalty.sql`, wgrana na żywą bazę 03.12.2026 za zgodą właściciela.
Wgrana w 4 częściach (`0021_loyalty_part1` … `part4` w historii migracji Supabase), bo pierwsza próba w jednym kawałku
zerwała połączenie z connectorem. Plik w repozytorium jest jeden.
Testy: `supabase/tests/loyalty.sql` (88 ok, sprawdzone celowymi błędami) i 5 równoległych płatności dukatami z salda 500
(przechodzi dokładnie 5). Dalej `mobile/tests/loyalty.test.mjs` (45 OK) oraz `mobile/tests/e2e.cjs` (preview 81, demo 19, live 7).
Po wgraniu sumy kontrolne definicji wszystkich 50 funkcji z 0021 na żywej bazie są identyczne z lokalnymi.
Dostęp gościa i zalogowanego do tych funkcji też jest identyczny.

## Decyzje właściciela (02.12.2026)

| Pytanie | Decyzja |
|---|---|
| Ile wart jest dukat? | 1 zł zapłacony na miejscu = 1 dukat. **100 dukatów = 10 zł** rabatu. |
| Karta wizyt osobno dla masażu i sauny? | **Razem** — jedna karta. |
| Dukaty czy karta wizyt? | **Oba.** Karta: **7 opłaconych wizyt, 8. gratis** (bon „Wizyta gratis” do 100 zł). |
| Czy dukaty wygasają? | **Tak, po 12 miesiącach** (najstarsze wydawane najpierw, przypomnienie 30 dni wcześniej). |
| Polecenia, urodziny, powitanie? | **Tak — kwoty ustawia admin ręcznie** w Panelu. |
| Sezony | Kampanie ustawiane przez właściciela: martwy sezon hojniej (np. ×2, karta 5), zima zwykłe zasady. |

Wszystkie liczby są ustawieniami (`locations.settings->'loyalty'`), nie stałymi w kodzie. Właściciel zmienia je w
Panel → Program lojalnościowy.

## Jak to działa (technicznie)

- **Rozliczenie wizyty = jedyny moment nagrody.** `admin_settle_booking(rezerwacja, kwota, sposób)` z Planu dnia albo listy gości.
  Zapisuje `bookings.paid_amount / paid_with / settled_at / settled_by`. Dopiero wtedy przyznaje dukaty
  (`floor(kwota × earnPerZloty × mnożnik kampanii)`) i pieczątkę. Rezerwacja + odwołanie nigdy nie daje nagrody.
  `admin_unsettle_booking` cofa rozliczenie razem z nagrodami.
- **Pieczątka:** wizyta w `stampKinds` (domyślnie masaż + sauna). Musi być opłacona: kwota > 0 albo bon podarunkowy.
  Pieczątki nie ma za wizytę z karnetu (karnet to już rabat) ani za wizytę opłaconą nagrodą z karty.
  Komplet daje bon `source = 'reward'` w Moich bonach (`loyalty_check_card`) i powiadomienie.
- **Portfel:** `dukat_entries` to partie z ważnością (`remaining`, `expires_on`).
  Wydawanie zdejmuje najpierw te, które najwcześniej tracą ważność (`dukat_spend_parts` pamięta, z których partii).
  Odwołana wizyta oddaje dukaty (`dukat_unspend`). Cofnięcie przyznanej partii, gdy część już wydano, zdejmuje brakującą
  kwotę z innych partii (wpis `reversal`). Czego nie da się zdjąć, zapisuje się w `shortfall` i nie wraca przy zwrocie.
- **Płacenie dukatami:** `pay_booking_with_dukaty(rezerwacja, ile)` — od 100 dukatów, najwyżej 50% ceny i nie więcej niż
  zostało do zapłaty. Wymaga konta i ceny wizyty. Nie działa przy karnecie, po rozliczeniu ani po wizycie.
  Blokada `pg_advisory_xact_lock` na klienta (równoległe płatności nie zejdą poniżej zera).
  `unpay_booking_dukaty` zwraca dukaty przed wizytą. Bon na usługę nie łączy się z dukatami.
  Bon na kwotę liczy się od ceny po rabacie.
- **Zakupy w aplikacji:** opłacony bon (kupujący) albo karnet (właściciel karnetu) daje dukaty za kwotę.
  Anulowanie cofa te dukaty (wyzwalacze `vouchers_loyalty`, `passes_loyalty`).
- **Kampanie:** `loyalty_campaigns` — od–do, mnożnik (×1–×5 co 0,5), opcjonalnie dni tygodnia i godziny (liczy się godzina
  rozpoczęcia wizyty), krótsza karta. Kilka naraz → wygrywa najkorzystniejsza dla klienta (największy mnożnik,
  najmniejsza karta). Gdy karta się skraca, każdy z kompletem dostaje nagrodę od razu (przy zapisie i w `loyalty_run`).
- **Powitanie:** wyzwalacz `profiles_loyalty`, domyślnie 50 dukatów. Owinięty w obsługę błędów — nigdy nie blokuje założenia konta.
  Kod polecający z rejestracji trafia w metadanych `ref`.
- **Polecenia:** `claim_referral(kod)` — w ciągu 30 dni od założenia konta i przed pierwszą opłaconą wizytą.
  Limit 10 nieudanych prób na godzinę. Nagrody (domyślnie 100 + 100) przy **pierwszej opłaconej wizycie poleconego**.
  Polecający dostaje najwyżej 10 nagród w 30 dni.
- **Urodziny:** `set_my_birth_date` — klient wpisuje datę raz. Dukaty w dniu urodzin, raz w roku.
  29 lutego → 28 lutego w roku nieprzestępnym.
- **Automat** `loyalty_run()` w `push_tick` (co 2 min):
  1. przepadłe dukaty;
  2. przypomnienie „Dukaty wkrótce przepadną” (raz na 30 dni);
  3. urodziny;
  4. nagrody po skróceniu karty.

  Powiadomienia tylko 9–21.
- **Utarg:** `admin_revenue(od, do)` — rozliczone wizyty po dacie rozliczenia (sposób płatności, rodzaj wizyty),
  sprzedane bony i karnety, rabat z dukatów, liczba nierozliczonych wizyt po terminie.
  Plan dnia ma linijkę „Utarg dnia”.
- **Bezpieczeństwo:** 4 nowe tabele mają RLS bez reguł i aplikacja nie ma do nich prawa zapisu — wszystko idzie przez funkcje.
  Funkcje wewnętrzne (`dukat_earn`, `dukat_spend`, `loyalty_run`…) nie są dostępne z API.
  Właściciel: `assert_owner()` jako pierwsze polecenie każdej funkcji `admin_*`.
  Klient widzi tylko swój portfel (`app_my_wallet`, bez logowania — same zasady i kampanie).
- **Dukaty nigdy nie zamieniają się na gotówkę.** Nagrody nie są powiązane z opiniami Google (zasady Google zabraniają nagradzania opinii).

## Aplikacja

- Klient:
  - `app/portfel.tsx` „Mój portfel”: saldo, co traci ważność, kampanie, karta wizyt, kod polecający (wyślij / wpisz kod znajomego), urodziny, zasady, historia;
  - karta portfela na Start i w Koncie;
  - w Moich wizytach „💰 Zapłać dukatami” i „Nie płać dukatami”;
  - po rezerwacji pytanie „Zapłacić dukatami?”, gdy nie ma pasującego bonu (`src/dukaty-pay.ts`);
  - kod polecający przy rejestracji.
- Właściciel:
  - przycisk „Rozlicz” w Planie dnia (masaże) i na listach gości (sauna, wydarzenia) → `app/admin/rozlicz.tsx` (kwota podpowiedziana, gotówka / karta / BLIK / przelew / inaczej, „Cofnij rozliczenie”);
  - Panel → **Program lojalnościowy** `app/admin/lojalnosc.tsx`: utarg (dziś / 7 dni / miesiąc), dukaty w obiegu, kampanie, wyszukiwarka klienta, wszystkie zasady z suwakami, „Przywróć zalecane”;
  - `app/admin/kampania.tsx`: gotowe szablony „Martwy sezon”, „Happy hours w tygodniu”, „Weekend ×1,5”, „Krótsza karta”, podgląd „Klienci zobaczą”, po zapisie gotowe powiadomienie push z przyciskiem do portfela;
  - `app/admin/klient.tsx`: portfel klienta, ± pieczątka, ± dukaty z powodem (klient widzi powód w historii).
- Stan: `src/loyalty.ts` (tryby live / preview / demo jak reszta), widoki `src/loyalty-ui.tsx`.

## Instrukcja dla właściciela (prosto)

1. **Po każdej wizycie dotknij „Rozlicz”.** Znajdziesz go w Planie dnia albo na liście gości wieczoru.
   Kwota jest podpowiedziana (cena minus bon i dukaty). Zaznacz, jak klient zapłacił, i gotowe.
   Klient od razu dostaje dukaty, pieczątkę i powiadomienie, a kwota wchodzi do utargu.
   Gość bez konta w aplikacji? Kwota wchodzi do utargu, dukatów nie dostaje — zaproś go do aplikacji.
2. **Pomyłka przy rozliczeniu?** Otwórz wizytę jeszcze raz → „Cofnij rozliczenie” → rozlicz ponownie.
3. **Martwy sezon?** Panel → Program lojalnościowy → „+ Nowa kampania” → dotknij „Martwy sezon” → Zapisz.
   Aplikacja od razu przygotuje powiadomienie do klientów — przeczytaj i wyślij.
4. **Prezent albo przeprosiny dla klienta:** Program lojalnościowy → Portfel klienta → wpisz imię →
   „Dodaj” dukaty z powodem (klient go zobaczy). Pieczątkę za wizytę sprzed aplikacji dodasz tam samo.
5. **Zmiana zasad** (ile wart dukat, ile wizyt na karcie, ile za polecenie, urodziny, powitanie) —
   Program lojalnościowy → Zasady programu → Zapisz. Działa od razu; zebrane dukaty klientów zostają.
6. Co odpowiedzieć klientowi:
   - „Ile mam dukatów?” — w aplikacji: Start albo Konto → Mój portfel.
   - „Jak zapłacić dukatami?” — w Moich wizytach przycisk „Zapłać dukatami” (od 100 dukatów, do połowy ceny).
   - „Czy dukaty przepadają?” — po 12 miesiącach. Aplikacja przypomni 30 dni wcześniej.
