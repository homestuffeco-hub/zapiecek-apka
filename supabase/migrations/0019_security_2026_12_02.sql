-- 0019: audyt bezpieczeństwa 02.12.2026. Opis: docs/08-audyt-bezpieczenstwa-2026-12-02.md, testy: tests/security_2026_12_02.sql.
-- Niczego nie kasuje z danych.

-- ===== S1: aplikacja zapisuje dane WYŁĄCZNIE przez funkcje bazy =====
-- Supabase domyślnie daje rolom anon/authenticated pełne prawa do każdej tabeli (insert/update/delete/truncate);
-- przed nadużyciem chroniły tylko reguły RLS. Część reguł „własnych” (lista oczekujących, zgody, tokeny push,
-- ustawienia powiadomień, dyżury) pozwalała zapisać wiersz wprost, z pominięciem sprawdzeń w funkcjach
-- (np. zapis na listę oczekujących bez limitu miejsc, antydatowana zgoda, cudzy token push).
-- Aplikacja nie używa bezpośrednich zapisów do tabel — wszystko idzie przez funkcje SECURITY DEFINER.
revoke insert, update, delete, truncate, references, trigger on all tables in schema public from anon, authenticated;
revoke usage, update on all sequences in schema public from anon, authenticated;
-- nowe tabele tworzone przez właściciela schematu: tylko odczyt (dalej ograniczony przez RLS)
alter default privileges in schema public revoke insert, update, delete, truncate, references, trigger on tables from anon, authenticated;
alter default privileges in schema public revoke usage, update on sequences from anon, authenticated;
do $$ begin
  -- w Supabase migracje wykonuje też rola supabase_admin — jej domyślne prawa także zawężamy (gdy istnieje i wolno)
  if exists (select 1 from pg_roles where rolname = 'supabase_admin') then
    begin
      execute 'alter default privileges for role supabase_admin in schema public revoke insert, update, delete, truncate, references, trigger on tables from anon, authenticated';
    exception when insufficient_privilege then null;
    end;
  end if;
end $$;

-- funkcja wewnętrzna wynajmu obiektu: wołana tylko z admin_accept_inquiry
revoke execute on function block_resource_tree(uuid, tstzrange, uuid) from public, anon, authenticated;

-- ===== S2: bezpośredni odczyt tabel bonów i karnetów =====
-- Reguła own_vouchers pokazywała kupującemu cały wiersz — także KOD bonu, który aplikacja celowo ukrywa do czasu
-- opłacenia, oraz wewnętrzną notatkę właściciela. To samo z karnetami (notatka właściciela, dane kupującego).
-- Aplikacja czyta je tylko przez app_my_vouchers / app_my_passes.
drop policy if exists own_vouchers on vouchers;
drop policy if exists own_redemptions on voucher_redemptions;
drop policy if exists own_passes on passes;
drop policy if exists own_pass_uses on pass_uses;

-- ===== S3: limit zapytań o wynajem liczony od nadawcy =====
-- Wcześniej: 30 zapytań na godzinę WSPÓLNIE dla wszystkich — jedna osoba mogła zablokować formularz
-- wszystkim klientom (i zasypać właściciela spamem). Teraz: 5 na godzinę z jednego konta albo adresu IP,
-- a wspólny próg bezpieczeństwa 120 na godzinę.
alter table venue_inquiries add column if not exists source_key text;
create index if not exists venue_inquiries_source_idx on venue_inquiries (source_key, created_at);

create or replace function request_source_key() returns text
language plpgsql stable set search_path = public as $$
declare
  h json;
  ip text;
begin
  if auth.uid() is not null then return 'user:' || auth.uid(); end if;
  begin
    h := nullif(current_setting('request.headers', true), '')::json;
  exception when others then h := null;
  end;
  ip := btrim(split_part(coalesce(h->>'cf-connecting-ip', h->>'x-real-ip', h->>'x-forwarded-for', ''), ',', 1));
  if ip = '' then return null; end if;
  return 'ip:' || left(ip, 64);
end $$;
revoke execute on function request_source_key() from public, anon, authenticated;

create or replace function public.submit_venue_inquiry(p jsonb)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_name text := btrim(coalesce(p->>'name', ''));
  v_company text := nullif(btrim(coalesce(p->>'company', '')), '');
  v_phone text := nullif(btrim(coalesce(p->>'phone', '')), '');
  v_email text := nullif(lower(btrim(coalesce(p->>'email', ''))), '');
  v_when text := nullif(btrim(coalesce(p->>'when', '')), '');
  v_msg text := nullif(btrim(coalesce(p->>'message', '')), '');
  v_source text := request_source_key();
  v_people int;
  v_id uuid;
begin
  if length(v_name) < 2 then raise exception 'Wpisz imię i nazwisko.'; end if;
  if length(v_name) > 80 or length(v_company) > 120 or length(v_when) > 200 then raise exception 'Za długi tekst — skróć, proszę.'; end if;
  if length(v_msg) > 2000 then raise exception 'Wiadomość może mieć najwyżej 2000 znaków.'; end if;
  if v_phone is null and v_email is null then raise exception 'Podaj telefon albo e-mail — inaczej nie odpowiemy.'; end if;
  if v_phone is not null and v_phone !~ '^\+?[0-9 ()-]{7,20}$' then raise exception 'Sprawdź numer telefonu.'; end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Sprawdź adres e-mail.'; end if;
  begin
    v_people := nullif(btrim(coalesce(p->>'people', '')), '')::int;
  exception when others then
    raise exception 'Liczbę osób wpisz cyframi, np. 20.';
  end;
  if v_people is not null and (v_people < 1 or v_people > 1000) then raise exception 'Liczba osób: od 1 do 1000.'; end if;
  -- ochrona przed zalewem formularza: od jednego nadawcy (konto albo adres IP) i wspólny próg bezpieczeństwa
  if v_source is not null and (select count(*) from venue_inquiries
                               where source_key = v_source and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'Za dużo zapytań w krótkim czasie. Zadzwoń do nas albo spróbuj za godzinę.';
  end if;
  if (select count(*) from venue_inquiries where created_at > now() - interval '1 hour') >= 120 then
    raise exception 'Za dużo zapytań w krótkim czasie. Zadzwoń do nas albo spróbuj za godzinę.';
  end if;
  insert into venue_inquiries (location_id, client_id, contact_name, company, phone, email, people, wanted_text, message, source_key)
    values (current_location(), auth.uid(), v_name, v_company, v_phone, v_email, v_people, v_when, v_msg, v_source)
    returning id into v_id;
  return v_id;
end;
$function$;
