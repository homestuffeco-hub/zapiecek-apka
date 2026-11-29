-- Domyślne uprawnienia jak w Supabase (dostęp i tak ograniczają reguły RLS).
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to anon, authenticated;
grant usage on all sequences in schema public to anon, authenticated;
