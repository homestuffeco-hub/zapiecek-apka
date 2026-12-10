// Supabase Edge Function `calendar-sync` — pośrednik między bazą a Google Calendar.
// Sekrety (Supabase → Edge Functions → Secrets): GOOGLE_SA_KEY (klucz JSON konta usługi), CALENDAR_SYNC_SECRET
// (ten sam co w Vault bazy: 'calendar_sync_secret'). Wdrażana bez weryfikacji JWT — chroni ją nagłówek x-sync-secret.
import { handle } from './sync.ts';

Deno.serve((req) => handle(req, {
  saKey: Deno.env.get('GOOGLE_SA_KEY'),
  secret: Deno.env.get('CALENDAR_SYNC_SECRET'),
}));
