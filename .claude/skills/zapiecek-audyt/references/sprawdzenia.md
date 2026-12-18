# Lista sprawdzeń

Źródła i terminy sprawdzone 18.12.2026. Terminy Google trzyma `zapiecek-sklep`. Oznaczenia MASVS to grupy standardu [OWASP MASVS](https://mas.owasp.org/MASVS/).

## A. Logowanie i role (tu szkoda jest największa)

| Nr | Sprawdź | Gdzie | Waga, gdy źle |
|---|---|---|---|
| A1 | Czy da się założyć konto na cudzy e-mail, które potem połączy się z Google prawdziwej osoby. Supabase chroni przed tym tylko konta z niepotwierdzonym adresem ([opis](https://supabase.com/docs/guides/auth/auth-identity-linking)) | `register_with_password`, wyzwalacze na `auth.identities`, `password_plus_google` | wysoka |
| A2 | Czy rola właściciela lub masażysty zależy od adresu, którego nikt nie sprawdził | `owner_promote`, `admin_link_therapist_account` | wysoka |
| A3 | Czy link `saunazapiecek://` przyjmuje gotowe tokeny albo wykonuje akcję bez pytania. Schemat może wywołać każda strona i aplikacja | `completeAuthFromUrl`, `app/auth-callback.tsx`, trasy z parametrami | średnia |
| A4 | Adresy powrotu w Supabase Auth: dokładne, bez gwiazdek | panel Supabase, człowiek | średnia |
| A5 | Limity prób: hasła, kody SMS, bony, zakładanie kont | `signup_attempts`, `voucher_claim_attempts`, `sms_log` | średnia |

## B. Baza i serwer

| Nr | Sprawdź | Gdzie | Waga, gdy źle |
|---|---|---|---|
| B1 | RLS na każdej tabeli, brak zapisu z API | `tables_without_rls`, `api_can_write` | krytyczna |
| B2 | Funkcje bez logowania nie oddają danych klientów | `anon_functions` | krytyczna |
| B3 | Każda funkcja sprawdza, kto woła | `no_visible_caller_check` + treść | krytyczna lub wysoka |
| B4 | Kolumny widoczne publicznie: bez telefonów, notatek, stawek i ustawień wewnętrznych | `public_read` | zależnie od danych |
| B5 | To, co aplikacja ukrywa, ukrywa też API (np. liczba miejsc) | porównaj ekran z `public_read` i `anon_functions` | niska |
| B6 | Cena, rabat i saldo liczone w bazie, po `for update` | funkcje `book_*`, `pay_*`, `admin_settle_booking` | wysoka |
| B7 | Tekst od użytkownika nie trafia do `execute` | `dynamic_sql` | krytyczna |
| B8 | Pliki: prywatne w prywatnym koszu, zapis tylko do swojego folderu | `buckets`, `storage_rules` | wysoka |
| B9 | Edge Functions bez `verify_jwt` mają własną kontrolę przed jakąkolwiek pracą. Klucz publishable nikogo nie uwierzytelnia ([opis](https://supabase.com/docs/guides/functions/auth)) | `list_edge_functions` + kod | wysoka |
| B10 | Kopia z ostatniej doby i druga poza Supabase, próba odtworzenia | `last_backups` | wysoka |

## C. Plik APK

| Nr | Sprawdź | Wynik skanera | Waga, gdy źle |
|---|---|---|---|
| C1 | Brak kluczy tajnych (STORAGE) | `SEKRETY` = 0. Trafienie obejrzyj w kontekście: Hermes skleja sąsiednie napisy | krytyczna |
| C2 | Wersja nie do debugowania, podpis nie „Android Debug” | `debuggable`, `debug_cert` | wysoka |
| C3 | Certyfikat ten sam co w poprzednim APK. Inny = telefony nie przyjmą aktualizacji | `cert_sha256` | blokada |
| C4 | Komponenty otwarte dla innych aplikacji mają uprawnienie (PLATFORM) | lista komponentów | średnia |
| C5 | Tylko potrzebne uprawnienia (PRIVACY) | lista uprawnień; nadmiar do `android.blockedPermissions` | niska, w sklepie średnia |
| C6 | Kopia Androida nie wynosi sesji logowania: `allowBackup` i miejsce tokenów (STORAGE) | `allowBackup`, `storage` w `src/backend.ts` | niska |
| C7 | Ruch tylko szyfrowany. Bez wpisu Android 7 i 8 dopuszcza `http://` (NETWORK) | `usesCleartextTraffic`, `minSdk`, adresy `http://` | niska, gdy wszystkie adresy to https |
| C8 | targetSdk i pamięć 16 KB | `targetSdk`, `PAMIĘĆ 16 KB` | blokada sklepu |

Certyfikat wersji 1.1.0 (wspólny dla versionCode 2 i 3), SHA-256: `24548bac7c2ab956100dad826931a15ad8b9ed80261b254de9cb6ceb4bf441b5`.

Skaner odczytuje podpis, ale go nie weryfikuje. Pełną weryfikację robi `apksigner` (Android SDK i Java, których na tym komputerze nie ma).

## D. Dostawa i biblioteki

| Nr | Sprawdź | Waga, gdy źle |
|---|---|---|
| D1 | Kto może wysłać aktualizację OTA: 2FA na Expo, GitHub, Google i Supabase. Bez podpisywania kodu ([płatny plan Expo](https://docs.expo.dev/eas-update/code-signing/)) przejęcie konta Expo oznacza obcy kod na wszystkich telefonach | wysoka |
| D2 | Luki w bibliotekach, które naprawdę trafiają do aplikacji | według użycia |
| D3 | Klucze po wycieku wymienione. Stan klucza Firebase Admin opisuje `CLAUDE.md` | wysoka |
| D4 | Powiadomienia bez wrażliwych treści na zablokowanym ekranie | niska |
| D5 | Awarie są zbierane, a ktoś dostaje wiadomość, gdy kopia lub cron przestanie działać | średnia |

## E. Na telefonie (potrzebny człowiek albo `adb`)

Wylogowanie czyści dane, link `saunazapiecek://` z przeglądarki, praca bez internetu, aktualizacja starego APK na nowy, zdjęcia z galerii, powiadomienie na zablokowanym ekranie, duża czcionka i czytnik TalkBack.

## Skąd pomysły

Sprawdzanie przez próbę obalenia: `mobile-security-skill` (MIT) i `fp-check` z Trail of Bits. Podział na „sprawdzone, ostrzeżenie, potrzebny dowód z zewnątrz”: `claude-android-audit-skill` (MIT). Wzorce kluczy: `mobile-security-mcp` (MIT). Treść napisana od nowa. Serwery MCP do jadx, apktool i MobSF pominięte: wymagają Javy lub Dockera i nie czytają kodu Hermes, w którym jest logika tej aplikacji. Serwery MCP do `adb` mają sens dopiero z podłączonym telefonem.
