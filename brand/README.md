# Marka Sauna Zapiecek — skąd brać styl

Materiały marki (kolory, fonty, styl, zdjęcia) są już przygotowane w folderach **Sauna Zapiecek** na komputerze właściciela — powstały przy pracy nad postami na Facebooka i Instagrama.

## Zadanie dla Claude Code
1. Zapytaj właściciela o dokładną ścieżkę do folderu Sauna Zapiecek (albo poszukaj: `find ~ -maxdepth 4 -iname "*zapiecek*" -type d`).
2. Przejrzyj: pliki z kolorami/fontami (profil marki, brief, pliki .md/.txt/.json), gotowe posty, folder ze zdjęciami.
3. Skopiuj (nie przenoś!) potrzebne materiały do:
   - `brand/colors-fonts.md` — paleta (hex), fonty, ton komunikacji
   - `brand/photos/` — wybrane zdjęcia (zmniejszone do max 2000 px, bez metadanych GPS)
   - `brand/logo/` — logo (najlepiej SVG/PNG z przezroczystością)
4. Zbuduj z tego `packages/shared/theme.ts` (kolory, typografia, odstępy, promienie) i użyj w całej aplikacji.
5. Fonty: sprawdź licencję (Google Fonts = OK w aplikacji). Ładuj przez `expo-font`.

## Zasady wizualne (z kierunku marki)
- Klimat: relaks, ciepło, drewno, para, luksus bez przepychu.
- Zdjęcia prawdziwe z obiektu > stockowe.
- Osoby na zdjęciach: zgoda na publikację objęta regulaminem obiektu (ustalenie właściciela).
- Duże, czytelne przyciski; kontrast min. WCAG AA (tekst na zdjęciach z ciemnym gradientem).
