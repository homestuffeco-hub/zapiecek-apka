# Sauna Zapiecek — aplikacja

Aplikacja mobilna obiektu Sauna Zapiecek (Studzianki): rezerwacja masaży i wieczorów w saunie, wydarzenia, panel właściciela z edycją oferty i grafikiem masażystów.

- `mobile/` — aplikacja (Expo / React Native, TypeScript, Expo Router). Start: `cd mobile && npm ci && npx expo start`.
- `supabase/` — baza danych: migracje `migrations/`, katalog startowy `seed_zapiecek.sql`, testy `tests_rezerwacje.sql`.
- `docs/` — research, specyfikacja, architektura, otwarte pytania.
- `CLAUDE.md` — krótka instrukcja do pisania kodu. Pełne opisy funkcji: `docs/24-szczegoly-techniczne.md`, stan prac: `docs/HISTORIA-ZMIAN.md`.

Testy:
```
cd mobile
npx tsc --noEmit
node --experimental-strip-types --import ./tests/register.mjs tests/slots.test.mjs
node --experimental-strip-types --import ./tests/register.mjs tests/catalog.test.mjs
```
