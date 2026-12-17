---
name: zapiecek-ekran
description: Nowy lub zmieniany ekran aplikacji Sauna Zapiecek - klient, masażysta albo Panel właściciela. Użyj przy każdej zmianie w mobile/app i mobile/src - formularz, karta, przycisk, kolory, polskie teksty, nawigacja, klawiatura, zdjęcia - oraz gdy Paweł przysyła zrzut ekranu z uwagą. Ma pierwszeństwo przed expo-router i react-native-best-practices.
---

# Ekran Zapiecka

Użytkownicy to goście sauny w różnym wieku i Paweł, który prowadzi wszystko kciukiem na telefonie. Ekran ma być duży, czytelny i po polsku.

## Zanim zaczniesz

Otwórz podobny istniejący ekran i idź jego śladem. Wzór Panelu: `app/admin/rodzaje-wydarzen.tsx` z `src/event-types.ts`. Wzór klienta: `app/promocja.tsx`. Struktura folderów zostaje jak jest: trasy w `mobile/app`, reszta w `mobile/src`.

Od 17.12.2026 klient nie kupuje pojedynczych wieczorów w saunie: `/sauna` przekierowuje do `/wydarzenia`, a wieczór jest tylko częścią promocji.

Uwaga od Pawła: zapisz jego słowa w `feedback_Pawel.md`, ustal, czego naprawdę potrzebuje, i przy niejasności zapytaj budującego jednym pytaniem. Właściciel edytuje wszystko, zwykli użytkownicy tylko swoje.

## Dwa światy wyglądu

| | Klient i masażysta | Panel właściciela (`app/admin`) |
|---|---|---|
| Elementy | `src/ui.tsx`: `Card`, `Button`, `Chip`, `Counter`, `CheckRow`, `AppSwitch`, style `st` | `src/admin-ui.tsx`: `Field`, `NumberField`, `ToggleRow`, `Stepper`, `Btn`, `Pill`, `Row`, `TileGrid`, `BottomBar`, style `as` |
| Kolory | tokeny `C` z `src/theme.ts` | `A` z `admin-ui` (zawsze jasny) |
| Ochrona | sprawdzenie logowania | cały ekran w `<OwnerGate title="…">` |

Kolor zawsze z tokenu, bo klient wybiera spośród 7 palet i własnego koloru. Tekst na kolorowym tle: `onAccent`, `onDanger`. Wyjątki to logo (`BRAND`) i przyciski logowania.

## Dane

Ekran woła funkcje z `src/<temat>.ts`, a te `call('funkcja_bazy', …)` z `src/backend.ts`. Nowe dane lub zapis to najpierw `zapiecek-baza`. Każdy moduł obsługuje trzy tryby: `live`, `preview`, `demo` (w demo zapis odmawia po polsku).

Walidacja na ekranie jest dla wygody. Prawdę trzyma baza, więc pokaż jej komunikat: `notify('Nie udało się zapisać', (e as Error).message)`.

## Sprawdzone pułapki

- **Pole gubi klawiaturę po każdej literze:** komponent z `TextInput` zdefiniowany wewnątrz innego komponentu. Wynieś go na zewnątrz albo użyj zwykłej funkcji `renderX`.
- **Klawiatura zasłania pole:** na Androidzie ekran jest od krawędzi do krawędzi i sam się nie zmniejsza. Ekran z polami potrzebuje `KeyboardAvoidingView` z `behavior="padding"` albo wspólnego rozwiązania, jeśli już jest w `src/`. Sam `keyboardShouldPersistTaps` nie wystarcza.
- **Tekst znika po wysłaniu zdjęcia:** po `await` zmieniaj stan funkcyjnie, `setD((cur) => …)`. „Zapisz” czeka, aż `PhotoEditor` skończy (`onBusy`).
- **Podwójny zapis:** przycisk wyłączony, gdy `busy`, z napisem „Zapisuję…”.
- **Okienka:** `notify` i `confirmAsk` z `src/ui.tsx`, bo `Alert` nie działa w wersji web. Przycisk potwierdzenia nazywa czynność („Zatwierdź anulowanie”), bo samo „Anuluj” czyta się jak rezygnacja.
- **Pasek systemowy** zasłania dół: stały dolny pasek rób przez `BottomBar`.
- **Godziny i dni** licz w `Europe/Warsaw`; lista dni z `useDays` (`src/clock.ts`), żeby zmieniła się po północy.
- **`await import(…)`** psuje podgląd na claude.ai. Importuj na górze pliku.
- **Brak sieci:** pokaż błąd z możliwością ponowienia, a nie pusty ekran. Błędu nie wyciszaj przez `.catch(() => {})`, jeśli użytkownik czeka na wynik.

## Teksty

Krótko, życzliwie, na „Ty”, bez żargonu. Liczebniki przez `plural()` („1 miejsce / 2 miejsca / 5 miejsc”), ceny przez istniejące funkcje (`zl`). Pusta lista mówi, co zrobić dalej. Nazwa w aplikacji to „Forum”, choć trasy i pliki mają `lawka`.

## Dostępność

- pole dotyku co najmniej 48 × 48,
- `accessibilityRole` i `accessibilityLabel` na wszystkim, co klikalne bez czytelnego napisu, tytuł ekranu z `accessibilityRole="header"`,
- stan (błąd, wybór) pokazany też słowem lub znakiem, nie samym kolorem,
- układ wytrzymuje powiększoną czcionkę i wąski telefon, a przy rozłożonym składanym telefonie treść nie ucieka poza ekran.

## Gotowe, gdy

1. `npx tsc --noEmit` czysto, a logika z `src/` ma test w `mobile/tests/`.
2. Ekran przeklikany w przeglądarce w rozmiarze Pixel 7: pusty, z danymi, z błędem, z długim tekstem, w jasnej i ciemnej palecie. Zrzut pokazany budującemu.
3. Jasno napisane, co trzeba sprawdzić na telefonie (klawiatura, zdjęcia, powiadomienia).

Wysyłka na telefony to osobny krok: `zapiecek-wydanie`.
