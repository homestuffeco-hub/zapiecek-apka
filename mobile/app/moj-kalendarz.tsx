// „Mój kalendarz Google” (0032) — masażysta podłącza swój kalendarz: jego masaże pojawiają się w nim same,
// a zajęte godziny z kalendarza blokują rezerwacje u niego w aplikacji.
import { Stack } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { A, act, as, Btn, Card, Field, ModeBadge } from '@/src/admin-ui';
import { loadMyCalendar, saveMyCalendar, type MyCalendar } from '@/src/calendar';
import { RobotCard, StatusLine } from '@/src/calendar-ui';
import { confirmAsk, notify } from '@/src/ui';

export default function MyCalendarScreen() {
  const [data, setData] = useState<MyCalendar | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cal, setCal] = useState('');

  const apply = useCallback((d: MyCalendar) => { setData(d); setCal(d.target?.calendarId ?? ''); }, []);
  useEffect(() => { loadMyCalendar().then(apply).catch((e) => setError((e as Error).message)); }, [apply]);
  useEffect(() => {
    if (data?.target?.status !== 'pending') return;
    const id = setInterval(() => { loadMyCalendar().then(setData).catch(() => {}); }, 20_000);
    return () => clearInterval(id);
  }, [data]);

  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: 'Mój kalendarz Google', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Text style={as.h1}>Mój kalendarz Google</Text>
        <Text style={as.hint}>
          Twoje masaże z aplikacji same pojawią się w Twoim Kalendarzu Google (z imieniem i telefonem klienta). A gdy w kalendarzu
          masz coś zajętego — np. lekarza albo urlop — klienci nie zarezerwują Cię w tym czasie. Treści Twoich wydarzeń nikt nie widzi,
          aplikacja bierze tylko godziny. Wydarzenia oznaczone w Google jako „Dostępny” nie blokują godzin.
        </Text>
        {error ? <Text style={{ color: A.danger }}>{error}</Text> : null}

        <RobotCard email={data?.serviceEmail ?? null} />

        <Card>
          <Text style={as.h2}>Mój kalendarz</Text>
          <StatusLine target={data?.target ?? null} />
          {data?.target?.status === 'ok' ? (
            <Text style={as.hint}>{data.busyNext7 ? `W najbliższym tygodniu blokujemy ${data.busyNext7} zajętych terminów z Twojego kalendarza.` : 'W najbliższym tygodniu nic z kalendarza nie blokuje Twoich godzin.'}</Text>
          ) : null}
          <Field label="Adres kalendarza" hint="zwykle Twój Gmail" value={cal} onChangeText={setCal}
            autoCapitalize="none" autoCorrect={false} keyboardType="email-address" placeholder="np. ania@gmail.com" />
          <Btn label="Zapisz" onPress={() => act(saveMyCalendar(cal).then((d) => {
            apply(d);
            notify('Zapisano', d.target ? 'Za 1–2 minuty zobaczysz tu „Działa”, a wizyty pojawią się w kalendarzu.' : 'Kalendarz odłączony.');
          }))} />
          {data?.target ? (
            <Btn label="Odłącz kalendarz" kind="danger" onPress={() => confirmAsk('Odłączyć kalendarz?',
              'Wizyty dodane przez aplikację znikną z Twojego kalendarza, a zajęte godziny z kalendarza przestaną blokować rezerwacje.',
              'Odłącz', () => { setCal(''); act(saveMyCalendar('').then(apply)); })} />
          ) : null}
        </Card>
      </ScrollView>
    </View>
  );
}
