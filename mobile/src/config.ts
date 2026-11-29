// Połączenie z bazą Supabase. Klucz „publishable” jest z założenia jawny (trafia do każdej
// zainstalowanej aplikacji) — dane chronią reguły dostępu (RLS) i funkcje w bazie.
// Klucze tajne (service_role / secret) NIGDY nie trafiają do aplikacji ani do repozytorium.
export const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? 'https://giqiqimtvrnkifsvnvrv.supabase.co';
export const SUPABASE_KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY ?? 'sb_publishable_-Thwssx-SNscdpjUXxMH-w_h2I0bcsb';
// Identyfikator projektu — używany przez podgląd na claude.ai (connector Supabase właściciela).
export const SUPABASE_PROJECT_REF = 'giqiqimtvrnkifsvnvrv';
// Nazwa connectora Supabase w claude.ai (dla podglądu).
export const PREVIEW_CONNECTOR = 'Supabase';
