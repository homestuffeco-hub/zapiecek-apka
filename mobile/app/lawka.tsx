// Ławka (0029): forum gości Zapiecka — działy, najnowsze tematy, zasady, nowy temat.
import { router, Stack, useFocusEffect } from 'expo-router';
import { FeatureOff, useFeatureOn } from '@/src/config-ui';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { NotDoctorsLine } from '@/src/disclaimer-ui';
import { getForumState, loadForum, loadTopics, mute, pickSection, useForum } from '@/src/forum';
import { ForumRulesLink, TopicRow } from '@/src/forum-ui';
import { needAccount } from '@/src/need-account';
import { LoadFailed, useAttempt } from '@/src/no-connection';
import { plural } from '@/src/plural';
import { C } from '@/src/theme';
import { Button, Card, Chip, notify, st, TextLink } from '@/src/ui';

export default function ForumScreen() {
  // wyłączone przez właściciela (Panel → Funkcje aplikacji): karta zamiast forum, także z linku i powiadomienia
  return useFeatureOn('forum') ? <ForumBody /> : <FeatureOff label="Forum" />;
}

function ForumBody() {
  const { home, topics, topicsLoaded, section, person } = useForum();
  const [rules, setRules] = useState(false);
  const { error, again } = useAttempt(() => Promise.all([loadForum(), loadTopics(getForumState().section)]));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useFocusEffect(useCallback(() => { again(); }, [person]));
  const pick = (key: string | null) => { pickSection(key); again(); };
  const name = (key: string) => home?.sections.find((x) => x.key === key)?.name ?? 'Inne';
  const write = () => {
    if (needAccount('Czytać może każdy, pisać — po zalogowaniu.')) return;
    if (home?.me.banned) return notify('Blokada pisania', home.me.bannedUntil ? `Możesz znowu pisać od ${new Date(home.me.bannedUntil).toLocaleString('pl-PL')}.` : 'Twoje konto ma blokadę pisania na forum.');
    router.push({ pathname: '/lawka-nowy', params: section ? { s: section } : {} });
  };

  return (
    <View style={st.screen}>
      <Stack.Screen options={{ title: 'Forum', headerStyle: { backgroundColor: C.bg }, headerTintColor: C.text }} />
      <ScrollView contentContainerStyle={st.content}>
        <Text style={st.h1}>Forum 💬</Text>
        <Text style={st.muted}>Rozmowy gości Zapiecka — jak na ławce między wejściami do sauny. Czytać może każdy, pisać — po zalogowaniu.</Text>
        <NotDoctorsLine />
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
            <ForumRulesLink />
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
        {error ? <LoadFailed why={error} again={again} /> : null}
        {topics.map((t) => <TopicRow key={t.id} t={t} sectionName={section ? undefined : name(t.section)} />)}
        {topics.length || error ? null : <Text style={st.muted}>{topicsLoaded ? 'Jeszcze nic tu nie ma — zacznij pierwszy temat!' : 'Wczytuję…'}</Text>}
      </ScrollView>
    </View>
  );
}
