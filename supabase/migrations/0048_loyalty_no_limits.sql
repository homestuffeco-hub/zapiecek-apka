-- 0048_loyalty_no_limits.sql — client feedback 17.12.2026 (Paweł): "10 dukatów = 10 zł, jeżeli 1 zł to 1 dukat" and
-- "żadnych limitów, niech właściciel decyduje". The owner (and a therapist for his own program) types any number:
-- only values that cannot work are refused (zero or negative, more than 100% of the price paid with dukaty, a card with fewer than 2 visits).
-- Existing settings are not changed.

create or replace function admin_save_loyalty_settings(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v jsonb;
  k text;
  v_kinds jsonb;
begin
  perform assert_owner();
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Nieprawidłowe ustawienia.'; end if;
  for k in select jsonb_object_keys(p) loop
    if k not in ('enabled', 'earnPerZloty', 'valuePer100', 'minRedeem', 'maxRedeemPercent', 'validMonths', 'stampsEnabled', 'stampsVisits',
                 'stampKinds', 'rewardTitle', 'rewardValue', 'rewardValidMonths', 'welcomeEnabled', 'welcomePoints', 'birthdayEnabled',
                 'birthdayPoints', 'referralEnabled', 'referralPoints', 'referralFriendPoints') then
      raise exception 'Nieznane ustawienie: %', k;
    end if;
  end loop;
  v := loyalty_settings() || p;
  begin
    if (v->>'enabled')::boolean is null or (v->>'stampsEnabled')::boolean is null or (v->>'welcomeEnabled')::boolean is null
       or (v->>'birthdayEnabled')::boolean is null or (v->>'referralEnabled')::boolean is null then
      raise exception 'bad';
    end if;
    if (v->>'earnPerZloty')::numeric <= 0 or (v->>'earnPerZloty')::numeric > 100000 then raise exception 'Dukaty za 1 zł: liczba większa od zera.'; end if;
    if (v->>'valuePer100')::numeric <= 0 or (v->>'valuePer100')::numeric > 1000000 then raise exception 'Wartość 100 dukatów: liczba większa od zera.'; end if;
    if (v->>'minRedeem')::int < 1 then raise exception 'Najmniej do wymiany: co najmniej 1 dukat.'; end if;
    if (v->>'maxRedeemPercent')::int not between 1 and 100 then raise exception 'Część ceny płatna dukatami: od 1 do 100%% (nie więcej niż cała cena).'; end if;
    if (v->>'validMonths')::int < 1 then raise exception 'Ważność dukatów: co najmniej 1 miesiąc.'; end if;
    if (v->>'stampsVisits')::int < 2 then raise exception 'Karta wizyt: co najmniej 2 wizyty.'; end if;
    if (v->>'rewardValue')::numeric <= 0 then raise exception 'Wartość nagrody: liczba większa od zera.'; end if;
    if (v->>'rewardValidMonths')::int < 1 then raise exception 'Ważność nagrody: co najmniej 1 miesiąc.'; end if;
    if length(btrim(coalesce(v->>'rewardTitle', ''))) not between 1 and 60 then raise exception 'Nazwa nagrody: od 1 do 60 znaków.'; end if;
    if (v->>'welcomePoints')::int < 0 or (v->>'birthdayPoints')::int < 0
       or (v->>'referralPoints')::int < 0 or (v->>'referralFriendPoints')::int < 0 then
      raise exception 'Nagrody w dukatach: 0 albo więcej.';
    end if;
  exception
    when raise_exception then
      if sqlerrm = 'bad' then raise exception 'Nieprawidłowe ustawienia.'; end if;
      raise;
    when others then raise exception 'Nieprawidłowe ustawienia — sprawdź liczby.';
  end;
  v_kinds := coalesce(v->'stampKinds', '[]'::jsonb);
  if jsonb_typeof(v_kinds) <> 'array' or exists (select 1 from jsonb_array_elements_text(v_kinds) x where x not in ('masaz', 'sauna', 'wydarzenie')) then
    raise exception 'Karta wizyt: wybierz masaże, saunę i/lub wydarzenia.';
  end if;
  if (v->>'stampsEnabled')::boolean and jsonb_array_length(v_kinds) = 0 then
    raise exception 'Karta wizyt: zaznacz, co się liczy (masaże, sauna, wydarzenia).';
  end if;
  v := jsonb_set(v, '{rewardTitle}', to_jsonb(btrim(v->>'rewardTitle')));
  update locations set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{loyalty}', v) where id = current_location();
  -- mniejsza karta od dziś: kto ma komplet — dostaje nagrodę od razu
  perform loyalty_check_card(c.client_id) from (select distinct client_id from loyalty_stamps
                                                where location_id = current_location() and undone_at is null and rewarded_at is null) c;
  return loyalty_settings();
end;
$$;

create or replace function therapist_save_loyalty(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := provider_target(p);
  q jsonb := p - 'id';
  v jsonb;
  k text;
begin
  if q is null or jsonb_typeof(q) <> 'object' then raise exception 'Nieprawidłowe ustawienia.'; end if;
  for k in select jsonb_object_keys(q) loop
    if k not in ('enabled', 'earnPerZloty', 'valuePer100', 'minRedeem', 'maxRedeemPercent', 'validMonths', 'stampsEnabled', 'stampsVisits',
                 'rewardTitle', 'rewardValue', 'rewardValidMonths') then
      raise exception 'Nieznane ustawienie: %', k;
    end if;
  end loop;
  v := (loyalty_settings_for(v_id) - 'stampKinds' - 'welcomeEnabled' - 'birthdayEnabled' - 'referralEnabled') || q;
  begin
    if (v->>'enabled')::boolean is null or (v->>'stampsEnabled')::boolean is null then raise exception 'bad'; end if;
    if (v->>'earnPerZloty')::numeric <= 0 or (v->>'earnPerZloty')::numeric > 100000 then raise exception 'Dukaty za 1 zł: liczba większa od zera.'; end if;
    if (v->>'valuePer100')::numeric <= 0 or (v->>'valuePer100')::numeric > 1000000 then raise exception 'Wartość 100 dukatów: liczba większa od zera.'; end if;
    if (v->>'minRedeem')::int < 1 then raise exception 'Najmniej do wymiany: co najmniej 1 dukat.'; end if;
    if (v->>'maxRedeemPercent')::int not between 1 and 100 then raise exception 'Część ceny płatna dukatami: od 1 do 100%% (nie więcej niż cała cena).'; end if;
    if (v->>'validMonths')::int < 1 then raise exception 'Ważność dukatów: co najmniej 1 miesiąc.'; end if;
    if (v->>'stampsVisits')::int < 2 then raise exception 'Karta wizyt: co najmniej 2 wizyty.'; end if;
    if (v->>'rewardValue')::numeric <= 0 then raise exception 'Wartość nagrody: liczba większa od zera.'; end if;
    if (v->>'rewardValidMonths')::int < 1 then raise exception 'Ważność nagrody: co najmniej 1 miesiąc.'; end if;
    if length(btrim(coalesce(v->>'rewardTitle', ''))) not between 1 and 60 then raise exception 'Nazwa nagrody: od 1 do 60 znaków.'; end if;
  exception
    when raise_exception then
      if sqlerrm = 'bad' then raise exception 'Nieprawidłowe ustawienia.'; end if;
      raise;
    when others then raise exception 'Nieprawidłowe ustawienia — sprawdź liczby.';
  end;
  v := jsonb_set(v, '{rewardTitle}', to_jsonb(btrim(v->>'rewardTitle')));
  update providers set loyalty = v where id = v_id;
  -- mniejsza karta od dziś: kto ma komplet u tego masażysty — dostaje nagrodę od razu
  perform loyalty_check_card(c.client_id, v_id) from (select distinct client_id from loyalty_stamps
                                                      where provider_id = v_id and undone_at is null and rewarded_at is null) c;
  return therapist_loyalty(case when is_owner() and p ? 'id' then v_id end);
end;
$$;
