// Kalendarz Google (0032): kalendarz Pawła (co do niego wysyłać) i kalendarze masażystów.
import { Stack } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { A, act, as, Btn, Card, Field, ModeBadge, OwnerGate, ToggleRow } from '@/src/admin-ui';
import {
  DEFAULT_SEND, loadAdminCalendar, resyncCalendar, saveOwnerCalendar, setTherapistCalendar,
  type AdminCalendar, type CalSend,
} from '@/src/calendar';
import { RobotCard, StatusLine } from '@/src/calendar-ui';
import { confirmAsk, notify } from '@/src/ui';

export default function AdminCalendarScreen() {
  return <OwnerGate title="Kalendarz Google"><AdminCalendarView /></OwnerGate>;
}

function AdminCalendarView() {
  const [data, setData] = useState<AdminCalendar | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cal, setCal] = useState('');
  const [send, setSend] = useState<CalSend>(DEFAULT_SEND);
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  const apply = useCallback((d: AdminCalendar) => {
    setData(d);
    setCal(d.owner?.calendarId ?? '');
    setSend(d.owner?.send ?? DEFAULT_SEND);
    setDrafts(Object.fromEntries(d.therapists.map((t) => [t.id, t.target?.calendarId ?? ''])));
  }, []);
  const load = useCallback(() => loadAdminCalendar().then(apply).catch((e) => setError((e as Error).message)), [apply]);
  useEffect(() => { load(); }, [load]);
  // Stan połączenia zmienia się w ciągu 1–2 minut po zapisaniu — odświeżamy sami.
  useEffect(() => {
    const waiting = data && (data.owner?.status === 'pending' || data.therapists.some((t) => t.target?.status === 'pending') || data.pending > 0);
    if (!waiting) return;
    const id = setInterval(() => { loadAdminCalendar().then(setData).catch(() => {}); }, 20_000);
    return () => clearInterval(id);
  }, [data]);

  const saveOwner = () => act(saveOwnerCalendar(cal, send).then((d) => {
    apply(d);
    notify('Zapisano', d.owner ? 'W ciągu 1–2 minut wizyty pojawią się w Twoim kalendarzu.' : 'Kalendarz odłączony.');
  }));
  const saveTherapist = (id: string, name: string) => act(setTherapistCalendar(id, drafts[id] ?? '').then((d) => {
    apply(d);
    notify('Zapisano', (drafts[id] ?? '').trim() ? `Kalendarz: ${name}. Stan zobaczysz za 1–2 minuty.` : `${name}: kalendarz odłączony.`);
  }));

  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: 'Kalendarz Google', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Text style={as.h1}>Kalendarz Google</Text>
        <Text style={as.hint}>
          Wizyty z aplikacji same trafiają do Kalendarza Google — Twojego i masażystów — w ciągu 1–2 minut. Odwołanie albo
          zmiana w aplikacji poprawia kalendarz. A zajęte godziny w kalendarzu masażysty (lekarz, urlop) blokują jego
          rezerwacje w aplikacji. Do Google trafia samo słowo „Masaż”: nazwa zabiegu, uwagi klientów i informacje o zdrowiu
          zostają w aplikacji.
        </Text>
        {error ? <Text style={{ color: A.danger }}>{error}</Text> : null}

        <RobotCard email={data?.serviceEmail ?? null} />

        <Card>
          <Text style={as.h2}>Twój kalendarz</Text>
          <StatusLine target={data?.owner ?? null} />
          <Text style={as.hint}>
            Twój kalendarz jest tylko kopią z aplikacji: wpis dodany ręcznie w Google nie blokuje wynajmu ani masaży (blokują tylko
            zajęte godziny z kalendarza masażysty).
          </Text>
          <Field label="Adres kalendarza" hint="Twój Gmail albo identyfikator osobnego kalendarza"
            value={cal} onChangeText={setCal} autoCapitalize="none" autoCorrect={false} keyboardType="email-address"
            placeholder="np. saunazapiecek@gmail.com" />
          <Text style={as.label}>Co wysyłać do Twojego kalendarza</Text>
          <ToggleRow label="Masaże" hint="każda wizyta z imieniem klienta i masażystą" value={send.massage} onChange={(v) => setSend({ ...send, massage: v })} />
          <ToggleRow label="Wieczory w saunie" hint="jeden wpis na wieczór z liczbą gości (gdy ktoś jest zapisany)" value={send.sauna} onChange={(v) => setSend({ ...send, sauna: v })} />
          <ToggleRow label="Wydarzenia" hint="noce saunowe, ceremonie — z liczbą sprzedanych miejsc" value={send.event} onChange={(v) => setSend({ ...send, event: v })} />
          <ToggleRow label="Wynajmy" hint="sauna na wyłączność i wynajem obiektu po potwierdzeniu" value={send.rental} onChange={(v) => setSend({ ...send, rental: v })} />
          <Btn label="Zapisz" onPress={saveOwner} />
          {data?.owner ? (
            <Btn label="Odłącz mój kalendarz" kind="danger" onPress={() => confirmAsk('Odłączyć kalendarz?',
              'Wpisy dodane przez aplikację znikną z Twojego kalendarza.', 'Odłącz', () => { setCal(''); act(saveOwnerCalendar('', send).then(apply)); })} />
          ) : null}
        </Card>

        <Card>
          <Text style={as.h2}>Kalendarze masażystów</Text>
          <Text style={as.hint}>
            Masażysta może ustawić to sam w swoim panelu („Mój kalendarz Google”). Tu widzisz stan wszystkich i możesz wpisać adres za kogoś
            — on i tak musi udostępnić swój kalendarz robotowi.
          </Text>
          {(data?.therapists ?? []).map((t) => (
            <View key={t.id} style={{ gap: 6, borderTopWidth: 1, borderTopColor: A.line, paddingTop: 10 }}>
              <Text style={[as.body, { fontWeight: '800' }]}>{t.name}{t.active ? '' : ' (nie przyjmuje)'}</Text>
              <StatusLine target={t.target} />
              {t.target?.status === 'ok' ? (
                <Text style={as.hint}>{t.busyNext7 ? `Z jego kalendarza blokujemy ${t.busyNext7} zajętych terminów w najbliższym tygodniu.` : 'W najbliższym tygodniu kalendarz nie blokuje godzin.'}</Text>
              ) : null}
              <Field label="Adres kalendarza" value={drafts[t.id] ?? ''} onChangeText={(v) => setDrafts({ ...drafts, [t.id]: v })}
                autoCapitalize="none" autoCorrect={false} keyboardType="email-address" placeholder="np. ania@gmail.com" />
              <Btn label={`Zapisz — ${t.name}`} kind="secondary" onPress={() => saveTherapist(t.id, t.name)} />
            </View>
          ))}
        </Card>

        <Card>
          <Text style={as.h2}>Synchronizacja</Text>
          <Text style={as.hint}>{data ? (data.pending ? `W kolejce: ${data.pending} zmian (wysyłamy co minutę).` : 'Wszystko wysłane.') : 'Wczytuję…'}</Text>
          <Btn label="Wyślij wszystko jeszcze raz" kind="secondary"
            onPress={() => act(resyncCalendar().then((d) => { apply(d); notify('Gotowe', 'Wszystkie wizyty od wczoraj na pół roku naprzód trafią do kalendarzy ponownie.'); }))} />
        </Card>
      </ScrollView>
    </View>
  );
}
