// Panel → Sauna na wyłączność (0028): właściciel sam ustala cennik wynajmu — pozycje (sauna sucha, mokra, jacuzzi…),
// cena, godziny, osoby w cenie, dopłata, co która osoba gratis, limit, witki, „komplet”; godziny wynajmu i do której przyjmujemy prośby na następny dzień (0085).
import { router, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { A, AdminSwitch, as, Btn, BottomBar, Card, Field, Label, ModeBadge, OwnerGate, Pill, Row, Stepper, ToggleRow } from '@/src/admin-ui';
import { useCatalog } from '@/src/catalog';
import {
  clampHoursByDay, dayHoursLabel, loadRentalAdmin, packageSummary, quote, RENTAL_END_MAX, saveRentalAdmin, WEEKDAYS, type DayHours, type RentalPackage, type RentalSettings, type WhiskMode,
} from '@/src/rental';
import { confirmAsk, notify } from '@/src/ui';

const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + (m || 0); };
const toHHMM = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const NEW: RentalPackage = { key: '', name: '', description: '', visible: true, price: 0, hours: 3, includedPeople: null, extraPerson: 0, freeEvery: null,
  maxPeople: null, whisks: 'none', whiskSetPrice: 0, whiskSetCount: 2, whiskExtra: 0, fullPeople: null, fullHours: null };
// pole liczbowe: pusty tekst = brak (null)
const numText = (v: number | null) => (v == null ? '' : String(v));
const parseNum = (t: string) => { const x = t.replace(',', '.').replace(/[^\d.]/g, ''); return x === '' ? null : Number(x); };

export default function RentalAdminScreen() {
  return <OwnerGate title="Sauna na wyłączność"><RentalAdmin /></OwnerGate>;
}

// Wiersz dnia tygodnia (0073) — bez własnego stanu, stan trzyma ekran: przełącznik „wynajem w ten dzień”,
// własne godziny od–do (co 30 min, w granicach godzin ogólnych) albo „jak ogólne”. `value`: undefined = jak ogólne, null = bez wynajmu.
function DayHoursRow({ name, value, hint, openFrom, openTo, first, onChange }: {
  name: string; value: DayHours | undefined; hint: string; openFrom: string; openTo: string; first?: boolean; onChange: (v: DayHours | undefined) => void;
}) {
  const title = name[0].toUpperCase() + name.slice(1);
  return (
    <View style={[{ gap: 4 }, !first && { borderTopWidth: 1, borderColor: A.line, paddingTop: 10 }]}>
      <Row right={<AdminSwitch value={value !== null} label={`Wynajem w ten dzień: ${name}`} onChange={(on) => onChange(on ? undefined : null)} />}>
        <Label hint={hint}>{title}</Label>
      </Row>
      {value ? (
        <>
          <Row right={<Stepper compact label={`${title}: od`} value={toMin(value[0])} step={30} min={toMin(openFrom)} max={toMin(value[1]) - 30} format={toHHMM}
            onChange={(v) => onChange([toHHMM(v), value[1]])} />}>
            <Label>od</Label>
          </Row>
          <Row right={<Stepper compact label={`${title}: do`} value={toMin(value[1])} step={30} min={toMin(value[0]) + 30} max={toMin(openTo)} format={toHHMM}
            onChange={(v) => onChange([value[0], toHHMM(v)])} />}>
            <Label>do</Label>
          </Row>
          <Btn kind="link" label="Jak ogólne" accessibilityLabel={`${title}: wróć do godzin ogólnych`} onPress={() => onChange(undefined)} style={{ alignSelf: 'flex-start' }} />
        </>
      ) : value === undefined ? (
        <Btn kind="link" label="Własne godziny" accessibilityLabel={`${title}: ustaw własne godziny`} onPress={() => onChange([openFrom, openTo])} style={{ alignSelf: 'flex-start' }} />
      ) : null}
    </View>
  );
}

function RentalAdmin() {
  const { saunas } = useCatalog();
  const [s, setS] = useState<RentalSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { loadRentalAdmin().then(setS).catch((e) => setError((e as Error).message)); }, []);
  const header = <Stack.Screen options={{ title: 'Sauna na wyłączność', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />;
  if (!s) return <View style={[as.screen, as.content]}>{header}<Text style={as.hint}>{error ?? 'Wczytuję…'}</Text></View>;

  const setPk = (i: number, p: Partial<RentalPackage>) => setS({ ...s, packages: s.packages.map((x, j) => (j === i ? { ...x, ...p } : x)) });
  // godziny ogólne: dni z własnymi godzinami przycinamy do nowych granic — baza odrzuca godziny dnia poza ogólnymi
  const setGeneral = (openFrom: string, openTo: string) => setS({ ...s, openFrom, openTo, hoursByDay: clampHoursByDay(s.hoursByDay, openFrom, openTo) });
  const setDay = (key: string, v: DayHours | undefined) => {
    const hoursByDay = { ...s.hoursByDay };
    if (v === undefined) delete hoursByDay[key]; else hoursByDay[key] = v;
    setS({ ...s, hoursByDay });
  };
  const save = async () => {
    setBusy(true);
    try { setS(await saveRentalAdmin(s)); notify('Zapisano', 'Klienci widzą nowy cennik od razu. Wysłane prośby zachowują swoją cenę.'); }
    catch (e) { notify('Nie udało się zapisać', (e as Error).message); } finally { setBusy(false); }
  };
  // przykład: ile zapłaci grupa 4 / 8 osób za tę pozycję
  const example = (p: RentalPackage, n: number) => {
    try { return `${n} os.: ${quote({ ...s, packages: [{ ...p, key: 'x', visible: true }] }, ['x'], n, 0).total} zł`; } catch { return null; }
  };

  return (
    <View style={as.screen}>
      {header}
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Text style={as.hint}>Klient wybiera, co wynajmuje, liczbę osób, dzień i godzinę — aplikacja liczy cenę wg tego cennika i wysyła Ci prośbę
          (Panel → Zapytania o wynajem). Po rozmowie dotykasz „Zablokuj termin” — wtedy strefa saun jest zajęta, gabinety masażu zostają wolne.</Text>
        <Btn kind="secondary" label="Wiadomości do klienta o wynajmie ›" onPress={() => router.push('/admin/wynajem-wiadomosci')} />
        <Card>
          <ToggleRow label="Wynajem w aplikacji włączony" hint="Wyłączony: klient widzi prośbę o telefon" value={s.enabled} onChange={(v) => setS({ ...s, enabled: v })} />
          <Field label="Opis dla klienta" value={s.intro} max={600} multiline onChangeText={(v) => setS({ ...s, intro: v })} />
          <Row right={<Stepper compact label="Od godziny" value={toMin(s.openFrom)} step={30} min={6 * 60} max={toMin(s.openTo) - 60} format={toHHMM} onChange={(v) => setGeneral(toHHMM(v), s.openTo)} />}>
            <Label>Wynajem od</Label>
          </Row>
          <Row right={<Stepper compact label="Do godziny" value={toMin(s.openTo)} step={30} min={toMin(s.openFrom) + 60} max={RENTAL_END_MAX} format={toHHMM} onChange={(v) => setGeneral(s.openFrom, toHHMM(v))} />}>
            <Label hint="wynajem musi się skończyć do tej godziny">Wynajem do</Label>
          </Row>
          <Row right={<Stepper compact label="Prośby na jutro do" value={toMin(s.cutoffTime)} step={30} min={0} max={23 * 60 + 30} format={toHHMM} onChange={(v) => setS({ ...s, cutoffTime: toHHMM(v) })} />}>
            <Label hint="prośbę na dany dzień klient wysyła najpóźniej dzień wcześniej do tej godziny; na dziś nie przyjmujemy">Prośby na jutro do</Label>
          </Row>
          <Text style={as.hint}>Klient wybiera godziny z tego cennika. Godziny pracy sauny dla gości go nie ograniczają — blokują tylko wydarzenia, potwierdzone wynajmy i pojedyncze dni, które zamkniesz w Godzinach pracy sauny.</Text>
          <Btn kind="link" label="Godziny pracy sauny ›" onPress={() => router.push('/admin/sauna')} />
        </Card>

        <Card>
          <Text style={as.h2}>Godziny na dni tygodnia</Text>
          <Text style={as.hint}>Każdy dzień ma ogólne godziny, dopóki nie zmienisz go tutaj. Możesz wyłączyć dzień albo zawęzić godziny — w granicach godzin ogólnych.</Text>
          {WEEKDAYS.map((w, i) => (
            <DayHoursRow key={w.key} name={w.name} value={s.hoursByDay[w.key]} hint={dayHoursLabel(s, w.key)} openFrom={s.openFrom} openTo={s.openTo} first={i === 0}
              onChange={(v) => setDay(w.key, v)} />
          ))}
        </Card>

        {s.packages.map((p, i) => (
          <Card key={p.key || `new-${i}`}>
            <Text style={as.h2}>{p.name || 'Nowa pozycja'}</Text>
            <Text style={as.hint}>{packageSummary(p)}{[example(p, 4), example(p, 8)].filter(Boolean).length ? ` · np. ${[example(p, 4), example(p, 8)].filter(Boolean).join(', ')}` : ''}</Text>
            <ToggleRow label="Widoczna dla klientów" value={p.visible} onChange={(v) => setPk(i, { visible: v })} />
            <Field label="Nazwa" value={p.name} max={60} onChangeText={(v) => setPk(i, { name: v })} />
            <Field label="Opis" value={p.description} max={300} multiline onChangeText={(v) => setPk(i, { description: v })} />
            <Label hint={saunas.length ? 'Powiązanie służy opisowi; wynajem i tak blokuje całą strefę saun.'
              : p.resourceId ? 'Lista zasobów jeszcze się nie wczytała. Zapisane powiązanie zostaje.' : 'Dodaj sauny w Panel → Zasoby, żeby je tu powiązać.'}>Który zasób?</Label>
            {saunas.length ? (
              <View style={as.wrap}>
                <Pill label="brak" selected={!p.resourceId} onPress={() => setPk(i, { resourceId: null })} />
                {saunas.map((r) => <Pill key={r.id} label={r.name} selected={p.resourceId === r.id} onPress={() => setPk(i, { resourceId: r.id })} />)}
              </View>
            ) : null}
            <Field label="Cena (zł)" value={numText(p.price)} keyboardType="decimal-pad" onChangeText={(v) => setPk(i, { price: parseNum(v) ?? 0 })} />
            <Row right={<Stepper compact label="Godziny" value={p.hours} step={1} min={1} max={12} format={(v) => `${v} h`} onChange={(v) => setPk(i, { hours: v })} />}>
              <Label>Czas wynajmu</Label>
            </Row>
            <Field label="Osób w cenie" hint="puste = cena bez względu na liczbę osób" value={numText(p.includedPeople)} keyboardType="number-pad"
              onChangeText={(v) => setPk(i, { includedPeople: parseNum(v) })} />
            {p.includedPeople != null ? (
              <>
                <Field label="Dopłata za każdą kolejną osobę (zł)" value={numText(p.extraPerson)} keyboardType="decimal-pad" onChangeText={(v) => setPk(i, { extraPerson: parseNum(v) ?? 0 })} />
                <Field label="Co która osoba gratis" hint="np. 11 = 11. osoba gratis; puste = brak" value={numText(p.freeEvery)} keyboardType="number-pad"
                  onChangeText={(v) => setPk(i, { freeEvery: parseNum(v) })} />
              </>
            ) : null}
            <Field label="Najwięcej osób" hint="puste = bez limitu" value={numText(p.maxPeople)} keyboardType="number-pad" onChangeText={(v) => setPk(i, { maxPeople: parseNum(v) })} />
            <Field label="Komplet osób" hint="np. 6 = przy 6 osobach dłużej i witki gratis; puste = brak" value={numText(p.fullPeople)} keyboardType="number-pad"
              onChangeText={(v) => setPk(i, { fullPeople: parseNum(v), fullHours: parseNum(v) == null ? null : p.fullHours ?? p.hours + 1 })} />
            {p.fullPeople != null ? (
              <Row right={<Stepper compact label="Godziny w komplecie" value={p.fullHours ?? p.hours} step={1} min={1} max={12} format={(v) => `${v} h`} onChange={(v) => setPk(i, { fullHours: v })} />}>
                <Label>Czas w komplecie</Label>
              </Row>
            ) : null}
            <Label>Witki</Label>
            <View style={as.wrap}>
              {([['none', 'Brak'], ['free', 'Gratis'], ['paid', 'Płatne']] as [WhiskMode, string][]).map(([k, l]) => (
                <Pill key={k} label={l} selected={p.whisks === k} onPress={() => setPk(i, { whisks: k })} />
              ))}
            </View>
            {p.whisks === 'paid' ? (
              <>
                <Row right={<Stepper compact label="Witek w zestawie" value={p.whiskSetCount} step={1} min={1} max={20} format={(v) => `${v} szt.`} onChange={(v) => setPk(i, { whiskSetCount: v })} />}>
                  <Label>Zestaw</Label>
                </Row>
                <Field label="Cena zestawu (zł)" value={numText(p.whiskSetPrice)} keyboardType="decimal-pad" onChangeText={(v) => setPk(i, { whiskSetPrice: parseNum(v) ?? 0 })} />
                <Field label="Każda kolejna witka (zł)" value={numText(p.whiskExtra)} keyboardType="decimal-pad" onChangeText={(v) => setPk(i, { whiskExtra: parseNum(v) ?? 0 })} />
              </>
            ) : null}
            <Btn kind="danger" label="Usuń pozycję" onPress={() => confirmAsk('Usunąć pozycję?', `${p.name} zniknie z cennika (wysłane prośby zostają).`, 'Usuń',
              () => setS({ ...s, packages: s.packages.filter((_, j) => j !== i) }))} />
          </Card>
        ))}
        {s.packages.length < 10 ? <Btn kind="secondary" label="+ Dodaj pozycję (np. domek, ognisko)" onPress={() => setS({ ...s, packages: [...s.packages, { ...NEW }] })} /> : null}
        <Btn kind="link" label="Zobacz, co widzi klient ›" onPress={() => router.push('/wynajem')} />
      </ScrollView>
      <BottomBar>
        <Btn label="Wróć" kind="secondary" onPress={() => router.back()} style={{ flex: 1 }} />
        <Btn label={busy ? 'Zapisuję…' : 'Zapisz cennik'} onPress={busy ? undefined : save} style={{ flex: 2 }} />
      </BottomBar>
    </View>
  );
}
