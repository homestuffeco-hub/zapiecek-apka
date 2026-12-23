# Płatności online: jak działają i jak je włączyć

Stan na 23.12.2026: gotowe w kodzie, sprawdzone na komputerze i w środowisku testowym PayU. **Nic nie jest jeszcze na żywo.**
Operatorzy: PayU (gotowe), Przelewy24 (następna partia, ten sam szkielet). Obejmuje bony i karnety Zapiecka; bony i karnety masażystów dalej płaci się na miejscu.

## Jak to działa dla klienta

1. Przy bonie albo karnecie wybiera „Zapłać teraz”: BLIK, Google Pay, karta albo inny sposób. Może też jak dotąd wybrać „Na miejscu” albo „Przelewem”.
2. Otwiera się bezpieczna strona PayU. Numeru karty ani kodu BLIK nigdy nie widzi ani nasza aplikacja, ani nasza baza.
3. Po zapłacie wraca do aplikacji. Bon albo karnet uruchamia się sam i przychodzi powiadomienie.
4. Nieopłacone zamówienie „Zapłać teraz” anuluje się samo po 48 godzinach (liczba do zmiany w Panelu).

## Jak to działa dla właściciela

Panel → „Płatności online”:
- **Do wyjaśnienia**: wpłaty, z którymi trzeba coś zrobić (podwójna, po anulowaniu, inna kwota, anulowany opłacony bon). „Oddaj pieniądze” zleca zwrot w PayU, „Załatwione inaczej” tylko zdejmuje wpłatę z listy.
- **Wyłączone / Tylko dla mnie (próba) / Dla wszystkich**. „Dla wszystkich” da się włączyć dopiero przy działających kluczach prawdziwego konta.
- Czas na zapłatę i lista ostatnich wpłat.

Zwrot za opłacony bon albo karnet: otworzyć go w Panelu, anulować, a potem oddać pieniądze w „Do wyjaśnienia”. Aplikacja podpowiada wartość niewykorzystanej części, a kwotę wpisuje właściciel.

Jedną wpłatę oddaje się z jednego miejsca. Kto zaczął zwrot w panelu PayU, oddaje tam także resztę, a w aplikacji wybiera „Załatwione inaczej”. Aplikacja sama dopisze, ile razem oddano.

## Zasady bezpieczeństwa

- O tym, że zapłacono, decyduje wyłącznie odpowiedź PayU na pytanie naszego serwera. Telefon klienta i powiadomienie z PayU są tylko sygnałem, żeby zapytać.
- Kwotę bierze baza z zamówienia, nie telefon.
- Zgubione potwierdzenia sprawdza automat co 5 minut (`zapiecek-payments`).
- Klucze PayU są tylko w Supabase → Edge Functions → Secrets. Nigdy w repo, na Dysku ani w czacie.
- Klucze testowe nie przyjmą zamówienia od zwykłego klienta, nawet gdy płatności są ustawione na „Dla wszystkich”. Przy kluczach testowych prawdziwe wpłaty czekają nietknięte.
- Druga strona płatności za to samo zamówienie otwiera się dopiero, gdy PayU zamknie pierwszą. Gdy wpłata czeka na wyjaśnienie, klient nie zapłaci drugi raz.
- „Dla wszystkich” włącza się w aplikacji na telefonie, nie w podglądzie, bo podgląd nie sprawdzi konta PayU.

## Włączenie krok po kroku

### 1. Konto PayU (robi Paweł, na firmę)
- Rejestracja na payu.pl, dane z `DANE-FIRMY.md`. Aktywacja 29 zł.
- PayU sprawdza stronę sprzedawcy: oferta z cenami, regulamin z danymi firmy, zwroty i reklamacje, polityka prywatności.
- W panelu PayU: sklep i punkt płatności typu **REST API**; włączone metody BLIK, karta i Google Pay; **automatyczny odbiór płatności włączony** (bez niego wpłaty czekają na ręczne przyjęcie, a bon się nie uruchomi).
- Do zapytania w PayU: czy wystarcza sprzedaż w samej aplikacji i czy Google Pay trzeba włączyć osobno.

### 2. Serwer (robi Claude, każdy krok po zgodzie)
1. Kopia bazy (`select public.backup_tick(true)`), potem migracja `0087_online_payments.sql` w częściach do 20 KB na granicach `-- =====`, porównanie md5 funkcji i `get_advisors`.
2. Funkcja `payments` z `supabase/functions/payments`, wdrożona bez sprawdzania JWT (`verify_jwt = false`), bo sama sprawdza każdego, kto ją woła.
3. Strona powrotu `site/platnosc/` opublikowana razem ze stroną www.

### 3. Klucze (wpisuje budujący w Supabase → Edge Functions → Secrets)

| Nazwa | Skąd |
|---|---|
| `PAYU_ENV` | `sandbox` na próby, `production` na żywo |
| `PAYU_POS_ID` | „Id punktu płatności (pos_id)” |
| `PAYU_CLIENT_ID` | „Protokół OAuth – client_id” |
| `PAYU_CLIENT_SECRET` | „Protokół OAuth – client_secret” |
| `PAYU_SECOND_KEY` | „Drugi klucz (MD5)” |

### 4. Próba i start
1. Aktualizacja aplikacji (sama OTA, bez nowego APK).
2. Panel → „Tylko dla mnie (próba)”. Właściciel kupuje najtańszy bon prawdziwym BLIK-iem, sprawdza bon, anuluje go i oddaje sobie pieniądze.
3. Claude sprawdza w dzienniku funkcji, że powiadomienie z PayU dostało odpowiedź 200. Wpis „bad signature” oznacza zły `PAYU_SECOND_KEY`: płatności działają, ale potwierdzenia przychodzą dopiero z automatu co kilka minut.
4. Dopiero potem „Dla wszystkich”.
5. Polityka prywatności: dopisać operatora płatności. Do PayU trafia adres e-mail kupującego, kwota i nazwa zamówienia.
6. Strona `/bony-i-karnety/`, punkt 1: dopisać zapłatę w aplikacji (BLIK, Google Pay, karta przez PayU). Strona `/cennik/` pokaże to sama po włączeniu „Dla wszystkich”.

### Wyłączenie awaryjne
Panel → „Płatności online” → „Wyłączone”. Działa od razu, bez aktualizacji aplikacji. Rozpoczęte płatności dokończą się normalnie, a klient z niezapłaconym zamówieniem może przejść na płatność na miejscu.

## Dla programisty

- Baza: `0087_online_payments.sql` (tabela `online_payments`, ustawienia w `locations.settings->'payments'`). Funkcja: `payments.ts` (logika), `payu.ts` (operator za wspólnym interfejsem `Operator`), `index.ts` (Deno).
- Aplikacja: `src/payments.ts`, `src/pay-ui.tsx`, `src/pay-admin-ui.tsx`, `app/platnosc.tsx`, `app/admin/platnosci.tsx`.
- Testy: `supabase/tests/payments.sql`, `supabase/tests/payments.test.mjs`, `mobile/tests/payments.test.mjs`.
- Stara aplikacja działa z nową bazą, a nowa ze starą (brak `payOnline` = ekrany jak dotąd).
