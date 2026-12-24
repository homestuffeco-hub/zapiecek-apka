# Logowanie numerem telefonu (SMS z telefonu Zapiecka) — od 11.12.2026

**Jak działa:** klient wpisuje numer → Supabase tworzy kod → funkcja w bazie `auth_send_sms` (Auth Hook „Send SMS”,
typ Postgres) sprawdza numer i limity → wysyła zlecenie do funkcji serwerowej `send-sms` → ta przekazuje SMS do
aplikacji **SMS Gateway for Android** (SMSGate, tryb chmury) na telefonie Pawła → telefon wysyła SMS-a ze swojej karty
(abonament no limit — za kody nie płacimy).

**Decyzja budującego z 23.12.2026: kody wysyła wyłącznie telefon Pawła, bez płatnej usługi.** Gdy telefon jest wyłączony
albo bez internetu, kod czeka najwyżej 5 minut i potem przepada, a klient wchodzi przez Google, Facebooka albo e-mail.
Zapas przez SMSAPI jest w kodzie, ale bez klucza `SMSAPI_TOKEN` nie działa i tak ma zostać.

**Zabezpieczenia:** tylko polskie numery (+48, 9 cyfr) — chroni kartę Pawła przed SMS-ami za granicę / na numery
premium; najwyżej 5 kodów na numer na godzinę, 10 na dobę, 60 wszystkich na godzinę (zmiana: `locations.settings->'sms'`:
`perNumberHour`, `perNumberDay`, `perHour`, `enabled: false` wyłącza); treść kodu nie trafia do naszych tabel;
`sms_log` (numer, stan) kasuje się po 30 dniach. W aplikacji przycisk „Kontynuuj numerem telefonu” jest **na samym dole**
i bez koloru (decyzja 11.12.2026 — najpierw Facebook / Google / e-mail) i pokazuje się dopiero, gdy telefon jest
włączony w Supabase.

Treść SMS-a (bez polskich znaków = 1 SMS): `Sauna Zapiecek - kod logowania: 123456. Nie podawaj go nikomu.`

---

## Do zrobienia (kroki sprawdzone u źródła 23.12.2026)

Zanim ktokolwiek zacznie: wdrożyć funkcję `send-sms` z nowym adresem bramki (`/messages`, część „Technicznie”). Stary adres
autorzy bramki oznaczyli do usunięcia.

### A. Telefon Pawła (Android 6 lub nowszy, ok. 10 min)
Programu **nie ma w Google Play**, instaluje się go z pliku ze strony autorów.
1. Sprawdzić wersję: Ustawienia → Informacje o telefonie → Wersja Androida. Od Androida 15 dochodzą kroki 3 i 5. Paweł ma Androida 16 (stan na 24.12.2026), więc oba go dotyczą.
2. Na telefonie Pawła otworzyć https://github.com/capcom6/android-sms-gateway/releases/tag/v1.80.1 i pobrać **`app-release.apk`**
   (12,9 MB; nie `app-insecure`). Nowsze wydania 1.80.2 i 1.80.3 nie miały 23.12 pliku do pobrania, a 1.80.0 autorzy
   oznaczyli jako zepsute. Skrót SHA-256 tego pliku: `7e0c04a77947483eebc611b05a3607b598b3a685ba501e0110530db636dd3e74`.
3. Zainstalować. Android 15+ może pokazać „Zablokowano szkodliwą aplikację”, bo plik nie jest ze sklepu: „Więcej szczegółów” →
   zainstaluj mimo to. Tylko dla tego jednego pliku, z powyższego adresu.
4. Otworzyć program i zezwolić na wysyłanie SMS-ów i powiadomienia. Dostępu do czytania SMS-ów nie dawać, nie jest potrzebny.
5. Gdy zgoda na SMS-y jest szara (Android 15+): Ustawienia → Aplikacje → SMS Gateway → trzy kropki → **Zezwól na ustawienia
   z ograniczeniami**, potem Uprawnienia → SMS → Zezwól.
6. W programie włączyć **Cloud Server**, na zakładce Home dotknąć **Start Service**, zostawić **Sign Up** i potwierdzić.
   Konto tworzy się samo, bez e-maila.
7. W części **Cloud Server** pokażą się **Username** i **Password**. Nie wysyłać ich na czat ani zdjęciem, tylko wpisać w kroku B.
8. Ustawienia programu → System → wyłączyć optymalizację baterii i włączyć start po włączeniu telefonu.
9. Dwie karty SIM: Settings → Messages → „If SIM number is not specified” → **OS Default**, a w telefonie ustawić kartę do SMS-ów.

### B. Supabase — sekrety (budujący, okno incognito, konto homestuffeco)
Projekt sauna-zapiecek → **Edge Functions → Secrets** → **Add new secret**:
- `SMSGATE_USERNAME` = Username z telefonu
- `SMSGATE_PASSWORD` = Password z telefonu
→ **Save**.

### C. Supabase — włączenie (za zgodą budującego)
1. **Authentication → Auth Hooks → Add hook → Send SMS hook** → typ **Postgres** → schemat `public` →
   funkcja `auth_send_sms` → **Create / Save**.
2. **Authentication → Sign In / Providers → Phone** → **Enable Phone provider** → Save.
   (Gdyby formularz wymagał wybrania dostawcy SMS — zostaw domyślnego; hook i tak go zastępuje.)
3. Limit wszystkich kodów na godzinę zmniejszyć z 60 na 20 (`settings->'sms'->'perHour'`): przy małej liczbie klientów wystarczy,
   a telefon i operator też mają swoje limity.
4. Dopiero po udanej próbie (część D) odkryć przycisk: usunąć `phone` z `settings.login.hidden`.

### D. Sprawdzenie (Claude przez connector)
- `select sms_config_probe();` → w `net._http_response` ma być `"smsgate": true`.
- Próba w aplikacji: Konto → „Kontynuuj numerem telefonu” → numer budującego → SMS z telefonu Pawła → kod → w środku.
- `select sms_check();` — stan ostatnich wysyłek.

## Technicznie
Migracja `0035_sms_login.sql` (`sms_log`, `sms_settings`, `auth_send_sms` — execute tylko `supabase_auth_admin`,
`sms_check` + cron `zapiecek-sms` co 10 min, `sms_config_probe`); funkcja `supabase/functions/send-sms`
(`verify_jwt = false`, sekret bazy jak kalendarz: `x-sync-secret` → `calendar_check_secret`); API SMSGate:
`POST https://api.sms-gate.app/3rdparty/v1/messages` (od 23.12.2026 w kodzie; wcześniej `/message`, do usunięcia u autorów; Basic auth, `{textMessage:{text}, phoneNumbers, ttl, priority}`),
stan `GET …/messages/{id}`, anulowanie `DELETE …/messages/{id}`. Test `supabase/tests/send-sms.test.mjs` 11 OK
(udawany telefon i SMSAPI). Aplikacja: `sendPhoneCode` / `verifyPhoneCode` w `src/backend.ts` (`channel: 'sms'`),
`PhoneForm` w `src/login-ui.tsx`, metoda `phone` (stary zapis `whatsapp` w pamięci logowania zamieniany na `phone`).

**Prywatność bramki** (polityka autorów, 23.12.2026): numer i treść kodu przechodzą przez ich serwer; treść zamieniają na skrót
minutę po wysłaniu, a całość kasują po 30 dniach. Polityka prywatności w `site/` już o tym mówi (dostawca wysyłki SMS).
