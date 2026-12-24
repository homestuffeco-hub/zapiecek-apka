# Logowanie w aplikacji — ustawienia do zrobienia raz (10.12.2026)

W aplikacji jest jeden ekran logowania. Ty, masażyści i klienci wchodzicie tak samo, jedną z 4 dróg:
**Facebook · Google · WhatsApp · e-mail z hasłem**. Klient nie dostaje żadnych maili potwierdzających i wszystko robi sam.

Każdą drogę trzeba **raz** włączyć na Twoich kontach, bo Facebook, Google i WhatsApp wpuszczają obce aplikacje tylko wtedy, gdy zgodzi się na to właściciel firmy. Dopóki droga nie jest włączona, aplikacja po prostu jej nie pokazuje.

Kolejność:

| Krok | Co daje | Czas | Koszt |
|---|---|---|---|
| ~~1. Supabase: wyłącz potwierdzanie e-maila~~ | **już niepotrzebne** — konto e-mailem zakłada baza (10.12.2026) | — | — |
| 2. Google | „Kontynuuj z Google” + **Twoje konto admina** | ok. 10 min | 0 zł |
| 3. Facebook | „Kontynuuj z Facebookiem” | ok. 15 min | 0 zł |
| 4. Maile do „Nie pamiętam hasła” | klient sam ustawia nowe hasło | ok. 15 min | 0 zł (+ domena, jeśli nie masz) |
| 5. WhatsApp | „Kontynuuj z WhatsAppem” | kilka dni (zatwierdzenie przez Meta) | płatne za każdy kod |

Adres Twojego projektu Supabase: **https://supabase.com/dashboard/project/giqiqimtvrnkifsvnvrv** (wszystkie ustawienia Supabase są pod **Authentication**).

---

## 1. E-mail z hasłem — nic do robienia
Od 10.12.2026 konto e-mailem zakłada sama baza (migracja `0031_password_signup.sql`): klient wpisuje imię, e-mail i hasło
i od razu jest w środku — bez maila i bez przełącznika „Confirm email” w Supabase.

> Projekt aplikacji (`sauna-zapiecek`, organizacja „Paweł”) jest na koncie Supabase **homestuffeco@gmail.com** (ustalone 10.12.2026).
> Stary projekt „saunazapiecek” jest na innym koncie — tam nic nie zmieniamy.

**Adres URL powrotu do aplikacji (dla Google i Facebooka)** — przy kroku 2 wpisz w Supabase w **Authentication → URL Configuration**:
- **Site URL:** `saunazapiecek://auth-callback`
- **Redirect URLs:** `saunazapiecek://auth-callback` oraz `saunazapiecek://**`

---

## 2. Google (ok. 10 minut) — od razu Twoje konto admina

> **10.12.2026 wieczorem — GOOGLE GOTOWY I OPUBLIKOWANY** („W wersji produkcyjnej”): adresy strony wpisane w Elementy marki,
> domena `sauna-zapiecek.expo.app` dodana. Przez Google loguje się każdy klient. Poniżej historia, jak do tego doszliśmy.
>
> **Stan 10.12.2026 — zrobione:** projekt „Sauna Zapiecek” w Google Cloud, klient OAuth „Supabase”, Google włączony w Supabase
> (sprawdzone z bazy: `external.google = true`), adresy powrotu w Supabase ustawione. Aplikacja w Google jest w trybie
> **„Testowanie”** — logować się przez Google mogą tylko **użytkownicy testowi** (dodane 3 Twoje konta, limit 100).
> **Do zrobienia na koniec:** Google pozwala opublikować aplikację dopiero ze stroną główną i polityką prywatności.
> Strona jest gotowa: w **Elementy marki** wpisz
> „Strona główna aplikacji”: `https://sauna-zapiecek.expo.app`,
> „Link do polityki prywatności”: `https://sauna-zapiecek.expo.app/polityka-prywatnosci/`,
> w „Autoryzowane domeny” dodaj `sauna-zapiecek.expo.app` → **Zapisz**, potem **Odbiorcy → Opublikuj aplikację → Potwierdź**.
> **Logo nie wgrywaj** — po wgraniu logo Google wymaga weryfikacji (kilka dni). Dopóki marka nie jest zweryfikowana,
> klient przy logowaniu widzi adres `giqiqimtvrnkifsvnvrv.supabase.co` zamiast nazwy — logowanie działa normalnie.

1. Wejdź na **https://console.cloud.google.com**. Zaloguj się na saunazapiecek@gmail.com i utwórz projekt **Sauna Zapiecek**.
2. Otwórz **Google Auth Platform**, czyli „ekran zgody OAuth”:
   - nazwa aplikacji: **Sauna Zapiecek**;
   - adres e-mail pomocy: Twój Gmail;
   - odbiorcy: **External** (zewnętrzni);
   - dane kontaktowe: Twój Gmail.
3. **Data Access (zakresy):** zostaw tylko `email`, `profile`, `openid`. Przy tych zakresach Google nie wymaga weryfikacji.
4. **Audience:** dotknij **Publish app**, żeby status zmienił się na „In production”.
5. Otwórz **Clients → Create client**, wybierz typ **Web application** i nazwij go „Supabase”.
6. W **Authorized redirect URIs** dodaj: `https://giqiqimtvrnkifsvnvrv.supabase.co/auth/v1/callback`
7. Skopiuj **Client ID** i **Client secret**.
8. W Supabase wejdź w **Authentication → Sign In / Providers → Google**:
   - włącz Google;
   - wklej Client ID i Client secret;
   - zapisz (**Save**).

**Twoje konto admina:** zaloguj się w aplikacji przez **„Kontynuuj z Google”** na **saunazapiecek@gmail.com**. Panel właściciela pojawi się od razu, bo ten adres jest już na liście właścicieli.

> Ważne: konto admina musi zacząć się od Google. Jeśli ktoś wcześniej założy konto e-mailem z hasłem na Twój adres, nie dostanie uprawnień właściciela — to celowe zabezpieczenie. Gdybyś Ty pierwszy wszedł e-mailem, napisz mi, a nadam uprawnienia ręcznie.

---

## 3. Facebook — ustawiony 23.12.2026, ale od 18:15 NIE DZIAŁA (24.12 Facebook pokazuje „Facebook Login is currently unavailable for this app”; dostęp do `email` i `public_profile` jest podniesiony, przyczyna po stronie Meta nieznana)
Tego kroku nie trzeba powtarzać. Opis zostaje na wypadek zakładania aplikacji Meta od nowa.

Aplikacja jest gotowa: przycisk „Kontynuuj z Facebookiem” pojawi się sam, gdy Facebook zostanie włączony w Supabase
(bez nowego APK i bez aktualizacji). Nazwy w panelu Meta podane po polsku / angielsku.

**A. Facebook — developers.facebook.com** (zaloguj się swoim Facebookiem; pierwszy raz: „Zacznij / Get Started”,
potwierdzenie telefonu lub e-maila — to darmowe konto twórcy).
1. **Moje aplikacje → Utwórz aplikację** (My Apps → Create App):
   - nazwa: **Sauna Zapiecek**, e-mail kontaktowy: saunazapiecek@gmail.com;
   - przypadek użycia: **„Uwierzytelniaj i żądaj danych od użytkowników za pomocą Logowania przez Facebooka”**
     (Authenticate and request data from users with Facebook Login);
   - portfolio firmowe: **„Nie chcę teraz łączyć”** (I don't want to connect a business portfolio yet) → **Utwórz**.
2. **Przypadki użycia → Logowanie przez Facebooka → Dostosuj** (Use cases → Facebook Login → Customize):
   - **Uprawnienia:** przy **email** dotknij **Dodaj** (public_profile jest już dodane);
   - **Ustawienia → Prawidłowe identyfikatory URI przekierowania OAuth** (Valid OAuth Redirect URIs):
     `https://giqiqimtvrnkifsvnvrv.supabase.co/auth/v1/callback` → **Zapisz zmiany**.
3. **Ustawienia aplikacji → Podstawowe** (App settings → Basic):
   - **URL polityki prywatności:** `https://sauna-zapiecek.expo.app/polityka-prywatnosci/`;
   - **URL instrukcji usuwania danych** (User data deletion → Data deletion instructions URL):
     `https://sauna-zapiecek.expo.app/usuwanie-danych/`;
   - **Kategoria:** Styl życia (Lifestyle);
   - ikona aplikacji (jeśli wymaga): plik `mobile/assets/images/icon.png` — Claude prześle go do pobrania;
   - **Zapisz zmiany**.
4. **Opublikuj** (Publish — w menu po lewej albo przełącznik „Tryb: Programowanie → Na żywo” u góry).
   Przed publikacją Meta zatwierdza `email` i `public_profile` (weryfikacja firmy, pytania o dane, nagranie ekranu; u nas odpowiedź
   przyszła 23.12 po niecałych dwóch godzinach). Bez publikacji zalogują się tylko osoby z rolą w aplikacji.
   Publikację blokuje wpis **Android** w ustawieniach, dopóki aplikacji nie ma publicznie w Google Play. Wystarczy wpis **Website**:
   `https://sauna-zapiecek.expo.app/`, bo logowanie idzie przez przeglądarkę.
5. W **Ustawienia aplikacji → Podstawowe** skopiuj **Identyfikator aplikacji** (App ID) i **Klucz tajny aplikacji**
   (App Secret → „Pokaż”, Facebook zapyta o hasło). **Klucza tajnego nie wysyłaj do czatu** — tylko wklej w Supabase.

**B. Supabase** (konto homestuffeco@gmail.com, najlepiej w oknie incognito):
**https://supabase.com/dashboard/project/giqiqimtvrnkifsvnvrv/auth/providers** → **Facebook** → włącz →
**Client ID** = App ID, **Client Secret** = App Secret → **Save**.

**C. Sprawdzenie:** Claude sprawdza z bazy, że Facebook jest włączony. Potem w telefonie: zamknij i otwórz aplikację →
Konto → „Kontynuuj z Facebookiem”.

> Konto Facebook założone tylko na numer telefonu nie ma e-maila. Taki klient wejdzie przez WhatsApp albo e-mailem.

---

## 4. Maile do „Nie pamiętam hasła” (ok. 15 minut)
Wbudowana skrzynka Supabase wysyła maile tylko do zespołu projektu, a nie do klientów. Dlatego potrzebna jest darmowa usługa wysyłki.

**Masz własną domenę** (np. saunazapiecek.pl)? Wybierz **Resend** — darmowe 3000 maili miesięcznie.
1. Załóż konto na **https://resend.com** (możesz użyć swojego Gmaila).
2. Otwórz **Domains → Add Domain** i wpisz swoją domenę.
3. Resend pokaże 3 wpisy. Dopisz je u firmy, gdzie masz domenę (zakładka DNS), i wróć do Resend, żeby dotknąć **Verify**.
4. Otwórz **API Keys → Create API Key** z uprawnieniem „Sending access” i skopiuj klucz.
5. W Supabase wejdź w **Authentication → Emails → SMTP Settings**, włącz **Enable custom SMTP** i wpisz:
   - Host: `smtp.resend.com`
   - Port: `465`
   - Username: `resend`
   - Password: klucz z kroku 4
   - Sender email: np. `powiadomienia@twojadomena.pl`
   - Sender name: `Sauna Zapiecek`
6. W Supabase wejdź w **Authentication → Emails → Templates → Reset Password**:
   - temat: `Sauna Zapiecek — nowe hasło`;
   - treść:
     ```html
     <h2>Ustaw nowe hasło</h2>
     <p>Twój kod: <strong style="font-size:24px;letter-spacing:4px">{{ .Token }}</strong></p>
     <p>Wpisz go w aplikacji (Konto → Kontynuuj e-mailem → Nie pamiętam hasła). Jeśli to nie Ty — zignoruj tę wiadomość.</p>
     ```

**Nie masz domeny?** Możesz wysyłać z Gmaila przez **Brevo** (https://brevo.com, darmowe 300 maili dziennie, nadawca saunazapiecek@gmail.com). Część maili może wtedy trafiać do spamu. Napisz mi, którą drogę wybierasz — podam dokładne wartości.

---

## 5. WhatsApp (najdłuższe — zostawmy na koniec)
Logowanie kodem w WhatsAppie wymaga konta **Twilio** (firma, która wysyła te wiadomości) i numeru nadawcy WhatsApp zatwierdzonego przez Meta.
- Zatwierdzenie trwa od kilku dni.
- **Każdy wysłany kod kosztuje** — grosze, ale płaci się za każde logowanie.

Kiedy zechcesz, przeprowadzę Cię przez to krok po kroku. Do tego czasu przycisk WhatsApp jest w aplikacji ukryty.

---

## Masażyści
Masażysta loguje się w aplikacji jak klient, dowolną z 4 dróg. Potem w **Panel → Masażyści → (osoba) → Konto do logowania** wpisujesz e-mail jego konta albo numer telefonu, jeśli wchodzi przez WhatsApp. Od razu ma swój Panel.

## Co jest w aplikacji (dla porządku)
- Klient zakłada konto jedną z 4 dróg i od razu jest w środku. Konto z WhatsAppa raz pyta o imię.
- Aplikacja pamięta, którą drogą ktoś logował się na tym telefonie:
  - przed wejściem inną drogą ostrzega: „Ostatnio logowałeś się tu przez Facebooka — inną drogą powstanie drugie, osobne konto”;
  - jeśli i tak powstało nowe, puste konto, proponuje powrót do poprzedniego.
- Wszystkie te same drogi działają dla Ciebie, masażystów i klientów. Panel pojawia się po zalogowaniu tym, którzy mają do niego prawo.
