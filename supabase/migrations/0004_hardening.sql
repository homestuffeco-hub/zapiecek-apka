-- 0004: uszczelnienie po kontroli bezpieczeństwa Supabase (Security Advisor).
-- Nic nie zmienia w działaniu aplikacji — zamyka tylko to, czego nikt z zewnątrz nie powinien wywoływać.

-- Stała ścieżka wyszukiwania w funkcjach (ochrona przed podmianą obiektów).
alter function resource_tree(uuid) set search_path = public;
alter function touch_updated_at() set search_path = public;

-- Rozszerzenie btree_gist poza schemat public (zalecenie Supabase). Blokady podwójnych rezerwacji działają dalej.
create schema if not exists extensions;
alter extension btree_gist set schema extensions;

-- Rezerwacje, odwołania i panel właściciela: tylko dla zalogowanych (funkcje same sprawdzają, kto woła).
revoke execute on function book_session(uuid, int, text) from public, anon;
grant execute on function book_session(uuid, int, text) to authenticated;
revoke execute on function book_appointment(uuid, uuid, uuid, timestamptz, uuid[], text, uuid) from public, anon;
grant execute on function book_appointment(uuid, uuid, uuid, timestamptz, uuid[], text, uuid) to authenticated;
revoke execute on function cancel_booking(uuid) from public, anon;
grant execute on function cancel_booking(uuid) to authenticated;
revoke execute on function remove_service(uuid) from public, anon;
grant execute on function remove_service(uuid) to authenticated;
revoke execute on function block_resource_tree(uuid, tstzrange, uuid) from public, anon;
grant execute on function block_resource_tree(uuid, tstzrange, uuid) to authenticated;

-- Funkcje wewnętrzne (wołane tylko przez inne funkcje bazy i wyzwalacze) — niedostępne z zewnątrz.
revoke execute on function provider_available(uuid, tstzrange) from public, anon, authenticated;
revoke execute on function provider_does_service(uuid, uuid) from public, anon, authenticated;
revoke execute on function protect_booked_shift() from public, anon, authenticated;

-- Celowo zostają wykonywalne:
--  * is_admin(), my_provider_id() — używają ich reguły dostępu (RLS) przy każdym odczycie, także niezalogowanych;
--    zwracają tylko informację o osobie pytającej, nic więcej,
--  * session_seats_left() — publiczna liczba wolnych miejsc na wieczór/wydarzenie.
