import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { A, AdminSwitch, as, Btn, Card, Label, ModeBadge, OwnerGate, Row, Stepper } from '@/src/admin-ui';
import { AUTOMATIONS, pushAdmin, STAFF_AUTOMATIONS, THERAPIST_AUTOMATIONS, TOPIC_LABELS, type Campaign, type Overview } from '@/src/push';
import { formatDateTime } from '@/src/slots';
import { confirmAsk, notify } from '@/src/ui';

const DOW = ['', 'poniedziałek', 'wtorek', 'środa', 'czwartek', 'piątek', 'sobota', 'niedziela'];
const toHH = (h: number) => `${String(h).padStart(2, '0')}:00`;

// Powiadomienia: ilu klientów ma aplikację, automaty, historia wysłanych wiadomości.
export default function AdminPushScreen() {
  return <OwnerGate title="Powiadomienia"><AdminPush /></OwnerGate>;
}

function AdminPush() {
  const [ov, setOv] = useState<Overview | null>(null);
  const [list, setList] = useState<Campaign[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const [o, c] = await Promise.all([pushAdmin.overview(), pushAdmin.campaigns()]);
      setOv(o); setList(c); setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  // także po powrocie z „Zmień” i „Nowa wiadomość” — lista od razu aktualna
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const setAuto = async (key: Parameters<typeof pushAdmin.setAutomation>[0], enabled: boolean, params?: Record<string, number>) => {
    try { await pushAdmin.setAutomation(key, enabled, params); await load(); } catch (e) { notify('Nie udało się zapisać', (e as Error).message); }
  };
  const cancel = (c: Campaign) => confirmAsk('Odwołać wiadomość?', `„${c.title}” nie zostanie wysłana.`, 'Odwołaj', async () => {
    try { await pushAdmin.cancel(c.id); await load(); } catch (e) { notify('Nie udało się', (e as Error).message); }
  });
  const remove = (c: Campaign) => confirmAsk('Usunąć z historii?', `„${c.title}” zniknie z tej listy. U klientów, którzy ją dostali, zostaje.`, 'Usuń', async () => {
    try { await pushAdmin.remove(c.id); await load(); } catch (e) { notify('Nie udało się usunąć', (e as Error).message); }
  });
  const removeAll = () => confirmAsk('Wyczyścić całą historię?', 'Znikną wszystkie wysłane i odwołane wiadomości. Zaplanowane zostają. Tego nie da się cofnąć.', 'Wyczyść', async () => {
    try { await pushAdmin.remove(); await load(); } catch (e) { notify('Nie udało się wyczyścić', (e as Error).message); }
  });
  const old = (list ?? []).filter((c) => c.status !== 'scheduled').length;
  const lm = ov?.automations.last_minute;
  const nd = ov?.automations.nudge;

  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: 'Powiadomienia', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content}>
        <ModeBadge />
        <Text style={as.h1}>Powiadomienia</Text>
        {error ? <Text style={{ color: A.danger }}>{error}</Text> : null}
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {[[ov?.people, 'osób z aplikacją'], [ov?.devices, 'telefonów'], [ov?.accounts, 'kont klientów']].map(([n, l]) => (
            <Card key={String(l)} style={{ flex: 1, gap: 2, padding: 12 }}>
              <Text style={{ fontSize: 22, fontWeight: '800', color: A.text }}>{n ?? '…'}</Text>
              <Text style={as.hint}>{l}</Text>
            </Card>
          ))}
        </View>
        {ov && !ov.devices ? (
          <Text style={as.hint}>Na razie nikt nie ma zainstalowanej aplikacji, więc wiadomości trafiają do skrzynki w aplikacji. Po wydaniu aplikacji na telefony zaczną przychodzić jako powiadomienia.</Text>
        ) : null}

        <Btn label="+ Nowa wiadomość" onPress={() => router.push('/admin/push-nowa')} />

        {([['Dla Ciebie (właściciel)', 'Wszystkie nowe i odwołane rezerwacje, od razu na telefon (w nocy czekają do 7:00). Wybierz, o czym chcesz wiedzieć.', STAFF_AUTOMATIONS],
          ['Dla masażystów', 'Osobno od Twoich. Wyłączenie tutaj nie zmienia tego, co dostajesz Ty.', THERAPIST_AUTOMATIONS]] as const).map(([head, hint, items]) => (
        <Card key={head}>
          <Label hint={hint}>{head}</Label>
          {items.map((a) => {
            const on = ov?.automations[a.key]?.enabled ?? true;
            return (
              <View key={a.key} style={{ borderTopWidth: 1, borderColor: A.line, paddingTop: 8 }}>
                <Row right={<AdminSwitch value={on} label={a.label} onChange={(v) => setAuto(a.key, v)} />}>
                  <Label hint={a.hint}>{a.label}</Label>
                </Row>
              </View>
            );
          })}
        </Card>
        ))}

        <Card>
          <Label hint="Działają same, z życzliwymi gotowymi tekstami">Automaty</Label>
          {AUTOMATIONS.map((a) => {
            const on = ov?.automations[a.key]?.enabled ?? true;
            return (
              <View key={a.key} style={{ gap: 6, borderTopWidth: 1, borderColor: A.line, paddingTop: 8 }}>
                <Row right={<AdminSwitch value={on} label={a.label} onChange={(v) => setAuto(a.key, v)} />}>
                  <Label hint={a.hint}>{a.label}</Label>
                </Row>
                {a.key === 'last_minute' && on && lm ? (
                  <View style={{ gap: 6 }}>
                    <Row right={<Stepper compact label="Godzina wysyłki" value={lm.params.hour ?? 13} step={1} min={9} max={19} format={toHH}
                      onChange={(h) => setAuto('last_minute', true, { hour: h })} />}>
                      <Text style={as.hint}>Wysyłaj o</Text>
                    </Row>
                    <Row right={<Stepper compact label="Najmniej wolnych miejsc" value={lm.params.minFree ?? 5} step={1} min={1} max={30} format={(v) => `${v}`}
                      onChange={(v) => setAuto('last_minute', true, { minFree: v })} />}>
                      <Text style={as.hint}>gdy wolnych miejsc jest co najmniej</Text>
                    </Row>
                  </View>
                ) : null}
                {a.key === 'nudge' && on && nd ? (
                  <View style={{ gap: 6 }}>
                    <Row right={<Stepper compact label="Dzień tygodnia" value={nd.params.weekday ?? 4} step={1} min={1} max={7} format={(v) => DOW[v]}
                      onChange={(v) => setAuto('nudge', true, { weekday: v })} />}>
                      <Text style={as.hint}>W każdy</Text>
                    </Row>
                    <Row right={<Stepper compact label="Godzina" value={nd.params.hour ?? 11} step={1} min={9} max={19} format={toHH}
                      onChange={(v) => setAuto('nudge', true, { hour: v })} />}>
                      <Text style={as.hint}>o godzinie</Text>
                    </Row>
                    <Row right={<Stepper compact label="Po ilu dniach" value={nd.params.afterDays ?? 30} step={7} min={14} max={120} format={(v) => `${v} dni`}
                      onChange={(v) => setAuto('nudge', true, { afterDays: v })} />}>
                      <Text style={as.hint}>do osób, których nie było od</Text>
                    </Row>
                  </View>
                ) : null}
              </View>
            );
          })}
          <Text style={as.hint}>Nikt nie dostaje wiadomości w nocy (promocje 9:00–21:00) i każdy ma swój limit tygodniowy. Przypomnienia o wizytach nie wliczają się do limitu.</Text>
        </Card>

        <Text style={[as.h2, { marginTop: 6 }]}>Wysłane i zaplanowane (60 dni)</Text>
        {old ? <Btn label={`Wyczyść historię (${old})`} kind="secondary" onPress={removeAll} /> : null}
        {!list && !error ? <Text style={as.hint}>Wczytuję…</Text> : null}
        {list && !list.length ? <Text style={as.hint}>Jeszcze nic nie wysłano.</Text> : null}
        {(list ?? []).map((c) => (
          <Card key={c.id} style={{ gap: 4, paddingVertical: 10, opacity: c.status === 'cancelled' ? 0.6 : 1 }}>
            <Text style={as.hint}>
              {formatDateTime(new Date(c.scheduledFor))} · {TOPIC_LABELS[c.topic]}{c.automation ? ' · automat' : ''}
              {c.status === 'scheduled' ? ' · zaplanowana' : c.status === 'cancelled' ? ' · odwołana' : ''}
            </Text>
            <Text style={[as.body, { fontWeight: '700' }]}>{c.title}</Text>
            <Text style={as.hint} numberOfLines={2}>{c.body}</Text>
            {c.status === 'sent' ? (
              <Text style={[as.hint, { color: A.ok }]}>
                dotarła do {c.recipients} os. · na telefon {c.pushed} · w aplikacji {c.inbox}{c.read ? ` · przeczytało ${c.read}` : ''}{c.failed ? ` · błędy ${c.failed}` : ''}
              </Text>
            ) : null}
            {c.status === 'scheduled' ? (
              <View style={{ flexDirection: 'row', gap: 14 }}>
                <Btn label="Zmień" kind="link" onPress={() => router.push({ pathname: '/admin/push-edytuj', params: { id: c.id, title: c.title, body: c.body, at: c.scheduledFor } })} />
                <Btn label="Odwołaj" kind="link" onPress={() => cancel(c)} />
              </View>
            ) : <Btn label="Usuń z historii" kind="link" style={{ alignSelf: 'flex-start' }} onPress={() => remove(c)} />}
          </Card>
        ))}
      </ScrollView>
    </View>
  );
}
