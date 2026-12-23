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

W `mobile/` pełna bramka (od 21.12.2026 obowiązkowa; strażnik w hookach blokuje `eas update`, `eas build`, `build_run` i `workflow_run` bez jej świeżego PASS):

```powershell
node tools/gate.mjs
```

Robi po kolei `tsc --noEmit`, każdy plik `tests/*.test.mjs`, `expo install --check` i `expo export --platform android`, a na końcu pisze `RESULT: PASS` albo `FAIL` z powodem. W trakcie pracy wystarczy szybka pętla `node tools/gate.mjs --fast`. Opis i pułapki: skill `zapiecek-dev`.

Potem przeklikaj zmienione ekrany w przeglądarce (`tests/e2e.cjs`, opis w nagłówku pliku). Gotowe, gdy wszystko przechodzi; inaczej pokaż błąd i zatrzymaj się.

**Przeglądarka tego nie sprawdzi.** Gdy zmiana tego dotyka, poproś budującego o próbę na telefonie i napisz, co dokładnie kliknąć:
- powiadomienie przychodzi i po dotknięciu otwiera właściwy ekran,
- zdjęcie z galerii wysyła się i widać je po ponownym wejściu,
- logowanie Google wraca do aplikacji,
- klawiatura nie zasłania pola ani przycisku zapisu.

## 4. Plan wycofania

Przed wysyłką zapisz w jednym zdaniu, co uznamy za awarię, i numer wysłanej grupy (`npx eas-cli@latest update:list`).

- **Zła aktualizacja OTA:** `npx eas-cli@latest update:rollback <ID wadliwej grupy>`. Wraca do poprzedniej aktualizacji tej samej wersji, a gdy żadnej nie było (pierwsza wysyłka na nowy kanał lub wersję), do kodu wbudowanego w APK. Wadliwa grupa musi być najnowsza.
- **Zły APK:** zainstalowanego pliku nie da się cofnąć bez odinstalowania. Przywróć poprzednie `app-version.json` i stronę `/pobierz/`, żeby nikt więcej go nie pobrał, a potem zrób nowy build z poprzednim kodem i wyższym `versionCode`.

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
| `production` | `store` | Google Play (AAB); na tym kanale aplikacja nie proponuje pliku ze strony |

Dopóki klienci mają 1.1.0, wysyłka na `preview` trafia od razu do wszystkich. Od 1.2.0 są dwa kroki z **tego samego commita**: najpierw `preview` i próba na telefonie budującego, potem:

```powershell
npx eas-cli@latest update --channel production --environment production --upload-source-maps --message "krótki opis po polsku"
```

Kanał `store` ma być podpięty do gałęzi `production`, wtedy ta sama wysyłka trafia też do osób ze sklepu. Raz, po pierwszym buildzie sklepowym (za zgodą): `npx eas-cli@latest channel:edit store --branch production`, sprawdzenie: `npx eas-cli@latest channel:view store`. Bez tego sklep nie dostaje żadnych aktualizacji.

Nie używaj do tego `update:republish`: przenosi samą paczkę, bez map kodu, i raport o awarii nie wskaże miejsca w kodzie. `update:republish` zostaje do wycofywania.

**Pilna poprawka dla osób, które zostały na 1.1.0** (gdy `version` jest już wyższe): ustaw na chwilę `"version": "1.1.0"` w `app.json`, wyślij na `preview`, przywróć numer. Działa tylko, dopóki kod radzi sobie bez `expo-observe` (część 5c).

Alternatywa bez komputera: workflowy `update.yml` (kanał `preview`) i `update-clients.yml` (klienci, kanał `production`, od 1.2.0) przez connector Expo. Biorą kod z GitHuba, więc wymagają wcześniejszego pusha. Push robi budujący w GitHub Desktop (Push origin).

Sprawdzenie na telefonie: zamknąć aplikację całkiem i otworzyć, najwyżej dwa razy. Na dole ekranu Konto jest „Wersja X · aktualizacja data godzina”.

## 5b. Nowy APK

1. Podnieś `version` w `mobile/app.json` (1.1.0 → 1.2.0). `versionCode` rośnie sam.
2. Commit i push, potem build profilu `clients` (plik dla klientów): connector Expo `build_run` (ANDROID, `baseDirectory: mobile`) albo `npx eas-cli@latest build -p android --profile clients`. Darmowy plan: kolejka bywa godzinna i jest 15 buildów Androida w miesiącu, więc zbierz poprawki w jeden build.
3. Gotowy plik sprawdź skillem `android-audit`: kanał `production`, ten sam certyfikat, rozmiar poniżej 50 MB (52 428 800 B, limit kosza). Przy 1.2.0 nowe uprawnienie `FOREGROUND_SERVICE` jest spodziewane (WorkManager z `expo-observe`).
4. **Próba na telefonie budującego, zanim zobaczy go ktokolwiek inny:** zainstaluj w miejsce starej wersji z linku Expo. Aplikacja startuje, konto zostało, działa logowanie Google, powiadomienie i zdjęcie.
5. Stałe miejsce pliku (link z Expo wygasa po ok. 14 dniach): w `supabase/functions/publish-apk/index.ts` zmień `SOURCE`, `NAME` i `SHA256`, wdróż i wywołaj raz (POST). Zwróci adres w Supabase.
6. Dopiero teraz strona, bo od tej chwili aplikacja proponuje nowy plik wszystkim: `node tools/site-download.mjs --url <adres z Supabase> --version <x.y.z>`, commit, push, workflow `site.yml`. Publikuje się cały folder `site/`: jeśli zmieniła się polityka prywatności, popraw w niej datę „Obowiązuje od”. `--min` ustaw tylko wtedy, gdy stara wersja naprawdę nie może działać, bo blokuje wtedy aplikację przy każdym starcie.
7. Potem, z tego samego commita, build `preview` na telefon budującego, żeby od teraz dostawał próbne aktualizacje. Kolejność ma znaczenie: oba pliki to ta sama aplikacja, a Android nie zainstaluje pliku z niższym `versionCode`.

## 5c. Awarie (od APK 1.2.0)

Aplikacja zgłasza błędy do EAS Observe (`mobile/src/crash-reports.ts`, tylko błędy, bez statystyk) **tylko od osób, które włączyły „Raporty o awariach” w Koncie**. Domyślnie jest wyłączone, tak mówi polityka prywatności. Podgląd: expo.dev → projekt → Observe → Errors, narzędzie `observe_errors` w connectorze Expo albo `npx eas-cli@latest observe:errors`. Zajrzyj dzień po każdym wydaniu. Awaria natywna pojawia się dopiero po ponownym uruchomieniu aplikacji.

**Pusta lista nie dowodzi, że wszystko działa.** Nie zgłaszają się: odrzucone obietnice (async bez `catch`), błędy połknięte przez `catch`, zawieszenia bez zamknięcia (ANR), brak pamięci i bardzo wczesna awaria, zanim moduł ruszy.

`expo-observe` wczytuj tylko przez `crash-reports.ts`. Zwykły import wywraca APK 1.1.0 przy starcie, a aktualizacja OTA trafia także tam.

## 6. Po wydaniu

Wpis na górze `docs/HISTORIA-ZMIAN.md` (data, prostym językiem, grupa OTA albo numer builda) i stan uwag w `0_SPIS.md` w folderze nadrzędnym.
