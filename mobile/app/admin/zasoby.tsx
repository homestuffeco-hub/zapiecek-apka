// Panel → Zasoby (0081): the owner adds, renames, reorders, hides and restores massage rooms, saunas and other places.
import { Stack } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { A, as, Btn, Card, Field, Label, ModeBadge, OwnerGate, Pill } from '@/src/admin-ui';
import { plural } from '@/src/plural';
import { loadRentalAdmin } from '@/src/rental';
import {
  archiveResource, KIND_LABEL, KINDS, loadResources, moveResource, numberFromText, resourceProblem, saveResource,
  type Resource, type ResourceKind, type ResourcesData,
} from '@/src/resources';
import { confirmAsk, notify } from '@/src/ui';

// numbers stay as typed text: an emptied or fractional field must be reported, not replaced with the previous number
type Draft = { id?: string; kind: ResourceKind; name: string; capacity: string; bufferMin: string };
const startCapacity = (k: ResourceKind) => (k === 'massage_room' ? '1' : ''); // a sauna has no sensible default, the owner types it
const NEW: Draft = { kind: 'massage_room', name: '', capacity: startCapacity('massage_room'), bufferMin: '15' };
const draftOf = (r: Resource): Draft => ({ id: r.id, kind: r.kind, name: r.name, capacity: String(r.capacity), bufferMin: String(r.bufferMin) });
const sameDraft = (a: Draft, b: Draft) => a.id === b.id && a.kind === b.kind && a.name === b.name && a.capacity === b.capacity && a.bufferMin === b.bufferMin;

export default function ResourcesScreen() {
  return <OwnerGate title="Zasoby"><Resources /></OwnerGate>;
}

function Arrow({ up, name, disabled, onPress }: { up: boolean; name: string; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${up ? 'W górę' : 'W dół'}: ${name}`} accessibilityState={{ disabled }} disabled={disabled}
      onPress={onPress} style={[as.arrow, { minHeight: 48 }]}>
      <Text style={{ fontSize: 20, fontWeight: '700', color: disabled ? A.line : A.muted }}>{up ? '↑' : '↓'}</Text>
    </Pressable>
  );
}

function ResourceRow({ r, details, first, last, busy, onMove, onEdit, onToggle }: {
  r: Resource; details: string; first: boolean; last: boolean; busy: boolean; onMove: (dir: -1 | 1) => void; onEdit: () => void; onToggle: () => void;
}) {
  return (
    <Card style={{ gap: 4 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[as.body, { fontWeight: '800' }]}>{r.name}</Text>
          <Text style={as.hint}>{details}</Text>
          {r.active ? null : (
            <View style={{ alignSelf: 'flex-start', backgroundColor: A.accentSoft, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2, marginTop: 2 }}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: A.text }}>Ukryty</Text>
            </View>
          )}
        </View>
        <Arrow up name={r.name} disabled={first || busy} onPress={() => onMove(-1)} />
        <Arrow up={false} name={r.name} disabled={last || busy} onPress={() => onMove(1)} />
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14 }}>
        <Btn kind="link" label="Edytuj" accessibilityLabel={`Edytuj: ${r.name}`} disabled={busy} onPress={onEdit} />
        <Btn kind="link" label={r.active ? 'Ukryj' : 'Przywróć'} accessibilityLabel={`${r.active ? 'Ukryj' : 'Przywróć'}: ${r.name}`} disabled={busy} onPress={onToggle} />
      </View>
    </Card>
  );
}

function Editor({ d, busy, onChange, onCancel, onSave }: {
  d: Draft; busy: boolean; onChange: (patch: Partial<Draft>) => void; onCancel: () => void; onSave: () => void;
}) {
  return (
    <Card>
      <Text style={as.h2}>{d.id ? 'Edytuj zasób' : 'Nowy zasób'}</Text>
      {d.id ? null : (
        <>
          <Label>Rodzaj</Label>
          <View style={as.wrap}>
            {KINDS.map((k) => <Pill key={k} label={KIND_LABEL[k]} selected={d.kind === k}
              onPress={() => onChange({ kind: k, ...(d.capacity === startCapacity(d.kind) ? { capacity: startCapacity(k) } : {}) })} />)}
          </View>
        </>
      )}
      <Field label="Nazwa" value={d.name} onChangeText={(v) => onChange({ name: v })} max={40} autoFocus
        placeholder={d.kind === 'massage_room' ? 'np. Gabinet 3' : d.kind === 'sauna' ? 'np. Sauna sucha' : 'np. Jacuzzi'} />
      <Field label="Pojemność (osób)" value={d.capacity} keyboardType="number-pad" onChangeText={(v) => onChange({ capacity: v })} />
      {d.kind === 'massage_room' ? (
        <Field label="Czas sprzątania (min)" value={d.bufferMin} keyboardType="number-pad" onChangeText={(v) => onChange({ bufferMin: v })} />
      ) : (
        <>
          <Text style={as.hint}>Limit osób na wieczór w saunie ustawisz w Panel → Godziny pracy sauny.</Text>
          <Text style={as.hint}>Wynajem na wyłączność blokuje całą strefę saun; powiązanie z saunami służy opisowi.</Text>
        </>
      )}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Btn label="Anuluj" kind="secondary" style={{ flex: 1 }} onPress={onCancel} disabled={busy} />
        <Btn label={busy ? 'Zapisuję…' : 'Zapisz'} style={{ flex: 1 }} onPress={onSave} disabled={busy} />
      </View>
    </Card>
  );
}

function Resources() {
  const [data, setData] = useState<ResourcesData | null>(null);
  const [names, setNames] = useState<Record<string, string>>({}); // rental package key → name
  const [error, setError] = useState<string | null>(null);
  const [d, setD] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const running = useRef(false); // a second tap can come before the disabled state is drawn

  const load = useCallback(async () => {
    setError(null);
    try { setData(await loadResources()); } catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => {
    load();
    // without the names the screen still works: it shows the package keys
    loadRentalAdmin().then((s) => setNames(Object.fromEntries(s.packages.map((p) => [p.key, p.name])))).catch(() => {});
  }, [load]);

  const run = async (failTitle: string, fn: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try { await fn(); } catch (e) { notify(failTitle, (e as Error).message); }
    finally { running.current = false; setBusy(false); }
  };
  const packageNames = (keys: string[]) => keys.map((k) => names[k] || k).join(', ');

  // opening another form asks first when the open one has unsaved changes
  const open = (next: Draft) => {
    const saved = d?.id ? data?.items.find((r) => r.id === d.id) : undefined;
    if (!d || sameDraft(d, saved ? draftOf(saved) : NEW)) return setD(next);
    confirmAsk('Porzucić zmiany?', 'W otwartym formularzu są niezapisane zmiany.', 'Porzuć zmiany', () => setD(next));
  };
  const save = () => {
    if (!d) return;
    const room = d.kind === 'massage_room';
    const input = { name: d.name, capacity: numberFromText(d.capacity), ...(room ? { bufferMin: numberFromText(d.bufferMin) } : {}) };
    const problem = resourceProblem(input);
    if (problem) return notify('Popraw dane', problem);
    run('Nie udało się zapisać', async () => {
      setData(await saveResource({ ...input, ...(d.id ? { id: d.id } : { kind: d.kind }) }));
      setD(null);
      notify('Zapisano');
    });
  };
  const archive = (r: Resource, active: boolean) => run(active ? 'Nie udało się przywrócić' : 'Nie udało się ukryć', async () => {
    const res = await archiveResource(r.id, active);
    setData(res.data);
    if (res.unlinkedPackages.length) notify('Ukryto', `Odpięto od cennika: ${packageNames(res.unlinkedPackages)}.`);
  });
  const toggle = (r: Resource) => {
    if (!r.active) return archive(r, true);
    if (r.kind === 'massage_room') {
      return confirmAsk('Ukryć gabinet?', 'Klienci nie zobaczą go przy rezerwacji. Przyszłe wizyty musisz najpierw przenieść.', 'Ukryj', () => archive(r, false));
    }
    confirmAsk('Ukryć ten zasób?', r.packages.length
      ? `Pozycje cennika wynajmu stracą powiązanie: ${packageNames(r.packages)}. Ich ceny zostają bez zmian.`
      : 'Zniknie z wyboru w cenniku wynajmu. Możesz go potem przywrócić.', 'Ukryj', () => archive(r, false));
  };
  const details = (r: Resource) => (r.kind === 'massage_room'
    ? [`sprzątanie ${r.bufferMin} min`, r.futureVisits > 0 ? `${r.futureVisits} ${plural(r.futureVisits, 'przyszła wizyta', 'przyszłe wizyty', 'przyszłych wizyt')}` : '']
    : [`pojemność ${r.capacity} ${plural(r.capacity, 'osoba', 'osoby', 'osób')}`, r.packages.length ? `w cenniku: ${packageNames(r.packages)}` : '']
  ).filter(Boolean).join(' · ');

  const editor = d ? <Editor d={d} busy={busy} onChange={(patch) => setD((cur) => (cur ? { ...cur, ...patch } : cur))} onCancel={() => setD(null)} onSave={save} /> : null;
  // the editor opens in place of the edited row, so it is visible without scrolling; arrows move within one kind
  const renderRow = (r: Resource, i: number, list: Resource[]) => (d?.id === r.id ? <View key={r.id}>{editor}</View> : (
    <ResourceRow key={r.id} r={r} details={details(r)} busy={busy} first={list[i - 1]?.kind !== r.kind} last={list[i + 1]?.kind !== r.kind}
      onMove={(dir) => run('Nie udało się przesunąć', async () => setData(await moveResource(r.id, dir)))} onEdit={() => open(draftOf(r))} onToggle={() => toggle(r)} />
  ));
  const rooms = data?.items.filter((r) => r.kind === 'massage_room') ?? [];
  const others = data?.items.filter((r) => r.kind !== 'massage_room') ?? [];

  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: 'Zasoby', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Text style={as.h1} accessibilityRole="header">Zasoby</Text>
        <Text style={as.hint}>Gabinety, sauny i inne miejsca, które rezerwujesz albo wynajmujesz. Nazwy widzą klienci.</Text>
        {error ? (
          <Card>
            <Text style={{ color: A.danger }}>{error}</Text>
            <Btn kind="secondary" label="Spróbuj ponownie" onPress={load} />
          </Card>
        ) : null}
        {!data && !error ? <Text style={as.hint}>Wczytuję…</Text> : null}
        {data ? (
          <>
            {d && !d.id ? editor : <Btn label="Dodaj zasób" disabled={busy} onPress={() => open({ ...NEW })} />}
            <Text style={as.h2} accessibilityRole="header">Gabinety masażu</Text>
            {rooms.length ? rooms.map(renderRow) : <Text style={as.hint}>Nie ma jeszcze gabinetów. Dodaj pierwszy, żeby klienci mogli rezerwować masaże.</Text>}
            <Text style={as.h2} accessibilityRole="header">Sauny i inne</Text>
            {others.length ? others.map(renderRow) : <Text style={as.hint}>Nie ma jeszcze saun na liście. Dodaj je, żeby powiązać z cennikiem wynajmu.</Text>}
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}
