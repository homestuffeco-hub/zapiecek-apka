import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { addShift, removeShift, useAvailability } from '@/src/availability';
import { isCatalogLoaded, roomsOf, useCatalog } from '@/src/catalog';
import { accountMissing, retry, useSession } from '@/src/session';
import { dayLabel, nextDays, worksOn } from '@/src/slots';
import { useDays } from '@/src/clock';
import { C } from '@/src/theme';
import { TimeInput } from '@/src/time-input';
import { Button, Chip, SectionTitle, notify, st } from '@/src/ui';

// „Mój grafik” — dochodzący masażysta sam otwiera dyżury, a klienci od razu widzą te godziny w rezerwacji.
// Masażysta zmienia tylko swój grafik, właściciel — grafik każdego (pilnuje baza: shift_add / shift_remove).
// Właściciel z karty masażysty (Panel → Masażyści → „Grafik tej osoby”, `?id=`) widzi od razu tę osobę.
const pad = (n: number) => String(n).padStart(2, '0');
const fmt = (min: number) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
const hm = (d: Date) => fmt(d.getHours() * 60 + d.getMinutes());
// Gotowe dyżury stykają się (10–14, 14–18, 18–22): można kliknąć dwa albo trzy po kolei, a godziny pracy się zsumują.
// (Wcześniej „Wieczór” 17–21 nachodził na „Popołudnie” 14–18 i baza odrzucała go jako nakładający się dyżur.)
const PRESETS: [string, number, number][] = [['Rano', 600, 840], ['Popołudnie', 840, 1080], ['Wieczór', 1080, 1320]];

export default function ScheduleScreen() {
  const DAYS = useDays(14);
  const session = useSession();
  const cat = useCatalog();
  const { busy, shifts } = useAvailability();
  const therapists = cat.therapists.filter((x) => x.active);
  const rooms = roomsOf(cat);
  const own = session.me?.therapistId ?? null;
  const { id } = useLocalSearchParams<{ id?: string }>();
  const linked = therapists.find((x) => x.id === id)?.id ?? null;
  const [picked, setPicked] = useState<string | null>(null);
  const me = session.isOwner ? (picked ?? linked ?? therapists.find((t) => t.external)?.id ?? therapists[0]?.id ?? null) : own;
  const [idx, setIdx] = useState(1);
  const [from, setFrom] = useState(14 * 60);
  const [to, setTo] = useState(20 * 60);
  const [saving, setSaving] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const day = DAYS[idx];
  const t = therapists.find((x) => x.id === me);

  if (!t) {
    // konto albo lista masażystów się nie wczytały: to nie jest brak logowania ani brak powiązania z masażystą
    const missing = accountMissing(session) || ((!!own || session.isOwner) && !isCatalogLoaded());
    const waiting = !session.ready || retrying || (missing && !session.error);
    return (
      <View style={st.screen}>
        <Stack.Screen options={{ title: 'Mój grafik', headerStyle: { backgroundColor: C.bg }, headerTintColor: C.text }} />
        <View style={st.content}>
          {waiting ? <Text style={st.muted}>Wczytuję…</Text> : missing ? (
            <View style={st.card}>
              <Text style={st.h2}>Brak połączenia</Text>
              <Text style={st.muted}>{session.error}</Text>
              <Button label="Spróbuj ponownie" onPress={() => { setRetrying(true); retry().finally(() => setRetrying(false)); }} />
            </View>
          ) : (
            <View style={st.card}>
              <Text style={st.h2}>Grafik dla masażystów</Text>
              <Text style={st.muted}>{session.me
                ? 'To konto nie jest jeszcze powiązane z masażystą. Poproś właściciela, żeby je połączył z Twoim grafikiem.'
                : 'Zaloguj się kontem masażysty, żeby otwierać swoje dyżury.'}</Text>
              {!session.me ? <Button label="Przejdź do konta" onPress={() => router.push('/konto')} /> : null}
            </View>
          )}
        </View>
      </View>
    );
  }

  const at = (min: number) => new Date(day.date.getFullYear(), day.date.getMonth(), day.date.getDate(), Math.floor(min / 60), min % 60);
  const myShifts = shifts.filter((s) => s.therapistId === t.id && s.start.toDateString() === day.key).sort((a, b) => +a.start - +b.start);
  const myBookings = busy.filter((b) => b.therapistId === t.id && b.roomId && b.start.toDateString() === day.key);
  const weekly = t.hours?.[day.date.getDay()];

  const run = async (fn: () => Promise<string | null>, title: string) => {
    if (saving) return;
    setSaving(true);
    const err = await fn();
    setSaving(false);
    if (err) notify(title, err);
  };
  const add = (f = from, e = to) => run(() => addShift(t.id, at(f), at(e)), 'Nie można dodać dyżuru');
  const remove = (id: string) => run(() => removeShift(id), 'Nie można usunąć dyżuru');
  const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };

  return (
    <View style={st.screen}>
      <Stack.Screen options={{ title: session.isOwner ? 'Grafik masażystów' : 'Mój grafik', headerStyle: { backgroundColor: C.bg }, headerTintColor: C.text }} />
      <ScrollView contentContainerStyle={st.content} keyboardShouldPersistTaps="handled">
        {session.isOwner ? (
          <View style={[st.card, { gap: 8 }]}>
            <Text style={st.muted}>Jako właściciel możesz otwierać dyżury każdemu. Wybierz masażystę:</Text>
            <View style={st.wrap}>
              {therapists.map((x) => <Chip key={x.id} label={`${x.name}${x.external ? ' (dochodzi)' : ''}`} selected={x.id === t.id} onPress={() => setPicked(x.id)} />)}
            </View>
          </View>
        ) : (
          <Text style={st.h2}>{t.name}</Text>
        )}

        <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {DAYS.map((d, i) => {
            const on = i === idx;
            const works = worksOn(t, d.date, shifts);
            return (
              <Pressable key={d.key} accessibilityRole="button" accessibilityLabel={`${dayLabel(d)}${works ? ', pracujesz' : ''}`} onPress={() => setIdx(i)}
                style={{ minWidth: 58, minHeight: 70, paddingVertical: 8, paddingHorizontal: 6, borderRadius: 12, alignItems: 'center', justifyContent: 'center', gap: 2, backgroundColor: on ? C.accent : C.surface }}>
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
            <Button label="Usuń" variant="ghost" onPress={() => remove(s.id)} />
          </View>
        ))}
        {!weekly && !myShifts.length ? <Text style={st.muted}>Tego dnia brak dyżuru — klienci nie mogą się zapisać.</Text> : null}

        {myBookings.length ? <SectionTitle>Wizyty tego dnia</SectionTitle> : null}
        {myBookings.map((b) => (
          <View key={`${+b.start}-${b.roomId}`} style={[st.card, { gap: 2 }]}>
            <Text style={st.body}>{hm(b.start)}–{hm(b.end)} · masaż</Text>
            <Text style={st.muted}>{rooms.find((r) => r.id === b.roomId)?.name ?? 'Gabinet'}</Text>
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
              <TimeInput value={fmt(v)} label={label} onChange={(t) => set(toMin(t))}
                inputStyle={{ minHeight: 48, borderWidth: 1, borderColor: C.line, borderRadius: 12, paddingHorizontal: 12, fontSize: 18, fontWeight: '800', color: C.text, backgroundColor: C.bg }} />
            </View>
          ))}
          <Button label={saving ? 'Zapisuję…' : `Otwórz ${fmt(from)}–${fmt(to)}`} onPress={() => add()} />
        </View>
        <Text style={st.muted}>Klienci od razu zobaczą te godziny w rezerwacji masażu.</Text>
      </ScrollView>
    </View>
  );
}
