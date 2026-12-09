// „Moje dukaty” (0026): masażysta sam ustala zasady swojego programu — osobny portfel klientów u niego.
// Właściciel otwiera z ?id= (Panel → Program lojalnościowy → Programy masażystów).
import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { A, as, Btn, Card, Field, ModeBadge, Row, Stepper, ToggleRow } from '@/src/admin-ui';
import { dukaty, loadTherapistLoyalty, saveTherapistLoyalty, zl, type TherapistLoyalty, type TherapistSettings } from '@/src/loyalty';
import { useSession } from '@/src/session';
import { notify } from '@/src/ui';

export default function MyDukatyScreen() {
  const s = useSession();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const ownerView = s.isOwner && !!id;
  const [data, setData] = useState<TherapistLoyalty | null>(null);
  const [form, setForm] = useState<TherapistSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!ownerView && !s.me?.therapistId && s.mode !== 'demo') return;
    loadTherapistLoyalty(ownerView ? id : undefined).then((d) => { setData(d); setForm(d.settings); setError(null); }).catch((e) => setError((e as Error).message));
  }, [ownerView, id, s.me?.therapistId, s.mode]);
  const set = (p: Partial<TherapistSettings>) => form && setForm({ ...form, ...p });
  const save = async () => {
    if (!form) return;
    setBusy(true);
    try { const d = await saveTherapistLoyalty(form, ownerView ? id : undefined); setData(d); setForm(d.settings); notify('Zapisano', 'Nowe zasady działają od teraz. Zebrane dukaty klientów zostają.'); }
    catch (e) { notify('Nie udało się zapisać', (e as Error).message); } finally { setBusy(false); }
  };
  const title = ownerView ? `Dukaty: ${data?.name ?? ''}` : 'Moje dukaty';
  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title, headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Text style={as.h1}>{title}</Text>
        <Text style={as.hint}>Twoi klienci zbierają dukaty i pieczątki za Twoje masaże — osobno od Zapiecka i innych masażystów. Płacą nimi tylko u Ciebie, a rabat obniża Twoją kwotę do zapłaty.</Text>
        {error ? <Text style={{ color: A.danger }}>{error}</Text> : null}
        {!form || !data ? (!error ? <Text style={as.hint}>{s.ready ? 'Wczytuję…' : 'Wczytuję konto…'}</Text> : null) : (
          <>
            <Card>
              <Text style={as.h2}>W obiegu: {dukaty(data.stats.outstanding)} = {zl(data.stats.outstandingValue)}</Text>
              <Text style={as.hint}>{data.stats.members} klientów w programie · w tym miesiącu +{data.stats.earnedMonth} / −{data.stats.redeemedMonth} · nagrody: {data.stats.rewardsMonth} · z pieczątkami: {data.stats.openCards}</Text>
            </Card>
            <Card>
              <ToggleRow label="Program włączony" hint="Wyłączony: klienci nie dostają dukatów ani pieczątek za Twoje masaże (zebrane dukaty zostają)" value={form.enabled} onChange={(v) => set({ enabled: v })} />
              {form.enabled ? (
                <>
                  <Row right={<Stepper compact label="Dukaty za 1 zł" value={form.earnPerZloty} step={0.5} min={0.5} max={10} format={(v) => String(v).replace('.', ',')} onChange={(v) => set({ earnPerZloty: v })} />}>
                    <Text style={as.body}>Dukatów za 1 zł</Text>
                  </Row>
                  <Row right={<Stepper compact label="Wartość 100 dukatów" value={form.valuePer100} step={1} min={1} max={50} format={(v) => `${v} zł`} onChange={(v) => set({ valuePer100: v })} />}>
                    <Text style={as.body}>100 dukatów to</Text>
                  </Row>
                  <Row right={<Stepper compact label="Do połowy ceny" value={form.maxRedeemPercent} step={10} min={10} max={100} format={(v) => `${v}%`} onChange={(v) => set({ maxRedeemPercent: v })} />}>
                    <Text style={as.body}>Dukatami najwyżej</Text>
                  </Row>
                  <Row right={<Stepper compact label="Ważność" value={form.validMonths} step={1} min={1} max={36} format={(v) => `${v} mies.`} onChange={(v) => set({ validMonths: v })} />}>
                    <Text style={as.body}>Ważność dukatów</Text>
                  </Row>
                  <ToggleRow label="Karta wizyt" hint="Pieczątka za każdą opłaconą wizytę u Ciebie; komplet = bon do wykorzystania tylko u Ciebie" value={form.stampsEnabled} onChange={(v) => set({ stampsEnabled: v })} />
                  {form.stampsEnabled ? (
                    <>
                      <Row right={<Stepper compact label="Wizyt na karcie" value={form.stampsVisits} step={1} min={2} max={30} format={(v) => String(v)} onChange={(v) => set({ stampsVisits: v })} />}>
                        <Text style={as.body}>Wizyt na karcie</Text>
                      </Row>
                      <Field label="Nagroda" value={form.rewardTitle} max={60} onChangeText={(v) => set({ rewardTitle: v })} />
                      <Row right={<Stepper compact label="Wartość nagrody" value={form.rewardValue} step={10} min={10} max={1000} format={(v) => `${v} zł`} onChange={(v) => set({ rewardValue: v })} />}>
                        <Text style={as.body}>Bon do</Text>
                      </Row>
                    </>
                  ) : null}
                </>
              ) : null}
            </Card>
            <Btn label={busy ? 'Zapisuję…' : 'Zapisz zasady'} disabled={busy} onPress={save} />
          </>
        )}
      </ScrollView>
    </View>
  );
}
