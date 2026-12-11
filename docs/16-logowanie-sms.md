# Logowanie numerem telefonu (SMS z telefonu Zapiecka) — od 11.12.2026

**Jak działa:** klient wpisuje numer → Supabase tworzy kod → funkcja w bazie `auth_send_sms` (Auth Hook „Send SMS”,
typ Postgres) sprawdza numer i limity → wysyła zlecenie do funkcji serwerowej `send-sms` → ta przekazuje SMS do
aplikacji **SMS Gateway for Android** (SMSGate, tryb chmury) na telefonie Pawła → telefon wysyła SMS-a ze swojej karty
(abonament no limit — za kody nie płacimy). Gdy telefon nie odpowie w ok. 12 s, a ustawiony jest zapas `SMSAPI_TOKEN`,
kod idzie płatnie przez SMSAPI.pl (ok. 0,17 zł), a zlecenie w telefonie jest anulowane (bez podwójnego SMS-a).

**Zabezpieczenia:** tylko polskie numery (+48, 9 cyfr) — chroni kartę Pawła przed SMS-ami za granicę / na numery
premium; najwyżej 5 kodów na numer na godzinę, 10 na dobę, 60 wszystkich na godzinę (zmiana: `locations.settings->'sms'`:
`perNumberHour`, `perNumberDay`, `perHour`, `enabled: false` wyłącza); treść kodu nie trafia do naszych tabel;
`sms_log` (numer, stan) kasuje się po 30 dniach. W aplikacji przycisk „Kontynuuj numerem telefonu” jest **na samym dole**
i bez koloru (decyzja 11.12.2026 — najpierw Facebook / Google / e-mail) i pokazuje się dopiero, gdy telefon jest
włączony w Supabase.

Treść SMS-a (bez polskich znaków = 1 SMS): `Sauna Zapiecek - kod logowania: 123456. Nie podawaj go nikomu.`

---

## Do zrobienia (12.12.2026)

### A. Telefon Pawła (Android, ok. 5 min)
1. Google Play → **„SMS Gateway for Android”** (SMSGate, sms-gate.app) → Zainstaluj.
2. Otwórz → zezwól na **wysyłanie SMS-ów** (i powiadomienia).
3. Włącz **Cloud server** (serwer w chmurze) → przełącz aplikację na **Online**.
4. W sekcji Cloud server pokażą się **Username** i **Password** — **nie wysyłaj ich na czat**, tylko przepisz do kroku B.
5. Ustawienia Androida → Aplikacje → SMS Gateway → Bateria → **Bez ograniczeń** (żeby system jej nie usypiał).
   Telefon ma mieć internet (Wi-Fi albo dane).

### B. Supabase — sekrety (budujący, okno incognito, konto homestuffeco)
Projekt sauna-zapiecek → **Edge Functions → Secrets** → **Add new secret**:
- `SMSGATE_USERNAME` = Username z telefonu
- `SMSGATE_PASSWORD` = Password z telefonu
→ **Save**. (Opcjonalnie później zapas: `SMSAPI_TOKEN`, `SMSAPI_FROM`.)

### C. Supabase — włączenie
1. **Authentication → Auth Hooks → Add hook → Send SMS hook** → typ **Postgres** → schemat `public` →
   funkcja `auth_send_sms` → **Create / Save**.
2. **Authentication → Sign In / Providers → Phone** → **Enable Phone provider** → Save.
   (Gdyby formularz wymagał wybrania dostawcy SMS — zostaw domyślnego; hook i tak go zastępuje.)

### D. Sprawdzenie (Claude przez connector)
- `select sms_config_probe();` → w `net._http_response` ma być `"smsgate": true`.
- Próba w aplikacji: Konto → „Kontynuuj numerem telefonu” → numer budującego → SMS z telefonu Pawła → kod → w środku.
- `select sms_check();` — stan ostatnich wysyłek.

## Technicznie
Migracja `0035_sms_login.sql` (`sms_log`, `sms_settings`, `auth_send_sms` — execute tylko `supabase_auth_admin`,
`sms_check` + cron `zapiecek-sms` co 10 min, `sms_config_probe`); funkcja `supabase/functions/send-sms`
(`verify_jwt = false`, sekret bazy jak kalendarz: `x-sync-secret` → `calendar_check_secret`); API SMSGate:
`POST https://api.sms-gate.app/3rdparty/v1/message` (Basic auth, `{textMessage:{text}, phoneNumbers, ttl, priority}`),
stan `GET …/message/{id}`, anulowanie `DELETE …/message/{id}`. Test `supabase/tests/send-sms.test.mjs` 11 OK
(udawany telefon i SMSAPI). Aplikacja: `sendPhoneCode` / `verifyPhoneCode` w `src/backend.ts` (`channel: 'sms'`),
`PhoneForm` w `src/login-ui.tsx`, metoda `phone` (stary zapis `whatsapp` w pamięci logowania zamieniany na `phone`).
