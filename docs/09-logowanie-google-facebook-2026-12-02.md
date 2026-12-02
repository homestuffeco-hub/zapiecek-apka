# Logowanie: Google, Facebook, kod z e-maila, „Nie pamiętam hasła” — 02.12.2026

## Co jest w aplikacji (kod gotowy)
- **Kontynuuj z Google / Kontynuuj z Facebookiem** (`signInWithProvider` w `mobile/src/backend.ts`). Działa tak: przeglądarka logowania → powrót do aplikacji przez `saunazapiecek://auth-callback` (PKCE) → sesja. Przyciski pokazują się **same**, gdy dany dostawca zostanie włączony w Supabase: aplikacja czyta publiczne `/auth/v1/settings`.
- **Zaloguj kodem z e-maila — bez hasła** (`sendEmailCode` / `verifyEmailCode`). Konto zakłada się samo przy pierwszym logowaniu.
- **Nie pamiętam hasła** (`sendPasswordReset` / `resetPasswordWithCode`): kod z e-maila → nowe hasło, bez otwierania linków.
- **Potwierdzenie nowego konta kodem**: wpisuje się kod z e-maila zamiast klikać link, który dziś prowadzi na stronę z błędem.
- **Konto → Ustaw / zmień hasło**, np. dla osób logujących się przez Google.
- Ekran powrotu `app/auth-callback.tsx` obsługuje też kliknięty link z e-maila.
- Nowe konto z Google/Facebooka dostaje imię i nazwisko z profilu (`full_name`). Zgody marketingowe mają ustawienia domyślne, czyli włączone (decyzja właściciela).
- Zaproszenie właściciela działa także z Google: adres z Google jest od razu potwierdzony.

## Co trzeba włączyć w panelu Supabase (connector tego nie umie)
Projekt `sauna-zapiecek` → **Authentication**.

### 1. URL Configuration (2 min)
- **Site URL:** `saunazapiecek://auth-callback`
- **Redirect URLs** — dodaj:
  - `saunazapiecek://auth-callback`
  - `saunazapiecek://**`
  - `exp://**` (podgląd w Expo Go)

### 2. Email Templates (5 min) — kod w treści maila
W każdym z trzech szablonów wklej treść poniżej. Najważniejsze jest `{{ .Token }}`, czyli kod.

**Confirm signup** — temat: `Sauna Zapiecek — potwierdź konto`
```html
<h2>Witaj w Saunie Zapiecek!</h2>
<p>Twój kod: <strong style="font-size:24px;letter-spacing:4px">{{ .Token }}</strong></p>
<p>Wpisz go w aplikacji. Możesz też kliknąć: <a href="{{ .ConfirmationURL }}">potwierdzam konto</a>.</p>
```

**Magic Link** — temat: `Sauna Zapiecek — kod logowania`
```html
<h2>Logowanie do Sauny Zapiecek</h2>
<p>Twój kod: <strong style="font-size:24px;letter-spacing:4px">{{ .Token }}</strong></p>
<p>Wpisz go w aplikacji. Kod jest ważny 1 godzinę. Jeśli to nie Ty — zignoruj tę wiadomość.</p>
```

**Reset Password** — temat: `Sauna Zapiecek — nowe hasło`
```html
<h2>Ustaw nowe hasło</h2>
<p>Twój kod: <strong style="font-size:24px;letter-spacing:4px">{{ .Token }}</strong></p>
<p>Wpisz go w aplikacji (Konto → Nie pamiętam hasła). Jeśli to nie Ty — zignoruj tę wiadomość.</p>
```

### 3. Google (ok. 15 min)
1. https://console.cloud.google.com → nowy projekt „Sauna Zapiecek”.
2. **APIs & Services → OAuth consent screen**:
   - typ External;
   - nazwa „Sauna Zapiecek”;
   - e-mail kontaktowy;
   - zakresy: tylko `email`, `profile`, `openid`, czyli bez weryfikacji Google;
   - **Publish app** (inaczej zalogują się tylko testerzy).
3. **Credentials → Create credentials → OAuth client ID → Web application**:
   - Authorized redirect URI: `https://giqiqimtvrnkifsvnvrv.supabase.co/auth/v1/callback`
4. Skopiuj **Client ID** i **Client Secret** i wklej je w Supabase: Authentication → **Sign In / Providers → Google** → Enable.

> Kalendarz Google, czyli punkt 3 planu, to osobna zgoda z weryfikacją. Logowanie jej nie potrzebuje.

### 4. Facebook (ok. 15 min)
1. https://developers.facebook.com → **Create app**. Typ: „Authenticate and request data from users with Facebook Login”.
2. **Facebook Login → Settings → Valid OAuth Redirect URIs:**
   `https://giqiqimtvrnkifsvnvrv.supabase.co/auth/v1/callback`
3. **App settings → Basic**:
   - Privacy Policy URL;
   - User data deletion: instrukcja „Konto → Usuń konto w aplikacji”;
   - kategoria aplikacji.
4. Przełącz aplikację na **Live**. Uprawnienia `email` i `public_profile` są dostępne od razu, bez przeglądu.
5. Skopiuj **App ID** i **App Secret** i wklej je w Supabase: **Providers → Facebook** → Enable.

> Konto na Facebooku założone tylko na numer telefonu nie ma e-maila. Aplikacja wtedy podpowiada logowanie przez Google albo e-mailem.

## iPhone (później)
Apple wymaga „Zaloguj się z Apple”, jeśli aplikacja ma logowanie Google/Facebook (wytyczna 4.8). Zrobimy to razem z wersją na iPhone'a, bo potrzebne jest konto Apple Developer.

## Bezpieczeństwo
- PKCE: z przeglądarki wraca jednorazowy kod, a nie tokeny w adresie.
- Adresy powrotu są tylko z listy „Redirect URLs”. Supabase odrzuci każdy inny.
- Limity prób wysyłania kodów i logowania pilnuje Supabase Auth. Aplikacja pokazuje wtedy „Za dużo prób. Odczekaj minutę”.
