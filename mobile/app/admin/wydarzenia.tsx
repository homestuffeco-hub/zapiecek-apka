import { router, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { A, as, Btn, Card, ModeBadge, OwnerGate, BottomBar } from '@/src/admin-ui';
import { formatPrice } from '@/src/catalog';
import { CoverImage } from '@/src/photo-gallery';
import { eventStatusLabel, reloadOwnerEvents, useSauna, type SaunaEvent } from '@/src/sauna';
import { dayLabel, dayOf, isoDate, timeRange } from '@/src/slots';

// Wydarzenia (noce saunowe, ceremonie, warsztaty): lista, dodawanie, edycja, lista gości.
export default function AdminEventsScreen() {
  return <OwnerGate title="Wydarzenia"><AdminEvents /></OwnerGate>;
}

function AdminEvents() {
  const { ownerEvents } = useSauna();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { reloadOwnerEvents().catch((e) => setError((e as Error).message)); }, []);
  const upcoming = ownerEvents.filter((e) => e.status !== 'past' && e.status !== 'cancelled');
  const old = ownerEvents.filter((e) => e.status === 'past' || e.status === 'cancelled').reverse();
  const open = (id: string) => router.push({ pathname: '/admin/wydarzenie', params: { id } });

  const row = (e: SaunaEvent) => (
    <Pressable key={e.id} accessibilityRole="button" accessibilityLabel={`Edytuj ${e.title}`} onPress={() => open(e.id)}>
      <Card style={{ gap: 4, paddingVertical: 10, opacity: e.status === 'cancelled' || e.status === 'past' ? 0.65 : 1 }}>
        {e.photos.length ? <CoverImage photos={e.photos} height={90} /> : null}
        <Text style={as.hint}>{dayLabel(dayOf(isoDate(e.start)))} · {timeRange(e.start, e.end)} · {e.type}{e.photos.length ? ` · ${e.photos.length} zdj.` : ''}</Text>
        <Text style={[as.body, { fontWeight: '700' }]}>{e.title}</Text>
        <Text style={[as.hint, { color: e.status === 'open' ? A.ok : e.status === 'cancelled' ? A.danger : A.accent }]}>
          {eventStatusLabel(e)} · {e.taken}/{e.capacity} miejsc{e.waiting ? ` · czeka ${e.waiting}` : ''}{e.price != null ? ` · ${formatPrice(e.price)}` : ''}
        </Text>
        {e.withRental && e.status !== 'cancelled' && e.status !== 'past' ? <Text style={[as.hint, { color: A.accent }]}>W tym czasie sauna jest też wynajęta</Text> : null}
      </Card>
    </Pressable>
  );

  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: 'Wydarzenia', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content}>
        <ModeBadge />
        <Text style={as.h1}>Wydarzenia</Text>
        <Text style={as.hint}>Noce saunowe, ceremonie, warsztaty. Klienci widzą je w zakładce Wydarzenia i kupują bilety w aplikacji.</Text>
        {error ? <Text style={{ color: A.danger }}>{error}</Text> : null}
        <Text style={as.h2}>Nadchodzące ({upcoming.length})</Text>
        {upcoming.length ? upcoming.map(row) : <Text style={as.hint}>Brak zaplanowanych wydarzeń — dodaj pierwsze przyciskiem na dole.</Text>}
        {old.length ? <Text style={[as.h2, { marginTop: 8 }]}>Minione i odwołane (30 dni)</Text> : null}
        {old.map(row)}
      </ScrollView>
      <BottomBar>
        <Btn label="+ Dodaj wydarzenie" onPress={() => open('new')} style={{ flex: 1 }} />
      </BottomBar>
    </View>
  );
}
