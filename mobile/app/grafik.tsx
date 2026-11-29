import { Stack } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useCatalog } from '@/src/catalog';
import { busy, rooms } from '@/src/mock';
import { dayLabel, nextDays, worksOn } from '@/src/slots';
import { shiftStore, useShifts } from '@/src/store';
import { C } from '@/src/theme';
import { Button, Chip, SectionTitle, notify, st } from '@/src/ui';

// „Mój grafik” — masażysta sam otwiera dyżury, a klienci od razu widzą te godziny w rezerwacji.
// Docelowo: zalogowany masażysta widzi tylko swój grafik (RLS: own_shifts), zapis do provider_shifts.
const DAYS = nextDays(14);
const pad = (n: number) => String(n).padStart(2, '0');
const fmt = (min: number) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
const hm = (d: Date) => fmt(d.getHours() * 60 + d.getMinutes());
const PRESETS: [string, number, number][] = [['Rano', 600, 840], ['Popołudnie', 840, 1080], ['Wieczór', 1020, 1260]];

export default function ScheduleScreen() {
  const shifts = useShifts();
  const therapists = useCatalog().therapists.filter((x) => x.active);
  const [me, setMe] = useState(therapists.find((t) => t.external)!.id); // w wersji próbnej: wybór „kim jestem”
  const [idx, setIdx] = useState(1);
  const [from, setFrom] = useState(14 * 60);
  const [to, setTo] = useState(20 * 60);
  const day = DAYS[idx];
  const t = therapists.find((x) => x.id === me)!;
  const at = (min: number) => new Date(day.date.getFullYear(), day.date.getMonth(), day.date.getDate(), Math.floor(min / 60), min % 60);

  const myShifts = shifts.filter((s) => s.therapistId === me && s.start.toDateString() === day.key)
    .sort((a, b) => +a.start - +b.start);
  const myBookings = busy.filter((b) => b.therapistId === me && b.start.toDateString() === day.key);
  const weekly = t.hours?.[day.date.getDay()];

  const add = (f = from, e = to) => {
    const err = shiftStore.add({ therapistId: me, start: at(f), end: at(e) });
    if (err) notify('Nie można dodać dyżuru', err);
  };
  const remove = (id: string, start: Date, end: Date) => {
    // Ta sama zasada co w bazie: nie usuwamy dyżuru, na który są już zapisani klienci.
    if (busy.some((b) => b.therapistId === me && b.start < end && start < b.end)) {
      return notify('Masz w tym czasie klientów', 'Najpierw przenieś ich wizyty, potem usuń dyżur.');
    }
    shiftStore.remove(id);
  };
  const step = (v: number, d: number) => Math.min(23 * 60, Math.max(7 * 60, v + d));

  return (
    <View style={st.screen}>
      <Stack.Screen options={{ title: 'Mój grafik', headerStyle: { backgroundColor: C.bg }, headerTintColor: C.text }} />
      <ScrollView contentContainerStyle={st.content}>
        <View style={[st.card, { borderStyle: 'dashed' }]}>
          <Text style={st.muted}>Wersja próbna — wybierz, kim jesteś (po zalogowaniu będzie to automatyczne):</Text>
          <View style={st.wrap}>
            {therapists.map((x) => <Chip key={x.id} label={`${x.name}${x.external ? ' (dochodzi)' : ''}`} selected={x.id === me} onPress={() => setMe(x.id)} />)}
          </View>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {DAYS.map((d, i) => {
            const on = i === idx;
            const works = worksOn(t, d.date, shifts);
            return (
              <Pressable key={d.key} accessibilityRole="button" accessibilityLabel={`${dayLabel(d)}${works ? ', pracujesz' : ''}`} onPress={() => setIdx(i)}
                style={{ width: 58, height: 70, borderRadius: 12, alignItems: 'center', justifyContent: 'center', gap: 2, backgroundColor: on ? C.accent : C.surface }}>
                <Text style={{ fontSize: 11, color: on ? C.onAccent : C.muted }}>{d.dow}</Text>
                <Text style={{ fontSize: 18, fontWeight: '800', color: on ? C.onAccent : C.text }}>{d.num}</Text>
                <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: works ? (on ? C.onAccent : C.accent) : 'transparent' }} />
              </Pressable>
            );
          })}
        </ScrollView>

        <SectionTitle>{dayLabel(day)}</SectionTitle>
        {weekly ? (
          <View style={st.card}><Text style={st.body}>Stałe godziny: {weekly[0]}–{weekly[1]}</Text></View>
        ) : null}
        {myShifts.map((s) => (
          <View key={s.id} style={[st.card, { flexDirection: 'row', alignItems: 'center' }]}>
            <Text style={[st.h2, { flex: 1 }]}>{hm(s.start)}–{hm(s.end)}</Text>
            <Button label="Usuń" variant="ghost" onPress={() => remove(s.id, s.start, s.end)} />
          </View>
        ))}
        {!weekly && !myShifts.length ? <Text style={st.muted}>Tego dnia nie masz dyżuru — klienci nie mogą się do Ciebie zapisać.</Text> : null}

        {myBookings.length ? <SectionTitle>Twoi klienci tego dnia</SectionTitle> : null}
        {myBookings.map((b) => (
          <View key={+b.start} style={[st.card, { gap: 2 }]}>
            <Text style={st.body}>{hm(b.start)}–{hm(b.end)} · masaż</Text>
            <Text style={st.muted}>{rooms.find((r) => r.id === b.roomId)!.name}</Text>
          </View>
        ))}

        <SectionTitle>Otwórz dyżur</SectionTitle>
        <View style={st.wrap}>
          {PRESETS.map(([label, f, e]) => (
            <Chip key={label} label={`${label} ${fmt(f)}–${fmt(e)}`} onPress={() => add(f, e)} />
          ))}
        </View>
        <View style={[st.card, { gap: 10 }]}>
          {([['Od', from, setFrom], ['Do', to, setTo]] as const).map(([label, v, set]) => (
            <View key={label} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={{ color: C.text, fontWeight: '700', width: 40 }}>{label}</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                <Button label="−" variant="ghost" onPress={() => set(step(v, -30))} />
                <Text style={{ color: C.text, fontSize: 18, fontWeight: '800', width: 60, textAlign: 'center' }}>{fmt(v)}</Text>
                <Button label="+" variant="ghost" onPress={() => set(step(v, 30))} />
              </View>
            </View>
          ))}
          <Button label={`Otwórz ${fmt(from)}–${fmt(to)}`} onPress={() => add()} />
        </View>
        <Text style={st.muted}>Klienci od razu zobaczą te godziny w rezerwacji masażu.</Text>
      </ScrollView>
    </View>
  );
}
