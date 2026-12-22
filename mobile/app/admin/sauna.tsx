import { router, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { Keyboard, Pressable, ScrollView, Text, View } from 'react-native';
import { A, act, AdminSwitch, as, Btn, Card, Field, Label, ModeBadge, OwnerGate, Row, Stepper } from '@/src/admin-ui';
import { plural } from '@/src/plural';
import { endHM, hoursError, hoursText, reloadSauna, saunaAdmin, useSauna, type Evening, type Hours, type Sauna, type WeekHours } from '@/src/sauna';
import { HoursFields } from '@/src/sauna-hours-ui';
import { dayLabel, dayOf } from '@/src/slots';
import { notify } from '@/src/ui';

// Panel → Godziny pracy sauny (uwagi Pawła nr 40–42): zwykły tydzień wpisywany ręcznie, każdy dzień miesiąca osobno,
// a niżej cena, limit i opis wejścia, z których korzystają promocje, bony i karnety.
const TITLE = 'Godziny pracy sauny';
// Kolejność dni jak w polskim kalendarzu; klucz jak w bazie/JS (0 = niedziela).
const WEEK: [string, string][] = [['1', 'Poniedziałek'], ['2', 'Wtorek'], ['3', 'Środa'], ['4', 'Czwartek'], ['5', 'Piątek'], ['6', 'Sobota'], ['0', 'Niedziela']];
const USUAL: Hours = ['17:00', '23:00'];
const MONTH = 31, MAX_DAYS = 62;

export default function AdminSaunaScreen() {
  return <OwnerGate title={TITLE}><AdminSauna /></OwnerGate>;
}

function AdminSauna() {
  const { sauna } = useSauna();
  const [days, setDays] = useState(MONTH);
  const [error, setError] = useState<string | null>(null);
  const load = (n: number) => reloadSauna(n).then(() => { setError(null); setDays((d) => Math.max(d, n)); }, (e) => setError((e as Error).message));
  useEffect(() => { load(MONTH); }, []);
  const header = <Stack.Screen options={{ title: TITLE, headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />;

  if (!sauna) {
    return (
      <View style={[as.screen, as.content]}>
        {header}
        <Text style={as.hint}>{error ?? 'Wczytuję… (jeśli to trwa długo, sauna nie jest jeszcze skonfigurowana w bazie)'}</Text>
        {error ? <Btn kind="secondary" label="Spróbuj ponownie" onPress={() => load(days)} /> : null}
      </View>
    );
  }

  return (
    <View style={as.screen}>
      {header}
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Text accessibilityRole="header" style={as.h1}>{TITLE}</Text>
        <WeekCard sauna={sauna} />

        <Text accessibilityRole="header" style={[as.h2, { marginTop: 8 }]}>Każdy dzień osobno</Text>
        <Text style={as.hint}>Dotknij dnia, żeby wpisać inne godziny niż zwykle. Przełącznikiem zamkniesz albo otworzysz ten jeden dzień.</Text>
        {sauna.evenings.slice(0, days).map((e) => <DayRow key={e.date} e={e} />)}
        {days < MAX_DAYS ? <Btn kind="secondary" label="Pokaż kolejny miesiąc" onPress={() => load(MAX_DAYS)} /> : null}
        {error ? <Text style={[as.hint, { color: A.danger }]}>{error}</Text> : null}

        <EntryCard sauna={sauna} />
      </ScrollView>
    </View>
  );
}

// Zwykły tydzień: przełącznik dnia i godziny wpisywane z klawiatury.
function WeekCard({ sauna }: { sauna: Sauna }) {
  const [hours, setHours] = useState<WeekHours>({ ...sauna.hours });
  const [saving, setSaving] = useState(false);
  const open = WEEK.filter(([k]) => hours[k]);
  const first = open[0] ? hours[open[0][0]] : null;
  const same = !first || open.every(([k]) => hours[k][0] === first[0] && hours[k][1] === first[1]);
  const setDay = (k: string, v: Hours | null) => setHours((cur) => { const next = { ...cur }; if (v) next[k] = v; else delete next[k]; return next; });
  const save = async () => {
    Keyboard.dismiss(); // pole z kursorem pokaże godzinę, która naprawdę się zapisuje
    for (const [k, name] of open) {
      const bad = hoursError(hours[k]);
      if (bad) return notify(`${name}: popraw godziny`, bad);
    }
    const clean: WeekHours = Object.fromEntries(open.map(([k]) => [k, [hours[k][0], endHM(hours[k][1])]]));
    setHours(clean); // przed wysłaniem: zmiany zrobione w trakcie zapisu zostają w formularzu
    setSaving(true);
    try {
      const kept = await saunaAdmin.saveSettings({ hours: clean });
      notify('Zapisano', kept
        ? `${kept} ${plural(kept, 'dzień', 'dni', 'dni')} z zapisanymi gośćmi ${plural(kept, 'zostaje otwarty', 'zostają otwarte', 'zostaje otwartych')}. Żeby zamknąć, najpierw odwołaj rezerwacje.`
        : 'Dni z własnymi godzinami i potwierdzone wynajmy zostają bez zmian.');
    } catch (e) {
      notify('Nie udało się zapisać', (e as Error).message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Card>
      <Label hint="Godziny wpisz ręcznie, np. 10:00 i 23:00. Czynne do północy: 24:00.">Zwykły tydzień</Label>
      {WEEK.map(([k, name]) => (
        <View key={k} style={{ gap: 6, borderTopWidth: 1, borderColor: A.line, paddingTop: 10 }}>
          <Row right={<AdminSwitch value={!!hours[k]} label={`${name}: sauna czynna`} onChange={(on) => setDay(k, on ? sauna.hours[k] ?? first ?? USUAL : null)} />}>
            <Label hint={hours[k] ? undefined : 'zamknięte'}>{name}</Label>
          </Row>
          {hours[k] ? <HoursFields name={name} value={hours[k]} onChange={(v) => setDay(k, v)} /> : null}
        </View>
      ))}
      {first && !same ? (
        <Btn kind="link" label={`Wszystkie dni jak ${open[0][1].toLowerCase()} (${first[0]}–${first[1]})`}
          onPress={() => { Keyboard.dismiss(); setHours(Object.fromEntries(open.map(([k]) => [k, first]))); }} />
      ) : null}
      <Btn label={saving ? 'Zapisuję…' : 'Zapisz godziny'} onPress={save} disabled={saving} />
      <Text style={as.hint}>Klienci wynajmą saunę na wyłączność tylko w tych godzinach, w granicach godzin wynajmu. Wydarzenia dodajesz o dowolnej porze.</Text>
      <Btn kind="link" label="Godziny wynajmu ›" onPress={() => router.push('/admin/wylacznosc')} />
    </Card>
  );
}

const status = (e: Evening): [string, string] => {
  if (e.status === 'closed') return [e.override ? 'Zamknięte tego dnia' : 'Zamknięte', A.muted];
  if (e.status === 'private') return ['Wynajęte na wyłączność', A.accent];
  return e.end && +e.end <= Date.now() ? ['Już po zamknięciu', A.muted] : ['Czynne', A.ok];
};

function DayRow({ e }: { e: Evening }) {
  const name = dayLabel(dayOf(e.date)), [label, color] = status(e);
  const hours = e.status === 'closed' ? '' : hoursText(e);
  const over = !!e.end && +e.end <= Date.now();
  return (
    <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 }}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${name}, ${hours || 'zamknięte'}. Zmień godziny`} style={{ flex: 1, gap: 2, minHeight: 48, justifyContent: 'center' }}
        onPress={() => router.push({ pathname: '/admin/wieczor', params: { date: e.date } })}>
        <Text style={[as.body, { fontWeight: '700' }]}>{name}{hours ? ` · ${hours}` : ''}</Text>
        <Text style={[as.hint, { color }]}>
          {label}{e.ownHours && e.status !== 'closed' ? ' · inne godziny niż zwykle' : ''}{e.taken ? ` · goście: ${e.taken}` : ''}
        </Text>
      </Pressable>
      {over ? null : <AdminSwitch value={e.status !== 'closed'} label={`${name}: sauna czynna`} onChange={(v) => act(saunaAdmin.setEvening(e.date, v))} />}
    </Card>
  );
}

// Cena, limit i opis wejścia: potrzebne promocjom, bonom i karnetom; pojedynczych wejść klienci nie kupują od 17.12.2026.
function EntryCard({ sauna }: { sauna: Sauna }) {
  const [form, setForm] = useState({ price: sauna.price == null ? '' : String(sauna.price), capacity: sauna.capacity, description: sauna.description });
  const [saving, setSaving] = useState(false);
  const save = async () => {
    const price = form.price.trim() === '' ? null : Number(form.price.replace(',', '.'));
    if (price != null && (!Number.isFinite(price) || price < 0)) return notify('Popraw cenę', 'Wpisz kwotę w złotych, np. 79.');
    setSaving(true);
    try {
      await saunaAdmin.saveSettings({ price, capacity: form.capacity, description: form.description });
      notify('Zapisano');
    } catch (e) {
      notify('Nie udało się zapisać', (e as Error).message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <>
      <Text accessibilityRole="header" style={[as.h2, { marginTop: 8 }]}>Wejście w promocjach, bonach i karnetach</Text>
      <Card>
        <Field label="Cena za osobę (zł)" hint="Podpowiada cenę bonu i karnetu na saunę. Puste = bez podpowiedzi." value={form.price} keyboardType="decimal-pad" placeholder="np. 79"
          onChangeText={(t) => setForm((f) => ({ ...f, price: t.replace(/[^\d.,]/g, '') }))} />
        <Row right={<Stepper label="Limit osób" value={form.capacity} step={1} min={1} max={500} format={(v) => `${v} os.`} onChange={(capacity) => setForm((f) => ({ ...f, capacity }))} />}>
          <Label hint="Ile osób naraz w saunie">Limit osób</Label>
        </Row>
        <Field label="Co jest w cenie" hint="Każda pozycja w nowej linii — klient zobaczy listę" value={form.description} multiline max={2000}
          onChangeText={(description) => setForm((f) => ({ ...f, description }))} />
        <Btn label={saving ? 'Zapisuję…' : 'Zapisz wejście'} onPress={save} disabled={saving} />
      </Card>
    </>
  );
}
