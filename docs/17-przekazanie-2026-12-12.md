# Przekazanie — 12.12.2026 (nowy wątek, rano)

Czytaj najpierw `CLAUDE.md`, potem ten plik. Gałąź `ccr-d0b507ca-i280vq`, szkic PR #6 (nie zakładaj nowego, obserwuj go).
Budujący (Tomek) jest chory — krótko, konkretnie, rób sam. Dziś **testerzy i Paweł dostają aplikację**.

## 1. Facebook — sprawdź do południa
- Logowanie: od 11.12 wieczorem w aplikacji widać TYLKO **Google i e-mail**. Facebook i telefon są ukryte zdalnie:
  `locations.settings->'login'->'hidden' = ["facebook","phone"]` (migracja `0036_login_options.sql`, funkcja
  `app_login_options()`, aplikacja: `authProviders()` w `mobile/src/backend.ts`). Zmiana działa bez nowej wersji
  (aplikacja czyta to przy uruchomieniu).
- Meta: aplikacja „Sauna Zapiecek” (App ID 1411466367521075, konto Facebook Tomka) jest **nieopublikowana**;
  przycisk „Opublikuj” (developers.facebook.com → Sauna Zapiecek → menu „Opublikuj” → prawy dolny róg) był wyblakły.
  Test Graph API (`me?fields=id,name,email`) zrobiony 11.12 ok. 14:30 — Meta rejestruje do 24 h.
- **Jeśli Tomek do południa kliknie „Opublikuj” (przycisk aktywny):** przywróć Facebooka:
  `update locations set settings = jsonb_set(settings, '{login,hidden}', '["phone"]'::jsonb);`
  i sprawdź `select app_login_options();` → `{"hidden": ["phone"]}`. Telefon zostaje ukryty do spotkania z Pawłem
  (pon./wt. — instalacja bramki SMS, `docs/16-logowanie-sms.md`).
- Gdy przycisk dalej wyblakły — zostaw ukryte; poproś o zrzut karty „Uwierzytelnianie i żądanie danych…” na stronie Opublikuj.

## 2. Audyt przed testami (max 30 min — pilnuj czasu)
Szybka lista, w tej kolejności:
1. Baza (connector): `get_advisors` security + performance — tylko NOWE uwagi; `select backup_check();` (nocna kopia ok);
   `select sms_check();`; `select count(*) from push_tokens where disabled_at is null;`; cron: `select jobname, schedule, active from cron.job;`.
2. Konta: `owner_invites` = saunazapiecek@ i homestuffeco@; czy Paweł już ma konto (`auth.identities` google).
3. Aplikacja: `cd mobile && npm ci && npx tsc --noEmit`; testy jednostkowe (lista w CLAUDE.md, sekcja Testy) — tylko te szybkie;
   `node --experimental-strip-types supabase/tests/send-sms.test.mjs`, `calendar-sync.test.mjs`.
4. Ostatnia aktualizacja OTA (workflow `update.yml`) = SUCCESS; strona https://sauna-zapiecek.expo.app/pobierz/ = 200.
5. Ryzyka do powiedzenia wprost: ceny przykładowe (do potwierdzenia przez Pawła), cena wieczoru w saunie pusta,
   klucz Firebase do wymiany, Facebook/telefon ukryte, płatności online brak (świadomie), wielodostępność brak.
Dokładna lista: `docs/18-audyt-przed-testami.md`; wynik: `docs/19-audyt-2026-12-12.md` + wpis w `docs/HISTORIA-ZMIAN.md`.

## 3. Opis techniczny dla audytora (żargon IT, po polsku)
Plik `docs/20-opis-techniczny.md` + opublikować jako stronę/dokument (Artifact) z linkiem dla audytora. Zawartość:
- Architektura: Expo SDK 58 / React Native / TypeScript / Expo Router (Android APK przez EAS, OTA `expo-updates`,
  runtimeVersion = appVersion), Supabase (PostgreSQL 17, eu-central-1 Frankfurt, RLS na wszystkich tabelach, zapis
  tylko przez funkcje SECURITY DEFINER, pg_cron, pg_net, Vault, Storage, 4 Edge Functions Deno: `calendar-sync`,
  `backup`, `send-sms` + …), Auth (Google OAuth, e-mail/hasło przez funkcję bazy, Facebook, SMS hook), Expo Push + FCM V1,
  Google Calendar przez konto usługi (JWT RS256), hosting www Expo (sauna-zapiecek.expo.app), GitHub (prywatne repo,
  PR #6), kopie: nocny gzip do Storage + co tydzień na Google Drive (SHA-256).
- Gdzie są dane: Supabase projekt `giqiqimtvrnkifsvnvrv` (UE), Storage `media` (publiczne zdjęcia masażystów) i
  `backups` (prywatny), Drive homestuffeco „Sauna Zapiecek — kopie bazy”.
- Statystyki (liczone 11.12 wieczorem — przelicz rano, skrypt python w historii wątku 11.12; bez node_modules):
  aplikacja TS/TSX 134 pliki / ~14 960 linii (74 ekrany w `mobile/app`); testy JS aplikacji 18 plików / ~1 500;
  migracje SQL 36 plików / ~13 080 linii (~61 tabel, ~350 funkcji); testy SQL 30 plików / ~3 630; seedy ~16 900 linii
  (generowane); Edge Functions 5 plików / ~490; testy funkcji 2 / ~300; strona www ~300; dokumentacja 17 plików / ~1 760
  linii + CLAUDE.md. Commity: `git rev-list --count HEAD`.
- Funkcje biznesowe (z CLAUDE.md): rezerwacje masaży (2 gabinety, bufor, dyżury), wieczory w saunie z limitem,
  wydarzenia z biletami, wynajem / sauna na wyłączność z kalkulatorem, bony, karnety, program lojalnościowy Dukaty
  (portfele per masażysta), push z automatami i limitami, forum z moderacją, profil i cennik masażysty, kalendarz Google
  dwustronny, panel właściciela, plan dnia, utarg, opinie, palety kolorów, kopie zapasowe.
- Koszty utrzymania teraz: Supabase Free 0 zł, Expo free 0 zł (kolejki), Google Cloud 0 zł, domena brak (expo.app),
  SMS: 0 zł (telefon Pawła, abonament) / zapas SMSAPI ~0,17 zł/SMS; przy wzroście: Supabase Pro 25 USD/mies.,
  Google Play 25 USD jednorazowo, Apple 99 USD/rok.
- **Wycena wykonania** (ile kosztowałoby zlecenie software house'owi / freelancerom) — PL vs UK vs USA: zrób szybki
  research stawek 2026 (WebSearch, standard) i policz z zakresu (MVP rezerwacyjny + lojalność + push + panel +
  integracje) w osobogodzinach; podaj widełki i założenia. Uczciwie zaznacz, że kod powstał z pomocą AI.

## Testerzy — wiadomość do wysłania (gotowa)
> Cześć! Testujemy aplikację Sauna Zapiecek 🔥
> 1. Pobierz na Androida: https://sauna-zapiecek.expo.app/pobierz/ (telefon zapyta o zgodę na instalację z tego źródła — zezwól).
> 2. Zaloguj się: Konto → „Kontynuuj z Google” albo „Kontynuuj e-mailem” (ustaw własne hasło).
> 3. Klikaj śmiało: rezerwacja masażu, wieczór w saunie, wydarzenia, bony, karnety, Ławka (forum).
>    Ceny są przykładowe, rezerwacje testowe odwołamy.
> 4. Coś nie działa albo dziwnie wygląda? Zrzut ekranu + jedno zdanie, co robiłeś → do Tomka.
> iPhone na razie nie — tylko Android.

## Zaplanowane zadania
- Co niedzielę 04:41 (PL) w wątku 11.12 (`session_01Q6kFHCuQYh5xvv5nVg2hJ6`): kopia bazy na Drive (`trig_01UZBysYY8wasMh1t4swtBca`).
- `trig_01RYHTTtoN9YEVV1UT8WeZLb` — stara wersja w tle, WYŁĄCZONA (sesje w tle nie mają connectorów); usunąć za zgodą Tomka.

## Czeka na ludzi (pon./wt. z Pawłem)
Bramka SMS na telefonie Pawła (`docs/16-logowanie-sms.md`), kalendarz Google Pawła (`docs/13-kalendarz-google.md`),
wymiana klucza Firebase (CLAUDE.md, „Do zrobienia”), Paweł jako drugi administrator aplikacji Meta.
