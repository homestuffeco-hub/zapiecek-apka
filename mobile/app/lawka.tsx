// Ławka (0029): forum gości Zapiecka — działy, najnowsze tematy, zasady, nowy temat.
import { router, Stack, useFocusEffect } from 'expo-router';
import { FeatureOff, useFeatureOn } from '@/src/config-ui';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { loadForum, loadTopics, mute, useForum } from '@/src/forum';
import { TopicRow } from '@/src/forum-ui';
import { plural } from '@/src/plural';
import { useSession } from '@/src/session';
import { C } from '@/src/theme';
import { Button, Card, Chip, notify, st, TextLink } from '@/src/ui';

export default function ForumScreen() {
  // wyłączone przez właściciela (Panel → Funkcje aplikacji): karta zamiast forum, także z linku i powiadomienia
  return useFeatureOn('forum') ? <ForumBody /> : <FeatureOff label="Forum" />;
}

function ForumBody() {
  const s = useSession();
  const { home, topics, section } = useForum();
  const [rules, setRules] = useState(false);
  useFocusEffect(useCallback(() => {
    loadForum().catch((e) => notify('Nie udało się wczytać forum', (e as Error).message));
    loadTopics(section).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.me?.id]));
  const pick = (key: string | null) => { loadTopics(key).catch((e) => notify('Nie udało się', (e as Error).message)); };
  const name = (key: string) => home?.sections.find((x) => x.key === key)?.name ?? 'Inne';
  const write = () => {
    if (s.mode === 'live' && !s.me) { notify('Zaloguj się', 'Czytać może każdy, pisać — po zalogowaniu.'); return router.push('/konto'); }
    if (home?.me.banned) return notify('Blokada pisania', home.me.bannedUntil ? `Możesz znowu pisać od ${new Date(home.me.bannedUntil).toLocaleString('pl-PL')}.` : 'Twoje konto ma blokadę pisania na forum.');
    router.push({ pathname: '/lawka-nowy', params: section ? { s: section } : {} });
  };

  return (
    <View style={st.screen}>
      <Stack.Screen options={{ title: 'Forum', headerStyle: { backgroundColor: C.bg }, headerTintColor: C.text }} />
      <ScrollView contentContainerStyle={st.content}>
        <Text style={st.h1}>Forum 💬</Text>
        <Text style={st.muted}>Rozmowy gości Zapiecka — jak na ławce między wejściami do sauny. Czytać może każdy, pisać — po zalogowaniu.</Text>
        {home && !home.enabled ? <Card><Text style={st.body}>Forum jest chwilowo zamknięte. Zajrzyj wkrótce!</Text></Card> : null}
        {home?.owner ? (
          <TextLink label={`Moderacja forum${home.reports ? ` — ${home.reports} ${plural(home.reports, 'zgłoszenie', 'zgłoszenia', 'zgłoszeń')}` : ''} ›`} onPress={() => router.push('/admin/lawka')} />
        ) : null}
        <Pressable accessibilityRole="button" onPress={() => setRules(!rules)}>
          <Text style={[st.muted, { color: C.accent, fontWeight: '700' }]}>{rules ? 'Zasady forum ▴' : 'Zasady forum ▾'}</Text>
        </Pressable>
        {rules && home ? (
          <Card>
            <Text style={st.body}>{home.rules}</Text>
            {home.me.muted.length ? (
              <>
                <Text style={st.muted}>Nie pokazujesz wpisów tych osób:</Text>
                <View style={st.wrap}>{home.me.muted.map((m) => <Chip key={m.id} label={`Pokaż znowu: ${m.nick}`} onPress={() => mute(m.id, false).catch((e) => notify('Nie udało się', (e as Error).message))} />)}</View>
              </>
            ) : null}
          </Card>
        ) : null}
        <Button label="+ Nowy temat" onPress={write} />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          <Chip label="Najnowsze" selected={!section} onPress={() => pick(null)} />
          {(home?.sections ?? []).map((x) => <Chip key={x.key} label={`${x.name}${x.topics ? ` · ${x.topics}` : ''}`} selected={section === x.key} onPress={() => pick(x.key)} />)}
        </ScrollView>
        {section ? <Text style={st.muted}>{home?.sections.find((x) => x.key === section)?.description}</Text> : null}
        {topics.map((t) => <TopicRow key={t.id} t={t} sectionName={section ? undefined : name(t.section)} />)}
        {!topics.length ? <Text style={st.muted}>{home ? 'Jeszcze nic tu nie ma — zacznij pierwszy temat!' : 'Wczytuję…'}</Text> : null}
      </ScrollView>
    </View>
  );
}
