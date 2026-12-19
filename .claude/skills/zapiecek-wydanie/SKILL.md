---
name: zapiecek-wydanie
description: Wydanie aplikacji Sauna Zapiecek na telefony - aktualizacja OTA albo nowy APK, testy przed wysłaniem, numer wersji, strona /pobierz/, wycofanie. Użyj, gdy pada „wyślij na telefony”, „wypuść”, „wgraj aktualizację”, „zrób APK”, „nowa wersja”, „Paweł nie widzi zmian”, „link do pobrania”. Ma pierwszeństwo przed eas-update, eas-app-stores i eas-workflows. Publikację w Google Play prowadzi zapiecek-sklep.
---

# Wydanie Zapiecka

Aplikacji używa Paweł i jego klienci na prawdziwych telefonach. **Wysyłka (OTA, build, strona) tylko po zgodzie budującego w tej rozmowie.** Przygotowanie i testy rób bez pytania.

Ścieżki liczą się od korzenia repo `apkaPawelClaude`. Git jest tylko w GitHub Desktop, dodaj go do PATH:

```powershell
$git = (Get-ChildItem "$env:LOCALAPPDATA\GitHubDesktop\app-*\resources\app\git" | Select-Object -Last 1).FullName
$env:Path = "$git\cmd;$git\usr\bin;" + $env:Path
```

## 1. OTA czy nowy APK

| Zmiana | Droga |
|---|---|
| ekrany, teksty, logika w `mobile/app` i `mobile/src`, obrazki ładowane przez kod | OTA, bez zmiany numeru |
| biblioteka z kodem natywnym, `plugins` lub uprawnienia w `app.json`, ikona, ekran startowy, wersja Expo SDK | nowy APK, nowy `version` |

`runtimeVersion` = `version` z `app.json`. Skutek: **po podniesieniu `version` kolejne OTA trafiają tylko do osób z nowym APK**, a telefony ze starym przestają dostawać poprawki. Numer podnoś dopiero przy buildzie, a pilne poprawki dla starej wersji wyślij przed tym.

## 2. Baza przed aplikacją

Porównaj `supabase/migrations/` z żywą bazą (`list_migrations`). Jeśli nowe ekrany wołają funkcje z niewgranej migracji, najpierw przejdź `zapiecek-baza`. Odwrotna kolejność psuje aplikację u klientów.

## 3. Testy

W `mobile/`:

```powershell
npx tsc --noEmit
Get-ChildItem tests\*.test.mjs | ForEach-Object { node --experimental-strip-types --import ./tests/register.mjs "tests/$($_.Name)"; if ($LASTEXITCODE) { "PADŁ: $($_.Name)" } }
npx expo install --check
npx expo export --platform android
```

Potem przeklikaj zmienione ekrany w przeglądarce (`tests/e2e.cjs`, opis w nagłówku pliku). Gotowe, gdy wszystko przechodzi; inaczej pokaż błąd i zatrzymaj się.

**Przeglądarka tego nie sprawdzi.** Gdy zmiana tego dotyka, poproś budującego o próbę na telefonie i napisz, co dokładnie kliknąć:
- powiadomienie przychodzi i po dotknięciu otwiera właściwy ekran,
- zdjęcie z galerii wysyła się i widać je po ponownym wejściu,
- logowanie Google wraca do aplikacji,
- klawiatura nie zasłania pola ani przycisku zapisu.

## 4. Plan wycofania

Przed wysyłką zapisz w jednym zdaniu: co uznamy za awarię i do której grupy aktualizacji wracamy (`npx eas-cli@latest update:list`). Powrót = ponowne opublikowanie poprzedniej grupy; składnię sprawdź w `npx eas-cli@latest update:republish --help`.

## 5a. Wysyłka OTA

Commit w repo, potem w `mobile/`:

```powershell
npx eas-cli@latest update --channel preview --environment preview --upload-source-maps --message "krótki opis po polsku"
```

**Kanały.** O tym, skąd telefon bierze aktualizacje, decyduje profil, którym zbudowano APK:

| Profil | Kanał | Kto ma |
|---|---|---|
| `preview` | `preview` | telefon budującego do prób; do czasu APK 1.2.0 także wszyscy klienci (wersja 1.1.0) |
| `clients` | `production` | klienci, plik ze strony `/pobierz/` |
| `production` | `production` | Google Play (AAB) |

Dopóki klienci mają 1.1.0, wysyłka na `preview` trafia od razu do wszystkich. Od 1.2.0 są dwa kroki z **tego samego commita**: najpierw `preview` i próba na telefonie budującego, potem:

```powershell
npx eas-cli@latest update --channel production --environment production --upload-source-maps --message "krótki opis po polsku"
```

Nie używaj do tego `update:republish`: przenosi samą paczkę, bez map kodu, i raport o awarii nie wskaże miejsca w kodzie. `update:republish` zostaje do wycofywania.

Alternatywa: workflow `update.yml` przez connector Expo, ale bierze kod z GitHuba, więc wymaga wcześniejszego pusha. Push robi budujący w GitHub Desktop (Push origin).

Sprawdzenie na telefonie: zamknąć aplikację całkiem i otworzyć, najwyżej dwa razy. Na dole ekranu Konto jest „Wersja X · aktualizacja data godzina”.

## 5b. Nowy APK

1. Podnieś `version` w `mobile/app.json` (1.1.0 → 1.2.0). `versionCode` rośnie sam.
2. Commit i push, potem build profilu `clients` (plik dla klientów): connector Expo `build_run` (ANDROID, `baseDirectory: mobile`) albo `npx eas-cli@latest build -p android --profile clients`. Do prób aktualizacji na telefonie budującego osobny build `preview`.
   Gotowy plik sprawdź skillem `android-audit`, zanim ktokolwiek go dostanie: kanał, certyfikat, uprawnienia, rozmiar poniżej 50 MB. Darmowy plan: kolejka bywa godzinna i jest 15 buildów Androida w miesiącu, więc zbierz poprawki w jeden build.
3. Strona pobierania: `node tools/site-download.mjs --url <APK> --version <x.y.z>`, commit, push, workflow `site.yml`. `--min` ustaw tylko wtedy, gdy stara wersja naprawdę nie może działać, bo blokuje wtedy aplikację przy każdym starcie.
4. Link z Expo wygasa po ok. 14 dniach. Stałe miejsce to publiczny plik w Supabase Storage (limit Free 50 MB). **Uwaga:** `site-download.mjs` przyjmuje tylko adresy `expo.dev/artifacts/eas/…`, więc przed użyciem stałego adresu rozszerz jego sprawdzanie o ten jeden host.
5. Zainstaluj na telefonie w miejsce starej wersji i sprawdź, że konto zostało.

## 5c. Awarie (od APK 1.2.0)

Aplikacja sama zgłasza błędy do EAS Observe (`mobile/src/crash-reports.ts`, tylko błędy, bez statystyk). Podgląd: expo.dev → projekt → Observe → Errors, narzędzie `observe_errors` w connectorze Expo albo `npx eas-cli@latest observe:errors`. Zajrzyj dzień po każdym wydaniu. Awaria natywna pojawia się dopiero po ponownym uruchomieniu aplikacji.

`expo-observe` wczytuj tylko przez `crash-reports.ts`. Zwykły import wywraca APK 1.1.0 przy starcie, a aktualizacja OTA trafia także tam.

## 6. Po wydaniu

Wpis na górze `docs/HISTORIA-ZMIAN.md` (data, prostym językiem, grupa OTA albo numer builda) i stan uwag w `0_SPIS.md` w folderze nadrzędnym.
