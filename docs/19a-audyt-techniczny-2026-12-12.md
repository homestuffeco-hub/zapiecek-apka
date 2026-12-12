# Audyt techniczny przed testami — 12.12.2026

Wersja dla ludzi: `docs/19-audyt-2026-12-12.md`.

Wg `docs/18-audyt-przed-testami.md`. Gałąź `ccr-d0b507ca-i280vq`.

**Werdykt: MOŻNA DAWAĆ testerom i Pawłowi** (z uwagami niżej — żadna nie blokuje testów).

## Wyniki

| Obszar | Wynik | Szczegóły |
|---|---|---|
| A1 Kompilacja (`npm ci`, `tsc`) | OK | czysto |
| A2 Testy jednostkowe (14 plików) | OK | backend 19, catalog 20, slots 15, sauna 31, owner 16, content 12, push 16, vouchers 40, passes 32, voucher-pay 10, loyalty 51, theme 8, rental 17, version 13 |
| A3 send-sms / calendar-sync | OK | 11 OK / 14 OK |
| A4 Paczki `expo export` android + web | OK | budują się |
| A5 Testy bazy (`run_local.sh`, PostgreSQL 16) | OK | wszystkie pliki 0 FAIL; równoległe: bon 4/4, karnet 5/5, sauna 23/23, dukaty 5/5 |
| A6 Sekrety w repo | OK | nic tajnego (tylko jawny klucz publishable i `google-services.json`) |
| B Ekrany (Playwright 390×844) | OK | 12 ekranów, polskie znaki, bez poziomego przewijania; błędy w konsoli tylko z braku sieci w kontenerze |
| C1 Security Advisor | OK | te same rodzaje uwag co wcześniej (publiczne funkcje API — celowe; „leaked password protection” — opcja płatnego planu) |
| C2 Logowanie | OK | `app_login_options()` = `{"hidden": ["facebook","phone"]}`; Auth: google true, email true (facebook true, ale ukryty w aplikacji) |
| C3 Kopia nocna | OK | `zapiecek-baza-2026-12-12.json.gz` 02:23 UTC, status ok, SHA-256 zgodne |
| C4 Cron | OK | push, calendar, backup, backup-check, sms — aktywne |
| C5 RLS | OK | każda tabela public ma RLS |
| C6 Konta | OK | zaproszenia: saunazapiecek@ i homestuffeco@; 1 konto (Google, homestuffeco = admin); **Paweł jeszcze się nie logował** |
| C7 Dane | OK | 0 rezerwacji, 0 śmieci w `net._http_response`, 0 w `sms_log`; masażyści Ania, Siergiej, Darek; 8 tematów Ławki |
| D Strona /pobierz/ | OK | 200; `app-version.json` latest 1.1.0 (sprawdzone z bazy przez pg_net — kontener nie ma dostępu do expo.app) |
| D Ostatnia OTA | OK | `update.yml` SUCCESS 11.12 21:33 (commit 39bb0b5) |
| D Panel dla klienta | OK | zakładka Panel tylko dla admina/masażysty |

## Poprawione w trakcie (drobne, pewne)
- **Ekran logowania:** podpowiedź pod przyciskami mówiła „Nie masz Facebooka ani Google? … numerem telefonu” — a Facebook
  i telefon są ukryte. Teraz tekst wymienia tylko widoczne drogi (`loginHint` w `src/login-ui.tsx`).
  Dwa komunikaty błędów odsyłały do Facebooka/telefonu — teraz do Google.
- **Testy bazy lokalnie nie startowały** (migracje 0034 i 0035 wołały pg_cron bez sprawdzenia, czy jest; atrapa nie miała roli
  `supabase_auth_admin`). Dodane zabezpieczenie jak w 0032 i rola w `tests/auth_shim.sql`. Na żywej bazie bez zmian
  (tam pg_cron jest — zachowanie identyczne; nic nie wgrywane).

## Blokery
Brak.

## Ryzyka — powiedzieć wprost testerom / Pawłowi
- Ceny masaży **przykładowe** (do potwierdzenia przez Pawła); cena wieczoru w saunie **pusta** („cenę podamy wkrótce”).
- Facebook i logowanie telefonem **ukryte** (Meta nie opublikowała; bramka SMS u Pawła pon./wt.).
- Bez internetu ekran logowania pokazuje wszystkie przyciski (aplikacja nie wie, które ukryte) — i tak nic bez sieci nie działa.
- Klucz Firebase Admin do wymiany (fragment był na zrzucie 10.12).
- Brak płatności online (świadomie), brak wielodostępności (przed sprzedażą innym salonom).
- Tylko Android; iPhone nie.

## Po testach
- Wymiana klucza Firebase; Paweł loguje się przez Google na saunazapiecek@ (sprawdzić rolę admin).
- Pełny `tests/e2e.cjs` (nie uruchamiany dziś — wymaga bazy „e2e”).
- Kalendarz Google Pawła i masażystów, bramka SMS, publikacja Meta.
