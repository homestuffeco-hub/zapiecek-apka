// „Moje wolne i limity” (0072, edycja na maxa M1): masażysta wpisuje urlop i dni wolne (klienci nie zarezerwują go wtedy),
// własne wyprzedzenie rezerwacji i najwyżej ile wizyt dziennie. Właściciel to samo dla każdej osoby (?id= albo wybór na górze).
import { Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { A, as, Btn, Card, Field, Label, ModeBadge, Pill } from '@/src/admin-ui';
import { addTimeOff, loadTimeOffs, removeTimeOff, saveTherapistRules, useAvailability, type TimeOff } from '@/src/availability';
import { useCatalog } from '@/src/catalog';
import type { TherapistRule } from '@/src/massage-rules';
import { accountMissing, retry, useSession } from '@/src/session';
import { fmtMinutes } from '@/src/time-input';
import { describeTimeOff, timeOffRange } from '@/src/time-off';
import { confirmAsk, notify } from '@/src/ui';

export default function TimeOffScreen() {
  const s = useSession();
  const header = <Stack.Screen options={{ title: s.isOwner ? 'Wolne i limity' : 'Moje wolne i limity', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />;
  const problem = !s.ready ? 'Wczytuję…' : accountMissing(s) ? 'Brak połączenia. Nie udało się wczytać Twojego konta.' : !s.isOwner && !s.me?.therapistId ? 'Wolne i limity ustawiają masażyści i właściciel. Zaloguj się swoim kontem.' : null;
  if (problem) return <View style={[as.screen, as.content]}>{header}<Card><Text style={as.body}>{problem}</Text>{s.ready && s.error ? <Btn label="Spróbuj ponownie" onPress={() => { retry(); }} /> : null}</Card></View>;
  return <View style={as.screen}>{header}<TimeOffs owner={s.isOwner} myId={s.me?.therapistId ?? null} /></View>;
}

function TimeOffs({ owner, myId }: { owner: boolean; myId: string | null }) {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const cat = useCatalog();
  const { rules } = useAvailability();
  const staff = cat.therapists.filter((t) => t.active || t.id === id);
  const [pickedId, setPickedId] = useState<string | null>(owner ? id ?? staff[0]?.id ?? null : myId);
  const t = cat.therapists.find((x) => x.id === pickedId) ?? null;
  const target = owner ? pickedId ?? undefined : undefined; // właściciel wskazuje osobę, masażysta = on sam
  const canEdit = owner || t?.selfManage !== false;
  const [data, setData] = useState<{ rules: TherapistRule; timeOffs: TimeOff[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lead, setLead] = useState<string | null>(null);
  const [perDay, setPerDay] = useState<string | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState<'rules' | 'add' | 'remove' | null>(null);

  // liczy się tylko najnowszy odczyt: spóźniona odpowiedź nie wpisze zasad jednej osoby drugiej
  const request = useRef(0);
  const load = useCallback(() => {
    if (!pickedId) return;
    const mine = ++request.current;
    setError(null);
    loadTimeOffs(target).then((d) => { if (mine === request.current) { setData(d); setLead(null); setPerDay(null); } })
      .catch((e) => { if (mine === request.current) setError((e as Error).message); });
  }, [pickedId, target]);
  useFocusEffect(useCallback(() => { load(); return () => { request.current++; }; }, [load]));
  const pick = (next: string) => {
    if (busy || next === pickedId) return;
    setPickedId(next); setData(null); setError(null); setLead(null); setPerDay(null); setFrom(''); setTo(''); setReason('');
  };

  const leadText = lead ?? (data?.rules.leadMin == null ? '' : String(data.rules.leadMin));
  const perDayText = perDay ?? (data?.rules.maxPerDay == null ? '' : String(data.rules.maxPerDay));
  const rulesChanged = lead !== null || perDay !== null;
  const digits = (v: string) => v.replace(/\D/g, '');

  const saveRules = async () => {
    const leadNum = leadText === '' ? null : Number(leadText), perDayNum = perDayText === '' ? null : Number(perDayText);
    if (leadNum != null && leadNum > 20160) return notify('Najpóźniej przed wizytą', 'Najwyżej 20160 minut (14 dni).');
    if (perDayNum != null && (perDayNum < 1 || perDayNum > 50)) return notify('Wizyty dziennie', 'Wpisz od 1 do 50 albo zostaw puste (bez limitu).');
    setBusy('rules');
    try {
      await saveTherapistRules({ ...(target ? { id: target } : {}), leadMin: leadNum, maxPerDay: perDayNum });
      notify('Zapisano', 'Klienci od razu widzą godziny według nowych zasad.');
      load();
    } catch (e) { notify('Nie udało się zapisać', (e as Error).message); } finally { setBusy(null); }
  };
  const add = async () => {
    const r = timeOffRange(from, to);
    if ('error' in r) return notify('Sprawdź daty', r.error);
    if (r.end < new Date()) return notify('To wolne już minęło');
    setBusy('add');
    try {
      await addTimeOff({ ...(target ? { id: target } : {}), start: r.start, end: r.end, reason });
      setFrom(''); setTo(''); setReason('');
      notify('Zapisano', 'Przez te dni klienci nie zarezerwują tej osoby.');
      load();
    } catch (e) { notify('Nie udało się dodać wolnego', (e as Error).message); } finally { setBusy(null); }
  };
  const remove = (off: TimeOff) => confirmAsk('Usunąć to wolne?', `${describeTimeOff(off.start, off.end)}${off.reason ? ` · ${off.reason}` : ''}. Klienci znowu zobaczą te godziny.`, 'Usuń wolne', async () => {
    setBusy('remove');
    try { await removeTimeOff({ ...(target ? { id: target } : {}), timeOffId: off.id }); load(); }
    catch (e) { notify('Nie udało się usunąć', (e as Error).message); } finally { setBusy(null); }
  });

  const line = { flexDirection: 'row', alignItems: 'center', gap: 10, borderTopWidth: 1, borderColor: A.line, paddingTop: 10 } as const;
  const numberField = (value: string, onChange: (v: string) => void, label: string, placeholder: string, unit: string) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <TextInput value={value} editable={canEdit && !busy} keyboardType="number-pad" maxLength={5} placeholder={placeholder} placeholderTextColor="#A99A8C" accessibilityLabel={label}
        selectTextOnFocus onChangeText={(v) => onChange(digits(v))} style={[as.input, { width: 84, textAlign: 'center' }]} />
      <Text style={[as.body, { width: 34 }]}>{unit}</Text>
    </View>
  );
  const upcoming = data?.timeOffs ?? [];

  return (
    <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
      <ModeBadge />
      <Text style={as.h1}>{owner ? 'Wolne i limity' : 'Moje wolne i limity'}</Text>
      {owner ? <View style={as.wrap}>{staff.map((x) => <Pill key={x.id} label={x.name} selected={x.id === pickedId} onPress={() => pick(x.id)} />)}</View> : null}
      {!t ? <Card><Text style={as.body}>{owner ? 'Wybierz osobę.' : 'To konto nie jest kontem masażysty.'}</Text></Card> : null}
      {t && !canEdit ? <Card><Text style={as.body}>Samodzielna zmiana oferty jest teraz wyłączona. Napisz do właściciela Zapiecka.</Text></Card> : null}
      {t && error ? <Card><Text style={[as.body, { color: A.danger }]}>{error}</Text><Btn label="Spróbuj ponownie" kind="secondary" onPress={load} /></Card> : null}
      {t && !data && !error ? <Text style={as.hint}>Wczytuję…</Text> : null}

      {t && data ? (
        <>
          <Card>
            <Text style={as.h2}>{owner ? `${t.name}: wolne` : 'Wolne'}</Text>
            <Text style={as.hint}>Urlop, szkolenie albo inny powód. W te dni klienci nie zobaczą wolnych godzin. Jeśli są już umówione wizyty, najpierw je przenieś albo odwołaj.</Text>
            {!upcoming.length ? <Text style={as.hint}>Na razie bez wolnego.</Text> : null}
            {upcoming.map((off) => (
              <View key={off.id} style={line}>
                <View style={{ flex: 1 }}>
                  <Text style={[as.body, { fontWeight: '700' }]}>{describeTimeOff(off.start, off.end)}</Text>
                  <Text style={as.hint}>{off.source === 'google' ? 'zajęte w kalendarzu Google — zmień tam' : off.reason ?? 'bez podanego powodu'}</Text>
                </View>
                {off.source === 'own' && canEdit ? <Btn kind="link" label="Usuń" accessibilityLabel={`Usuń wolne ${describeTimeOff(off.start, off.end)}`} disabled={!!busy} onPress={() => remove(off)} /> : null}
              </View>
            ))}
            {canEdit ? (
              <View style={{ gap: 8, borderTopWidth: 1, borderColor: A.line, paddingTop: 12 }}>
                <Label hint="Całe dni. Jeden dzień = ten sam w obu polach albo puste „do”">Dodaj wolne</Label>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={{ flex: 1 }}><Field label="Od (dzień)" value={from} placeholder="24.12.2026" placeholderTextColor={A.muted} keyboardType="numbers-and-punctuation" onChangeText={setFrom} /></View>
                  <View style={{ flex: 1 }}><Field label="Do (dzień)" value={to} placeholder="26.12.2026" placeholderTextColor={A.muted} keyboardType="numbers-and-punctuation" onChangeText={setTo} /></View>
                </View>
                <Field label="Powód (opcjonalnie)" hint="Widzisz go tylko Ty i właściciel" value={reason} max={120} placeholder="np. urlop" placeholderTextColor={A.muted} onChangeText={setReason} />
                <Btn label={busy === 'add' ? 'Zapisuję…' : '+ Dodaj wolne'} kind="secondary" disabled={!!busy || !from.trim()} onPress={busy ? undefined : add} />
              </View>
            ) : null}
          </Card>

          <Card>
            <Text style={as.h2}>{owner ? `${t.name}: własne zasady` : 'Moje zasady'}</Text>
            <View style={[line, { borderTopWidth: 0, paddingTop: 0 }]}>
              <View style={{ flex: 1 }}><Label hint={`Puste = jak w Zapiecku (${fmtMinutes(rules.leadMin)}). Bliższych godzin klient nie zobaczy`}>Najpóźniej przed wizytą</Label></View>
              {numberField(leadText, setLead, 'Najpóźniej przed wizytą, minuty', String(rules.leadMin), 'min')}
            </View>
            <View style={line}>
              <View style={{ flex: 1 }}><Label hint="Puste = bez limitu. Po komplecie klienci widzą następny dzień">Najwyżej wizyt dziennie</Label></View>
              {numberField(perDayText, setPerDay, 'Najwyżej wizyt dziennie', '—', 'szt.')}
            </View>
            {canEdit ? <Btn label={busy === 'rules' ? 'Zapisuję…' : rulesChanged ? 'Zapisz zasady' : 'Zapisane'} disabled={!!busy || !rulesChanged} onPress={busy || !rulesChanged ? undefined : saveRules} /> : null}
          </Card>
        </>
      ) : null}
    </ScrollView>
  );
}
