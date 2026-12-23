// Panel → Rodzaje wydarzeń (0045): właściciel sam dodaje, zmienia, ukrywa, układa i usuwa rodzaje (Noc saunowa, Warsztaty, własne…).
import { Stack } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { A, as, Btn, Card, Field, Label, ModeBadge, OwnerGate, Row, Stepper, ToggleRow } from '@/src/admin-ui';
import { blankType, draftOfType, eventTypes, type EventTypeDraft, type EventTypeFull } from '@/src/event-types';
import { moneyFromText } from '@/src/number-text';
import { PhotoEditor } from '@/src/photo-editor';
import { confirmAsk, notify } from '@/src/ui';

export default function EventTypesScreen() {
  return <OwnerGate title="Rodzaje wydarzeń"><EventTypes /></OwnerGate>;
}

const fmtDur = (m: number) => (m % 60 === 0 ? `${m / 60} h` : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`);

function EventTypes() {
  const [list, setList] = useState<EventTypeFull[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<{ was: EventTypeDraft; edits: Partial<EventTypeDraft> } | null>(null);
  const d = form && { ...form.was, ...form.edits };
  const setD = (was: EventTypeDraft | null) => setForm(was && { was, edits: {} });
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const load = useCallback(() => { eventTypes.list().then((l) => { setList(l); setError(null); }).catch((e) => setError((e as Error).message)); }, []);
  useEffect(() => { load(); }, [load]);
  const act = async (fn: () => Promise<unknown>) => { try { await fn(); load(); } catch (e) { notify('Nie udało się', (e as Error).message); } };

  const save = async () => {
    if (!form || !d) return;
    if (uploading) return notify('Zdjęcie jeszcze się wysyła', 'Zapisz za chwilę.');
    if (d.name.trim().length < 2) return notify('Wpisz nazwę rodzaju');
    if (!((moneyFromText(d.price) ?? 0) >= 0)) return notify('Cena', 'Wpisz liczbę albo zostaw puste.');
    setBusy(true);
    try { await (d.id ? eventTypes.edit(d.id, form.edits) : eventTypes.save(d)); setD(null); notify('Zapisano'); load(); }
    catch (e) { notify('Nie udało się zapisać', (e as Error).message); }
    finally { setBusy(false); }
  };
  const upd = (patch: Partial<EventTypeDraft>) => setForm((cur) => cur && { ...cur, edits: { ...cur.edits, ...patch } });

  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: 'Rodzaje wydarzeń', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Text style={as.h1}>Rodzaje wydarzeń</Text>
        <Text style={as.hint}>Rodzaj to „szablon” wydarzenia (np. Noc saunowa, Warsztaty, Joga w saunie). Wybierasz go, dodając wydarzenie. Domyślny czas i cena podpowiadają się same.</Text>
        {!d ? <Btn label="+ Nowy rodzaj" onPress={() => setD(blankType())} /> : null}

        {d ? (
          <Card>
            <Text style={as.h2}>{d.id ? 'Edytuj rodzaj' : 'Nowy rodzaj'}</Text>
            <Field label="Nazwa" value={d.name} onChangeText={(v) => upd({ name: v })} max={60} placeholder="np. Joga w saunie" autoFocus />
            <Field label="Opis" hint="Podpowiada się w opisie każdego nowego wydarzenia tego rodzaju (możesz go tam zmienić)" value={d.description}
              onChangeText={(v) => upd({ description: v })} max={2000} multiline />
            <Row right={<Stepper label="Domyślny czas" value={d.minutes} step={30} min={30} max={720} format={fmtDur} onChange={(v) => upd({ minutes: v })} />}>
              <Label hint="Podpowiada czas nowego wydarzenia">Domyślny czas</Label>
            </Row>
            <Field label="Domyślna cena biletu (zł)" hint="Puste = bez ceny, wpiszesz przy wydarzeniu" value={d.price} onChangeText={(v) => upd({ price: v })} keyboardType="decimal-pad" max={8} />
            <ToggleRow label="Widoczny przy dodawaniu wydarzeń" hint="Wyłącz, żeby schować rodzaj bez usuwania" value={d.visible} onChange={(v) => upd({ visible: v })} />
          </Card>
        ) : null}
        {d ? (
          <>
            <PhotoEditor photos={d.photos} onChange={(p) => upd({ photos: p })} folder="rodzaje" label="Zdjęcia rodzaju" onBusy={setUploading}
              hint="Podpowiadają się w każdym nowym wydarzeniu tego rodzaju (przy wydarzeniu możesz je zmienić). Pierwsze zdjęcie jest okładką." />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Btn label="Anuluj" kind="secondary" style={{ flex: 1 }} onPress={() => setD(null)} />
              <Btn label={busy ? 'Zapisuję…' : uploading ? 'Wysyłam…' : 'Zapisz'} style={{ flex: 1 }} onPress={busy ? undefined : save} disabled={busy || uploading} />
            </View>
          </>
        ) : null}

        {error ? <Text style={{ color: A.danger }}>{error}</Text> : null}
        {!list && !error ? <Text style={as.hint}>Wczytuję…</Text> : null}
        {(list ?? []).map((t, i) => (
          <Card key={t.id} style={{ gap: 4, opacity: t.visible ? 1 : 0.7 }}>
            <Text style={[as.body, { fontWeight: '800' }]}>{t.name}{t.visible ? '' : ' (ukryty)'}</Text>
            <Text style={as.hint}>
              {[fmtDur(t.minutes), t.price != null ? `${t.price} zł` : 'bez ceny', t.events ? `${t.events} wydarzeń (nadchodzących: ${t.upcoming})` : 'jeszcze bez wydarzeń'].join(' · ')}
            </Text>
            {t.description ? <Text style={as.hint} numberOfLines={2}>{t.description}</Text> : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14 }}>
              <Btn kind="link" label="Edytuj" onPress={() => setD(draftOfType(t))} />
              <Btn kind="link" label={t.visible ? 'Ukryj' : 'Pokaż'} onPress={() => act(() => eventTypes.edit(t.id, { visible: !t.visible }))} />
              {i > 0 ? <Btn kind="link" label="↑ Wyżej" onPress={() => act(() => eventTypes.move(t.id, -1))} /> : null}
              {i < (list?.length ?? 0) - 1 ? <Btn kind="link" label="↓ Niżej" onPress={() => act(() => eventTypes.move(t.id, 1))} /> : null}
              <Btn kind="link" label="Usuń" onPress={() => confirmAsk('Usunąć rodzaj?', t.events ? 'Były już wydarzenia tego rodzaju — rodzaj trafi do archiwum, historia zostaje.' : 'Zniknie na zawsze.', 'Usuń',
                () => act(async () => { const r = await eventTypes.remove(t.id); notify(r === 'archived' ? 'Przeniesiono do archiwum' : 'Usunięto'); }))} />
            </View>
          </Card>
        ))}
      </ScrollView>
    </View>
  );
}
