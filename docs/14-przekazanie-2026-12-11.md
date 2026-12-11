# Przekazanie pracy — 11.12.2026 (nowy wątek)

Stan na 11.12.2026 rano. Pełny kontekst: `CLAUDE.md` (czytaj w całości), historia: `docs/HISTORIA-ZMIAN.md`.
Gałąź robocza: `ccr-d0b507ca-i280vq`, otwarty szkic PR #6 (nie zakładaj nowego).

## Sprawdź najpierw (niedokończone)
1. **Aktualizacja OTA** — workflow Expo `update.yml`, przebieg `01a26440-5520-7a43-b8d1-ac32b515b454` (commit ff477b4):
   logo na Start i przy logowaniu, Panel przy dużej czcionce, równy pasek zakładek, ekrany Kalendarza Google.
   Poprzednia próba padła (obraz z Node 18) — naprawione `image: latest` w `.eas/workflows/*.yml`.
   Gdy SUCCESS: powiedz budującemu, żeby zamknął i otworzył aplikację 2 razy. Gdy błąd: `workflow_logs`, sekcja CUSTOM.
2. **Strona pobierania** — `site.yml` opublikowany (SUCCESS). Sprawdź przez pg_net odpowiedzi 17 i 18 w `net._http_response`
   (GET `https://sauna-zapiecek.expo.app/pobierz/` i `/app-version.json` → 200, wersja 1.1.0), potem je usuń.
3. **Powiadomienia** — w `push_tokens` jest 1 token (budujący zainstalował 1.1 i się zalogował). Zaproponuj próbne
   powiadomienie (np. `admin_send_push` do siebie / `push_personal`) i sprawdź dostarczenie.

## Co czeka na ludzi
- **Kalendarz Google:** robot działa (`zapiecek-kalendarz@sauna-zapiecek.iam.gserviceaccount.com`, sekret `GOOGLE_SA_KEY`).
  Paweł udostępnia swój kalendarz robotowi i wpisuje go w Panel → Kalendarz Google (`docs/13-kalendarz-google.md`, krok 2);
  masażyści — krok 3. Prowadź klik po kliku, wolno.
- **Wymiana klucza Firebase Admin** (id `16cff8f7…`, fragment był na zrzucie ekranu): nowy klucz w Google Cloud projektu
  `sauna-zapiecek-e5b24` → expo.dev → Credentials → Android → FCM V1 → usuń stary. Budujący nie może wysyłać zrzutów z kluczami.

## Kolejne duże kroki (prośby budującego)
1. Automatyczna kopia bazy na Google Drive („sauna apka/kopie”) — Supabase Free nie ma backupów; zaplanowane zadanie
   z connectorami Supabase + Drive, nocny eksport JSON.
2. **Płatności BLIK i inne** (Przelewy24 / PayU / Tpay / Stripe — porównanie, zaliczki za wynajem i wydarzenia, bony online).
   Usługi fizyczne → bez płatności Google Play.
3. Logowanie Facebook (adresy stron gotowe), WhatsApp, konto Google Play (budujący zakłada; 12 testerów × 14 dni dla konta
   osobistego), zdjęcia i filmy, domena + e-maile, iPhone (PWA / App Store), wielodostępność.

## Uwagi praktyczne
- Budujący pracuje z telefonu i nie jest programistą — krótko, po polsku, rób sam co się da.
- Najpierw odpowiadaj na pytania, potem działaj. Przy komputerze — instrukcje powoli, krok po kroku.
- Pasek zakładek: budujący proponował dwa wiersze — zamiast tego napisy mieszczą się w jednym (zmniejszają się, gdy trzeba).
  Jeśli po aktualizacji nadal mu się nie podoba, wróć do pomysłu dwóch wierszy.

## Stan na koniec 11.12.2026 (przed południem)
- Zrobione: OTA ff477b4 i 2559e88 (Wyloguj na górze Konta) — SUCCESS; próbny push doszedł do Expo i FCM („ok”);
  nocna kopia bazy (0033/0034 + funkcja `backup`, `docs/15-kopia-bazy.md`); wierna kopia na Drive budującego;
  logowanie Facebook: aplikacja Meta „Sauna Zapiecek” (App ID 1411466367521075, konto Facebook budującego),
  email + public_profile, redirect Supabase, polityka/usuwanie danych, ikona; Facebook włączony w Supabase (`external.facebook = true`).
- Facebook NIE jest jeszcze opublikowany w Meta (przycisk szary, API Calls = 0) — po pierwszym próbnym logowaniu
  budującego: Meta → Opublikuj. Do tego czasu przez Facebook wejdą tylko osoby z rolą w aplikacji Meta.
  Potem: dodać Pawła jako drugiego administratora (App roles → Roles). W bazie jeszcze brak tożsamości `facebook`.
- Decyzja budującego: logowanie = Facebook, Google, e-mail. WhatsApp na później.
- Zostało: wymiana klucza Firebase, kopia off-site na Drive (cotygodniowa przez odwołanie do pliku albo OAuth),
  kalendarz z Pawłem, porównanie płatności BLIK, konto Google Play, zdjęcia/filmy, domena i e-maile, iPhone, wielodostępność.
- 11.12 po południu: na telefonie „Aplikacja nieaktywna” (nieopublikowana aplikacja Meta; Chrome prawdopodobnie jako jeden
  z profili/stron budującego). Test w Graph API Explorer (aplikacja Sauna Zapiecek, token użytkownika, `me?fields=id,name,email`)
  → OK, e-mail Facebooka = homestuffeco@gmail.com (to samo co Google → logowanie Facebookiem połączy się z tym samym kontem admina).
  **Następny krok:** po ≤ 24 h Meta → Opublikuj (przycisk powinien być aktywny) → próba w aplikacji.
