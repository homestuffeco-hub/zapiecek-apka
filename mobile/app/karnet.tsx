import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { AppState, ScrollView, Text, View } from 'react-native';
import { useAvailability } from '@/src/availability';
import { CallUs } from '@/src/call-us';
import { returnText } from '@/src/massage-rules';
import { NotHere, useMine } from '@/src/no-connection';
import { EntryDots, PassBadge } from '@/src/pass-ui';
import { atTherapist, cancelMyPassOrder, entriesText, loadMyPasses, loadPassShop, usePasses } from '@/src/passes';
import { PayInProgress, PayOrder } from '@/src/pay-ui';
import { plural } from '@/src/plural';
import { formatDateTime } from '@/src/slots';
import { C } from '@/src/theme';
import { Button, Card, confirmAsk, notify, st } from '@/src/ui';
import { money, plDate } from '@/src/vouchers';

const BOOK: Record<string, { label: string; to: '/masaz' | '/wydarzenia' }> = {
  sauna: { label: 'Zobacz wydarzenia', to: '/wydarzenia' },
  massage: { label: 'Zarezerwuj masaż', to: '/masaz' },
  event: { label: 'Zobacz wydarzenia', to: '/wydarzenia' },
};

// Mój karnet: ile wejść zostało, do kiedy, historia, dane do przelewu (gdy czeka na płatność).
export default function MyPassScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { rules } = useAvailability();
  const { mine, mineLoaded, payOnline, payHours } = usePasses();
  const p = mine.find((x) => x.id === id) ?? null;
  const [busy, setBusy] = useState(false);
  const { lost, error, again } = useMine(async (on) => { if (!mineLoaded) await loadMyPasses(on); });
  // zapłata mogła dojść, gdy ekran leżał pod spodem albo aplikacja była w tle
  const pending = p?.state === 'pending';
  useFocusEffect(useCallback(() => {
    if (!pending) return;
    const load = () => { loadMyPasses(true).catch(() => {}); loadPassShop().catch(() => {}); };
    load();
    const sub = AppState.addEventListener('change', (x) => { if (x === 'active') load(); });
    return () => sub.remove();
  }, [pending]));
  const header = <Stack.Screen options={{ title: 'Karnet', headerStyle: { backgroundColor: C.bg }, headerTintColor: C.text }} />;
  if (!p) return <View style={[st.screen, st.content]}>{header}<NotHere loaded={mineLoaded && !lost} gone="Nie ma takiego karnetu." error={error} again={again} /></View>;
  const used = p.uses.filter((u) => !u.undone);
  const book = BOOK[p.kind];

  return (
    <View style={st.screen}>
      {header}
      <ScrollView contentContainerStyle={st.content}>
        <Card style={{ borderColor: C.accent, gap: 10 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <PassBadge state={p.state} />
            <Text style={st.muted}>nr {p.number}</Text>
          </View>
          <Text style={st.h1}>{p.title}</Text>
          {p.therapist ? <Text style={[st.body, { color: C.accent, fontWeight: '700' }]}>Do wykorzystania {atTherapist(p)} — przy rezerwacji masażu wybierz tę osobę.</Text> : null}
          <EntryDots left={p.left} total={p.entries} />
          <Text style={st.body}>{plural(p.left, 'Zostało', 'Zostały', 'Zostało')} <Text style={{ fontWeight: '800' }}>{entriesText(p.left)}</Text> z {p.entries}</Text>
          <Text style={st.muted}>{p.validUntil ? `Ważny do ${plDate(p.validUntil)}` : `Ważny ${p.validMonths} mies. od opłacenia`}</Text>
        </Card>

        {p.state === 'pending' ? (
          <Card>
            <Text style={st.label}>Czeka na płatność · {money(p.price)}</Text>
            {p.transfer ? (
              <>
                <Text selectable style={st.body}>{p.transfer.name}</Text>
                <Text selectable style={[st.body, { fontWeight: '700' }]}>{p.transfer.account}</Text>
                <Text selectable style={st.body}>Tytuł: <Text style={{ fontWeight: '700' }}>{p.transfer.title}</Text></Text>
                <Text style={st.muted}>Gdy przelew dotrze, karnet będzie gotowy — dostaniesz powiadomienie.</Text>
              </>
            ) : p.payment ? null : <Text style={st.body}>{p.payChoice === 'online' ? 'Dokończ płatność. Karnet będzie gotowy, gdy bank potwierdzi wpłatę, zwykle w kilka minut.'
              : 'Zapłać przy najbliższej wizycie w Zapiecku — od razu po opłaceniu karnet będzie gotowy.'}</Text>}
            {p.payment ? null : <Button label="Anuluj zamówienie" variant="ghost" onPress={busy ? undefined : () => confirmAsk('Anulować zamówienie?', p.title, 'Zatwierdź anulowanie', async () => {
              setBusy(true);
              try { await cancelMyPassOrder(p.id); notify('Zamówienie anulowane'); router.back(); } catch (e) { notify('Nie udało się', (e as Error).message); } finally { setBusy(false); }
            })} />}
          </Card>
        ) : null}
        {p.state === 'pending' && p.payment ? <PayInProgress payment={p.payment} /> : null}
        {p.state === 'pending' && !p.payment && !p.therapistId ? (
          <PayOrder kind="pass" item={{ ...p, amount: p.price }} online={payOnline} hours={payHours} onChanged={() => loadMyPasses(true)} />
        ) : null}

        {p.state === 'active' && book ? <Button label={book.label} onPress={() => router.push(book.to)} /> : null}
        {p.state === 'expired' ? <Card><Text style={st.body}>Karnet stracił ważność. Zadzwoń do nas — porozmawiamy, co da się zrobić z niewykorzystanymi wejściami.</Text><CallUs /></Card> : null}

        {used.length ? (
          <Card>
            <Text style={st.label}>Wykorzystane wejścia</Text>
            {used.map((u) => (
              <Text key={u.id} style={st.body}>
                {u.visit ? formatDateTime(new Date(u.visit)) : `${u.at.slice(8, 10)}.${u.at.slice(5, 7)}.${u.at.slice(0, 4)}`} · {entriesText(u.entries)}
              </Text>
            ))}
          </Card>
        ) : null}
        <Text style={st.muted}>Karnet jest imienny. {returnText(rules, 'wejście wróci na karnet', 'przepada')}</Text>
      </ScrollView>
    </View>
  );
}
