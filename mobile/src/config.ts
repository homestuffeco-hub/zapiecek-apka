// Połączenie z bazą Supabase. Klucz „publishable” jest z założenia jawny (trafia do każdej
// zainstalowanej aplikacji) — dane chronią reguły dostępu (RLS) i funkcje w bazie.
// Klucze tajne (service_role / secret) NIGDY nie trafiają do aplikacji ani do repozytorium.
export const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? 'https://giqiqimtvrnkifsvnvrv.supabase.co';
export const SUPABASE_KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY ?? 'sb_publishable_-Thwssx-SNscdpjUXxMH-w_h2I0bcsb';
// Identyfikator projektu — używany przez podgląd na claude.ai (connector Supabase właściciela).
export const SUPABASE_PROJECT_REF = 'giqiqimtvrnkifsvnvrv';
export const ADDRESS = 'ul. Podgórna 11, 16-010 Studzianki';
// Publiczna strona: polityka prywatności (wymóg Google Play: link także w aplikacji).
export const PRIVACY_URL = 'https://sauna-zapiecek.expo.app/polityka-prywatnosci/';
export const TERMS_URL = 'https://sauna-zapiecek.expo.app/regulamin/';
export const SHOP_RULES_URL = 'https://sauna-zapiecek.expo.app/bony-i-karnety/';
export const RETURNS_URL = 'https://sauna-zapiecek.expo.app/reklamacje/';
export const COOKIES_URL = 'https://sauna-zapiecek.expo.app/cookies/';
export const FORUM_RULES_URL = 'https://sauna-zapiecek.expo.app/zasady-forum/';
/** Data wersji regulaminu i zasad bonów na stronie, którą klient akceptuje przy zapłacie. Nowa wersja na stronie = zmiana tutaj i OTA tego samego dnia. */
export const DOCS_VERSION = '2026-12-24';
// Nazwa connectora Supabase w claude.ai (dla podglądu).
export const PREVIEW_CONNECTOR = 'Supabase';
