---
name: zapiecek-audyt
description: Audyt bezpieczeństwa i gotowości produkcyjnej aplikacji Sauna Zapiecek - plik APK, kod, żywa baza Supabase, logowanie, sekrety, biblioteki, aktualizacje OTA. Użyj, gdy pada „audyt”, „sprawdź bezpieczeństwo”, „czy ktoś może się włamać”, „czy jest luka”, „pentest”, „sprawdź APK”, „czy wyciekły klucze”, „czy to gotowe na produkcję”, oraz przed nowym APK i przed publikacją w sklepie. Wymogi Google Play prowadzi zapiecek-sklep, naprawy w bazie zapiecek-baza.
---

# Audyt Zapiecka

Cel: krótka lista prawdziwych problemów, każdy z dowodem i poprawką. Jedno fałszywe „krytyczne” kosztuje więcej zaufania niż pięć pominiętych drobiazgów.

## Zasady

1. **Tylko odczyt.** Żywa baza ma prawdziwych klientów: wyłącznie `select`. Próba ataku, konto testowe i każda poprawka na żywo dopiero po zgodzie budującego.
2. **Liczy się to, co działa u ludzi.** Gotowy APK jest ważniejszy niż `app.json`, żywa baza ważniejsza niż pliki migracji.
3. **Bez dowodu nie ma znaleziska.** Dowód to plik z numerem linii, wiersz z bazy albo wynik polecenia.
4. **Nieuruchomione sprawdzenie to „nie sprawdzono”**, nigdy „OK”.
5. Wartości kluczy i danych klientów nie trafiają do rozmowy ani do raportu.

## 1. Zakres

Pełny audyt: przed nowym APK, przed sklepem i po dużej zmianie logowania, płatności albo ról. Po małej zmianie sprawdź tylko to, czego dotyka. Najpierw przeczytaj ostatni `docs/AUDYT-*.md`, żeby nie zgłaszać ponownie rzeczy przyjętych świadomie.

## 2. Zbieranie faktów (równolegle)

```powershell
$env:PYTHONUTF8 = '1'
py -I -B .claude\skills\zapiecek-audyt\scripts\apk_check.py "<plik.apk>"
```

Skaner nie potrzebuje Javy ani Android SDK. Czyta manifest, paczkę Hermes, klucze, biblioteki 16 KB i certyfikat podpisu. APK leżą w `apka_główny_folder\apk`.

- Baza: zapytanie z [references/baza.sql](references/baza.sql) przez `execute_sql`, potem `get_advisors` (security) i `list_edge_functions`.
- Biblioteki: `npm audit --omit=dev` w `mobile/`. Nigdy `npm audit fix --force`, bo cofa Expo o kilka wersji.
- Sekrety w historii gita: `git log --all --oneline --name-only -G "<wzór>"`.

## 3. Ocena

Przejdź listę z [references/sprawdzenia.md](references/sprawdzenia.md). Automaty widzą braki, ale nie widzą logiki, dlatego zawsze przeczytaj też ręcznie:
- **logowanie i łączenie kont:** kto może założyć konto na cudzy adres i co się stanie, gdy prawdziwa osoba wejdzie później inną drogą;
- **nadawanie ról:** właściciel, masażysta;
- **pieniądze:** dukaty, bony, karnety, promocje (cena z bazy, blokada wiersza, cofnięcie po odwołaniu);
- **każdą funkcję dodaną od ostatniego audytu.**

Funkcja na liście „bez widocznej kontroli” nie jest jeszcze luką. Kontrola bywa w funkcji, którą woła (`provider_can_manage`, `provider_target`, `can_settle`).

## 4. Próba obalenia

Każde znalezisko spróbuj obalić, zanim je zapiszesz:
1. **Kto atakuje?** Ktoś bez konta, klient, masażysta, inna aplikacja na telefonie czy ktoś z telefonem w ręku.
2. **Czy tam dojdzie?** Prześledź całą drogę razem z uprawnieniami, RLS i treścią funkcji.
3. **Co zyska?** Nazwij dane albo pieniądze. Brak zysku to najwyżej uwaga.
4. **Czy to nie jest zwykłe działanie** Androida, Expo lub Supabase? Sprawdź w dokumentacji.

Jeden konkretny fakt obala znalezisko. Samo „wydaje się bezpieczne” nie.

| Status | Kiedy |
|---|---|
| POTWIERDZONE | cała droga widoczna w kodzie lub bazie albo odtworzona lokalnie |
| PRAWDOPODOBNE | jeden krok wynika z dokumentacji, nie z próby |
| DO SPRAWDZENIA | potrzebny telefon, panel albo człowiek |
| FAŁSZYWY ALARM | obalone; zapisz dlaczego, żeby nie wróciło |

Wagę podawaj osobno od statusu: **krytyczna** (cudze dane lub klucz tajny bez logowania), **wysoka** (przejęcie konta albo roli), **średnia** (wymaga dodatkowych warunków), **niska** (wzmocnienie), **blokada sklepu**.

## 5. Raport

`docs/AUDYT-BEZPIECZENSTWA-RRRR-MM-DD.md`: werdykt w jednym zdaniu, znaleziska od najważniejszego (waga, status, dowód, co może się stać, poprawka, jak sprawdzić poprawkę), fałszywe alarmy, sprawdzone i dobre, **nie sprawdzono**. W rozmowie prostym językiem: werdykt, najważniejsze ryzyka i jedna decyzja do podjęcia.

Poprawki osobno i po zgodzie: baza przez `zapiecek-baza`, ekrany przez `zapiecek-ekran`, wysyłka przez `zapiecek-wydanie`. Po poprawce uruchom ponownie to samo sprawdzenie.

## Nie zgłaszaj

Klucza publishable i adresu Supabase w aplikacji, klucza Google z `google-services.json`, braku wykrywania roota, emulatora i Fridy, braku zaciemniania kodu i przypinania certyfikatów, `MainActivity` otwartej dla systemu, komponentów chronionych uprawnieniem, luk npm w narzędziach używanych tylko przy budowaniu, braku kontroli na ekranie, gdy pilnuje jej baza.
