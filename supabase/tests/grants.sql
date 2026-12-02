-- Domyślne uprawnienia jak w Supabase: każda nowa tabela/funkcja/sekwencja w public dostaje
-- pełne prawa dla anon i authenticated (dostęp ograniczają reguły RLS i odebrania w migracjach).
-- Wgrywane PRZED migracjami — tak jak w prawdziwym projekcie Supabase.
grant usage on schema public to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on sequences to anon, authenticated;
alter default privileges in schema public grant all on functions to anon, authenticated;
