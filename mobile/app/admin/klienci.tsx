// Owner's client list (0078, "edycja na maxa", partia 9): search, filters with counts, automatic blocking after no-shows, CSV export.
// A tap opens the client card (app/admin/klient.tsx). Data: src/client-flags-api.ts.
import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { A, as, Btn, Card, Field, ModeBadge, NumberField, OwnerGate, Pill, ToggleRow } from '@/src/admin-ui';
import {
  BLOCKED_MESSAGE_MAX, clientSettingsProblem, csvForClients, DEFAULT_BLOCKED_MESSAGE, exportFileName, filterClientsLocal, isVip,
  NO_SHOW_LIMIT_MAX, NO_SHOW_LIMIT_MIN, plDate, type ClientFilter, type ClientRow, type ClientSettings, type ClientsPage,
} from '@/src/client-flags';
import { exportClients, loadClients, saveClientSettings, shareCsv } from '@/src/client-flags-api';
import { notify } from '@/src/ui';

const DAY = 86_400_000;
const DEFAULT_LIMIT = 3; // suggested when the owner switches automatic blocking on
const FILTERS: readonly { id: ClientFilter; label: string }[] = [
  { id: 'all', label: 'Wszyscy' }, { id: 'vip', label: 'VIP' }, { id: 'blocked', label: 'Zablokowani' }, { id: 'noshow', label: 'Nieobecności' },
  { id: 'new', label: 'Nowi (30 dni)' }, { id: 'inactive', label: 'Nieaktywni (90 dni)' },
];

/** Same rules as client_rows() in the database; used while the whole list is on the phone. */
function fits(c: ClientRow, f: ClientFilter, now: number): boolean {
  switch (f) {
    case 'all': return true;
    case 'vip': return isVip(c.labels);
    case 'blocked': return c.blocked;
    case 'noshow': return c.noShows > 0;
    case 'new': return !!c.createdAt && +new Date(c.createdAt) > now - 30 * DAY;
    case 'inactive': return !c.lastVisit || +new Date(c.lastVisit) < now - 90 * DAY;
    default: { const name = f.slice('label:'.length).toLowerCase(); return c.labels.some((l) => l.toLowerCase() === name); }
  }
}

export default function ClientsAdminScreen() {
  return <OwnerGate title="Klienci"><Clients /></OwnerGate>;
}

type Draft = { on: boolean; limit: number; message: string };
const toDraft = (s: ClientSettings): Draft => ({ on: s.noShowLimit !== null, limit: s.noShowLimit ?? DEFAULT_LIMIT, message: s.blockedMessage });
type Found = { key: string; page: ClientsPage };

function Clients() {
  const [base, setBase] = useState<ClientsPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<ClientFilter>('all');
  const [found, setFound] = useState<Found | null>(null); // server search, only when the list is longer than one page
  const [foundError, setFoundError] = useState<string | null>(null);
  const [retryNo, setRetryNo] = useState(0);
  const [tools, setTools] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null); // unsaved settings; null = as saved
  const [busy, setBusy] = useState<'settings' | 'export' | null>(null);
  const req = useRef(0);
  const settingsSaves = useRef(0);

  const load = useCallback(() => {
    const n = ++req.current; // an older, slower answer must not replace a newer one
    const saves = settingsSaves.current;
    loadClients()
      .then((d) => {
        if (req.current !== n) return;
        const stale = settingsSaves.current !== saves; // settings saved meanwhile: take the new list, keep the saved settings
        setBase((cur) => (stale && cur ? { ...d, settings: cur.settings } : d));
        setError(null);
      })
      .catch((e) => { if (req.current === n) setError((e as Error).message); });
  }, []);
  useFocusEffect(useCallback(() => { load(); return () => { req.current++; }; }, [load]));

  const complete = !base || base.clients.length >= base.total;
  const labels = base?.labels.filter((l) => !isVip([l.label])) ?? []; // VIP has its own filter
  // the picked label may be gone after an edit on the client card
  const filter: ClientFilter = picked.startsWith('label:') && !labels.some((l) => `label:${l.label}` === picked) ? 'all' : picked;
  const query = q.trim();
  const remote = !complete && (query !== '' || filter !== 'all');
  const key = `${filter}|${query}`;

  useEffect(() => {
    if (!remote) return;
    let cancelled = false;
    setFoundError(null);
    const t = setTimeout(() => {
      loadClients({ q: query, filter })
        .then((page) => { if (!cancelled) setFound({ key: `${filter}|${query}`, page }); })
        .catch((e) => { if (!cancelled) setFoundError((e as Error).message); });
    }, 300);
    return () => { cancelled = true; clearTimeout(t); };
  }, [remote, query, filter, base, retryNo]); // base: a return to this screen refreshes the search too

  const local = useMemo(() => {
    const now = Date.now();
    return filterClientsLocal(base?.clients ?? [], query).filter((c) => fits(c, filter, now));
  }, [base, query, filter]);
  const counts = useMemo(() => {
    if (!base || base.clients.length < base.total) return null; // a cut list would give wrong numbers
    const now = Date.now();
    return Object.fromEntries(FILTERS.map((f) => [f.id, base.clients.filter((c) => fits(c, f.id, now)).length])) as Record<string, number>;
  }, [base]);

  const page = remote ? (found?.key === key ? found.page : null) : base;
  const shown = remote ? page?.clients ?? [] : local;
  const searching = remote && !page && !foundError;
  const cut = !!page && !complete && page.clients.length < page.total;

  const form = draft ?? (base ? toDraft(base.settings) : null);
  const change = (p: Partial<Draft>) => {
    if (!base) return;
    const saved = base.settings;
    setDraft((cur) => ({ ...(cur ?? toDraft(saved)), ...p }));
  };
  const saveSettings = async () => {
    if (!form || busy) return;
    const next: ClientSettings = { noShowLimit: form.on ? form.limit : null, blockedMessage: form.message };
    const problem = clientSettingsProblem(next);
    if (problem) return notify('Sprawdź ustawienia', problem);
    const sent = draft;
    setBusy('settings');
    try {
      const settings = await saveClientSettings(next);
      settingsSaves.current++;
      setBase((cur) => (cur ? { ...cur, settings } : cur));
      setDraft((cur) => (cur === sent ? null : cur)); // keep what was typed while saving
      notify('Zapisano');
    } catch (e) { notify('Nie udało się zapisać', (e as Error).message); } finally { setBusy(null); }
  };
  const download = async () => {
    if (busy) return;
    setBusy('export');
    try {
      // a full list is searched here (Polish letters do not matter), so the file holds exactly the people on the screen
      const rows = complete ? filterClientsLocal(await exportClients({ filter }), query) : await exportClients({ q: query, filter });
      if (!rows.length) notify('Lista jest pusta', 'Zmień szukanie albo filtr i spróbuj jeszcze raz.');
      else await shareCsv(csvForClients(rows), exportFileName(new Date()));
    } catch (e) { notify('Nie udało się pobrać listy', (e as Error).message); } finally { setBusy(null); }
  };

  const header = (
    <View style={{ gap: 14 }}>
      <ModeBadge />
      <Text accessibilityRole="header" style={as.h1}>{base ? `Klientów: ${base.total}` : 'Klienci'}</Text>
      {error ? <Card><Text style={[as.body, { color: A.danger }]}>{error}</Text><Btn label="Spróbuj ponownie" kind="secondary" onPress={load} /></Card> : null}
      {!base && !error ? <Text style={as.hint}>Wczytuję…</Text> : null}
      {base && form ? (
        <>
          <Card>
            <Field label="Szukaj klienta" value={q} onChangeText={setQ} placeholder="Imię, telefon albo e-mail" autoCorrect={false} autoCapitalize="none" returnKeyType="search" />
            <View style={as.wrap}>
              {FILTERS.map((f) => (
                <Pill key={f.id} label={counts ? `${f.label}: ${counts[f.id]}` : f.label} selected={filter === f.id} onPress={() => setPicked(f.id)} />
              ))}
              {labels.map((l) => (
                <Pill key={`label:${l.label}`} label={`${l.label} (${l.count})`} selected={filter === `label:${l.label}`} onPress={() => setPicked(`label:${l.label}`)} />
              ))}
            </View>
          </Card>

          <Btn label={tools ? 'Schowaj blokadę i eksport' : 'Blokada po nieobecnościach i eksport'} kind="secondary" onPress={() => setTools((v) => !v)} />
          {tools ? (
            <>
              <Card>
                <Text style={as.h2}>Blokada po nieobecnościach</Text>
                <ToggleRow label="Blokuj rezerwacje po nieobecnościach" hint="Liczą się tylko nieobecności klientów z kontem; wizyty wpisane z telefonu nie."
                  value={form.on} onChange={(on) => change({ on })} />
                {form.on ? (
                  <NumberField label="Po ilu nieobecnościach" hint={`Od ${NO_SHOW_LIMIT_MIN} do ${NO_SHOW_LIMIT_MAX}. O jedną wcześniej klient dostaje ostrzeżenie. Bez niego nikt nie zostanie zablokowany sam.`} integer value={form.limit} onChange={(limit) => change({ limit })} />
                ) : null}
                <Field label="Komunikat dla zablokowanego klienta" hint="Klient zobaczy go przy próbie rezerwacji." value={form.message} max={BLOCKED_MESSAGE_MAX} multiline
                  placeholder={DEFAULT_BLOCKED_MESSAGE} onChangeText={(message) => change({ message })} />
                <Btn label={busy === 'settings' ? 'Zapisuję…' : 'Zapisz ustawienia'} disabled={!!busy || !draft} onPress={saveSettings} />
              </Card>
              <Card>
                <Text style={as.h2}>Eksport</Text>
                <Text style={as.hint}>Plik otwiera się w Excelu i Arkuszach Google.{query || filter !== 'all' ? ' Zapiszą się tylko osoby z wybranego filtra i szukania.' : ''}</Text>
                <Btn label={busy === 'export' ? 'Przygotowuję…' : 'Pobierz listę (CSV)'} kind="secondary" disabled={!!busy} onPress={download} />
              </Card>
            </>
          ) : null}

          {remote && foundError ? (
            <Card><Text style={[as.body, { color: A.danger }]}>{foundError}</Text><Btn label="Spróbuj ponownie" kind="secondary" onPress={() => setRetryNo((n) => n + 1)} /></Card>
          ) : null}
          {searching ? <Text style={as.hint}>Szukam…</Text> : null}
          {cut ? <Text style={as.hint}>Widzisz pierwsze {page.clients.length} osób z {page.total}. Wpisz imię albo telefon, żeby znaleźć resztę.</Text> : null}
          {page && !shown.length ? (
            <Card><Text style={as.body}>{base.total ? (query ? 'Nikt nie pasuje do szukania.' : 'Nikogo nie ma w tym filtrze.') : 'Nie ma jeszcze klientów z kontem.'}</Text></Card>
          ) : null}
        </>
      ) : null}
    </View>
  );

  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: 'Klienci', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <FlatList data={shown} keyExtractor={(c) => c.id} renderItem={({ item }) => <ClientItem c={item} />} ListHeaderComponent={header}
        contentContainerStyle={as.content} keyboardShouldPersistTaps="handled" initialNumToRender={12} />
    </View>
  );
}

function Badge({ label, danger }: { label: string; danger?: boolean }) {
  return (
    <View style={[as.pill, { minHeight: 26, paddingHorizontal: 10 }, danger ? { borderColor: A.danger } : { backgroundColor: A.accentSoft, borderColor: A.accentSoft }]}>
      <Text style={[as.pillText, { fontSize: 12 }, danger && { color: A.danger }]}>{label}</Text>
    </View>
  );
}

function ClientItem({ c }: { c: ClientRow }) {
  const last = plDate(c.lastVisit), next = plDate(c.nextVisit);
  const contact = [c.phone, c.email].filter(Boolean).join(' · ');
  return (
    <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/admin/klient', params: { id: c.id } })}
      style={({ pressed }) => [as.card, { gap: 4, minHeight: 48 }, pressed && { backgroundColor: A.accentSoft }]}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
        <Text style={[as.body, { fontWeight: '800', flexShrink: 1 }]}>{c.name}</Text>
        {c.blocked ? <Badge label="Zablokowany" danger /> : null}
        {c.labels.map((l) => <Badge key={l} label={l} />)}
      </View>
      {contact ? <Text style={as.hint}>{contact}</Text> : null}
      <Text style={as.hint}>Wizyty: {c.visits}{last ? ` · ostatnia ${last}` : ''}{next ? ` · następna ${next}` : ''}</Text>
      {c.noShows > 0 ? <Text style={[as.hint, { color: A.danger, fontWeight: '700' }]}>Nieobecności: {c.noShows}</Text> : null}
      {c.notePreview ? <Text style={as.hint} numberOfLines={2}>Notatka: {c.notePreview}</Text> : null}
    </Pressable>
  );
}
