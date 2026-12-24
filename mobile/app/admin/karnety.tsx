import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { A, as, Btn, Card, DeskGate, ModeBadge, Pill, BottomBar } from '@/src/admin-ui';
import { deskMay } from '@/src/desk';
import { EntryDots, PassBadge } from '@/src/pass-ui';
import { choiceText } from '@/src/payments';
import { leftText, passAdmin, PASS_FILTERS, usePasses, type Pass, type PassFilter } from '@/src/passes';
import { useSession } from '@/src/session';
import { money, plDate } from '@/src/vouchers';

// Karnety: podsumowanie, szukanie klienta w recepcji („odbij wejście”), lista z filtrami, sprzedaż.
export default function AdminPassesScreen() {
  return <DeskGate title="Karnety"><AdminPasses /></DeskGate>;
}

function AdminPasses() {
  const s = useSession(), sums = deskMay(s, 'reports'); // recepcja bez przełącznika „raporty” nie widzi sum (baza ich nie poda)
  const { list, overview: o } = usePasses();
  const [filter, setFilter] = useState<PassFilter>('active');
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback((f: PassFilter, q: string) => {
    setError(null);
    Promise.all([passAdmin.list(f, q), passAdmin.overview()]).catch((e) => setError((e as Error).message));
  }, []);
  useFocusEffect(useCallback(() => { reload(filter, search); }, [filter])); // eslint-disable-line react-hooks/exhaustive-deps
  const open = (p: Pass) => router.push({ pathname: '/admin/karnet', params: { id: p.id } });

  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: 'Karnety', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        {s.isOwner ? <Btn label="Karnety w ofercie (ceny, liczba wejść, ważność) ›" kind="link" onPress={() => router.push('/admin/karnety-oferta')} style={{ alignSelf: 'flex-start' }} /> : null}
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Stat n={String(o?.pending ?? '–')} l="do opłacenia" warn={!!o?.pending} onPress={() => setFilter('pending')} />
          <Stat n={String(o?.active ?? '–')} l={`aktywnych · ${o?.entriesLeft ?? 0} wejść do wykorzystania`} onPress={() => setFilter('active')} />
        </View>
        {sums ? (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Stat n={String(o?.soldMonth ?? '–')} l={`sprzedanych w tym miesiącu · ${money(o?.soldMonthValue ?? 0)}`} />
            <Stat n={String(o?.usedMonth ?? '–')} l="wejść wykorzystanych w tym miesiącu" />
          </View>
        ) : null}
        {o?.expiringSoon ? <Text style={[as.hint, { color: A.danger }]}>{o.expiringSoon} {o.expiringSoon === 1 ? 'karnet traci' : 'karnety tracą'} ważność w ciągu 2 tygodni — klienci dostaną przypomnienie.</Text> : null}

        <Card>
          <Text style={as.h2}>Klient z karnetem w recepcji</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TextInput value={search} onChangeText={setSearch} placeholder={deskMay(s, 'phones') ? 'Imię, telefon albo numer karnetu' : 'Imię albo numer karnetu'} placeholderTextColor="#A99A8C"
              style={[as.input, { flex: 1 }]} accessibilityLabel="Szukaj karnetu" onSubmitEditing={() => reload(filter, search)} returnKeyType="search" />
            <Btn label="Szukaj" kind="secondary" onPress={() => reload(filter, search)} />
          </View>
          <Text style={as.hint}>Otwórz karnet i dotknij „Odbij wejście”. Rezerwacje z aplikacji odbijają się same.</Text>
        </Card>

        <View style={as.wrap}>
          {PASS_FILTERS.map((f) => <Pill key={f.key} label={f.label} selected={filter === f.key} onPress={() => setFilter(f.key)} />)}
        </View>
        {error ? <Text style={{ color: A.danger }}>{error}</Text> : null}
        {!list.length && !error ? <Text style={as.hint}>{search ? 'Nic nie znaleziono.' : 'Brak karnetów w tej grupie.'}</Text> : null}
        {list.map((p) => (
          <Pressable key={p.id} accessibilityRole="button" accessibilityLabel={`Karnet nr ${p.number}: ${p.title}`} onPress={() => open(p)}
            style={({ pressed }) => [as.card, { gap: 4, paddingVertical: 10 }, pressed && { borderColor: A.accent }]}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <PassBadge state={p.state} light />
              <Text style={as.hint}>nr {p.number}</Text>
            </View>
            <Text style={[as.body, { fontWeight: '700' }]}>{p.holderName ?? 'bez imienia'}</Text>
            <Text style={as.hint}>{p.title}{p.therapist ? ` · u: ${p.therapist}` : ''}</Text>
            {p.state === 'active' ? <EntryDots left={p.left} total={p.entries} color={A.accent} dim={A.line} /> : null}
            <Text style={as.hint}>{p.state === 'pending' ? `${choiceText(p.payChoice)} · ${money(p.price)}`
              : `${leftText(p.left)}${p.validUntil ? ` · ważny do ${plDate(p.validUntil)}` : ''}`}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <BottomBar>
        <Btn label="+ Sprzedaj karnet" onPress={() => router.push('/admin/karnet-nowy')} style={{ flex: 1 }} />
      </BottomBar>
    </View>
  );
}

function Stat({ n, l, warn, onPress }: { n: string; l: string; warn?: boolean; onPress?: () => void }) {
  return (
    <Pressable accessibilityRole={onPress ? 'button' : undefined} onPress={onPress} disabled={!onPress}
      style={{ flex: 1, backgroundColor: A.card, borderRadius: 14, padding: 12, borderWidth: 1, borderColor: warn ? A.danger : A.line }}>
      <Text style={{ fontSize: 20, fontWeight: '800', color: warn ? A.danger : A.text }}>{n}</Text>
      <Text style={as.hint}>{l}</Text>
    </Pressable>
  );
}
