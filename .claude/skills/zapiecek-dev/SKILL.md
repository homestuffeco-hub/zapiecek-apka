---
name: zapiecek-dev
description: Każda zmiana w kodzie aplikacji Sauna Zapiecek (mobile/) zaczyna się i kończy tutaj - bramka gate.mjs, hook typecheck po edycji, strażnik wysyłki, pętla pracy nad jednym zadaniem, definicja „gotowe”, znane pułapki. Użyj przy każdym zadaniu w mobile/app i mobile/src, przed każdą aktualizacją OTA i buildem oraz gdy „ciągle wyskakują błędy”. Prowadzi do zapiecek-ekran, zapiecek-baza i zapiecek-wydanie.
---

# Zapiecek: praca nad kodem z bramką

Cel: błąd zatrzymuje się na komputerze, nie na telefonie Pawła. Od 21.12.2026 nic nie idzie na telefony bez `RESULT: PASS` z pełnej bramki. Budujący nie jest programistą: tłumacz krótko, po polsku, bez żargonu.

## Narzędzia

| Co | Jak | Kiedy |
|---|---|---|
| szybka bramka | w `mobile/`: `node tools/gate.mjs --fast` | po każdej skończonej zmianie; `tsc` + testy, ok. minuta |
| pełna bramka | `node tools/gate.mjs` | przed każdą OTA i buildem; dodaje `expo install --check` i eksport na Androida, kilka minut |
| hook po edycji | sam | po Edit/Write pliku `.ts`/`.tsx` w `app`, `src`, `components`, `constants` uruchamia `tsc`; błędy wracają do Claude'a |
| strażnik wysyłki | sam | `eas update`, `eas build`, `build_run`, `workflow_run` są zablokowane bez świeżego PASS (do 90 min, ten sam kod) |

W PowerShell nie zmieniaj folderu sesji (`cd`, `Set-Location`): folder zostaje na kolejne polecenia, a hooki z ustawień folderu nadrzędnego mają wtedy złe ścieżki i blokują wszystko. Bramka i git działają z dowolnego miejsca: `node apkaPawelClaude/mobile/tools/gate.mjs`, `git.exe -C apkaPawelClaude …`; gdy coś musi iść w `mobile/`, użyj `Push-Location …; try { … } finally { Pop-Location }`.

Wynik bramki leży w `mobile/.expo/gate-pass.json` (poza gitem). Hooki są w `.claude/settings.json` w repo i w `apka_główny_folder` (sesje startują z folderu nadrzędnego). Skrypty: `mobile/tools/gate.mjs`, `gate-lib.mjs`, `hook-typecheck.mjs`, `hook-release-guard.mjs`. Zmiana hooków wymaga nowej sesji.

## Jedno zadanie, jedna pętla

1. Napisz w dwóch zdaniach, co zmienisz i w których plikach. Przy wątpliwości jedno pytanie do budującego, nie zgadywanie.
2. Ekran: `zapiecek-ekran`. Nowe dane albo zapis: najpierw `zapiecek-baza` (migracja i test SQL), dopiero potem ekran.
3. Logika w `src/` dostaje test w `tests/` przed zmianą: najpierw czerwony, potem zielony.
4. Po zmianie `node tools/gate.mjs --fast`. FAIL naprawiasz, nie obchodzisz.
5. Przeklikaj zmieniony ekran w przeglądarce (`tests/e2e.cjs`): pusty, z danymi, z błędem, z długim tekstem, w ciemnej palecie.
6. Commit po polsku, co i po co, np. „Wynajem: dzień zamknięty w Panelu blokuje prośby”. Nigdy „zmiany”.
7. Wysyłka tylko przez `zapiecek-wydanie`: pełna bramka, zgoda budującego, jedna OTA na zadanie, wpis w `docs/HISTORIA-ZMIAN.md`.

## Gdy wyskakują błędy

- **Awaria po OTA u ludzi:** najpierw `npx eas-cli@latest update:rollback <grupa>`, dopiero potem szukanie przyczyny.
- **`tsc` zielony, a ekran pada:** najczęściej `undefined` z bazy w polu opcjonalnym albo stan ustawiany po `await` ze starej wartości. Stan po `await` zmieniaj funkcyjnie: `setX((cur) => …)`.
- **Wyścig efektów:** `useEffect` z `await` bez flagi `cancelled` nadpisuje nowszy stan starszym. Każdy taki efekt ma sprzątanie w `return`.
- **Cisza zamiast błędu:** obietnica bez `catch`; użytkownik czeka bez końca. Każde `call()` do bazy ma `try/catch` i `notify('Nie udało się…', e.message)`.
- **Timer albo subskrypcja bez sprzątania** w `return` efektu: wycieki i podwójne zapisy.
- **`expo install --check` z uwagą:** biblioteki mają nowsze wersje w SDK 58. W bramce to tylko ostrzeżenie, bo łatki React Native i expo-updates zmieniają kod natywny. Aktualizuj je razem z nowym APK: `npx expo install --fix`, potem bramka `node tools/gate.mjs --strict-deps`, build, próba na telefonie budującego. Nigdy ręcznie w `package.json` i nigdy przed samą OTA.
- **Komponent z `TextInput` zdefiniowany w środku innego komponentu** gubi klawiaturę po każdej literze.
- **`await import(…)`** psuje podgląd na claude.ai; importuj na górze pliku.
- **Kolor wpisany na sztywno** zamiast tokenu `C` (klient) albo `A` (Panel).
- **Błąd widać tylko na telefonie** (klawiatura, zdjęcia, powiadomienia, logowanie Google): poproś budującego o próbę i podaj dokładnie, co kliknąć.

Pełna lista pułapek ekranowych: `zapiecek-ekran`, część „Sprawdzone pułapki”.

## Gotowe, gdy

- pełna bramka `RESULT: PASS`,
- nowa logika ma test, zmieniony ekran jest przeklikany,
- `docs/HISTORIA-ZMIAN.md` i `feedback_Pawel.md` uzupełnione,
- w odpowiedzi: co zmienione, co sprawdzić na telefonie, numer grupy OTA po wysyłce.

## Nie rób

- nie wysyłaj OTA przy FAIL ani po samej szybkiej bramce (strażnik i tak zablokuje),
- nie zmieniaj `app.json`, `eas.json`, pluginów ani bibliotek natywnych bez zgody: to nowy APK i nowy numer wersji,
- nie ruszaj żywej bazy bez `zapiecek-baza` i zgody,
- nie wyłączaj hooków ani nie kasuj znacznika, żeby „pójść szybciej”.

## Co należy do budującego

Push w GitHub Desktop (Push origin), próby na prawdziwym telefonie, zgody na wysyłkę i na zmiany w żywej bazie.
