# CLAUDE.md: Sauna Zapiecek, aplikacja mobilna

> Instrukcja do pisania kodu aplikacji. Przeczytaj w całości, jest krótka. Szczegóły każdej funkcji (tabele, nazwy funkcji bazy, ekrany, historia wgrań) są w `docs/24-szczegoly-techniczne.md`: szukaj tam po nazwie, nie czytaj całości.

## Zasady krytyczne (nie łam ich)

1. **Podwójnych rezerwacji pilnuje baza**, nie aplikacja: `EXCLUDE USING gist` na `tstzrange` dla każdego zasobu. Limity miejsc, sald i użyć: blokada wiersza w transakcji.
2. **Reguły są w bazie** (terminy, ceny, miejsca, uprawnienia). Ekran je tylko pokazuje. Aplikacja nie pisze do tabel, woła funkcje przez `call('funkcja', argumenty)`.
3. **RLS na każdej tabeli od pierwszej migracji.** Klient widzi tylko swoje dane, masażysta tylko swoje wizyty i swoich klientów. Każda nowa funkcja dostaje `revoke` i `grant`.
4. **Czas:** w bazie `timestamptz` (UTC), dni i godziny licz w `Europe/Warsaw`. Sprawdzaj zmianę czasu (marzec, październik).
5. **Wynajem całego obiektu** blokuje wszystkie zasoby podrzędne.
6. **Stara aplikacja musi działać z nową bazą**, bo telefony aktualizują się później. Nowe parametry na końcu, z wartością domyślną.
7. **Sekrety** tylko w Supabase (Vault, Edge Functions → Secrets) i na expo.dev. Nigdy w repo, na Dysku ani w czacie. Jawne z założenia są tylko klucz publishable w `mobile/src/config.ts` i `mobile/google-services.json`.
8. **Baza jest żywa, z prawdziwymi klientami.** Migracja, zmiana danych, wysyłka na telefony i publikacja strony tylko po zgodzie budującego w tej rozmowie.
9. **Usuwanie to zwykle ukrywanie.** Wiersze z historią (rezerwacje, płatności, powiadomienia) idą do archiwum, bo automaty po nich poznają, co już wysłały.
10. **Usuwanie konta i dziennik zgód** muszą działać zawsze (wymóg sklepów).

## Z kim i jak pracujesz

- W czacie pisze **budujący aplikację** (homestuffeco@gmail.com). Nie jest programistą i często pisze z telefonu. **Właścicielem sauny jest Paweł** (saunazapiecek@gmail.com). Pytania o kod, konta i ustawienia kieruj do budującego, nie do Pawła.
- Odpowiadaj po polsku, krótko i prosto: najpierw po co, potem co kliknąć. Rób sam wszystko, co się da. Proś tylko o to, czego nie możesz zrobić, jednym zdaniem.
- Kod, nazwy zmiennych, tabel i komentarze w migracjach po angielsku. Teksty w aplikacji i opisy commitów po polsku.
- Zawsze proponuj najprostsze, najbardziej niezawodne i bezpieczne rozwiązanie. Małe kroki: jedna rzecz, działa, commit, następna.
- Przed czymś nieodwracalnym zapytaj.
- Tematu RODO nie poruszaj z właścicielem, chyba że sam zapyta.
- Po skończonym kroku dopisz wpis na górze `docs/HISTORIA-ZMIAN.md` (data, prosty język), a stan zadań w `0_SPIS.md` w folderze nadrzędnym. Uwagi Pawła są w `feedback_Pawel.md` obok.

## Od czego zacząć zadanie

| Zadanie | Skill |
|---|---|
| każda zmiana w `mobile/` | `zapiecek-dev` (bramka, pętla pracy, kiedy gotowe) |
| nowy lub zmieniany ekran | `zapiecek-ekran` (wzory, kolory, pułapki, teksty) |
| dane, funkcja SQL, migracja | `zapiecek-baza` (najpierw baza, potem ekran) |
| wysyłka na telefony, nowy APK | `zapiecek-wydanie` |
| bezpieczeństwo | `zapiecek-audyt` |
| Google Play | `zapiecek-sklep` |

Te skille mają pierwszeństwo przed ogólnymi skillami Expo, React Native i Supabase. API Expo zmienia się co wersję: sprawdzaj dokumentację wersji z `package.json`, nie pisz z pamięci (`mobile/AGENTS.md`).

## Układ kodu

- Expo SDK 58, React Native 0.88, TypeScript, Expo Router. Jeden kod, teraz Android, później iPhone. Baza: Supabase, PostgreSQL 17, region UE.
- `mobile/app/`: ekrany. `(tabs)/` to zakładki Start, Wydarzenia, Wynajem, Masaż (`rezerwuj.tsx`), Blog (`wiedza.tsx`), Konto, Panel. `admin/` to Panel właściciela.
- `mobile/src/`: logika i wspólne elementy, jeden plik na temat (`passes.ts`, `rental.ts`, `sauna.ts`), wygląd w `*-ui.tsx`.
- `mobile/tests/`: testy logiki i `e2e.cjs` (klikanie w przeglądarce). `mobile/tools/gate.mjs`: bramka.
- `supabase/migrations/`: migracje po kolei. `supabase/tests/`: testy SQL. `supabase/functions/`: `backup`, `calendar-sync`, `payments`, `publish-apk`, `send-sms`.
- `site/`: strona www i dokumenty prawne. `docs/`: opisy. `brand/`: logo i styl.

## Zasady kodu

- **Trzy tryby** (`src/backend.ts`): `live` (telefon), `preview` (podgląd na claude.ai przez connector), `demo` (dane przykładowe, testy). Każdy moduł obsługuje wszystkie trzy.
- **Wejście aplikacji** to `mobile/index.js`: najpierw `crash-reports.ts`, potem paleta (`theme-boot.ts`), na końcu ekrany. Nie zmieniaj tej kolejności.
- **Kolory** tylko z tokenów `C` (klient i masażysta) albo `A` (Panel, zawsze jasny). Klient wybiera palety, więc kolor wpisany na sztywno się zepsuje.
- **Okienka** przez `notify` i `confirmAsk` z `src/ui.tsx`. `Alert` nie działa w wersji web.
- **Każde `call()`** ma obsługę błędu i pokazuje komunikat z bazy. Przycisk zapisu jest wyłączony, gdy trwa zapis.
- Stan po `await` zmieniaj funkcyjnie: `setX((cur) => …)`. Komponentu z `TextInput` nie definiuj wewnątrz innego komponentu.
- Bez `await import(…)`: psuje podgląd. `expo-observe` wczytuj tylko przez `crash-reports.ts`, bo zwykły import wywraca APK 1.1.0.
- Liczebniki przez `plural()`, ceny przez `zl`.
- **Właściciel ustawia wszystko sam.** Nowa liczba, tekst lub reguła dostaje pole albo przełącznik w Panelu z rozsądną wartością domyślną (zwykłe pole liczbowe, bez gotowych szablonów). Zwykły użytkownik zmienia tylko swoje. Ustawienia są w `locations.settings`.
- Logika w `src/` ma test. Kalkulatory, które są i w aplikacji, i w bazie (np. cena wynajmu), mają te same przypadki testowe po obu stronach.

## Testy i wysyłka w skrócie

- Po zmianie: `node apkaPawelClaude/mobile/tools/gate.mjs --fast`. Przed wysyłką pełna bramka bez `--fast` i wynik `RESULT: PASS`.
- W PowerShell nie zmieniaj folderu (`cd`, `Set-Location`): hooki przestają działać i blokują polecenia. Git jest tylko w GitHub Desktop, `push` klika budujący.
- Ekrany, teksty, logika: aktualizacja OTA. Nowy moduł natywny, uprawnienie, ikona albo SDK: nowy APK i wyższy `version`.
- Testy bazy: `supabase/tests/run_local.sh` na lokalnym PostgreSQL (kroki w `zapiecek-baza`). Lista testów i oczekiwane wyniki: `docs/24-szczegoly-techniczne.md`, hasło „Testy”.
- Które migracje są na żywo, sprawdzaj przez `list_migrations`, nie z opisu.

## Obiekt i decyzje, których nie zmieniaj bez pytania

- Sauna Zapiecek, ul. Podgórna 11, 16-010 Studzianki. Dwa gabinety masażu, sauna mokra (8 osób), sucha (15 osób), jacuzzi. Ania ma stałe godziny, Siergiej i Darek sami otwierają grafik.
- Sauna to nie tury, tylko cały wieczór. Od 17.12.2026 klient nie kupuje pojedynczych wieczorów: są wydarzenia, wynajem na wyłączność i wieczór jako część promocji.
- Zasady wynajmu: `0085_rental_rules.sql` i uwagi 44–47 w `feedback_Pawel.md`. Nowszą uwagę Pawła stosuj przed starszą.
- Masaż i wydarzenie klient odwołuje najpóźniej 3 godziny przed (decyzja z 23.12.2026). Czego aplikacja jeszcze tu nie robi, mówi `0_SPIS.md`, punkty 7a i 7b.
- **Masażysta to „mały kraj”:** własny profil, cennik, karnety, bony i promocje. Właściciel może wejść wszędzie.
- **Dukatów nie ma, aplikacja nie pyta o zdrowie** (decyzja budującego, 24.12.2026, po dwóch odrzuceniach w Google Play). Nie dodawaj ekranów z punktami ani pytań o choroby, ciążę czy przeciwwskazania. O zdrowiu masażysta rozmawia z klientem na miejscu. Teksty bez obietnic leczenia. Pilnują tego `mobile/tests/store-rules.test.mjs` oraz migracje `0097` (Dukaty) i `0098` (zdrowie, zabiegi z prądem tylko przez telefon).
- Logowanie: jeden ekran dla wszystkich. Klient widzi Facebook, Google i e-mail; telefon jest ukryty (`settings.login.hidden`). Dostęp właściciela tylko z zaproszenia (`owner_invites`) i tylko przez Google lub Facebook.
- Powiadomienia push są głównym kanałem, bez nocnych wysyłek. SMS tylko transakcyjny. Kody SMS do logowania wysyła wyłącznie telefon Pawła, bez płatnej usługi.
- Zgody na promocje są domyślnie włączone. To otwarta sprawa prawna w `0_SPIS.md`: nie zmieniaj bez decyzji budującego.
- Płatności online (PayU, Przelewy24): na żywo od 23.12.2026, ale wyłączone do czasu kont u operatorów. Stan i warunki: `docs/22-platnosci-online.md`.
- **Bony i Dukaty są wycięte z aplikacji i strony** od 24.12.2026 (zasady Google Play), wrócą po decyzji budującego. W bazie tabele i funkcje zostały. Nie przywracaj ich kawałkami: pilnuje tego `mobile/tests/store-rules.test.mjs`, a jak przywrócić całość, mówi `docs/HISTORIA-ZMIAN.md`.
- Zmiana, która dotyka zbieranych danych, płatności albo odwołań, wymaga też poprawki dokumentów w `site/` i nowej daty.
- Przed sprzedażą aplikacji innym salonom: wielodostępność, bo `is_admin()` jest globalne.

## Adresy

- Kod: `homestuffeco-hub/zapiecek-apka`, gałąź `main`. Do starego `saunazapiecek-jpg/apkaPawelClaude` nic nie wysyłaj.
- Supabase: projekt `sauna-zapiecek`, ref `giqiqimtvrnkifsvnvrv`. Pracuj przez connector, nie proś o klikanie ani o klucze.
- Expo: `@saunazapiecek2302s-team/sauna-zapiecek`, pakiet `pl.saunazapiecek.app`.
- Strona i pobieranie: https://sauna-zapiecek.expo.app i `/pobierz/`.
- Podgląd na żywej bazie: https://claude.ai/artifact/KirydveqqLeXC6Ck2PDGnW

## Do sprawdzenia, o czym łatwo zapomnieć

- Klucz Firebase Admin ze zrzutu z 10.12.2026 (id od `16cff8f7`): według ustaleń z 12.12.2026 wymieniony, a stary usunięty. Audyt z 23.12.2026 prosi, żeby to potwierdzić w Google Cloud.
