# Audyt przed oddaniem aplikacji testerom i Pawłowi — 12.12.2026

Dla nowego wątku Claude. Najpierw przeczytaj `CLAUDE.md` i `docs/17-przekazanie-2026-12-12.md`.
Gałąź `ccr-d0b507ca-i280vq` (szkic PR #6 — nie zakładaj nowego). Przed pracą: `git pull origin ccr-d0b507ca-i280vq`.
Budujący (Tomek) jest chory i pracuje z telefonu — pisz krótko, po polsku, prostym językiem.

**Cel:** w ok. 45 minut sprawdzić, czy aplikacja nadaje się do pokazania ludziom dzisiaj, naprawić tylko drobne,
pewne rzeczy i dać jasny werdykt: „można dawać” / „można dawać, ale…” / „nie dawać, bo…”.

## Czego NIE robić (bez zgody Tomka)
- Nie włączaj Facebooka ani telefonu (`locations.settings->'login'->'hidden'` zostaje `["facebook","phone"]`,
  chyba że Tomek napisze, że Meta opublikowała aplikację — wtedy patrz `docs/17`, punkt 1).
- Żadnych migracji kasujących dane, zmian w ustawieniach Auth, publikacji w sklepach, nowego APK.
- Nie wysyłaj powiadomień push do klientów (próby tylko do konta homestuffeco).
- Nie zmieniaj cen ani oferty — to decyzje Pawła (ceny są przykładowe i tak ma zostać na testy).
- Aktualizację OTA (`update.yml`) wysyłaj tylko z poprawką jasnego błędu, po `tsc` i testach; zapisz to w historii.

## A. Kod (kontener)
1. `cd mobile && npm ci && npx tsc --noEmit`
2. Testy jednostkowe: `node --experimental-strip-types --import ./tests/register.mjs tests/<nazwa>.test.mjs`
   dla: backend, catalog, slots, sauna, owner, content, push, vouchers, passes, voucher-pay, loyalty, theme, rental, version
   (oczekiwane wyniki w `CLAUDE.md`, sekcja Testy).
3. `node --experimental-strip-types supabase/tests/send-sms.test.mjs` (11 OK) i `supabase/tests/calendar-sync.test.mjs` (12 OK).
4. `npx expo export --platform android` (czy paczka się buduje).
5. Jeśli starczy czasu: lokalny PostgreSQL i `supabase/tests/run_local.sh` (wskazówki w CLAUDE.md; baza poza scratchpadem,
   np. `/var/tmp/zapiecek-pg`, port 5499). Odnotuj, które testy bazy przeszły.
6. Szybki przegląd bezpieczeństwa repo: `git grep -nIiE "service_role|sb_secret|BEGIN PRIVATE KEY|whsec_|password\s*=" -- . ':!*.md'`
   — nic tajnego nie może być w repo (klucz `sb_publishable_…` i `google-services.json` są jawne z założenia).

## B. Ekrany (Playwright, tryb demo na eksporcie web)
`npx expo export --platform web --output-dir /tmp/web` → serwer statyczny → Playwright (Chromium jest w kontenerze),
telefon 390×844: otwórz Start, Wydarzenia, Wynajem, Masaż (`/rezerwuj`), Blog, Konto, Ławka, Bony, Karnety, Portfel.
Sprawdź: brak błędów w konsoli, brak pustych/ucinanych ekranów, polskie znaki, pasek zakładek mieści się.
Zrób 3–5 zrzutów do `docs/audyt-zrzuty/` (małe PNG) tylko jeśli coś jest nie tak.

## C. Żywa baza (connector Supabase, projekt `giqiqimtvrnkifsvnvrv`) — jeśli connector jest w tym wątku
1. `get_advisors` security i performance — tylko NOWE uwagi w porównaniu z opisem w CLAUDE.md.
2. `select app_login_options();` → `{"hidden": ["facebook", "phone"]}`.
3. `select backup_check();` (nocna kopia 03:23 → status ok) i `select sms_check();`.
4. `select jobname, schedule, active from cron.job;` — zapiecek-push, zapiecek-calendar, zapiecek-backup(-check), zapiecek-sms.
5. RLS: `select relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and not c.relrowsecurity;` → pusto.
6. Konta: `select email from owner_invites;` (saunazapiecek@, homestuffeco@); ile kont i tożsamości (`auth.identities` provider).
7. Dane: czy nie ma śmieci po testach (rezerwacje testowe, `sms_log`, `net._http_response` starsze niż doba),
   cena wieczoru w saunie (pusta = „cenę podamy wkrótce” — OK na testy), widoczne masaże i masażyści (Ania, Siergiej, Darek).
8. Ustawienia Auth przez pg_net: `GET https://giqiqimtvrnkifsvnvrv.supabase.co/auth/v1/settings` z nagłówkiem apikey
   (klucz publishable z `mobile/src/config.ts`) → google true, email true; odpowiedź z `net._http_response` usuń po odczycie.
**Jeśli connectora Supabase tu nie ma** — nie obchodź tego; zapisz „C: do sprawdzenia w wątku z connectorem” i wyślij
listę zapytań w raporcie do wątku-rodzica (send_message do `@parent`).

## D. Gotowość dla ludzi
- Strona https://sauna-zapiecek.expo.app/pobierz/ i plik `app-version.json` (wersja 1.1.0) — przez curl, jeśli sieć pozwala.
- Ostatnia OTA = SUCCESS (connector Expo, jeśli jest: `workflow_list` / `workflow_info`).
- Teksty, które zobaczą testerzy: ekran logowania (tylko Google i e-mail), Start, Konto, „Moje wizyty”.
- Panel właściciela niewidoczny dla zwykłego klienta (zakładka Panel tylko dla admina/masażysty).

## E. Wynik
1. `docs/19-audyt-2026-12-12.md`: tabela „obszar → OK / uwaga / błąd”, lista BLOKERÓW (jeśli są), lista „po testach”,
   werdykt jednym zdaniem. Wpis w `docs/HISTORIA-ZMIAN.md`. Commit + push na `ccr-d0b507ca-i280vq`.
2. Raport do wątku-rodzica: `send_message` z `session_id: "@parent"` — werdykt + blokery w 5–8 linijkach.
3. Dla Tomka: na końcu odpowiedzi 3–5 zdań po polsku, bez żargonu.

## F. Potem (jeśli Tomek poprosi) — opis techniczny dla audytora
Wg `docs/17`, punkt 3 → `docs/20-opis-techniczny.md` (żargon IT, statystyki kodu, architektura, gdzie są dane,
koszty utrzymania, wycena wykonania PL / UK / USA z widełkami i założeniami).
