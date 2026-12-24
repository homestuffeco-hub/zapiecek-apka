-- No health data in the database (decision of 24.12.2026: we ask no questions about health, the therapist talks to the client in person).
-- 1. The table client_health_notes (allergies, contraindications) goes away. It was planned in 0001 and never used: no function, screen or
--    backup job names it. Backups list the tables by themselves and deleting an account reached it only through the foreign key.
--    If the table has any row, the migration stops and changes nothing.
-- 2. A treatment with electric current, impulses or ultrasound is not for everybody, and the app does not ask about health any more.
--    A client cannot book it alone, also from an older app and inside a promotion: the message says to call. The staff books it by hand as before
--    (therapist_add_visit, therapist_edit_visit; the owner also with book_appointment). Visits that are already booked stay as they are.
-- Stays on purpose, because older apps read it: services.requires_health_statement, the key "health" of event types and the health fields of the booking form.
-- Undo: supabase/rollback/0098_cofnij.sql. Test: supabase/tests/no_health.sql.

-- =====================================================================
-- 1. The empty table. No "cascade": an unknown thing that depends on it stops the migration.
do $do$
declare
  v_rows bigint;
begin
  if to_regclass('public.client_health_notes') is null then return; end if;
  perform set_config('lock_timeout', '5s', true); -- dropping the foreign key locks profiles for a moment; better to give up than to hold up the clients
  lock table public.client_health_notes in access exclusive mode;
  select count(*) into v_rows from public.client_health_notes;
  if v_rows > 0 then
    raise exception 'Tabela client_health_notes nie jest pusta (wierszy: %). Nic nie zmieniono. Najpierw trzeba zdecydować, co zrobić z tymi danymi.', v_rows;
  end if;
  drop table public.client_health_notes;
end $do$;

-- =====================================================================
-- 2. The same rule as usesDevice in mobile/src/booking-terms.ts, with the same test cases on both sides (supabase/tests/no_health.sql,
--    mobile/tests/booking-terms.test.mjs). Change both together. Polish letters are replaced by hand, because lower() depends on the locale of the server;
--    the spaces are the ones that JavaScript knows (a no-break space comes with a text pasted from a website). "Leave your electronics in the locker",
--    "an electronic ticket" and "electrolytes" are not a treatment, "an electronic massager" is.
create or replace function uses_device(p_words text) returns boolean
language sql immutable set search_path = public as $$
  select n ~ ('ultradzwi|elektro(?!nik|nicz|lit(?!ycz))|mikroprad|impuls|galwan|(?:^|[^a-z])prad(?:y|u|em|ow|ami|zie)?(?![a-z])'
           || '|elektroniczn(?:[a-z]* (?:stymul|akupunkt)|(?!ie)[a-z]* masaz)|(?:stymul|akupunkt)[a-z]* elektroniczn'
           || '|masaz(?:e|er[a-z]*)? elektr(?:yczn|oniczn)|masaz[a-z]* elektr(?:yczn|oniczn)(?:ego|ym|ych)')
      or regexp_split_to_array(n, '[^0-9a-z]+') && array['bem', 'rem', 'tim', 'tens', 'ems']
  from (select regexp_replace(translate(lower(coalesce(p_words, '')), 'ąćęłńóśźżĄĆĘŁŃÓŚŹŻ', 'acelnoszzacelnoszz'),
                              '[\s\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+', ' ', 'g') as n) x;
$$;
revoke all on function uses_device(text) from public, anon, authenticated;

-- Like phoneOnly in the app: name, short and full description, and the own descriptions (0058) of the active therapists who do this treatment.
create or replace function service_by_phone(p_service uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select uses_device(concat_ws(' ', s.name, s.short_description, s.description,
      (select string_agg(concat_ws(' ', x.short_description, x.description), ' ' order by p.sort, p.display_name)
         from provider_service_texts x join providers p on p.id = x.provider_id
        where x.service_id = s.id and provider_does_service(x.provider_id, s.id))))
    from services s where s.id = p_service), false);
$$;
revoke all on function service_by_phone(uuid) from public, anon, authenticated;

-- One check in the booking by a client. book_promotion books the massage through the same function, so a promotion is covered as well.
do $do$
declare
  v_fn regprocedure := 'public.book_appointment(uuid, uuid, uuid, timestamptz, uuid[], text, uuid, uuid)'::regprocedure;
  d text := replace(pg_get_functiondef(v_fn), E'\r', '');
  v_old text := replace($x$  if p_provider is null and not v_owner then raise exception 'Wybierz masażystę albo „Dowolna osoba”.'; end if;
$x$, E'\r', '');
  v_new text := replace($x$  -- a treatment with current, impulses or ultrasound is booked by the staff only (0098)
  if not v_owner and service_by_phone(p_service) then raise exception 'Ten zabieg umówisz przez telefon. Zadzwoń do nas, znajdziemy termin.'; end if;
$x$, E'\r', '');
begin
  if position('service_by_phone(' in d) > 0 then return; end if;
  if (length(d) - length(replace(d, v_old, ''))) / length(v_old) <> 1 then raise exception 'book_appointment looks different than after 0096. Nothing was changed.'; end if;
  execute replace(d, v_old, v_new || v_old);
end $do$;
