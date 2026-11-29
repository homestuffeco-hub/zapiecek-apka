-- Wspólne funkcje testów bazy. Funkcje pg_temp żyją w jednej sesji — po \c wczytaj ten plik ponownie (\ir _helpers.sql).
\set QUIET on
\pset tuples_only on
\pset format unaligned
create function pg_temp.check(cond boolean, name text) returns text language sql as $$
  select case when coalesce(cond, false) then 'ok   ' || name else 'FAIL ' || name end $$;
create function pg_temp.expect_error(q text, needle text, name text) returns text language plpgsql as $$
begin
  execute q;
  return 'FAIL ' || name || ' (brak błędu)';
exception when others then
  if position(needle in sqlerrm) > 0 then return 'ok   ' || name; end if;
  return 'FAIL ' || name || ' (' || sqlerrm || ')';
end $$;
-- najbliższy podany dzień tygodnia, licząc od jutra (1 = poniedziałek … 7 = niedziela), data w Polsce
create function pg_temp.next_dow(p_dow int) returns date language sql as $$
  select t + ((p_dow - extract(isodow from t)::int + 7) % 7)
  from (select (now() at time zone 'Europe/Warsaw')::date + 1 as t) x $$;
-- wieczór w saunie dla daty (tak, jak widzi go aplikacja)
create function pg_temp.ev(p_date date) returns jsonb language sql as $$
  select app_sauna_evenings(p_date, 1)->'evenings'->0 $$;
-- godzina w Polsce danego dnia jako timestamptz
create function pg_temp.at(p_date date, p_time time) returns timestamptz language sql as $$
  select (p_date + p_time) at time zone 'Europe/Warsaw' $$;
