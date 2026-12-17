// Ławka (0029): nowy temat — dział, tytuł, treść; właściciel może pisać jako „Sauna Zapiecek”.
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { loadForum, mustAcceptRules, newTopic, useForum } from '@/src/forum';
import { RulesGate } from '@/src/forum-ui';
import { C } from '@/src/theme';
import { AppSwitch, Button, Chip, notify, SectionTitle, st } from '@/src/ui';

export default function NewTopicScreen() {
  const params = useLocalSearchParams<{ s?: string }>();
  const { home } = useForum();
  const [section, setSection] = useState<string | null>(params.s ?? null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [asStaff, setAsStaff] = useState(true);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!home) loadForum().catch(() => {}); }, [home]);
  const owner = !!home?.owner;
  const input = { borderRadius: 12, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, color: C.text, paddingHorizontal: 12, fontSize: 15 } as const;

  const publish = async () => {
    if (!section) return notify('Wybierz dział');
    setBusy(true);
    try {
      const id = await newTopic({ section, title, body, asStaff: owner && asStaff });
      router.replace({ pathname: '/lawka-temat', params: { id } });
    } catch (e) {
      notify('Nie udało się opublikować', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const header = <Stack.Screen options={{ title: 'Nowy temat', headerStyle: { backgroundColor: C.bg }, headerTintColor: C.text }} />;
  if (mustAcceptRules(home)) return <View style={st.screen}>{header}<ScrollView contentContainerStyle={st.content}><RulesGate rules={home!.rules} /></ScrollView></View>;

  return (
    <View style={st.screen}>
      {header}
      <ScrollView contentContainerStyle={st.content} keyboardShouldPersistTaps="handled">
        <SectionTitle>Dział</SectionTitle>
        <View style={st.wrap}>{(home?.sections ?? []).map((x) => <Chip key={x.key} label={x.name} selected={section === x.key} onPress={() => setSection(x.key)} />)}</View>
        <SectionTitle>Tytuł</SectionTitle>
        <TextInput accessibilityLabel="Tytuł tematu" placeholder="np. Jak długo siedzieć w saunie za pierwszym razem?" placeholderTextColor={C.muted}
          value={title} onChangeText={setTitle} maxLength={120} style={[input, { minHeight: 48 }]} />
        <SectionTitle>Treść</SectionTitle>
        <TextInput accessibilityLabel="Treść tematu" placeholder="Napisz, o co chodzi…" placeholderTextColor={C.muted} value={body} onChangeText={setBody}
          multiline maxLength={4000} style={[input, { minHeight: 140, paddingVertical: 10, textAlignVertical: 'top' }]} />
        {owner ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={[st.body, { flex: 1 }]}>Pisz jako „Sauna Zapiecek”</Text>
            <AppSwitch value={asStaff} onChange={setAsStaff} label="Pisz jako Sauna Zapiecek" />
          </View>
        ) : null}
        <Text style={st.muted}>Podpis: {owner && asStaff ? 'Sauna Zapiecek' : home?.me.nick ?? 'imię i pierwsza litera nazwiska'}. Życzliwie, bez wulgaryzmów, reklam, telefonów i adresów — takie wpisy znikają.</Text>
        <Button label={busy ? 'Publikuję…' : 'Opublikuj'} onPress={busy ? undefined : publish}
          style={!section || title.trim().length < 3 || body.trim().length < 2 ? { opacity: 0.5 } : undefined} />
      </ScrollView>
    </View>
  );
}
