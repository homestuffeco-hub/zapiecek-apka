// Panel → history of changes (0094): of one booking, voucher, pass or rental, of one person, or the latest changes made by the staff.
import { Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { A, as, Btn, Card, ModeBadge, OwnerGate } from '@/src/admin-ui';
import { changeText, HISTORY_PAGE, itemText, loadHistory, whoText, type HistoryEntry, type HistoryKind } from '@/src/history';
import { formatDateTime } from '@/src/slots';
import { notify } from '@/src/ui';

const KINDS: HistoryKind[] = ['booking', 'voucher', 'pass', 'rental'];

export default function AdminHistoryScreen() {
  return <OwnerGate title="Historia zmian"><AdminHistory /></OwnerGate>;
}

function AdminHistory() {
  const p = useLocalSearchParams<{ kind?: string; id?: string; actor?: string; name?: string }>();
  const kind = KINDS.find((k) => k === p.kind);
  const itemId = kind && p.id ? p.id : null, actor = itemId ? null : p.actor || null;
  const [list, setList] = useState<HistoryEntry[] | null>(null);
  const [more, setMore] = useState(false); // the last page was full, so there may be older ones
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);

  const load = useCallback(async () => {
    const n = ++seq.current;
    setError('');
    try {
      const r = await loadHistory({ item: kind && itemId ? { kind, id: itemId } : undefined, actor });
      if (n === seq.current) { setList(r); setMore(r.length === HISTORY_PAGE); }
    } catch (e) {
      if (n === seq.current) setError((e as Error).message);
    }
  }, [kind, itemId, actor]);
  useEffect(() => { load(); return () => { seq.current++; }; }, [load]);

  const older = async () => {
    const last = list?.at(-1);
    if (!last || busy) return;
    const n = seq.current;
    setBusy(true);
    try {
      const r = await loadHistory({ item: kind && itemId ? { kind, id: itemId } : undefined, actor, before: last.id });
      if (n === seq.current) { setList((cur) => [...(cur ?? []), ...r]); setMore(r.length === HISTORY_PAGE); }
    } catch (e) {
      notify('Nie udało się wczytać', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: 'Historia zmian', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content}>
        <ModeBadge />
        <Text style={as.h1} accessibilityRole="header">{actor && p.name ? p.name : 'Historia zmian'}</Text>
        <Text style={as.hint}>{itemId ? 'Kto i kiedy to zmieniał. ' : actor ? 'Co zmieniała ta osoba. ' : 'Ostatnie zmiany wprowadzone przez obsługę. '}Zapis działa od wprowadzenia roli Recepcja / Menedżer, wcześniejszych zmian tu nie ma.</Text>
        {error ? (
          <Card>
            <Text style={[as.body, { color: A.danger }]}>{error}</Text>
            <Btn label="Spróbuj ponownie" kind="secondary" onPress={load} />
          </Card>
        ) : !list ? <Text style={as.hint}>Wczytuję…</Text> : !list.length ? <Text style={as.hint}>Nie ma jeszcze żadnych zmian.</Text> : null}
        {(list ?? []).map((e) => (
          <Card key={e.id} style={{ gap: 3, paddingVertical: 10 }}>
            <Text style={as.hint}>{formatDateTime(new Date(e.at))} · {whoText(e)}</Text>
            <Text style={[as.body, { fontWeight: '700' }]}>{changeText(e)}</Text>
            {itemId ? null : <Text style={as.hint}>{itemText(e)}</Text>}
          </Card>
        ))}
        {more ? <Btn label={busy ? 'Wczytuję…' : 'Pokaż starsze'} kind="secondary" onPress={older} disabled={busy} /> : null}
      </ScrollView>
    </View>
  );
}
