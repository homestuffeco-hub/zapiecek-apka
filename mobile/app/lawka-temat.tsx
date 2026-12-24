// Ławka (0029): jeden temat — treść, odpowiedzi, odpowiedź, „Zgłoś”, „Nie pokazuj mi tej osoby”, usunięcie swojego wpisu;
// właściciel: ukryj / przywróć, przypnij, zamknij, zablokuj autora.
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import type { ApiError } from '@/src/backend';
import { NotDoctorsLine } from '@/src/disclaimer-ui';
import { ago, BADGE_LABEL, DELETED_BY_AUTHOR, deleteMine, forumAdmin, getForumState, loadForum, loadThread, mustAcceptRules, mute, reply, report, useForum, type ForumBadge, type ForumDecision, type ForumThread } from '@/src/forum';
import { RulesGate } from '@/src/forum-ui';
import { needAccount } from '@/src/need-account';
import { NotHere, useLoad } from '@/src/no-connection';
import { useSession } from '@/src/session';
import { C } from '@/src/theme';
import { AppSwitch, Button, Card, Chip, confirmAsk, notify, st } from '@/src/ui';

const REASONS = ['Obraża kogoś', 'Wulgarne', 'Reklama / spam', 'Szkodliwe porady', 'Zgłaszam tę osobę', 'Inne'];

const TOUCH = { top: 15, bottom: 15, left: 7, right: 7 }; // małe napisy pod wpisem: pole dotyku ok. 48 pt wysokości, bez zmiany wyglądu

type Item = { kind: 'topic' | 'post'; id: string; body: string; author: string; authorId: string | null; badge: ForumBadge; mine: boolean;
  createdAt: string; hidden: boolean; hiddenReason: string | null; editedAt: string | null };

// Ktoś się wylogował = temat od nowa: bez jego uprawnień, „Usuń mój wpis” i szkicu. Gość, który zalogował się, żeby wysłać odpowiedź, swój szkic ma dalej.
export default function ThreadScreen() {
  return <Thread key={useSession().person} />;
}

function Thread() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { home, person } = useForum();
  const owner = !!home?.owner;
  const [t, setT] = useState<ForumThread | null>(null);
  const [refused, setRefused] = useState(''); // odpowiedź bazy, np. „Tego tematu już nie ma.”: ponawianie nic nie da
  const [text, setText] = useState('');
  const [asStaff, setAsStaff] = useState(true);
  const [busy, setBusy] = useState(false);
  const [reporting, setReporting] = useState<string | null>(null);
  // edycja przez właściciela: który wpis, tytuł, treść, dział
  const [editing, setEditing] = useState<{ id: string; kind: 'topic' | 'post'; title: string; body: string; section: string } | null>(null);
  const [version, setVersion] = useState(0);
  const seen = useRef(false);
  // person: gość zalogował się na tym ekranie, więc temat jeszcze raz, już z jego uprawnieniami
  const { error, again: load } = useLoad(async () => {
    try {
      const x = await loadThread(id);
      if (person === getForumState().person) { setT(x); setRefused(''); }
    } catch (e) {
      if ((e as ApiError).code !== 'P0001') throw e; // P0001 = nasz komunikat z bazy
      setRefused((e as Error).message);
    }
  }, [id, person, version], !!id);
  // powrót z decyzji o wpisie: temat jeszcze raz, już z ukrytym wpisem
  useFocusEffect(useCallback(() => { if (seen.current) setVersion((v) => v + 1); seen.current = true; }, []));
  useEffect(() => { if (!home) loadForum().catch(() => {}); }, [home]);

  const needLogin = () => needAccount('Czytać może każdy, pisać i zgłaszać — po zalogowaniu.');
  const send = async () => {
    if (!t || needLogin()) return;
    if (text.trim().length < 2) return notify('Napisz coś w odpowiedzi');
    setBusy(true);
    try { await reply(t.id, text, owner && asStaff); setText(''); load(); }
    catch (e) { notify('Nie udało się wysłać', (e as Error).message); } finally { setBusy(false); }
  };
  const act = async (fn: () => Promise<unknown>, ok?: string) => {
    try { await fn(); if (ok) notify(ok); load(); } catch (e) { notify('Nie udało się', (e as Error).message); }
  };
  const sendReport = (it: Item, reason: string) => {
    setReporting(null);
    act(async () => {
      const r = await report(it.kind, it.id, reason);
      notify('Dziękujemy za zgłoszenie', r === 'hidden' ? 'Wpis jest już ukryty — Zapiecek zdecyduje, co dalej.' : 'Zapiecek sprawdzi ten wpis.');
    });
  };

  const decide = (it: Item, action: ForumDecision) => router.push({ pathname: '/admin/lawka-decyzja', params: { kind: it.kind, id: it.id, action, author: it.author, text: it.body.slice(0, 300) } });
  const saveEdit = async () => {
    if (!editing) return;
    setBusy(true);
    try {
      await forumAdmin.edit(editing.kind, editing.id, editing.kind === 'topic'
        ? { title: editing.title, body: editing.body, section: editing.section } : { body: editing.body });
      setEditing(null); notify('Zapisano'); load();
    } catch (e) { notify('Nie udało się zapisać', (e as Error).message); } finally { setBusy(false); }
  };
  const input = { borderRadius: 12, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, color: C.text, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15 } as const;

  const header = <Stack.Screen options={{ title: 'Forum', headerStyle: { backgroundColor: C.bg }, headerTintColor: C.text }} />;
  if (!t) return <View style={[st.screen, st.content]}>{header}<NotHere loaded={!!refused} gone={refused} error={error} again={load} /></View>;

  const items: Item[] = [
    { kind: 'topic', id: t.id, body: t.body, author: t.author, authorId: t.authorId, badge: t.badge, mine: t.mine, createdAt: t.createdAt, hidden: t.hidden, hiddenReason: t.hiddenReason, editedAt: t.editedAt },
    ...t.posts_.map((p) => ({ kind: 'post' as const, ...p })),
  ];

  // zwykła funkcja, nie komponent: komponent tworzony w każdym renderze montowałby pole edycji od nowa po każdej literze
  const renderEntry = (it: Item, first: boolean) => (
    <Card key={it.id} style={{ ...(it.badge === 'zapiecek' ? { borderColor: C.accent } : {}), ...(it.hidden ? { opacity: 0.6 } : {}) }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        <Text style={[st.body, { fontWeight: '800' }]}>{it.author}</Text>
        {it.badge ? (
          <Text style={{ backgroundColor: it.badge === 'zapiecek' ? C.accent : C.soft, color: it.badge === 'zapiecek' ? C.onAccent : C.text,
            fontSize: 11, fontWeight: '800', paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6, overflow: 'hidden' }}>{BADGE_LABEL[it.badge]}</Text>
        ) : null}
        <Text style={[st.muted, { fontSize: 12 }]}>{ago(it.createdAt)}{it.editedAt ? ' · edytowano' : ''}</Text>
      </View>
      {it.hidden ? <Text style={{ color: C.danger, fontSize: 12, fontWeight: '700' }}>Ukryte{it.hiddenReason ? ` — ${it.hiddenReason}` : ''}</Text> : null}
      {editing?.id === it.id ? (
        <View style={{ gap: 8 }}>
          {first ? (
            <>
              <TextInput accessibilityLabel="Tytuł" placeholder="Tytuł" placeholderTextColor={C.muted} value={editing.title} maxLength={120}
                onChangeText={(v) => setEditing({ ...editing, title: v })} style={input} />
              <View style={st.wrap}>
                {(home?.sections ?? []).map((x) => <Chip key={x.key} label={x.name} selected={editing.section === x.key} onPress={() => setEditing({ ...editing, section: x.key })} />)}
              </View>
            </>
          ) : null}
          <TextInput accessibilityLabel="Treść" placeholder="Treść" placeholderTextColor={C.muted} value={editing.body} multiline maxLength={4000}
            onChangeText={(v) => setEditing({ ...editing, body: v })} style={{ ...input, minHeight: 120, textAlignVertical: 'top' }} />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button label={busy ? 'Zapisuję…' : 'Zapisz zmiany'} onPress={busy ? undefined : saveEdit} />
            <Chip label="Anuluj" onPress={() => setEditing(null)} />
          </View>
        </View>
      ) : (
        <>
          {first ? <Text style={st.h2}>{t.title}</Text> : null}
          <Text style={st.body} selectable>{it.body}</Text>
        </>
      )}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14 }}>
        {it.mine ? (
          <Pressable accessibilityRole="button" hitSlop={TOUCH} onPress={() => confirmAsk(first ? 'Usunąć temat?' : 'Usunąć wpis?', 'Inni nie będą go już widzieć.', 'Usuń',
            () => act(() => deleteMine(it.kind, it.id), 'Usunięto').then(() => { if (first) router.back(); }))}>
            <Text style={[st.muted, { fontSize: 13 }]}>Usuń mój wpis</Text>
          </Pressable>
        ) : owner && it.badge === 'zapiecek' ? null : ( // właściciel nie zgłasza sam siebie: ma „Ukryj” i „Edytuj”
          <>
            <Pressable accessibilityRole="button" hitSlop={TOUCH} accessibilityLabel={`Zgłoś wpis: ${it.author}`} onPress={() => { if (!needLogin()) setReporting(reporting === it.id ? null : it.id); }}>
              <Text style={[st.muted, { fontSize: 13 }]}>Zgłoś</Text>
            </Pressable>
            {it.authorId && it.badge !== 'zapiecek' ? (
              <Pressable accessibilityRole="button" hitSlop={TOUCH} onPress={() => { if (!needLogin()) confirmAsk(`Zablokować u Ciebie: ${it.author}?`, 'Nie zobaczysz tematów ani odpowiedzi tej osoby i nie dostaniesz od niej powiadomień. Cofniesz to w Forum → Zasady.', 'Zablokuj',
                () => act(() => mute(it.authorId!, true), 'Gotowe').then(() => { if (first) router.back(); })); }}>
                <Text style={[st.muted, { fontSize: 13 }]}>Zablokuj u mnie tę osobę</Text>
              </Pressable>
            ) : null}
          </>
        )}
      </View>
      {reporting === it.id ? (
        <View style={st.wrap}>{REASONS.map((r) => <Chip key={r} label={r} onPress={() => sendReport(it, r)} />)}</View>
      ) : null}
      {owner ? (
        <View style={st.wrap}>
          <Chip label="Edytuj" onPress={() => setEditing({ id: it.id, kind: it.kind, title: t.title, body: it.body, section: t.section })} />
          {it.hiddenReason === DELETED_BY_AUTHOR ? null : <Chip label={it.hidden ? 'Przywróć' : 'Ukryj'} onPress={() => (it.hidden ? act(() => forumAdmin.moderate(it.kind, it.id, 'unhide')) : it.badge === 'zapiecek' ? act(() => forumAdmin.moderate(it.kind, it.id, 'hide')) : decide(it, 'hide'))} />}
          {first ? <Chip label={t.pinned ? 'Odepnij' : 'Przypnij'} onPress={() => act(() => forumAdmin.moderate('topic', t.id, t.pinned ? 'unpin' : 'pin'))} /> : null}
          {first ? <Chip label={t.locked ? 'Otwórz temat' : 'Zamknij temat'} onPress={() => act(() => forumAdmin.moderate('topic', t.id, t.locked ? 'unlock' : 'lock'))} /> : null}
          {it.authorId && !it.mine ? (
            <Chip label="Zablokuj autora" onPress={() => decide(it, 'ban')} />
          ) : null}
        </View>
      ) : null}
    </Card>
  );

  return (
    <View style={st.screen}>
      {header}
      <ScrollView contentContainerStyle={st.content} keyboardShouldPersistTaps="handled">
        {t.pinned || t.locked ? <Text style={[st.muted, { fontWeight: '700' }]}>{[t.pinned ? '📌 przypięty' : null, t.locked ? '🔒 zamknięty — tylko do czytania' : null].filter(Boolean).join(' · ')}</Text> : null}
        {/* zaraz pod tematem, nad odpowiedziami: rady innych gości czyta się właśnie tam */}
        {items.map((it, i) => <Fragment key={it.id}>{renderEntry(it, i === 0)}{i === 0 ? <NotDoctorsLine /> : null}</Fragment>)}
        {t.canReply && mustAcceptRules(home) ? <RulesGate rules={home!.rules} /> : t.canReply || owner ? (
          <Card>
            <TextInput accessibilityLabel="Twoja odpowiedź" placeholder="Twoja odpowiedź…" placeholderTextColor={C.muted} value={text} onChangeText={setText}
              multiline maxLength={4000} style={{ minHeight: 90, borderRadius: 12, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, color: C.text,
                paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, textAlignVertical: 'top' }} />
            {owner ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={[st.body, { flex: 1 }]}>Pisz jako „Sauna Zapiecek”</Text>
                <AppSwitch value={asStaff} onChange={setAsStaff} label="Pisz jako Sauna Zapiecek" />
              </View>
            ) : null}
            <Button label={busy ? 'Wysyłam…' : 'Odpowiedz'} onPress={busy ? undefined : send} style={text.trim().length < 2 ? { opacity: 0.5 } : undefined} />
            <Text style={[st.muted, { fontSize: 12 }]}>Podpis: {owner && asStaff ? 'Sauna Zapiecek' : home?.me.nick ?? 'imię i pierwsza litera nazwiska'}. Bez telefonów i adresów.</Text>
          </Card>
        ) : <Text style={st.muted}>Ten temat jest zamknięty — można go tylko czytać.</Text>}
      </ScrollView>
    </View>
  );
}
