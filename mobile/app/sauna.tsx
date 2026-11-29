import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { eveningTaken, saunaEvening } from '@/src/mock';
import { plural, seatsLeft } from '@/src/plural';
import { dayLabel, nextDays } from '@/src/slots';
import { C } from '@/src/theme';
import { Button, SectionTitle, st, notify } from '@/src/ui';

const DAYS = nextDays(14);

// Wejście na saunę = jeden wieczór 17–23 z dostępem do całej strefy.
// W bazie: jedna sesja (sessions) na wieczór z limitem osób; rezerwacja przez book_session.
export default function SaunaScreen() {
  const [idx, setIdx] = useState(0);
  const [people, setPeople] = useState(2);
  const day = DAYS[idx];
  const left = saunaEvening.capacity - (eveningTaken[idx] ?? 0);
  const full = left < people;

  const confirm = () => {
    // Docelowo: supabase.rpc('book_session', { p_session, p_seats: people }) albo zapis na listę oczekujących
    notify(full ? 'Zapisano na listę oczekujących' : 'Zarezerwowano',
      `${dayLabel(day)} · ${saunaEvening.time}\n${people} ${plural(people, 'osoba', 'osoby', 'osób')}`);
  };

  return (
    <View style={st.screen}>
      <Stack.Screen options={{ title: 'Wieczór w saunie', headerStyle: { backgroundColor: C.bg }, headerTintColor: C.text }} />
      <ScrollView contentContainerStyle={st.content}>
        <View style={[st.card, { gap: 6 }]}>
          <Text style={st.label}>Jedno wejście na cały wieczór</Text>
          <Text style={st.h2}>{saunaEvening.time}</Text>
          <Text style={st.muted}>{saunaEvening.price} za osobę · korzystasz ze wszystkiego:</Text>
          {saunaEvening.included.map((x) => (
            <Text key={x} style={st.body}>·  {x}</Text>
          ))}
        </View>

        <SectionTitle>Wybierz wieczór</SectionTitle>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {DAYS.map((d, i) => {
            const on = i === idx;
            const l = saunaEvening.capacity - (eveningTaken[i] ?? 0);
            return (
              <Pressable key={d.key} accessibilityRole="button" accessibilityLabel={`${dayLabel(d)}, ${l === 0 ? 'brak miejsc' : seatsLeft(l)}`}
                onPress={() => setIdx(i)}
                style={{ width: 62, height: 72, borderRadius: 12, alignItems: 'center', justifyContent: 'center', gap: 1,
                  backgroundColor: on ? C.accent : C.surface }}>
                <Text style={{ fontSize: 11, color: on ? C.onAccent : C.muted }}>{d.dow}</Text>
                <Text style={{ fontSize: 18, fontWeight: '800', color: on ? C.onAccent : C.text }}>{d.num}</Text>
                <Text style={{ fontSize: 10, fontWeight: '700', color: on ? C.onAccent : l === 0 ? C.danger : l <= 5 ? C.accent : C.muted }}>
                  {l === 0 ? 'pełne' : `${l} ${plural(l, 'wolne', 'wolne', 'wolnych')}`}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <View style={[st.card, { gap: 8 }]}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={{ color: C.text, fontWeight: '800' }}>{dayLabel(day)}</Text>
            <Text style={{ color: left === 0 ? C.danger : left <= 5 ? C.accent : C.muted, fontWeight: '700' }}>
              {left === 0 ? 'Brak miejsc' : seatsLeft(left)}
            </Text>
          </View>
          <View style={{ height: 6, borderRadius: 3, backgroundColor: C.line }}>
            <View style={{ height: 6, borderRadius: 3, width: `${((saunaEvening.capacity - left) / saunaEvening.capacity) * 100}%`,
              backgroundColor: left === 0 ? C.danger : C.accent }} />
          </View>
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={{ color: C.text, fontWeight: '700' }}>Liczba osób</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <Button label="−" variant="ghost" onPress={() => setPeople(Math.max(1, people - 1))} />
            <Text style={{ color: C.text, fontSize: 18, fontWeight: '800' }}>{people}</Text>
            <Button label="+" variant="ghost" onPress={() => setPeople(Math.min(10, people + 1))} />
          </View>
        </View>

        <Pressable accessibilityRole="button" onPress={() => router.push('/zapytanie')}
          style={{ borderWidth: 1, borderStyle: 'dashed', borderColor: '#4A3D34', borderRadius: 14, padding: 12, flexDirection: 'row', gap: 10 }}>
          <Text style={[st.muted, { flex: 1 }]}>Cały obiekt tylko dla Was? Wieczór dla grupy lub firmy</Text>
          <Text style={{ color: C.accent, fontWeight: '700' }}>Zapytaj</Text>
        </Pressable>

        <Button label={full ? 'Zapisz mnie na listę oczekujących' : 'Rezerwuję'} onPress={confirm} />
      </ScrollView>
    </View>
  );
}
