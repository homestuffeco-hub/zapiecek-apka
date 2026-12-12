import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { A, AdminSwitch, as, Btn, Card, Field, Label, ModeBadge, OwnerGate, Row, Stepper } from '@/src/admin-ui';
import { GuestsCard } from '@/src/guests';
import { reloadSauna, saunaAdmin, useSauna } from '@/src/sauna';
import { dayLabel, dayOf, timeRange } from '@/src/slots';
import { confirmAsk, notify } from '@/src/ui';

// Jeden wieczór w saunie: otwarty / zamknięty, limit osób, lista gości, dopisanie gościa z telefonu.
export default function AdminEveningScreen() {
  return <OwnerGate title="Wieczór w saunie"><AdminEvening /></OwnerGate>;
}

function AdminEvening() {
  const { date } = useLocalSearchParams<{ date: string }>();
  const { sauna } = useSauna();
  const ev = sauna?.evenings.find((e) => e.date === date) ?? null;
  useEffect(() => { if (sauna && !ev) reloadSauna(62).catch(() => {}); }, [sauna, ev]);
  const [cap, setCap] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [priceText, setPriceText] = useState<string | null>(null);
  const header = <Stack.Screen options={{ title: 'Wieczór w saunie', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />;
  if (!ev || !date) return <View style={[as.screen, as.content]}>{header}<Text style={as.hint}>Wczytuję…</Text></View>;

  const d = dayOf(ev.date);
  const capacity = cap ?? ev.capacity;
  const running = !!ev.end && ev.end.getTime() > Date.now();
  const toggle = async (open: boolean) => {
    try { await saunaAdmin.setEvening(ev.date, open); } catch (e) { notify('Nie udało się', (e as Error).message); }
  };
  const saveCap = async () => {
    setSaving(true);
    try {
      await saunaAdmin.setEvening(ev.date, true, capacity);
      setCap(null);
      notify('Zapisano', `Limit na ten wieczór: ${capacity} os.`);
    } catch (e) {
      notify('Nie udało się zmienić limitu', (e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const priceValue = priceText ?? (ev.price == null ? '' : String(ev.price));
  const savePrice = async () => {
    const value = priceValue.trim() ? Number(priceValue.replace(',', '.')) : null;
    if (value != null && (!Number.isFinite(value) || value < 0)) return notify('Sprawdź cenę', 'Wpisz kwotę w złotych, np. 79.');
    setSaving(true);
    try {
      await saunaAdmin.setPrice(ev.date, value);
      setPriceText(null);
      notify('Zapisano', value == null ? 'Ten wieczór nie ma własnej ceny.' : `Cena na ten wieczór: ${value} zł.`);
    } catch (e) {
      notify('Nie udało się zapisać ceny', (e as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const copyWeek = () => confirmAsk('Powielić ceny?', `Ceny z 7 dni od ${dayLabel(d)} trafią na te same dni tydzień później. Potem możesz je poprawić.`, 'Powiel', async () => {
    try {
      const n = await saunaAdmin.copyWeek(ev.date);
      notify('Gotowe', `Ustawione wieczory: ${n}.`);
    } catch (e) {
      notify('Nie udało się', (e as Error).message);
    }
  });

  return (
    <View style={as.screen}>
      {header}
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Text style={as.h1}>{dayLabel(d)}</Text>
        <Text style={as.hint}>
          {ev.start && ev.end ? timeRange(ev.start, ev.end) : ''}{ev.status !== 'closed' ? ` · zapisanych ${ev.taken} z ${ev.capacity}` : ''}
          {ev.status === 'private' ? ' · obiekt wynajęty' : ''}{ev.status === 'past' ? ' · zapisy w aplikacji już zamknięte' : ''}
        </Text>

        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Label hint={ev.status === 'closed' ? 'Klienci nie mogą się zapisać' : 'Klienci mogą się zapisać'}>Wieczór otwarty</Label>
            </View>
            {running ? <AdminSwitch value={ev.status !== 'closed'} label="Wieczór otwarty" onChange={toggle} /> : null}
          </View>
          {ev.status !== 'closed' && ev.taken > 0 ? <Text style={as.hint}>Wieczoru z zapisanymi gośćmi nie zamkniesz — najpierw odwołaj ich rezerwacje poniżej.</Text> : null}
        </Card>

        {ev.status !== 'closed' && running ? (
          <Card>
            <Field label="Cena za osobę (zł)" hint="Tylko ten wieczór" value={priceValue} onChangeText={setPriceText} keyboardType="decimal-pad" placeholder="np. 79" />
            {priceText != null ? <Btn label={saving ? 'Zapisuję…' : 'Zapisz cenę'} onPress={savePrice} disabled={saving} /> : null}
            <Btn label="Powiel ceny na następny tydzień" kind="secondary" onPress={copyWeek} />
          </Card>
        ) : null}

        {ev.status !== 'closed' && running ? (
          <Card>
            <Row right={<Stepper label="Limit osób" value={capacity} step={1} min={Math.max(1, ev.taken)} max={500} format={(v) => `${v} os.`} onChange={setCap} />}>
              <Label hint="Tylko ten wieczór; domyślny zmieniasz w ustawieniach sauny">Limit osób</Label>
            </Row>
            {cap != null && cap !== ev.capacity ? <Btn label={saving ? 'Zapisuję…' : 'Zapisz limit'} onPress={saveCap} disabled={saving} /> : null}
          </Card>
        ) : null}

        <GuestsCard sessionId={ev.sessionId} day={ev.date} left={ev.left} label={`Wieczór w saunie ${ev.date.slice(8, 10)}.${ev.date.slice(5, 7)}`}
          canAdd={running && ev.status !== 'closed' && ev.status !== 'private'} version={`${ev.taken}-${ev.waiting}-${ev.sessionId}`} />
      </ScrollView>
    </View>
  );
}
