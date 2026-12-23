// „Moje wiadomości do klientów” (0076): a therapist writes own texts of confirmations and reminders about own massages.
// The owner does the same for each person (?id= or the picker on top). Switches of the messages belong to the owner.
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { memo, useCallback, useMemo, useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { A, as, BottomBar, Btn, Card, Label, ModeBadge, Pill, ToggleRow } from '@/src/admin-ui';
import { fieldsOf, loadTherapistMessages, previewText, sampleVars, saveTherapistMessages, textProblem, type TextPatch, type TherapistItem, type TherapistMessages } from '@/src/automation-texts';
import { useCatalog } from '@/src/catalog';
import { useLeaveGuard } from '@/src/leave-guard';
import { MessageEditor } from '@/src/message-editor';
import { accountMissing, retry, useSession } from '@/src/session';
import { confirmAsk, notify } from '@/src/ui';

type Draft = { title: string; body: string };

export default function MyMessagesScreen() {
  const s = useSession();
  const header = <Stack.Screen options={{ title: s.isOwner ? 'Wiadomości masażystów' : 'Moje wiadomości do klientów', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />;
  const problem = !s.ready ? 'Wczytuję…' : accountMissing(s) ? 'Brak połączenia. Nie udało się wczytać Twojego konta.' : !s.isOwner && !s.me?.therapistId ? 'Te teksty ustawiają masażyści i właściciel. Zaloguj się swoim kontem.' : null;
  if (problem) return <View style={[as.screen, as.content]}>{header}<Card><Text style={as.body}>{problem}</Text>{s.ready && s.error ? <Btn label="Spróbuj ponownie" onPress={() => { retry(); }} /> : null}</Card></View>;
  return <View style={as.screen}><Messages owner={s.isOwner} myId={s.me?.therapistId ?? null} /></View>;
}

// Saved state of one text: own version or the salon's text.
const savedOf = (data: TherapistMessages, it: TherapistItem): Draft => ({ title: data.texts[it.key]?.title ?? it.title, body: data.texts[it.key]?.body ?? it.body });
// What the client will get: trimmed, empty = the salon's text.
const effective = (it: TherapistItem, d: Draft): Draft => ({ title: d.title.trim() || it.title, body: d.body.trim() || it.body });

const offNote = (owner: boolean) => `Ta wiadomość jest teraz wyłączona w Zapiecku. ${owner ? 'Włączysz ją w Panel → Teksty wiadomości.' : 'Włącza ją właściciel.'}`;

// memo: typing in one card must not re-render the others
const ItemCard = memo(function ItemCard({ item, owner, title, body, onEdit }: { item: TherapistItem; owner: boolean; title: string; body: string; onEdit: (key: string, d: Draft) => void }) {
  const fields = useMemo(() => fieldsOf(item), [item]);
  const vars = useMemo(() => sampleVars(item), [item]);
  return (
    <MessageEditor label={item.label} title={title} body={body} defaults={{ title: item.title, body: item.body }} fields={fields} previewVars={vars}
      maxTitle={item.maxTitle} maxBody={item.maxBody} enabled={item.enabled} offNote={offNote(owner)} onChange={(d) => onEdit(item.key, d)} />
  );
});

function Messages({ owner, myId }: { owner: boolean; myId: string | null }) {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const cat = useCatalog();
  const staff = cat.therapists.filter((x) => x.active || x.id === id);
  const [pickedId, setPickedId] = useState<string | null>(owner ? id ?? staff[0]?.id ?? null : myId);
  const t = cat.therapists.find((x) => x.id === pickedId) ?? null;
  const target = owner ? pickedId ?? undefined : undefined; // the owner points at a person, a therapist = themselves
  const known = !owner || !!t; // an unknown ?id= has nothing to load or edit
  const canEdit = owner || t?.selfManage !== false;
  const title = owner ? (t ? `Wiadomości: ${t.name}` : 'Wiadomości masażystów') : 'Moje wiadomości do klientów';

  const [data, setData] = useState<TherapistMessages | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'on' | 'texts' | null>(null);
  const req = useRef(0);

  const load = useCallback(() => {
    if (!pickedId || !known) return;
    const n = ++req.current; // an older answer (quick change of person, a save in between) must not overwrite a newer one
    setError(null);
    loadTherapistMessages(target ? { id: target } : {})
      .then((d) => { if (req.current === n) setData(d); })
      .catch((e) => { if (req.current === n) setError((e as Error).message); });
  }, [pickedId, target, known]);
  // drafts stay: coming back to this screen must not wipe unsaved text
  useFocusEffect(useCallback(() => { load(); return () => { req.current++; }; }, [load]));

  const edit = useCallback((key: string, d: Draft) => setDrafts((cur) => ({ ...cur, [key]: d })), []);
  const changed = (data?.items ?? []).filter((it) => {
    const d = drafts[it.key];
    if (!data || !d) return false;
    const n = effective(it, d), cur = savedOf(data, it);
    return n.title !== cur.title || n.body !== cur.body;
  });

  useLeaveGuard(changed.length > 0, 'Niezapisane teksty przepadną.', () => setDrafts({}));

  const pick = (pid: string) => {
    if (pid === pickedId || busy) return;
    const go = () => { req.current++; setPickedId(pid); setData(null); setDrafts({}); setError(null); };
    if (changed.length) confirmAsk('Porzucić zmiany?', 'Niezapisane teksty tej osoby przepadną.', 'Porzuć zmiany', go); else go();
  };

  const toggle = async (on: boolean) => {
    if (busy) return;
    setBusy('on');
    req.current++;
    try {
      const next = await saveTherapistMessages({ ...(target ? { id: target } : {}), on });
      setData(next);
    } catch (e) { notify('Nie udało się zapisać', (e as Error).message); } finally { setBusy(null); }
  };

  const save = async () => {
    if (busy || !changed.length) return;
    const texts: TextPatch = {};
    for (const it of changed) {
      const d = drafts[it.key], n = effective(it, d);
      const problem = textProblem(it, d.title, d.body);
      if (problem) return notify('Popraw tekst', problem);
      // empty = the database removes the own version of this part
      texts[it.key] = { title: n.title === it.title ? '' : n.title, body: n.body === it.body ? '' : n.body };
    }
    const sent = drafts;
    setBusy('texts');
    req.current++;
    try {
      const next = await saveTherapistMessages({ ...(target ? { id: target } : {}), texts });
      setData(next);
      const off = next.items.some((it) => it.enabled === false && texts[it.key]);
      // keep only what was typed while saving
      setDrafts((cur) => Object.fromEntries(Object.entries(cur).filter(([k, d]) => d !== sent[k])));
      notify('Zapisano', next.on ? `Nowe teksty działają od następnej wiadomości.${off ? ' Wiadomości wyłączone w Zapiecku nie są teraz wysyłane.' : ''}` : 'Teksty zaczną działać po włączeniu przełącznika.');
    } catch (e) { notify('Nie udało się zapisać', (e as Error).message); } finally { setBusy(null); }
  };

  return (
    <>
      <Stack.Screen options={{ title, headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Text accessibilityRole="header" style={as.h1}>{title}</Text>
        <Text style={as.hint}>{owner
          ? 'Te teksty dostają klienci tej osoby zamiast tekstów Zapiecka — tylko przy jej wizytach. Puste pole = tekst Zapiecka.'
          : 'Te teksty dostają Twoi klienci zamiast tekstów Zapiecka — tylko przy wizytach u Ciebie. Puste pole = tekst Zapiecka.'}</Text>
        {owner ? <View style={as.wrap}>{staff.map((x) => <Pill key={x.id} label={x.name} selected={x.id === pickedId} onPress={() => pick(x.id)} />)}</View> : null}
        {!pickedId || !known ? <Card><Text style={as.body}>Wybierz osobę.</Text></Card> : null}
        {error ? <Card><Text style={[as.body, { color: A.danger }]}>Nie udało się wczytać tekstów. {error}</Text><Btn label="Spróbuj ponownie" kind="secondary" onPress={load} /></Card> : null}
        {pickedId && known && !data && !error ? <Text style={as.hint}>Wczytuję…</Text> : null}

        {data && known ? (
          <>
            <Card>
              {canEdit
                ? <ToggleRow label={owner ? 'Używaj tekstów tej osoby' : 'Używaj moich tekstów'} hint={busy === 'on' ? 'Zapisuję…' : undefined} value={data.on} onChange={toggle} />
                : <Label hint="Właściciel wyłączył samodzielne zmiany.">{data.on ? 'Moje teksty: włączone' : 'Moje teksty: wyłączone'}</Label>}
              {canEdit && !data.on ? <Text style={as.hint}>Teksty zaczną działać po włączeniu przełącznika.</Text> : null}
            </Card>
            {data.items.map((it) => {
              const cur = savedOf(data, it), d = drafts[it.key] ?? cur;
              return canEdit
                ? <ItemCard key={`${pickedId}:${it.key}`} item={it} owner={owner} title={d.title} body={d.body} onEdit={edit} />
                : (
                  <Card key={it.key}>
                    <Label>{it.label}</Label>
                    {it.enabled === false ? <Text style={[as.hint, { color: A.danger }]}>{offNote(owner)}</Text> : null}
                    <Text style={[as.body, { fontWeight: '800' }]}>{previewText(cur.title, it)}</Text>
                    <Text style={as.body}>{previewText(cur.body, it)}</Text>
                  </Card>
                );
            })}
          </>
        ) : null}
      </ScrollView>
      {data && known && canEdit ? (
        <BottomBar>
          <Btn label="Wróć" kind="secondary" onPress={() => router.back()} style={{ flex: 1 }} />
          <Btn label={busy === 'texts' ? 'Zapisuję…' : 'Zapisz'} onPress={save} disabled={!!busy || !changed.length} style={{ flex: 2 }} />
        </BottomBar>
      ) : null}
    </>
  );
}
