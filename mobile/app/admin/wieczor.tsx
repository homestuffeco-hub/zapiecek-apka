import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Keyboard, ScrollView, Text, View } from 'react-native';
import { A, AdminSwitch, as, Btn, Card, Field, Label, ModeBadge, OwnerGate, Row, Stepper } from '@/src/admin-ui';
import { GuestsCard } from '@/src/guests';
import { loadAgenda } from '@/src/owner';
import { plural } from '@/src/plural';
import { hoursError, hoursOf, hoursText, reloadSauna, rentalsOutside, saunaAdmin, useSauna, weekHoursOn, type Evening, type Hours, type Sauna } from '@/src/sauna';
import { HoursFields } from '@/src/sauna-hours-ui';
import { dayLabel, dayOf, isoDate } from '@/src/slots';
import { confirmAsk, notify } from '@/src/ui';

// Jeden dzień pracy sauny (uwagi Pawła nr 41 i 42): czynne / zamknięte, własne godziny tylko tego dnia, limit i cena do promocji.
// Gości dopisuje się tylko przy wydarzeniach i nocach saunowych; tu widać tych, którzy są już zapisani (np. z promocji).
const TITLE = 'Godziny pracy sauny';
const MAX_DAYS = 62;

export default function AdminEveningScreen() {
  return <OwnerGate title={TITLE}><AdminDay /></OwnerGate>;
}

function AdminDay() {
  const { date } = useLocalSearchParams<{ date: string }>();
  const { sauna } = useSauna();
  const [error, setError] = useState<string | null>(null);
  const ev = sauna?.evenings.find((e) => e.date === date) ?? null;
  const load = () => reloadSauna(MAX_DAYS).then(() => setError(null), (e) => setError((e as Error).message));
  // cały zakres od razu, żeby „Następny dzień” działał do końca drugiego miesiąca
  useEffect(() => { load(); }, []);
  const header = <Stack.Screen options={{ title: TITLE, headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />;
  if (!sauna || !ev) {
    const outside = !!sauna && !error && sauna.evenings.length >= MAX_DAYS;
    return (
      <View style={[as.screen, as.content]}>
        {header}
        <Text style={as.hint}>{error ?? (outside ? 'Godziny ustawisz od dziś na dwa miesiące naprzód.' : 'Wczytuję…')}</Text>
        {error ? <Btn kind="secondary" label="Spróbuj ponownie" onPress={load} /> : null}
      </View>
    );
  }
  return (
    <View style={as.screen}>
      {header}
      <Day key={ev.date} ev={ev} sauna={sauna} />
    </View>
  );
}

function Day({ ev, sauna }: { ev: Evening; sauna: Sauna }) {
  const d = dayOf(ev.date);
  const closed = ev.status === 'closed';
  const running = !ev.end || +ev.end > Date.now();
  const toggle = async (open: boolean) => {
    try { await saunaAdmin.setEvening(ev.date, open); } catch (e) { notify('Nie udało się', (e as Error).message); }
  };
  const shift = (n: number) => { const x = new Date(d.date); x.setDate(x.getDate() + n); return isoDate(x); };
  const has = (iso: string) => sauna.evenings.some((e) => e.date === iso);
  const go = (n: number) => router.setParams({ date: shift(n) });

  return (
    <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
      <ModeBadge />
      <Text accessibilityRole="header" style={as.h1}>{dayLabel(d)}</Text>
      <Text style={as.hint}>
        {closed ? 'Zamknięte' : `Czynne ${hoursText(ev)}`}{ev.status === 'private' ? ' · sauna wynajęta na wyłączność' : ''}
      </Text>

      <Card>
        <Row right={running ? <AdminSwitch value={!closed} label="Sauna czynna tego dnia" onChange={toggle} /> : null}>
          <Label hint={!closed ? undefined : ev.override ? 'Klienci nie wynajmą sauny na ten dzień' : 'Zamknięte jak w zwykłym tygodniu. Godziny wynajmu ustawiasz w Panel → Sauna na wyłączność.'}>Sauna czynna</Label>
        </Row>
        {!closed && ev.taken > 0 ? <Text style={as.hint}>Dnia z zapisanymi gośćmi nie zamkniesz — najpierw odwołaj ich rezerwacje poniżej.</Text> : null}
      </Card>

      {!closed && running ? <DayHours ev={ev} usual={weekHoursOn(sauna, ev.date)} /> : null}

      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Btn kind="secondary" label="‹ Poprzedni dzień" onPress={() => go(-1)} disabled={!has(shift(-1))} style={{ flex: 1 }} />
        <Btn kind="secondary" label="Następny dzień ›" onPress={() => go(1)} disabled={!has(shift(1))} style={{ flex: 1 }} />
      </View>

      {!closed && running ? <DayEntry ev={ev} /> : null}

      {ev.taken > 0 || ev.waiting > 0 ? (
        <GuestsCard sessionId={ev.sessionId} day={ev.date} left={ev.left} label={`Sauna ${ev.date.slice(8, 10)}.${ev.date.slice(5, 7)}`}
          canAdd={false} version={`${ev.taken}-${ev.waiting}-${ev.sessionId}`} />
      ) : null}
      <Text style={as.hint}>Gości dopisujesz przy wydarzeniu albo nocy saunowej.</Text>
      <Btn kind="link" label="Przejdź do wydarzeń ›" onPress={() => router.push('/admin/wydarzenia')} />
    </ScrollView>
  );
}

// Godziny tylko tego dnia, wpisywane ręcznie.
function DayHours({ ev, usual }: { ev: Evening; usual: Hours | null }) {
  const saved = hoursOf(ev) ?? usual ?? ['17:00', '23:00'];
  const [edit, setEdit] = useState<Hours | null>(null);
  const [saving, setSaving] = useState(false);
  const value = edit ?? saved;
  const changed = value[0] !== saved[0] || value[1] !== saved[1];
  const usually = !!usual && usual[0] === saved[0] && usual[1] === saved[1];
  const store = async (hours: Hours | null) => {
    setSaving(true);
    try {
      await saunaAdmin.setHours(ev.date, hours);
      setEdit(null);
      notify('Zapisano', hours ? 'Te godziny dotyczą tylko tego dnia.' : 'Ten dzień ma znowu zwykłe godziny.');
    } catch (e) {
      notify('Nie udało się zapisać godzin', (e as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const save = async (hours: Hours | null) => {
    Keyboard.dismiss(); // pole z kursorem pokaże godzinę, która naprawdę się zapisuje
    const bad = hours && hoursError(hours);
    if (bad) return notify('Popraw godziny', bad);
    setSaving(true);
    const rentals = hours ? rentalsOutside((await loadAgenda(ev.date).catch(() => null))?.rentals ?? [], ev.date, hours) : [];
    const notes = [
      ev.taken ? `Na ten dzień ${plural(ev.taken, 'zapisana jest', 'zapisane są', 'zapisanych jest')} już ${ev.taken} ${plural(ev.taken, 'osoba', 'osoby', 'osób')}. Aplikacja nie wyśle im wiadomości o zmianie.` : null,
      rentals.length ? `Poza tymi godzinami jest potwierdzony wynajem na wyłączność (${rentals.map(hoursText).join(', ')}). Zostanie bez zmian.` : null,
    ].filter(Boolean);
    if (!notes.length) return store(hours);
    setSaving(false);
    confirmAsk('Zmienić godziny?', notes.join('\n\n'), 'Zmień godziny', () => store(hours));
  };
  const usualText = usual ? `zwykle ${usual[0]}–${usual[1]}` : 'zwykle zamknięte';
  return (
    <Card>
      <Label hint={ev.ownHours ? `Własne godziny tego dnia (${usualText})` : `${usually ? 'Jak w zwykłym tygodniu' : 'Inaczej niż w zwykłym tygodniu'} (${usualText})`}>Godziny tego dnia</Label>
      <HoursFields name="Tego dnia" value={value} onChange={setEdit} />
      {changed || saving || (!ev.ownHours && !usually) ? <Btn label={saving ? 'Zapisuję…' : 'Zapisz godziny'} onPress={() => save(value)} disabled={saving} /> : null}
      {ev.ownHours && !changed && !saving ? <Btn kind="secondary" label="Wróć do zwykłych godzin" onPress={() => save(null)} /> : null}
      <Text style={as.hint}>
        {ev.ownHours ? 'Klienci wynajmą saunę na wyłączność tylko w tych godzinach, w granicach godzin wynajmu.' : 'Gdy zapiszesz własne godziny, klienci wynajmą saunę na wyłączność tylko w nich, w granicach godzin wynajmu.'}
      </Text>
    </Card>
  );
}

// Limit i cena tylko tego dnia: korzystają z nich promocje z wejściem na saunę.
function DayEntry({ ev }: { ev: Evening }) {
  const [cap, setCap] = useState<number | null>(null);
  const [priceText, setPriceText] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const capacity = cap ?? ev.capacity;
  const priceValue = priceText ?? (ev.price == null ? '' : String(ev.price));
  const run = async (what: () => Promise<unknown>, done: string, failed: string) => {
    setSaving(true);
    try { await what(); notify('Zapisano', done); } catch (e) { notify(failed, (e as Error).message); } finally { setSaving(false); }
  };
  const saveCap = () => run(async () => { await saunaAdmin.setEvening(ev.date, true, capacity); setCap(null); }, `Limit na ten dzień: ${capacity} os.`, 'Nie udało się zmienić limitu');
  const savePrice = () => {
    const value = priceValue.trim() ? Number(priceValue.replace(',', '.')) : null;
    if (value != null && (!Number.isFinite(value) || value < 0)) return notify('Sprawdź cenę', 'Wpisz kwotę w złotych, np. 79.');
    return run(async () => { await saunaAdmin.setPrice(ev.date, value); setPriceText(null); }, value == null ? 'Ten dzień nie ma własnej ceny.' : `Cena na ten dzień: ${value} zł.`, 'Nie udało się zapisać ceny');
  };
  const copyWeek = () => confirmAsk('Powielić ceny?', `Ceny z 7 dni od ${dayLabel(dayOf(ev.date))} trafią na te same dni tydzień później. Potem możesz je poprawić.`, 'Powiel', async () => {
    try {
      const n = await saunaAdmin.copyWeek(ev.date);
      notify('Gotowe', `Ustawione dni: ${n}.`);
    } catch (e) {
      notify('Nie udało się', (e as Error).message);
    }
  });
  return (
    <Card>
      <Label hint="Tylko ten dzień; używane w promocjach z wejściem na saunę">Limit i cena</Label>
      <Row right={<Stepper label="Limit osób" value={capacity} step={1} min={Math.max(1, ev.taken)} max={500} format={(v) => `${v} os.`} onChange={setCap} />}>
        <Label>Limit osób</Label>
      </Row>
      {cap != null && cap !== ev.capacity ? <Btn label={saving ? 'Zapisuję…' : 'Zapisz limit'} onPress={saveCap} disabled={saving} /> : null}
      <Field label="Cena za osobę (zł)" value={priceValue} onChangeText={setPriceText} keyboardType="decimal-pad" placeholder="np. 79" />
      {priceText != null ? <Btn label={saving ? 'Zapisuję…' : 'Zapisz cenę'} onPress={savePrice} disabled={saving} /> : null}
      <Btn label="Powiel ceny na następny tydzień" kind="secondary" onPress={copyWeek} />
    </Card>
  );
}
