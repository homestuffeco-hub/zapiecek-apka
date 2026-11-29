# 03 — Architektura i model danych (szkic)

## Architektura
```
[Aplikacja klienta — Expo iOS/Android]   [Panel — web]
            \                                /
             \---- Supabase (UE) -----------/
                   - Postgres + RLS
                   - Auth (Apple, Google, OTP SMS/e-mail)
                   - Storage (zdjęcia, materiały edukacyjne)
                   - Edge Functions:
                       * google-calendar-sync (+ webhook)
                       * send-push (Expo Push API)
                       * send-sms (SMSAPI.pl)
                       * cron: przypomnienia, "tęsknimy", prośby o opinię
```

## Model danych — główne tabele (szkic, do dopracowania po docs/04)
- `profiles` — użytkownik (id = auth.users.id), imię, telefon, rola(e), data urodzenia ❓
- `consents` — log zgód: typ (terms / marketing_push / marketing_sms / marketing_email / health_statement), wersja dokumentu, wartość, data
- `resources` — pokój, sauna, strefa, cały obiekt. `parent_id` (hierarchia: obiekt → strefa → sauna/pokój), `kind`, `capacity` (dla saun)
- `providers` — osoby wykonujące usługi: `type` = staff | external | sauna_master, powiązanie z profiles
- `services` — usługa: nazwa, opis, czas, cena, kategoria, `booking_model` = appointment | capacity_session | event | room_rental | venue_rental
- `service_providers`, `service_resources` — kto i gdzie może wykonać usługę
- `addons` — dodatki (upsell), powiązane z usługami
- `schedules` / `availability_rules` — godziny otwarcia, grafiki, wyjątki (święta), sesje cykliczne sauny
- `sessions` — konkretne wystąpienia slotów z limitem (sauna, wydarzenie): `resource_id`, `starts_at`, `ends_at`, `capacity`, `capacity_override`
- `bookings` — rezerwacja: klient, typ, status (pending / confirmed / cancelled / no_show / completed), `payment_status` (na przyszłość), źródło
- `booking_items` — pozycje (usługa, dodatki, ilość miejsc) — koszyk
- `resource_reservations` — faktyczna blokada zasobu w czasie: `resource_id`, `provider_id?`, `during tstzrange`, `booking_id` — **tu siedzi constraint**
- `waitlist`, `passes` (karnety), `vouchers`, `loyalty_events`
- `posts` (aktualności), `education_articles`, `promotions`
- `notifications` + `push_tokens` + `notification_preferences`
- `venue_inquiries` — zapytania B2B o wynajem
- `tasks` — to‑do właściciela
- `calendar_connections` — tokeny Google per osoba/zasób (zaszyfrowane), `calendar_event_links` (mapa booking ↔ event Google)
- `reviews` / `feedback`

## Brak podwójnych rezerwacji
```sql
create extension if not exists btree_gist;
alter table resource_reservations
  add constraint no_overlap_per_resource
  exclude using gist (resource_id with =, during with &&)
  where (status <> 'cancelled');
-- analogicznie per provider_id (terapeuta nie może być w dwóch miejscach)
```
- **Cały obiekt:** rezerwacja zasobu-rodzica tworzy blokady na wszystkich dzieciach (funkcja/trigger) — albo sprawdzenie hierarchii w funkcji rezerwującej. Testy obowiązkowe.
- **Sesje z limitem:** rezerwacja przez funkcję SQL (`book_session`) z `select ... for update` na sesji i sprawdzeniem sumy miejsc ≤ capacity. Prywatny wynajem sesji możliwy tylko gdy 0 sprzedanych miejsc, i odwrotnie.
- Rezerwacje tworzone **wyłącznie przez funkcje RPC** (security definer, walidacja), nie przez bezpośredni insert z aplikacji.

## Bezpieczeństwo (RLS)
- Klient: czyta/edytuje tylko swoje `bookings`, `profiles`, `consents`.
- Zewnętrzny terapeuta: tylko rezerwacje gdzie `provider_id` = on; dane klienta ograniczone do potrzebnych pól (widok).
- Pracownik: grafik i wizyty swoje + check‑in.
- Admin: wszystko.
- Publicznie (bez logowania): usługi, wydarzenia, aktualności, edukacja, dostępność slotów (bez danych osobowych).

## Google Calendar
- Kalendarz obiektu: osobny kalendarz Google per zasób (np. „Gabinet 1”, „Sauna fińska”) albo jeden z kolorami — ❓ do decyzji.
- Terapeuci: OAuth własnego konta → ich zajęte terminy (free/busy) blokują dostępność; nasze wizyty zapisujemy w ich kalendarzu.
- Dwukierunkowo: webhook (`events.watch`) + okresowy sync przyrostowy (`syncToken`), retry z backoffem przy limitach API.
- **Weryfikacja aplikacji OAuth przez Google** dla zakresów kalendarza — złożyć wcześnie.
- Źródłem prawdy jest **nasza baza**, Google to odbicie (wyjątek: zajętość prywatna terapeuty).

## Powiadomienia
- Push (Expo) — marketing + transakcyjne, tylko po zgodzie (iOS pyta systemowo; poproś w dobrym momencie, np. po pierwszej rezerwacji).
- SMS — tylko przypomnienia / odwołania. Koszt liczony.
- Cicha pora: nie wysyłaj marketingu 21:00–9:00.

## Środowiska
- lokalne (Supabase CLI), staging, produkcja. Migracje w repo (`supabase/migrations`). Seed z przykładowymi danymi obiektu.
- EAS Build / EAS Update do budowania i aktualizacji aplikacji.
