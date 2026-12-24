// Panel recepcji → Goście wydarzeń (0094): events with the list of guests, without changing the event itself (that is wydarzenie.tsx, owner only).
// ?id = one event, ?date = guests of the evening in the sauna on that day (from the plan of the day).
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { A, as, Btn, Card, DeskGate, ModeBadge } from '@/src/admin-ui';
import { getMode } from '@/src/backend';
import { loadDeskEvents, seatsText, type DeskEvent } from '@/src/desk';
import { GuestsCard } from '@/src/guests';
import { getSaunaState, reloadOwnerEvents, useSauna } from '@/src/sauna';
import { dayLabel, dayOf, formatDateTime, isoDate, timeRange } from '@/src/slots';

export default function DeskGuestsScreen() {
  return <DeskGate title="Goście wydarzeń"><DeskGuests /></DeskGate>;
}

async function load(): Promise<DeskEvent[]> {
  if (getMode() !== 'demo') return loadDeskEvents();
  await reloadOwnerEvents();
  return getSaunaState().ownerEvents.filter((e) => !e.cancelled && +e.end > Date.now() - 2 * 86_400_000)
    .map((e) => ({ id: e.id, title: e.title, type: e.type, start: e.start, end: e.end, taken: e.taken, capacity: e.capacity, waiting: e.waiting }));
}

function DeskGuests() {
  const { id, date } = useLocalSearchParams<{ id?: string; date?: string }>();
  const { sauna } = useSauna();
  const [events, setEvents] = useState<DeskEvent[] | null>(null);
  const [error, setError] = useState('');
  const seq = useRef(0);
  const reload = useCallback(async () => {
    const n = ++seq.current;
    setError('');
    try {
      const r = await load();
      if (n === seq.current) setEvents(r);
    } catch (e) {
      if (n === seq.current) setError((e as Error).message);
    }
  }, []);
  useFocusEffect(useCallback(() => { if (!date) reload(); return () => { seq.current++; }; }, [reload, date]));

  const day = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null;
  const evening = day ? sauna?.evenings.find((e) => e.date === day) ?? null : null;
  const event = id ? events?.find((e) => e.id === id) ?? null : null;
  const title = day ? `Sauna, ${dayLabel(dayOf(day))}` : event?.title ?? (id ? 'Lista gości' : 'Goście wydarzeń');
  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: id || day ? 'Lista gości' : 'Goście wydarzeń', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Text style={as.h1} accessibilityRole="header">{title}</Text>
        {error ? (
          <Card>
            <Text style={[as.body, { color: A.danger }]}>{error}</Text>
            <Btn label="Spróbuj ponownie" kind="secondary" onPress={reload} />
          </Card>
        ) : null}

        {day ? <GuestsCard sessionId={null} day={day} left={evening?.left ?? 0} canAdd={false} label={title} version={day} /> : id ? (
          <>
            {event ? <Text style={as.hint}>{[formatDateTime(event.start), event.type, seatsText(event)].filter(Boolean).join(' · ')}</Text> : null}
            {/* godziny i wolne miejsca znamy dopiero z listy; starsze wydarzenie pokazuje samych gości, bez dopisywania */}
            {events || error ? <GuestsCard sessionId={id} day={null} left={event ? Math.max(0, event.capacity - event.taken) : 0} label={title} start={event?.start} end={event?.end}
              canAdd={!!event && +event.end > Date.now()} version={event ? `${event.taken}-${event.waiting}` : ''} /> : <Text style={as.hint}>Wczytuję…</Text>}
          </>
        ) : !events ? (error ? null : <Text style={as.hint}>Wczytuję…</Text>) : !events.length ? <Text style={as.hint}>Nie ma zaplanowanych wydarzeń. Dodaje je właściciel.</Text>
          : events.map((e) => (
            <Pressable key={e.id} accessibilityRole="button" accessibilityLabel={`${e.title}, ${formatDateTime(e.start)}. Lista gości`}
              onPress={() => router.push({ pathname: '/admin/goscie', params: { id: e.id } })}
              style={({ pressed }) => [as.card, { gap: 2, paddingVertical: 10 }, pressed && { borderColor: A.accent }]}>
              <Text style={[as.body, { fontWeight: '700' }]}>{e.title}</Text>
              <Text style={as.hint}>{dayLabel(dayOf(isoDate(e.start)))}, {timeRange(e.start, e.end)}</Text>
              <Text style={as.hint}>{seatsText(e)}</Text>
            </Pressable>
          ))}
      </ScrollView>
    </View>
  );
}
