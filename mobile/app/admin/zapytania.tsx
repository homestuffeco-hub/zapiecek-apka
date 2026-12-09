import { router, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { A, as, Card, ModeBadge, OwnerGate, Pill } from '@/src/admin-ui';
import { INQUIRY_STATUS, reloadInquiries, useOwner, type Inquiry } from '@/src/owner';
import { formatDateTime, timeRange } from '@/src/slots';

type Filter = 'all' | 'new' | 'offer_sent' | 'accepted' | 'closed';
const FILTERS: [Filter, string][] = [['all', 'Wszystkie'], ['new', 'Nowe'], ['offer_sent', 'Oferta wysłana'], ['accepted', 'Przyjęte'], ['closed', 'Zamknięte']];
const statusColor = (q: Inquiry) =>
  q.status === 'new' ? A.danger : q.status === 'accepted' ? A.ok : q.status === 'offer_sent' ? A.accent : A.muted;

// Zapytania o wynajem całego obiektu.
export default function AdminInquiriesScreen() {
  return <OwnerGate title="Zapytania o wynajem"><AdminInquiries /></OwnerGate>;
}

function AdminInquiries() {
  const { inquiries, inquiriesLoaded } = useOwner();
  const [filter, setFilter] = useState<Filter>('all');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { reloadInquiries().catch((e) => setError((e as Error).message)); }, []);
  const shown = inquiries.filter((q) => filter === 'all' || (filter === 'closed' ? q.status === 'rejected' || q.status === 'cancelled' : q.status === filter));

  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: 'Zapytania o wynajem', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content}>
        <ModeBadge />
        <Text style={as.h1}>Zapytania o wynajem</Text>
        <Text style={as.hint}>Formularz „Wynajem dla grupy” z aplikacji. Odpowiedz, a po zgodzie klienta zablokuj termin — sauna i gabinety będą wtedy niedostępne dla innych.</Text>
        <View style={as.wrap}>
          {FILTERS.map(([id, label]) => <Pill key={id} label={label} selected={filter === id} onPress={() => setFilter(id)} />)}
        </View>
        {error ? <Text style={{ color: A.danger }}>{error}</Text> : null}
        {!inquiriesLoaded && !error ? <Text style={as.hint}>Wczytuję…</Text> : null}
        {inquiriesLoaded && !shown.length ? <Text style={as.hint}>Brak zapytań{filter === 'all' ? ' — gdy ktoś wyśle formularz, zobaczysz je tutaj.' : ' w tej grupie.'}</Text> : null}
        {shown.map((q) => (
          <Pressable key={q.id} accessibilityRole="button" accessibilityLabel={`Zapytanie: ${q.company ?? q.name}`}
            onPress={() => router.push({ pathname: '/admin/zapytanie', params: { id: q.id } })}>
            <Card style={{ gap: 4, paddingVertical: 10 }}>
              <Text style={[as.hint, { color: statusColor(q), fontWeight: '700' }]}>{INQUIRY_STATUS[q.status]}</Text>
              {q.kind === 'sauna' ? <Text style={[as.hint, { color: A.accent, fontWeight: '800' }]}>🔥 Sauna na wyłączność{q.quote != null ? ` · ${q.quote} zł` : ''}</Text> : null}
              <Text style={[as.body, { fontWeight: '700' }]}>{q.company ? `${q.company} · ${q.name}` : q.name}</Text>
              <Text style={as.hint}>
                {[q.people ? `${q.people} os.` : null, q.status === 'accepted' && q.start && q.end ? `${formatDateTime(q.start)} (${timeRange(q.start, q.end)})` : q.when,
                  q.createdAt ? `wysłane ${formatDateTime(new Date(q.createdAt))}` : null].filter(Boolean).join(' · ')}
              </Text>
            </Card>
          </Pressable>
        ))}
        <View style={{ height: 8 }} />
      </ScrollView>
    </View>
  );
}
