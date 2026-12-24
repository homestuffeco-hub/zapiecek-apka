import { router, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { A, as, Btn, Card, DeskGate, ModeBadge, Pill } from '@/src/admin-ui';
import { canHideInquiry, hideClosedInquiries, hideInquiry, INQUIRY_STATUS, reloadInquiries, useOwner, type Inquiry } from '@/src/owner';
import { plural } from '@/src/plural';
import { useSession } from '@/src/session';
import { formatDateTime, timeRange } from '@/src/slots';
import { confirmAsk, notify } from '@/src/ui';

type Filter = 'all' | 'new' | 'offer_sent' | 'accepted' | 'closed';
const FILTERS: [Filter, string][] = [['all', 'Wszystkie'], ['new', 'Nowe'], ['offer_sent', 'Oferta wysłana'], ['accepted', 'Przyjęte'], ['closed', 'Zamknięte']];
// przyjęty wynajem, który już się odbył, jest też „zamknięty” i można go usunąć (0068)
const over = (q: Inquiry, now: Date) => q.status === 'accepted' && canHideInquiry(q, now);
const statusColor = (q: Inquiry, now: Date) =>
  q.status === 'new' ? A.danger : over(q, now) ? A.muted : q.status === 'accepted' ? A.ok : q.status === 'offer_sent' ? A.accent : A.muted;
const statusText = (q: Inquiry, now: Date) => (over(q, now) ? 'Przyjęte — termin minął' : INQUIRY_STATUS[q.status]);
const count = (n: number) => `${n} ${plural(n, 'zapytanie', 'zapytania', 'zapytań')}`;

// Zapytania o wynajem całego obiektu.
export default function AdminInquiriesScreen() {
  return <DeskGate title="Zapytania o wynajem"><AdminInquiries /></DeskGate>;
}

function AdminInquiries() {
  const owner = useSession().isOwner; // z listy usuwa tylko właściciel
  const { inquiries, inquiriesLoaded } = useOwner();
  const [filter, setFilter] = useState<Filter>('all');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { reloadInquiries().catch((e) => setError((e as Error).message)); }, []);
  const now = new Date();
  const shown = inquiries.filter((q) => filter === 'all' || (filter === 'closed' ? canHideInquiry(q, now) : q.status === filter));

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try { await fn(); } catch (e) { notify('Nie udało się usunąć', (e as Error).message); } finally { setBusy(false); }
  };
  const remove = (q: Inquiry) =>
    confirmAsk('Usunąć zapytanie?', 'Zniknie z listy w Panelu. Nie da się tego cofnąć w aplikacji.', 'Usuń', () => run(() => hideInquiry(q.id)));
  const removeAll = () =>
    confirmAsk(`Usunąć ${count(shown.length)}?`, 'Znikną z listy w Panelu odrzucone, odwołane i wynajmy, które już się odbyły. Nie da się tego cofnąć w aplikacji.',
      'Usuń wszystkie', () => run(hideClosedInquiries));

  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: 'Zapytania o wynajem', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content}>
        <ModeBadge />
        <Text style={as.h1}>Zapytania o wynajem</Text>
        <Text style={as.hint}>Formularz „Wynajem dla grupy” z aplikacji. Odpowiedz, a po zgodzie klienta zablokuj termin — sauna i gabinety będą wtedy niedostępne dla innych.</Text>
        {/* 0070 (uwaga nr 37): klient zadzwonił i zarezerwował saunę — wpis od razu blokuje termin */}
        <Btn label="+ Wpisz wynajem" kind="secondary" onPress={() => router.push('/admin/wynajem-nowy')} accessibilityLabel="Wpisz wynajem sauny z telefonu" />
        <View style={as.wrap}>
          {FILTERS.map(([id, label]) => <Pill key={id} label={label} selected={filter === id} onPress={() => setFilter(id)} />)}
        </View>
        {error ? <Text style={{ color: A.danger }}>{error}</Text> : null}
        {!inquiriesLoaded && !error ? <Text style={as.hint}>Wczytuję…</Text> : null}
        {owner && filter === 'closed' && shown.length ? (
          <Btn kind="danger" label={busy ? 'Usuwam…' : `Usuń wszystkie zamknięte (${shown.length})`} onPress={removeAll} disabled={busy}
            accessibilityLabel={`Usuń wszystkie zamknięte: ${count(shown.length)}`} style={{ alignSelf: 'flex-start', borderWidth: 1, borderColor: A.danger }} />
        ) : null}
        {inquiriesLoaded && !shown.length ? <Text style={as.hint}>Brak zapytań{filter === 'all' ? ' — gdy ktoś wyśle formularz, zobaczysz je tutaj.' : ' w tej grupie.'}</Text> : null}
        {shown.map((q) => (
          <Card key={q.id} style={{ gap: 4, paddingVertical: 10 }}>
            <Pressable accessibilityRole="button" accessibilityLabel={`Zapytanie: ${q.company ?? q.name}`} style={{ gap: 4 }}
              onPress={() => router.push({ pathname: '/admin/zapytanie', params: { id: q.id } })}>
              <Text style={[as.hint, { color: statusColor(q, now), fontWeight: '700' }]}>{statusText(q, now)}</Text>
              {/* cena ustalona z klientem (wpisana przez właściciela), a bez niej wg cennika */}
              {q.kind === 'sauna' ? <Text style={[as.hint, { color: A.accent, fontWeight: '800' }]}>🔥 Sauna na wyłączność{(q.price ?? q.quote) != null ? ` · ${q.price ?? q.quote} zł` : ''}</Text> : null}
              <Text style={[as.body, { fontWeight: '700' }]}>{q.company ? `${q.company} · ${q.name}` : q.name}</Text>
              <Text style={as.hint}>
                {[q.people ? `${q.people} os.` : null, q.status === 'accepted' && q.start && q.end ? `${formatDateTime(q.start)} (${timeRange(q.start, q.end)})` : q.when,
                  q.createdAt ? `${q.byOwner ? 'wpisane przez Zapiecek' : 'wysłane'} ${formatDateTime(new Date(q.createdAt))}` : null].filter(Boolean).join(' · ')}
              </Text>
            </Pressable>
            {/* aktywne (nowe, z ofertą, przyjęte z przyszłym terminem) trzeba najpierw odrzucić albo odwołać, więc bez „Usuń” */}
            {owner && canHideInquiry(q, now) ? (
              <Btn kind="danger" label="Usuń" onPress={() => remove(q)} disabled={busy} accessibilityLabel={`Usuń zapytanie: ${q.company ?? q.name}`}
                style={{ alignSelf: 'flex-start', minHeight: 48, minWidth: 48, paddingHorizontal: 4 }} />
            ) : null}
          </Card>
        ))}
        <View style={{ height: 8 }} />
      </ScrollView>
    </View>
  );
}
