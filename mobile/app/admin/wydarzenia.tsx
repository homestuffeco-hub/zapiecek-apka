import { router, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { A, as, Btn, Card, ModeBadge, OwnerGate, BottomBar } from '@/src/admin-ui';
import { formatPrice } from '@/src/catalog';
import { CoverImage } from '@/src/photo-gallery';
import { plural } from '@/src/plural';
import { eventStatusLabel, hideEvent, hideOldEvents, reloadOwnerEvents, useSauna, type SaunaEvent } from '@/src/sauna';
import { dayLabel, dayOf, isoDate, timeRange } from '@/src/slots';
import { confirmAsk, notify } from '@/src/ui';

const count = (n: number) => `${n} ${plural(n, 'wydarzenie', 'wydarzenia', 'wydarzeń')}`;

// Wydarzenia (noce saunowe, ceremonie, warsztaty): lista, dodawanie, edycja, lista gości.
export default function AdminEventsScreen() {
  return <OwnerGate title="Wydarzenia"><AdminEvents /></OwnerGate>;
}

function AdminEvents() {
  const { ownerEvents } = useSauna();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { reloadOwnerEvents().catch((e) => setError((e as Error).message)); }, []);
  const upcoming = ownerEvents.filter((e) => e.status !== 'past' && e.status !== 'cancelled');
  const old = ownerEvents.filter((e) => e.status === 'past' || e.status === 'cancelled').reverse();
  const open = (id: string) => router.push({ pathname: '/admin/wydarzenie', params: { id } });

  // „Usuń z listy” (0069): wydarzenie znika tylko z Panelu, bilety, utarg i dukaty zostają w bazie
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try { await fn(); notify('Usunięto'); } catch (e) { notify('Nie udało się usunąć', (e as Error).message); } finally { setBusy(false); }
  };
  const remove = (e: SaunaEvent) =>
    confirmAsk('Usunąć z listy?', 'Wydarzenie zniknie z Panelu. Bilety, utarg i dukaty zostają.', 'Usuń', () => run(() => hideEvent(e.id)));
  const removeAll = () =>
    confirmAsk(`Usunąć z listy ${count(old.length)}?`, 'Znikną z Panelu wszystkie minione i odwołane wydarzenia. Bilety, utarg i dukaty zostają.',
      'Usuń wszystkie', () => run(hideOldEvents));

  const body = (e: SaunaEvent) => (
    <>
      {e.photos.length ? <CoverImage photos={e.photos} height={90} /> : null}
      <Text style={as.hint}>{dayLabel(dayOf(isoDate(e.start)))} · {timeRange(e.start, e.end)} · {e.type}{e.photos.length ? ` · ${e.photos.length} zdj.` : ''}</Text>
      <Text style={[as.body, { fontWeight: '700' }]}>{e.title}</Text>
      <Text style={[as.hint, { color: e.status === 'open' ? A.ok : e.status === 'cancelled' ? A.danger : A.accent }]}>
        {eventStatusLabel(e)} · {e.taken}/{e.capacity} miejsc{e.waiting ? ` · czeka ${e.waiting}` : ''}{e.price != null ? ` · ${formatPrice(e.price)}` : ''}
      </Text>
      {e.withRental && e.status !== 'cancelled' && e.status !== 'past' ? <Text style={[as.hint, { color: A.accent }]}>W tym czasie sauna jest też wynajęta</Text> : null}
    </>
  );
  const row = (e: SaunaEvent) => (
    <Pressable key={e.id} accessibilityRole="button" accessibilityLabel={`Edytuj ${e.title}`} onPress={() => open(e.id)}>
      <Card style={{ gap: 4, paddingVertical: 10 }}>{body(e)}</Card>
    </Pressable>
  );
  // minione i odwołane: przygaszona treść, a pod nią „Usuń z listy” (osobny przycisk, nie w środku karty do edycji)
  const oldRow = (e: SaunaEvent) => (
    <Card key={e.id} style={{ gap: 4, paddingVertical: 10 }}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Edytuj ${e.title}`} onPress={() => open(e.id)} style={{ gap: 4, opacity: 0.65 }}>
        {body(e)}
      </Pressable>
      <Btn kind="danger" label="Usuń z listy" onPress={() => remove(e)} disabled={busy} accessibilityLabel={`Usuń z listy: ${e.title}`}
        style={{ alignSelf: 'flex-start', minHeight: 48, minWidth: 48, paddingHorizontal: 4 }} />
    </Card>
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
        {old.length ? (
          <Btn kind="danger" label={busy ? 'Usuwam…' : `Usuń wszystkie minione (${old.length})`} onPress={removeAll} disabled={busy}
            accessibilityLabel={`Usuń z listy wszystkie minione i odwołane: ${count(old.length)}`} style={{ alignSelf: 'flex-start', borderWidth: 1, borderColor: A.danger }} />
        ) : null}
        {old.map(oldRow)}
      </ScrollView>
      <BottomBar>
        <Btn label="+ Dodaj wydarzenie" onPress={() => open('new')} style={{ flex: 1 }} />
      </BottomBar>
    </View>
  );
}
