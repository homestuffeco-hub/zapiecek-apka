// Panel recepcji → Znajdź klienta (0094): search by name (by phone and e-mail with the switch), then visits, passes and vouchers of one client.
// Notes about clients, their purse and blocks stay on the owner's card of a client (klient.tsx).
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Linking, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { A, as, Btn, Card, DeskGate, ModeBadge } from '@/src/admin-ui';
import { deskMay, loadDeskClient, visitState, type DeskClient } from '@/src/desk';
import { leftText, passAdmin, type ClientHit } from '@/src/passes';
import { useSession } from '@/src/session';
import { formatDateTime, isoDate } from '@/src/slots';
import { money, plDate } from '@/src/vouchers';

export default function DeskClientScreen() {
  return <DeskGate title="Znajdź klienta"><FindClient /></DeskGate>;
}

const row = ({ pressed }: { pressed: boolean }) => [as.card, { gap: 2, paddingVertical: 10, minHeight: 48 }, pressed && { borderColor: A.accent }];

function FindClient() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: id ? 'Klient' : 'Znajdź klienta', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      {id ? <ClientCard id={id} /> : <Search />}
    </View>
  );
}

function Search() {
  const phones = deskMay(useSession(), 'phones');
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<ClientHit[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);
  const find = async () => {
    if (q.trim().length < 2) { setHits(null); return setError('Wpisz co najmniej 2 litery.'); }
    const n = ++seq.current;
    setBusy(true); setError('');
    try {
      const r = await passAdmin.findClients(q);
      if (n === seq.current) setHits(r);
    } catch (e) {
      if (n === seq.current) { setHits(null); setError((e as Error).message); }
    } finally {
      if (n === seq.current) setBusy(false);
    }
  };
  return (
    <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
      <ModeBadge />
      <Text style={as.h1} accessibilityRole="header">Znajdź klienta</Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <TextInput value={q} onChangeText={setQ} placeholder={phones ? 'Imię, telefon albo e-mail' : 'Imię albo nazwisko'} placeholderTextColor={A.muted}
          style={[as.input, { flex: 1 }]} accessibilityLabel="Szukaj klienta" onSubmitEditing={find} returnKeyType="search" autoCorrect={false} />
        <Btn label={busy ? 'Szukam…' : 'Szukaj'} kind="secondary" onPress={find} disabled={busy} />
      </View>
      <Text style={as.hint}>Klienci z kontem w aplikacji. Wizytę osoby bez konta znajdziesz w Planie dnia.</Text>
      {error ? <Text style={[as.body, { color: A.danger }]}>{error}</Text> : null}
      {hits && !hits.length ? <Text style={as.hint}>Nikogo nie znaleziono. Sprawdź pisownię.</Text> : null}
      {(hits ?? []).map((h) => (
        <Pressable key={h.id} accessibilityRole="button" accessibilityLabel={`Klient: ${h.name}`} style={row}
          onPress={() => router.push({ pathname: '/admin/znajdz-klienta', params: { id: h.id } })}>
          <Text style={[as.body, { fontWeight: '700' }]}>{h.name}</Text>
          {h.phone || h.email ? <Text style={as.hint}>{[h.phone, h.email].filter(Boolean).join(' · ')}</Text> : null}
        </Pressable>
      ))}
    </ScrollView>
  );
}

function ClientCard({ id }: { id: string }) {
  const [c, setC] = useState<DeskClient | null>(null);
  const [error, setError] = useState('');
  const seq = useRef(0);
  const load = useCallback(async () => {
    const n = ++seq.current;
    setError('');
    try {
      const r = await loadDeskClient(id);
      if (n === seq.current) setC(r);
    } catch (e) {
      if (n === seq.current) setError((e as Error).message);
    }
  }, [id]);
  useFocusEffect(useCallback(() => { load(); return () => { seq.current++; }; }, [load]));

  if (error && !c) {
    return (
      <View style={as.content}>
        <Card>
          <Text style={[as.body, { color: A.danger }]}>{error}</Text>
          <Btn label="Spróbuj ponownie" kind="secondary" onPress={load} />
        </Card>
      </View>
    );
  }
  if (!c) return <View style={as.content}><Text style={as.hint}>Wczytuję…</Text></View>;
  return (
    <ScrollView contentContainerStyle={as.content}>
      <ModeBadge />
      <Text style={as.h1} accessibilityRole="header">{c.name}</Text>
      {error ? <Text style={[as.hint, { color: A.danger }]}>Nie udało się odświeżyć: {error}</Text> : null}
      {c.phone ? <Btn kind="link" label={`Zadzwoń: ${c.phone}`} onPress={() => Linking.openURL(`tel:${c.phone!.replace(/\s/g, '')}`)} style={{ alignSelf: 'flex-start' }} /> : null}
      {c.email ? <Text style={as.hint}>{c.email}</Text> : null}

      <Text style={as.h2} accessibilityRole="header">Karnety i bony</Text>
      {!c.passes.length && !c.vouchers.length ? <Text style={as.hint}>Nie ma aktywnego karnetu ani bonu.</Text> : null}
      {c.passes.map((x) => (
        <Pressable key={x.id} accessibilityRole="button" accessibilityLabel={`Karnet nr ${x.number}: ${x.title}`} style={row} onPress={() => router.push({ pathname: '/admin/karnet', params: { id: x.id } })}>
          <Text style={[as.body, { fontWeight: '700' }]}>{x.title}</Text>
          <Text style={as.hint}>{[`karnet nr ${x.number}`, x.pending ? 'czeka na płatność' : leftText(x.left), x.validUntil ? `ważny do ${plDate(x.validUntil)}` : null].filter(Boolean).join(' · ')}</Text>
        </Pressable>
      ))}
      {c.vouchers.map((x) => (
        <Pressable key={x.id} accessibilityRole="button" accessibilityLabel={`Bon nr ${x.number}: ${x.title}`} style={row} onPress={() => router.push({ pathname: '/admin/bon', params: { id: x.id } })}>
          <Text style={[as.body, { fontWeight: '700' }]}>{x.title}</Text>
          <Text style={as.hint}>{[`bon nr ${x.number}`, x.pending ? 'czeka na płatność' : x.balance != null ? `zostało ${money(x.balance)}` : null, x.validUntil ? `ważny do ${plDate(x.validUntil)}` : null].filter(Boolean).join(' · ')}</Text>
        </Pressable>
      ))}

      <Text style={as.h2} accessibilityRole="header">Wizyty</Text>
      {!c.visits.length ? <Text style={as.hint}>Nie ma jeszcze żadnej wizyty.</Text> : null}
      {c.visits.map((v) => {
        const line = [v.start ? formatDateTime(v.start) : null, v.therapist, v.seats && v.seats > 1 ? `${v.seats} os.` : null, visitState(v)].filter(Boolean).join(' · ');
        return (
          <Pressable key={v.id} accessibilityRole="button" accessibilityLabel={`${v.title}, ${line}. Otwórz ten dzień`} style={row} disabled={!v.start}
            onPress={() => router.push({ pathname: '/plan', params: { day: isoDate(v.start!) } })}>
            <Text style={[as.body, { fontWeight: '700' }]}>{v.title}</Text>
            <Text style={as.hint}>{line}</Text>
          </Pressable>
        );
      })}
      {c.visits.length ? <Text style={as.hint}>Dotknij wizyty, żeby otworzyć ten dzień w Planie dnia. Tam ją zmienisz, rozliczysz albo odwołasz.</Text> : null}
    </ScrollView>
  );
}
