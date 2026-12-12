import { router, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { A, act, AdminSwitch, as, Btn, Card, Field, Label, ModeBadge, OwnerGate, Pill, Row, Stepper } from '@/src/admin-ui';
import { formatPrice } from '@/src/catalog';
import { plural } from '@/src/plural';
import { reloadSauna, saunaAdmin, useSauna, type Evening, type WeekHours } from '@/src/sauna';
import { dayLabel, dayOf, timeRange } from '@/src/slots';
import { notify } from '@/src/ui';

// Kolejność dni jak w polskim kalendarzu; klucz jak w bazie/JS (0 = niedziela).
const WEEK: [string, string, string][] = [['1', 'Poniedziałek', 'Pon'], ['2', 'Wtorek', 'Wt'], ['3', 'Środa', 'Śr'], ['4', 'Czwartek', 'Czw'],
  ['5', 'Piątek', 'Pt'], ['6', 'Sobota', 'Sob'], ['0', 'Niedziela', 'Nd']];
const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const toHHMM = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const STATUS: Record<Evening['status'], [string, string]> = {
  open: ['Otwarte', A.ok], full: ['Komplet', A.accent], closed: ['Zamknięte', A.muted], private: ['Wynajęte', A.accent], past: ['Zapisy zamknięte', A.muted],
};
const DAYS = 28;

// „od 17:00 do 23:00” w jednym wierszu (koniec najpóźniej o północy).
function HoursRow({ value, onChange, name }: { value: [string, string]; onChange: (v: [string, string]) => void; name: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
      <Text style={as.hint}>od</Text>
      <Stepper compact label={`${name} od`} value={toMin(value[0])} step={30} min={8 * 60} max={toMin(value[1]) - 60} format={toHHMM} onChange={(m) => onChange([toHHMM(m), value[1]])} />
      <Text style={as.hint}>do</Text>
      <Stepper compact label={`${name} do`} value={toMin(value[1])} step={30} min={toMin(value[0]) + 60} max={24 * 60} format={toHHMM} onChange={(m) => onChange([value[0], toHHMM(m)])} />
    </View>
  );
}

export default function AdminSaunaScreen() {
  return <OwnerGate title="Sauna"><AdminSauna /></OwnerGate>;
}

function AdminSauna() {
  const { sauna } = useSauna();
  useEffect(() => { reloadSauna(DAYS).catch(() => {}); }, []);
  const [form, setForm] = useState<{ price: string; capacity: number; description: string; hours: WeekHours } | null>(null);
  const [saving, setSaving] = useState(false);
  const [perDay, setPerDay] = useState(false);
  useEffect(() => {
    if (sauna && !form) {
      setForm({ price: sauna.price == null ? '' : String(sauna.price), capacity: sauna.capacity, description: sauna.description, hours: { ...sauna.hours } });
    }
  }, [sauna, form]);

  if (!sauna || !form) {
    return (
      <View style={[as.screen, as.content]}>
        <Stack.Screen options={{ title: 'Sauna', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
        <Text style={as.hint}>{sauna === null ? 'Wczytuję… (jeśli to trwa długo, sauna nie jest jeszcze skonfigurowana w bazie)' : 'Wczytuję…'}</Text>
      </View>
    );
  }

  const setHours = (k: string, v: [string, string] | null) => {
    const hours = { ...form.hours };
    if (v) hours[k] = v; else delete hours[k];
    setForm({ ...form, hours });
  };
  const openKeys = WEEK.map(([k]) => k).filter((k) => form.hours[k]);
  const common: [string, string] = openKeys.length ? form.hours[openKeys[0]] : ['17:00', '23:00'];
  const allSame = openKeys.every((k) => form.hours[k][0] === common[0] && form.hours[k][1] === common[1]);
  const showPerDay = perDay || !allSame;
  const setAll = (v: [string, string]) => setForm({ ...form, hours: Object.fromEntries(openKeys.map((k) => [k, v])) });
  const save = async () => {
    const price = form.price.trim() === '' ? null : Number(form.price.replace(',', '.'));
    if (price != null && (!Number.isFinite(price) || price < 0)) return notify('Popraw cenę', 'Wpisz kwotę w złotych, np. 79.');
    setSaving(true);
    try {
      const kept = await saunaAdmin.saveSettings({ price, capacity: form.capacity, description: form.description, hours: form.hours });
      notify('Zapisano', kept
        ? `${kept} ${plural(kept, 'wieczór', 'wieczory', 'wieczorów')} w dniach, które teraz zamykasz, ma już zapisanych gości — ${kept === 1 ? 'zostaje otwarty' : 'zostają otwarte'}. Żeby zamknąć, najpierw odwołaj rezerwacje.`
        : 'Klienci widzą nowe ustawienia od razu.');
    } catch (e) {
      notify('Nie udało się zapisać', (e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: 'Sauna', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Text style={as.h1}>Wieczory w saunie</Text>
        <Text style={as.hint}>Jedno wejście na cały wieczór. Zmieniasz tu cenę, limit i dni otwarcia; każdy wieczór możesz też zamknąć osobno.</Text>

        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ flex: 1 }}><Label hint="Za osobę, za cały wieczór">Cena wejścia</Label></View>
            <TextInput value={form.price} onChangeText={(t) => setForm({ ...form, price: t.replace(/[^\d.,]/g, '') })} keyboardType="decimal-pad"
              placeholder="np. 79" placeholderTextColor="#A99A8C" accessibilityLabel="Cena wejścia" style={[as.input, { width: 110, textAlign: 'right' }]} />
            <Text style={as.body}>zł</Text>
          </View>
          {form.price.trim() === '' ? <Text style={{ color: A.danger, fontSize: 13, fontWeight: '700' }}>Ustaw cenę — klienci widzą teraz „cenę podamy wkrótce”.</Text> : null}
          <Row right={<Stepper label="Limit osób" value={form.capacity} step={1} min={1} max={500} format={(v) => `${v} os.`} onChange={(capacity) => setForm({ ...form, capacity })} />}>
            <Label hint="Ile osób naraz na wieczór">Limit osób</Label>
          </Row>
          <Field label="Co jest w cenie" hint="Każda pozycja w nowej linii — klient zobaczy listę" value={form.description} multiline max={2000}
            onChangeText={(description) => setForm({ ...form, description })} />
        </Card>

        <Card>
          <Label hint="Dotknij dnia, żeby go włączyć albo wyłączyć">Dni otwarcia</Label>
          <View style={as.wrap}>
            {WEEK.map(([k, name, short]) => (
              <Pill key={k} label={short} selected={!!form.hours[k]} onPress={() => setHours(k, form.hours[k] ? null : common)} />
            ))}
          </View>
          {!openKeys.length ? <Text style={{ color: A.danger, fontSize: 13, fontWeight: '700' }}>Wszystkie dni wyłączone — klienci nie zarezerwują żadnego wieczoru.</Text> : null}
          {openKeys.length && !showPerDay ? (
            <View style={{ gap: 6 }}>
              <Label>Godziny</Label>
              <HoursRow name="Wszystkie dni" value={common} onChange={setAll} />
            </View>
          ) : null}
          {showPerDay ? WEEK.filter(([k]) => form.hours[k]).map(([k, name]) => (
            <View key={k} style={{ gap: 6, borderTopWidth: 1, borderColor: A.line, paddingTop: 8 }}>
              <Text style={[as.body, { fontWeight: '700' }]}>{name}</Text>
              <HoursRow name={name} value={form.hours[k]} onChange={(v) => setHours(k, v)} />
            </View>
          )) : null}
          {openKeys.length > 1 ? (
            <Btn kind="link" label={showPerDay ? 'Te same godziny w każdy dzień' : 'Różne godziny w różne dni'}
              onPress={() => { if (showPerDay) { setAll(common); setPerDay(false); } else setPerDay(true); }} />
          ) : null}
        </Card>
        <Btn label={saving ? 'Zapisuję…' : 'Zapisz ustawienia'} onPress={save} disabled={saving} />

        <Text style={[as.h2, { marginTop: 8 }]}>Najbliższe {DAYS} dni</Text>
        <Text style={as.hint}>Przełącznik otwiera albo zamyka jeden wieczór (np. impreza prywatna, święto). Dotknij wieczoru, żeby zobaczyć gości, dopisać kogoś z telefonu albo zmienić limit.</Text>
        {sauna.evenings.map((e) => {
          const d = dayOf(e.date);
          const [label, color] = STATUS[e.status];
          const switchable = e.status !== 'past';
          return (
            <Card key={e.date} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 }}>
              <Pressable accessibilityRole="button" accessibilityLabel={`Wieczór ${dayLabel(d)}`} style={{ flex: 1, gap: 2 }}
                onPress={() => router.push({ pathname: '/admin/wieczor', params: { date: e.date } })}>
                <Text style={[as.body, { fontWeight: '700' }]}>{dayLabel(d)}{e.start && e.end && e.status !== 'closed' ? ` · ${timeRange(e.start, e.end)}` : ''}</Text>
                <Text style={[as.hint, { color }]}>
                  {label}{e.status !== 'closed' ? ` · ${e.taken}/${e.capacity} os. · ${e.price == null ? 'bez ceny' : `${e.price} zł`}` : ''}{e.waiting ? ` · czeka ${e.waiting}` : ''}{e.override ? ' · ustawione ręcznie' : ''}
                </Text>
              </Pressable>
              {switchable ? (
                <AdminSwitch value={e.status !== 'closed'} label={`${dayLabel(d)} otwarte`}
                  onChange={(v) => act(saunaAdmin.setEvening(e.date, v))} />
              ) : null}
            </Card>
          );
        })}
        <Text style={as.hint}>Cena dla klienta: {sauna.price == null ? 'nieustawiona' : `${formatPrice(sauna.price)} / os.`} · zapisy w aplikacji kończą się 2 h przed zamknięciem.</Text>
      </ScrollView>
    </View>
  );
}
