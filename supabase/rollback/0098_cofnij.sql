-- Cofa 0098 (baza bez danych o zdrowiu). Wszystko albo nic. Puszczać przez apply_migration pod nazwą 0098_cofnij.
-- Po cofnięciu klient znowu może sam zarezerwować zabieg z prądem albo ultradźwiękami, jeśli taki zabieg jest widoczny w cenniku.
-- Wraca pusta tabela client_health_notes z tą samą ochroną co przed 0098. Danych w niej nie było, więc nic nie ginie.
do $do$
declare
  v_fn regprocedure := 'public.book_appointment(uuid, uuid, uuid, timestamptz, uuid[], text, uuid, uuid)'::regprocedure;
  d text := replace(pg_get_functiondef(v_fn), E'\r', '');
  v_new text := replace($x$  -- a treatment with current, impulses or ultrasound is booked by the staff only (0098)
  if not v_owner and service_by_phone(p_service) then raise exception 'Ten zabieg umówisz przez telefon. Zadzwoń do nas, znajdziemy termin.'; end if;
$x$, E'\r', '');
begin
  if (length(d) - length(replace(d, v_new, ''))) / length(v_new) <> 1 then raise exception 'Funkcja book_appointment wygląda inaczej niż po 0098. Nic nie zmieniono.'; end if;
  execute replace(d, v_new, '');
end $do$;
drop function service_by_phone(uuid);
drop function uses_device(text);

create table client_health_notes (
  user_id uuid primary key references profiles(id) on delete cascade,
  allergies text,
  contraindications text,
  preferences text,
  updated_at timestamptz not null default now()
);
alter table client_health_notes enable row level security;
revoke insert, update, delete, truncate, references, trigger on client_health_notes from anon, authenticated;
create policy admin_all on client_health_notes for all using (is_admin()) with check (is_admin());
create policy own_health on client_health_notes for all using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy provider_client_health on client_health_notes for select using (
  exists (select 1 from bookings b join resource_reservations rr on rr.booking_id = b.id
          where b.client_id = client_health_notes.user_id and rr.provider_id = my_provider_id()
            and upper(rr.during) > now() - interval '30 days'));
