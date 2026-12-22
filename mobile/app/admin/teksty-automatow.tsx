// Panel → Teksty wiadomości (0076): the owner edits texts of reminders, confirmations and other automatic messages.
import { router, Stack } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { A, as, BottomBar, Btn, ModeBadge, OwnerGate } from '@/src/admin-ui';
import { fieldsOf, groupsOf, loadAutomationTexts, sampleVars, saveAutomationTexts, sharedWith, textProblem, type AutomationItem, type TextPatch, type TextSwitch } from '@/src/automation-texts';
import { useLeaveGuard } from '@/src/leave-guard';
import { MessageEditor } from '@/src/message-editor';
import { pushAdmin } from '@/src/push';
import { notify } from '@/src/ui';

type Draft = { title: string; body: string };

export default function AutomationTextsScreen() {
  return <OwnerGate title="Teksty wiadomości"><AutomationTexts /></OwnerGate>;
}

const SWITCH_HINT: Partial<Record<string, string>> = {
  reviews: 'Włącza się w Panel → Opinie',
  birthday: 'Włącza się w Programie lojalnościowym (urodziny)',
  last_minute: 'Klienci nie rezerwują teraz pojedynczych wieczorów w aplikacji', // since 0052
};

// memo: typing in one card must not re-render the other seventeen
const ItemCard = memo(function ItemCard({ item, shared, draft, onEdit, onSwitch }: {
  item: AutomationItem; shared: string; draft?: Draft; onEdit: (key: string, d: Draft) => void; onSwitch: (sw: TextSwitch, v: boolean) => void;
}) {
  const fields = useMemo(() => fieldsOf(item), [item]);
  const vars = useMemo(() => sampleVars(item), [item]);
  const own = item.switch !== null && item.switch !== 'reviews' && item.switch !== 'birthday';
  return (
    <MessageEditor label={item.label} title={draft?.title ?? item.title} body={draft?.body ?? item.body}
      defaults={{ title: item.defaultTitle, body: item.defaultBody }} fields={fields} previewVars={vars}
      maxTitle={item.maxTitle} maxBody={item.maxBody}
      enabled={own ? item.enabled : null} onToggle={own ? (v) => onSwitch(item.switch, v) : undefined}
      switchHint={[item.switch && SWITCH_HINT[item.switch], shared && `Wspólny przełącznik z: ${shared}`].filter(Boolean).join(' · ') || undefined}
      onChange={(d) => onEdit(item.key, d)} />
  );
});

// What the client will get: trimmed, empty = default.
const effective = (it: AutomationItem, d: Draft): Draft => ({ title: d.title.trim() || it.defaultTitle, body: d.body.trim() || it.defaultBody });

function AutomationTexts() {
  const [items, setItems] = useState<AutomationItem[] | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    let cancelled = false;
    setError(null);
    loadAutomationTexts().then((r) => { if (!cancelled) setItems(r); }).catch((e) => { if (!cancelled) setError((e as Error).message); });
    return () => { cancelled = true; };
  }, []);
  useEffect(load, [load]);

  const edit = useCallback((key: string, d: Draft) => setDrafts((cur) => ({ ...cur, [key]: d })), []);
  // several texts can share one switch (three kinds of the day-before reminder)
  const onSwitch = useCallback(async (sw: TextSwitch, v: boolean) => {
    if (!sw || sw === 'reviews' || sw === 'birthday') return;
    const show = (on: boolean) => setItems((cur) => cur && cur.map((x) => (x.switch === sw ? { ...x, enabled: on } : x)));
    show(v);
    try { await pushAdmin.setAutomation(sw, v); } catch (e) { show(!v); notify('Nie udało się zapisać', (e as Error).message); }
  }, []);

  const changed = (items ?? []).filter((it) => {
    const d = drafts[it.key];
    if (!d) return false;
    const n = effective(it, d);
    return n.title !== it.title || n.body !== it.body;
  });
  useLeaveGuard(changed.length > 0, 'Niezapisane teksty przepadną.', () => setDrafts({}));

  const header = <Stack.Screen options={{ title: 'Teksty wiadomości', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />;
  if (!items) {
    return (
      <View style={[as.screen, as.content]}>
        {header}
        <Text style={as.hint}>{error ? `Nie udało się wczytać tekstów. ${error}` : 'Wczytuję…'}</Text>
        {error ? <Btn label="Spróbuj ponownie" kind="secondary" onPress={load} /> : null}
      </View>
    );
  }

  const save = async () => {
    const patch: TextPatch = {};
    for (const it of changed) {
      const d = drafts[it.key], n = effective(it, d);
      const problem = textProblem(it, d.title, d.body);
      if (problem) { notify('Popraw tekst', problem); return; }
      patch[it.key] = {
        ...(n.title !== it.title ? { title: n.title === it.defaultTitle ? null : n.title } : {}),
        ...(n.body !== it.body ? { body: n.body === it.defaultBody ? null : n.body } : {}),
      };
    }
    const sent = drafts;
    setBusy(true);
    try {
      const next = await saveAutomationTexts(patch);
      // a switch may have been changed while saving, so its position on the screen wins over the one read by the server
      setItems((cur) => next.map((n) => ({ ...n, enabled: cur?.find((x) => x.key === n.key)?.enabled ?? n.enabled })));
      // keep only what was typed while saving
      setDrafts((cur) => Object.fromEntries(Object.entries(cur).filter(([k, d]) => d !== sent[k])));
      notify('Zapisano', 'Nowe teksty działają od następnej wiadomości.');
    } catch (e) {
      notify('Nie udało się zapisać', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={as.screen}>
      {header}
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Text style={as.hint}>Tak piszemy do klientów w przypomnieniach, potwierdzeniach i powiadomieniach. Pola w nawiasach klamrowych aplikacja podmienia na prawdziwe dane. Puste = tekst domyślny.</Text>
        {groupsOf(items).map((g) => (
          <View key={g.group} style={{ gap: 14 }}>
            <Text accessibilityRole="header" style={[as.h2, { marginTop: 6 }]}>{g.group}</Text>
            {g.items.map((it) => <ItemCard key={it.key} item={it} shared={sharedWith(items, it).join(', ')} draft={drafts[it.key]} onEdit={edit} onSwitch={onSwitch} />)}
          </View>
        ))}
      </ScrollView>
      <BottomBar>
        <Btn label="Wróć" kind="secondary" onPress={() => router.back()} style={{ flex: 1 }} />
        <Btn label={busy ? 'Zapisuję…' : 'Zapisz'} onPress={save} disabled={busy || !changed.length} style={{ flex: 2 }} />
      </BottomBar>
    </View>
  );
}
