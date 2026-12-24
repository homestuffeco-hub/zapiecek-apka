// „Moi klienci” (0074, edycja na maxa M6): kto był u masażysty na masażu, kto jest stałym klientem i prywatne notatki
// („woli mocniejszy masaż pleców”). Właściciel ogląda listę każdej osoby (?id= albo wybór na górze), a notatki tylko wtedy,
// gdy masażysta je udostępni. Świat Panelu (admin-ui) — tak jak app/wolne.tsx.
import { Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { A, as, Btn, Card, Field, Label, ModeBadge, NumberField, Pill, ToggleRow } from '@/src/admin-ui';
import { useCatalog } from '@/src/catalog';
import { filterClients, isRegular, loadTherapistClients, NOTE_MAX, notePreview, plDate, prefsProblem, REGULAR_MAX, REGULAR_MIN, saveClientNote, saveClientPrefs, visitsLine,
  type ClientsFilter, type ClientsPage, type TherapistClient } from '@/src/clients';
import { plural } from '@/src/plural';
import { accountMissing, retry, useSession } from '@/src/session';
import { HEALTH_HINT } from '@/src/remarks';
import { confirmAsk, notify } from '@/src/ui';

export default function MyClientsScreen() {
  const s = useSession();
  const header = <Stack.Screen options={{ title: s.isOwner ? 'Klienci masażystów' : 'Moi klienci', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />;
  const problem = !s.ready ? 'Wczytuję…' : accountMissing(s) ? 'Brak połączenia. Nie udało się wczytać Twojego konta.' : !s.isOwner && !s.me?.therapistId ? 'Listę klientów widzą masażyści i właściciel. Zaloguj się swoim kontem.' : null;
  if (problem) return <View style={[as.screen, as.content]}>{header}<Card><Text style={as.body}>{problem}</Text>{s.ready && s.error ? <Btn label="Spróbuj ponownie" onPress={() => { retry(); }} /> : null}</Card></View>;
  return <View style={as.screen}><Clients owner={s.isOwner} /></View>;
}

type Editing = { clientId: string; text: string };

function Clients({ owner }: { owner: boolean }) {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const cat = useCatalog();
  const staff = cat.therapists.filter((x) => x.active || x.id === id);
  const [pickedId, setPickedId] = useState<string | null>(owner ? id ?? staff[0]?.id ?? null : null);
  const t = owner ? cat.therapists.find((x) => x.id === pickedId) ?? null : null;
  const target = owner ? pickedId ?? undefined : undefined; // właściciel wskazuje osobę, masażysta = on sam
  const tgt = target ? { id: target } : {};
  const title = owner ? (t ? `Klienci: ${t.name}` : 'Klienci masażystów') : 'Moi klienci';

  const [data, setData] = useState<ClientsPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [only, setOnly] = useState<ClientsFilter>('all');
  const [regularFrom, setRegularFrom] = useState<number | null>(null); // zmienione pole „Stały klient od”; null = jak zapisane
  const [editing, setEditing] = useState<Editing | null>(null);
  const [busy, setBusy] = useState<'prefs' | 'share' | 'note' | null>(null);
  const req = useRef(0);

  const load = useCallback(() => {
    if (owner && !target) return;
    const n = ++req.current; // odpowiedź starszego zapytania (szybka zmiana osoby) nie nadpisze nowszej
    setError(null);
    loadTherapistClients(target ? { id: target } : {})
      .then((d) => { if (req.current === n) { setData(d); setRegularFrom(null); } })
      .catch((e) => { if (req.current === n) setError((e as Error).message); });
  }, [owner, target]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const pick = (pid: string) => { if (pid === pickedId) return; setPickedId(pid); setData(null); setEditing(null); setRegularFrom(null); };

  // ustawienia: próg stałego klienta zapisuje przycisk (pojawia się po zmianie), udostępnianie notatek — od razu
  const savedFrom = data?.settings.regularFrom ?? REGULAR_MIN;
  const fromValue = regularFrom ?? savedFrom;
  const fromChanged = regularFrom !== null && regularFrom !== savedFrom;
  const savePrefs = async () => {
    const problem = prefsProblem({ regularFrom: fromValue });
    if (problem) return notify('Sprawdź ustawienie', problem);
    setBusy('prefs');
    try {
      const r = await saveClientPrefs({ ...tgt, regularFrom: fromValue });
      setData((cur) => (cur ? { ...cur, settings: r, clients: cur.clients.map((c) => ({ ...c, regular: isRegular(c.visits, r.regularFrom) })) } : cur));
      setRegularFrom(null);
      notify('Zapisano', `Znaczek „Stały” mają klienci od ${r.regularFrom} ${plural(r.regularFrom, 'wizyty', 'wizyt', 'wizyt')}.`);
      load();
    } catch (e) { notify('Nie udało się zapisać', (e as Error).message); } finally { setBusy(null); }
  };
  const toggleShare = async (v: boolean) => {
    if (busy) return;
    setBusy('share');
    try {
      const r = await saveClientPrefs({ ...tgt, shareNotes: v });
      setData((cur) => (cur ? { ...cur, settings: r } : cur));
    } catch (e) { notify('Nie udało się zapisać', (e as Error).message); } finally { setBusy(null); }
  };

  // notatki: edytor w karcie klienta; pusta notatka = usunięcie (po potwierdzeniu)
  const startEdit = (c: TherapistClient) => setEditing({ clientId: c.clientId, text: c.note ?? '' });
  const changeNote = (text: string) => setEditing((cur) => (cur ? { ...cur, text } : cur));
  const writeNote = async (clientId: string, note: string) => {
    setBusy('note');
    try {
      const r = await saveClientNote({ ...tgt, clientId, note });
      setData((cur) => (cur ? { ...cur, clients: cur.clients.map((c) => (c.clientId === clientId ? { ...c, note: r.note, noteUpdatedAt: r.updatedAt } : c)) } : cur));
      setEditing(null);
    } catch (e) { notify('Nie udało się zapisać notatki', (e as Error).message); } finally { setBusy(null); }
  };
  const saveNote = () => {
    if (!editing || busy) return;
    const text = editing.text.trim();
    if (text.length > NOTE_MAX) return notify('Za długa notatka', `Notatka może mieć najwyżej ${NOTE_MAX} znaków.`);
    if (text) return void writeNote(editing.clientId, text);
    const had = !!data?.clients.find((c) => c.clientId === editing.clientId)?.note;
    if (!had) return setEditing(null); // nie było notatki i dalej nie ma — nic do zapisania
    confirmAsk('Usunąć notatkę?', 'Pusta notatka znika z listy. Tego nie da się cofnąć.', 'Zatwierdź usunięcie', () => { void writeNote(editing.clientId, ''); });
  };
  const noteHint = owner ? 'Widzi ją masażysta i Ty' : data?.settings.shareNotes ? 'Widzisz ją Ty i właściciel' : 'Widzisz ją tylko Ty';

  const clients = data?.clients ?? [];
  const shown = data ? filterClients(clients, q, only) : [];
  const regularCount = clients.filter((c) => c.regular).length;

  return (
    <>
      <Stack.Screen options={{ title, headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Text accessibilityRole="header" style={as.h1}>{title}</Text>
        <Text style={as.hint}>{owner ? 'Każdy, kto był u tej osoby na masażu. Notatki widzisz tylko, gdy masażysta je udostępni.' : 'Każdy, kto był u Ciebie na masażu. Notatki widzisz tylko Ty — chyba że udostępnisz je właścicielowi.'}</Text>
        {owner ? <View style={as.wrap}>{staff.map((x) => <Pill key={x.id} label={x.name} selected={x.id === pickedId} onPress={() => pick(x.id)} />)}</View> : null}
        {owner && !t ? <Card><Text style={as.body}>Wybierz osobę.</Text></Card> : null}
        {error ? <Card><Text style={[as.body, { color: A.danger }]}>{error}</Text><Btn label="Spróbuj ponownie" kind="secondary" onPress={load} /></Card> : null}
        {(!owner || t) && !data && !error ? <Text style={as.hint}>Wczytuję…</Text> : null}

        {data ? (
          <>
            <Card>
              <Text style={as.h2}>Ustawienia</Text>
              <NumberField label="Stały klient od" suffix="wizyt" integer value={fromValue} onChange={setRegularFrom}
                hint={`Od tylu wizyt klient ma znaczek „Stały” (${REGULAR_MIN}–${REGULAR_MAX})`} />
              {fromChanged ? <Btn label={busy === 'prefs' ? 'Zapisuję…' : 'Zapisz'} disabled={!!busy} onPress={busy ? undefined : savePrefs} /> : null}
              {data.canEditShare
                ? <ToggleRow label="Pokaż notatki właścicielowi" hint="Wyłączone: notatki widzisz tylko Ty" value={data.settings.shareNotes} onChange={toggleShare} />
                : <Label hint="O udostępnieniu notatek decyduje masażysta.">{data.settings.shareNotes ? 'Notatki: udostępnione Tobie' : 'Notatki: prywatne'}</Label>}
            </Card>

            {clients.length ? (
              <Card>
                <Field label="Szukaj po imieniu albo telefonie" value={q} onChangeText={setQ} placeholder="np. Ala albo 600" placeholderTextColor={A.muted}
                  autoCorrect={false} autoCapitalize="none" returnKeyType="search" />
                <View style={as.wrap}>
                  <Pill label={`Wszyscy · ${clients.length}`} selected={only === 'all'} onPress={() => setOnly('all')} />
                  <Pill label={`Stali · ${regularCount}`} selected={only === 'regular'} onPress={() => setOnly('regular')} />
                </View>
              </Card>
            ) : null}

            {!clients.length ? (
              <Card><Text style={as.body}>{owner ? 'Jeszcze nikt nie był u tej osoby na wizycie — lista uzupełni się po pierwszych masażach.' : 'Jeszcze nikt nie był u Ciebie na wizycie — lista uzupełni się po pierwszych masażach.'}</Text></Card>
            ) : !shown.length ? (
              <Card><Text style={as.body}>Nikogo takiego nie ma na liście.</Text></Card>
            ) : shown.map((c) => (
              <ClientCard key={c.clientId} c={c} canSeeNotes={data.canSeeNotes} noteHint={noteHint} editText={editing?.clientId === c.clientId ? editing.text : null}
                busy={busy === 'note'} onEdit={() => startEdit(c)} onChangeText={changeNote} onSave={saveNote} onCancel={() => setEditing(null)} />
            ))}
          </>
        ) : null}
      </ScrollView>
    </>
  );
}

// Karta klienta: na poziomie modułu, bo ma pole tekstowe (zdefiniowana w środku ekranu gubiłaby klawiaturę po każdej literze).
function ClientCard({ c, canSeeNotes, noteHint, editText, busy, onEdit, onChangeText, onSave, onCancel }: {
  c: TherapistClient; canSeeNotes: boolean; noteHint: string; editText: string | null; busy: boolean;
  onEdit: () => void; onChangeText: (text: string) => void; onSave: () => void; onCancel: () => void;
}) {
  const dial = () => {
    if (!c.phone) return;
    Linking.openURL(`tel:${c.phone.replace(/[^+0-9]/g, '')}`).catch(() => notify('Nie udało się zadzwonić', c.phone ?? ''));
  };
  const when = plDate(c.noteUpdatedAt);
  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <Text style={[as.body, { fontWeight: '800', flexShrink: 1 }]}>{c.name}</Text>
        {c.regular ? (
          <View accessibilityLabel="stały klient" style={[as.pill, { minHeight: 28, paddingHorizontal: 10, backgroundColor: A.accentSoft, borderColor: A.accent }]}>
            <Text style={[as.pillText, { fontSize: 12, color: A.accent }]}>Stały</Text>
          </View>
        ) : null}
      </View>
      <Text style={as.hint}>{visitsLine(c)}</Text>
      {c.phone ? <Btn kind="link" label={`Zadzwoń: ${c.phone}`} accessibilityLabel={`Zadzwoń do ${c.name}: ${c.phone}`} onPress={dial} style={{ alignSelf: 'flex-start' }} /> : null}
      {!canSeeNotes ? (
        <Text style={as.hint}>Notatki masażysty są prywatne.</Text>
      ) : editText !== null ? (
        <View style={{ gap: 8 }}>
          <Field label="Notatka" hint={`${noteHint}. ${HEALTH_HINT}`} value={editText} max={NOTE_MAX} multiline autoFocus placeholder="np. woli mocniejszy masaż pleców" placeholderTextColor={A.muted} onChangeText={onChangeText} />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Btn label="Anuluj" kind="secondary" disabled={busy} onPress={busy ? undefined : onCancel} style={{ flex: 1 }} />
            <Btn label={busy ? 'Zapisuję…' : 'Zapisz notatkę'} disabled={busy || editText.length > NOTE_MAX} onPress={busy ? undefined : onSave} style={{ flex: 2 }} />
          </View>
        </View>
      ) : c.note ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`Zmień notatkę: ${c.name}`} onPress={onEdit}
          style={({ pressed }) => ({ backgroundColor: pressed ? A.line : A.accentSoft, borderRadius: 12, padding: 10, gap: 4, minHeight: 48 })}>
          <Text style={as.body}>{notePreview(c.note)}</Text>
          <Text style={as.hint}>{when ? `notatka z ${when} · ` : ''}dotknij, żeby zmienić</Text>
        </Pressable>
      ) : (
        <Btn label="Dodaj notatkę" kind="secondary" accessibilityLabel={`Dodaj notatkę: ${c.name}`} onPress={onEdit} style={{ alignSelf: 'flex-start' }} />
      )}
    </Card>
  );
}
