# Kalendarz Google — jak podłączyć (10.12.2026)

**Co daje:**
- Wizyty z aplikacji same trafiają do Kalendarza Google — Pawła (wszystko) i każdego masażysty (jego masaże) — w ciągu 1–2 minut.
  Odwołanie albo zmiana w aplikacji poprawia kalendarz.
- Zajęte godziny w kalendarzu masażysty (lekarz, urlop, inna praca) **blokują rezerwacje u niego w aplikacji** (sprawdzane co kilka minut).
  Aplikacja bierze tylko godziny — treści wydarzeń nie zapisuje. Wydarzenia oznaczone jako „Dostępny” nie blokują.
- Do kalendarza Pawła osobno do włączenia/wyłączenia: masaże, wieczory w saunie (z liczbą gości), wydarzenia (z liczbą miejsc), wynajmy.
- **W kalendarzu nie ma uwag klientów ani informacji o zdrowiu** — zostają w aplikacji (Plan dnia).

**Jak to działa w środku:** Google ma „robota” (konto usługi) dla aplikacji. Paweł i masażyści **udostępniają mu swój kalendarz**
tak, jak udostępnia się kalendarz drugiej osobie. Bez logowania do Google w aplikacji i bez weryfikacji przez Google.

---

## Krok 1 — budujący (raz, ok. 10 minut, na komputerze)

Google Cloud, projekt **Sauna Zapiecek** (konto saunazapiecek@gmail.com — to samo, co przy logowaniu przez Google).

1. **Włącz Kalendarz:** menu ☰ → **Interfejsy API i usługi → Biblioteka** → wpisz „Google Calendar API” → **Włącz**.
2. **Utwórz robota:** menu ☰ → **Administracja i uprawnienia (IAM) → Konta usługi** → **+ Utwórz konto usługi**
   - nazwa: `zapiecek-kalendarz` → **Utwórz i kontynuuj** → rolę pomiń → **Gotowe**.
3. **Klucz robota:** kliknij nowe konto usługi → zakładka **Klucze** → **Dodaj klucz → Utwórz nowy klucz → JSON → Utwórz**.
   Pobierze się plik `.json`. **To tajny klucz — nie wysyłaj go nikomu, także do czatu.**
4. **Wklej klucz do Supabase:** Claude wyświetli okienko do wpisania sekretu `GOOGLE_SA_KEY` (albo: Supabase → projekt
   sauna-zapiecek → **Edge Functions → Secrets** → nazwa `GOOGLE_SA_KEY`, wartość = **cała zawartość** pliku `.json`).
5. Usuń pobrany plik `.json` z komputera (i z Kosza).

Po minucie w aplikacji (**Panel → Kalendarz Google**) pojawi się **adres robota** (kończy się na `iam.gserviceaccount.com`).

## Krok 2 — Paweł (1 minuta, na komputerze)

1. **calendar.google.com** → koło zębate → **Ustawienia** → po lewej wybierz kalendarz.
   - Najlepiej osobny kalendarz: po lewej **„+” przy „Inne kalendarze” → Utwórz nowy kalendarz** → nazwa „Sauna Zapiecek”.
     Łatwo go wtedy ukryć jednym kliknięciem, a prywatny kalendarz zostaje czysty.
2. **Udostępnij określonym osobom lub grupom → + Dodaj osoby i grupy** → wklej adres robota →
   uprawnienie **„Wprowadzanie zmian w wydarzeniach”** → **Wyślij**.
3. W aplikacji: **Panel → Kalendarz Google → Adres kalendarza**:
   - kalendarz główny = Gmail Pawła,
   - osobny kalendarz = **Ustawienia kalendarza → „Integracja kalendarza” → „Identyfikator kalendarza”** (kończy się na `@group.calendar.google.com`).
   → **Zapisz**. Po 1–2 minutach: **„Działa”**.

## Krok 3 — każdy masażysta (1 minuta)

To samo co krok 2, ale ze swoim kalendarzem (zwykle głównym — wtedy jego prywatne „zajęte” blokują rezerwacje).
W aplikacji: **Panel → Mój kalendarz Google** → swój Gmail → **Zapisz**. Paweł może też wpisać adres za masażystę w swoim panelu.

---

## Gdy coś nie działa

| Stan w aplikacji | Co zrobić |
|---|---|
| „Robot Google jeszcze nie jest podłączony” | Krok 1 niezrobiony albo klucz źle wklejony (cała zawartość pliku, z klamrami `{ }`). |
| „Brak dostępu — udostępnij go adresowi robota” | Kalendarz nie jest udostępniony robotowi albo adres kalendarza jest inny niż wpisany. |
| „Robot nie ma prawa zapisu” | Przy udostępnianiu wybrano „Wyświetlanie” — zmień na **„Wprowadzanie zmian w wydarzeniach”**. |
| „Brak klucza Google w funkcji serwerowej” | Krok 1, punkt 4. |
| Wpisy nie znikają po odłączeniu | Robot stracił dostęp wcześniej niż wpisy zostały usunięte — usuń je ręcznie (mają dopisek „Wpis z aplikacji Sauna Zapiecek”). |

**Zmiany rób w aplikacji, nie w Google** — wizyta przesunięta w kalendarzu Google nie przesunie się w aplikacji (aplikacja i tak
nadpisze ją przy następnej zmianie). Prywatne wydarzenia masażysty w Google są dla aplikacji tylko „zajętymi godzinami”.

## Technicznie (dla Claude)
Migracja `0032_google_calendar.sql`, funkcja `supabase/functions/calendar-sync` (Edge Function, `verify_jwt = false`),
sekret funkcji `GOOGLE_SA_KEY`, sekret bazy w Vault `calendar_sync_secret` (sprawdzany przez `calendar_check_secret`),
pg_cron `zapiecek-calendar` co minutę → `calendar_tick()`. Testy: `supabase/tests/google_calendar.sql`,
`supabase/tests/calendar-sync.test.mjs`.
