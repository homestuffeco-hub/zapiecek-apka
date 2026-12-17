-- 0042_move_evening_booking.sql — the owner moves a sauna-evening booking to another date (the evening is created when needed).
create or replace function admin_move_evening_booking(p_booking uuid, p_date date) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_session uuid;
begin
  perform assert_owner();
  if p_date is null then raise exception 'Wybierz dzień.'; end if;
  if not exists (select 1 from booking_items bi join sessions s on s.id = bi.session_id
                 where bi.booking_id = p_booking and s.kind = 'sauna_evening') then
    raise exception 'To nie jest rezerwacja na wieczór w saunie.';
  end if;
  v_session := ensure_sauna_evening(p_date);
  perform admin_edit_booking(p_booking, jsonb_build_object('sessionId', v_session));
end;
$$;
revoke all on function admin_move_evening_booking(uuid, date) from public, anon;
grant execute on function admin_move_evening_booking(uuid, date) to authenticated;
