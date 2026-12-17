// Zmiana zaplanowanej (jeszcze niewysłanej) wiadomości do klientów: tytuł, treść, termin (0041).
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { A, as, Btn, Card, Field, Label, ModeBadge, OwnerGate, Pill, Row, Stepper } from '@/src/admin-ui';
import { useDays } from '@/src/clock';
import { pushAdmin } from '@/src/push';
import { dayLabel, dayOf, formatDateTime, isoDate } from '@/src/slots';
import { notify } from '@/src/ui';

const toHHMM = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

export default function EditPushScreen() {
  return <OwnerGate title="Zmień wiadomość"><EditPush /></OwnerGate>;
}

function EditPush() {
  const p = useLocalSearchParams<{ id?: string; title?: string; body?: string; at?: string }>();
  const DAYS = useDays(30);
  const at = p.at ? new Date(p.at) : new Date();
  const [title, setTitle] = useState(p.title ?? '');
  const [body, setBody] = useState(p.body ?? '');
  const [day, setDay] = useState(isoDate(at));
  const [minutes, setMinutes] = useState(at.getHours() * 60 + at.getMinutes());
  const [busy, setBusy] = useState(false);
  const days = DAYS.some((d) => isoDate(d.date) === day) ? DAYS : [dayOf(day), ...DAYS];
  const d0 = dayOf(day).date;
  const when = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate(), 0, minutes);

  const save = async () => {
    if (!p.id) return;
    if (!title.trim() || !body.trim()) return notify('Wpisz tytuł i treść');
    if (+when <= Date.now()) return notify('Wybierz termin w przyszłości');
    setBusy(true);
    try { await pushAdmin.edit(p.id, { title, body, scheduledFor: when }); notify('Zapisano'); router.back(); }
    catch (e) { notify('Nie udało się zapisać', (e as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: 'Zmień wiadomość', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Text style={as.h1}>Zmień wiadomość</Text>
        <Text style={as.hint}>Tylko zaplanowane — wysłanej wiadomości nie da się już poprawić.</Text>
        <Card>
          <Field label="Tytuł" value={title} onChangeText={setTitle} max={65} />
          <Field label="Treść" value={body} onChangeText={setBody} max={240} multiline />
        </Card>
        <Card>
          <Label hint={formatDateTime(when)}>Kiedy wysłać</Label>
          <View style={as.wrap}>{days.map((d) => <Pill key={isoDate(d.date)} label={dayLabel(d)} selected={day === isoDate(d.date)} onPress={() => setDay(isoDate(d.date))} />)}</View>
          <Row right={<Stepper label="Godzina" value={minutes} step={30} min={0} max={23 * 60 + 30} format={toHHMM} onChange={setMinutes} />}>
            <Label>Godzina</Label>
          </Row>
        </Card>
        <Btn label={busy ? 'Zapisuję…' : 'Zapisz zmiany'} onPress={busy ? undefined : save} disabled={busy} />
      </ScrollView>
    </View>
  );
}
