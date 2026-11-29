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
