-- 0052_no_single_evenings.sql — client feedback 17.12.2026 (Paweł, 18:45 and 18:59): no single entries for a sauna evening;
-- the client reserves a place at an event instead. The app no longer sells evenings (except inside the owner's promotions).
-- The automation "Dziś wieczorem jest jeszcze miejsce" advertised those entries every day, so it is switched off.
-- Reversible: select admin_set_push_automation('last_minute', true).
insert into push_automations (location_id, key, enabled)
  select id, 'last_minute', false from locations
  on conflict (location_id, key) do update set enabled = false;
