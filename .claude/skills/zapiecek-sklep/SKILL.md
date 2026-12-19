---
name: zapiecek-sklep
description: Przygotowanie i publikacja aplikacji Sauna Zapiecek w Google Play - konto dewelopera, wymogi, formularze, testy zamknięte, plik AAB, opis i zrzuty w sklepie, terminy Google. Użyj, gdy pada „Google Play”, „sklep”, „publikacja”, „testerzy”, „Play Console”, „odrzucili aplikację” albo „czy jesteśmy gotowi”. Korzysta z play-policy-insights, android-permissions-security i eas-app-stores.
---

# Zapiecek w Google Play

Cel: aplikacja przechodzi przegląd Google za pierwszym razem. Konto, formularze, płatność i przycisk publikacji należą do ludzi: przygotuj im gotowe odpowiedzi, a publikuj tylko po wyraźnej zgodzie.

Stan i linki niżej: **17.12.2026**. Google zmienia zasady co kilka miesięcy, więc przed każdym użyciem otwórz podane strony i popraw ten plik, gdy coś się zmieniło.

## 1. Blokady znalezione w audycie

Sprawdź w kodzie, co już zrobione, i odhacz tutaj.

- [x] (włączone 17.12) **Polityka prywatności w aplikacji** (link na ekranie Konto i przy zakładaniu konta). Na stronie www już jest. [zasada](https://support.google.com/googleplay/android-developer/answer/10144311?hl=en)
- [x] (włączone 17.12, migracja 0053) **Forum: akceptacja zasad przed pierwszym wpisem**, zapisana w bazie z datą. Zgłaszanie i ukrywanie osób już działa. [zasada](https://support.google.com/googleplay/android-developer/answer/9876937?hl=en)
- [ ] Klawiatura nie zasłania pól: na telefonach od 17.12 (`KeyboardAvoidingView` w `app/_layout.tsx`), czeka na sprawdzenie na telefonie.
- [x] `SYSTEM_ALERT_WINDOW` usunięte przez `android.blockedPermissions` w `app.json` (działa od nowego APK).
- [ ] Zbieranie awarii: w kodzie od 19.12 (`src/crash-reports.ts`), w polityce dopisane w `site/`. Zadziała od APK 1.2.0; wtedy opublikuj stronę i zmień datę polityki. Odpowiedzi do formularza niżej, w części 3.
- [ ] Wersja ze sklepu nie może proponować pliku ze strony: `checkInstallVersion` w `src/app-updates.ts` pokazuje „Pobierz” na każdym Androidzie, a Google zabrania aktualizacji poza sklepem. Najprościej osobny kanał dla profilu `production` (np. `store`) i pominięcie sprawdzania na tym kanale. Zdecydować przed pierwszym buildem do sklepu.
- [ ] „Nie pamiętam hasła” działa dla zwykłego klienta (własna poczta wysyłająca w Supabase).
- [x] (opublikowane 17.12, Paweł ma ją przeczytać) Polityka na stronie zgodna z prawdą.
- [ ] Biblioteki zgodne z Expo: `npx expo install --check`.

## 2. Konto dewelopera

Decyzja Pawła, bo to jego firma będzie widoczna w sklepie.

| | Firmowe | Osobiste |
|---|---|---|
| Warunek | numer D-U-N-S, do 30 dni, bezpłatny | dowód tożsamości |
| Test przed publikacją | strona Google wymienia tylko konta osobiste | 12 testerów zapisanych bez przerwy przez 14 dni |

[testy](https://support.google.com/googleplay/android-developer/answer/14151465?hl=en), [rodzaj konta](https://support.google.com/googleplay/android-developer/answer/13628312?hl=en). Przy koncie osobistym zbierz 15 lub więcej testerów, bo rezygnacja przerywa licznik. Liczy się test zamknięty, nie wewnętrzny.

Status przedsiębiorcy: nowe konto deklaruje od razu. Dane kontaktowe będą publiczne. [zasada](https://support.google.com/googleplay/android-developer/answer/17594752?hl=en)

`pl.saunazapiecek.app` po pierwszej publikacji jest na zawsze. Potwierdź z budującym.

## 3. Formularze w Play Console

Przygotuj odpowiedzi do wklejenia, wyprowadzone z kodu i polityki, nie z pamięci:
- **Bezpieczeństwo danych:** imię, e-mail, telefon, data urodzenia, uwagi o zdrowiu, wpisy, zdjęcia, historia wizyt, token powiadomień, dane o awariach. Dla raportów o awariach zaznacz Crash logs, Device or other IDs i Approximate location (Expo zapisuje adres IP i kraj): zebrane, nieudostępniane, wymagane, cel Analytics. [źródło](https://docs.expo.dev/eas/observe/reference/store-privacy-declarations/) Odpowiedzi muszą zgadzać się z polityką.
- **Usuwanie konta:** w aplikacji Konto → Usuń konto, w sieci `https://sauna-zapiecek.expo.app/usuwanie-danych/`. [zasada](https://support.google.com/googleplay/android-developer/answer/13327111?hl=en)
- **Deklaracja zdrowotna:** aplikacja zbiera uwagi o zdrowiu do masażu. Strona Google nie rozstrzyga wprost takich aplikacji, więc opisz to zgodnie z prawdą. Teksty o saunie i masażu bez obietnic leczenia. [zasada](https://support.google.com/googleplay/android-developer/answer/16679511?hl=en)
- **Dostęp dla sprawdzających:** stałe konto klienta z e-mailem i hasłem, bez kodów SMS, instrukcja po angielsku. Konto testowe nie może mieć roli właściciela z prawdziwymi danymi klientów. [zasada](https://support.google.com/googleplay/android-developer/answer/15748846?hl=en)
- Reklamy: brak. Ocena treści: zaznacz forum użytkowników. Wiek docelowy zgodny z polityką (od 16 lat).

## 4. Audyt pliku

1. Skopiuj `mobile/` poza repo razem z całym `node_modules` i w kopii uruchom `npx expo prebuild --platform android --no-install`. W repo folder `android/` nie może powstać.
2. Do osobnego folderu przenieś `app`, `src`, `components`, `constants`, `android`, `app.json`, `package.json` i na nim uruchom `play-policy-insights`. Tu zamiast `python3` użyj `py -B` i ustaw `$env:PYTHONUTF8 = '1'`. Skrypt działa lokalnie i sam rozpoznaje aplikację hybrydową.
3. Uprawnienia przejrzyj przez `android-permissions-security`.

## 5. Build do sklepu

Sklep przyjmuje AAB: profil `production` (kanał `production`), nie APK z `preview`. `eas-app-stores` opisuje wysyłkę; pierwszy cel to zawsze ścieżka testowa. Po wgraniu sprawdź w Play Console: App bundle explorer (16 KB, kod DEX) i raport przed premierą.

Google podpisuje wersję ze sklepu innym kluczem, więc telefon nie zaktualizuje nią APK ze strony: trzeba odinstalować starą i zainstalować nową. Zaplanuj komunikat dla obecnych użytkowników. Jeśli logowanie albo Firebase używa odcisku SHA, dodaj tam klucz Google Play.

## 6. Strona w sklepie

Nazwa, krótki i pełny opis po polsku, ikona 512 × 512, grafika 1024 × 500, zrzuty z prawdziwej aplikacji na danych przykładowych, bez danych klientów. Bez słów „najlepsza”, „nr 1” i bez obietnic zdrowotnych. Aktualne wymiary sprawdź w Play Console.

## 7. Terminy

| Kiedy | Wymóg |
|---|---|
| obowiązuje | [cel Android 16, API 36](https://support.google.com/googleplay/android-developer/answer/11926878?hl=en) |
| 1.02.2027 | [pamięć 16 KB](https://developer.android.com/guide/practices/page-sizes) przy aktualizacjach |
| 15.02.2027 | [limity pamięci i kodu DEX](https://support.google.com/googleplay/android-developer/answer/18852573?hl=en) |
| 04.2027 | [składane telefony, Tier 3](https://developer.android.com/docs/quality-guidelines/adaptive-app-quality/tier-3) i 3 dodatkowe zrzuty. Aplikacja ma dziś `orientation: portrait`: na dużych ekranach system to pominie, więc układ musi działać też w poziomie |
| 04.2027 | [przywracanie logowania na nowym telefonie](https://support.google.com/googleplay/android-developer/answer/17492799?hl=en) |
| 2027, bez daty dla Polski | [weryfikacja dewelopera](https://developer.android.com/developer-verification) także dla APK spoza sklepu: bez rejestracji instalacja i aktualizacja z `/pobierz/` będą zablokowane na zwykłych telefonach (sprawdzone 18.12.2026) |
| 08.2027 | cel API 37 |

## Gotowe, gdy

Każdy punkt z części 1 i 3 ma dowód (zrzut, wynik testu albo link), a budujący i Paweł zatwierdzili opis oraz dane firmy. Dopiero wtedy poproś o zgodę na wysłanie do przeglądu.
