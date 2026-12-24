import { router } from 'expo-router';
import { Pressable, ScrollView, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { textOf, useConfig } from '@/src/app-config';
import { FeatureOff } from '@/src/config-ui';
import { useContent } from '@/src/content';
import { NotDoctorsLine } from '@/src/disclaimer-ui';
import { NotHere, useStartLoad } from '@/src/no-connection';
import { C } from '@/src/theme';
import { st } from '@/src/ui';

// Wiedza: artykuły z bazy (właściciel dodaje i zmienia je w Panelu → Wiedza). Nagłówki i karta Forum wg ustawień właściciela (0071).
export default function KnowledgeScreen() {
  const { articles, loaded } = useContent();
  const start = useStartLoad();
  const cfg = useConfig();
  const T = (key: string) => textOf(cfg, key);
  if (!cfg.features.blog) return <FeatureOff label={T('blog.title')} />;
  return (
    <SafeAreaView style={st.screen} edges={['top']}>
      <ScrollView contentContainerStyle={st.content}>
        <Text style={st.h1}>{T('blog.title')}</Text>
        {cfg.features.forum ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Forum — rozmowy gości" onPress={() => router.push('/lawka')}
            style={({ pressed }) => [st.card, { borderColor: C.accent }, pressed && { opacity: 0.85 }]}>
            <Text style={st.h2}>{T('blog.forumTitle')}</Text>
            <Text style={st.muted}>{T('blog.forumHint')}</Text>
          </Pressable>
        ) : null}
        <Text style={st.section}>{T('blog.section')}</Text>
        <Text style={st.muted}>{T('blog.intro')}</Text>
        <NotDoctorsLine />
        {!articles.length ? <NotHere loaded={loaded} gone="Wkrótce pierwsze artykuły." {...start} /> : null}
        {articles.map((a) => (
          <Pressable key={a.id} accessibilityRole="button" accessibilityLabel={a.title}
            onPress={() => router.push({ pathname: '/artykul', params: { id: a.id } })}
            style={({ pressed }) => [st.card, pressed && { borderColor: C.accent }]}>
            {a.topic ? <Text style={st.label}>{a.topic}</Text> : null}
            <Text style={st.h2}>{a.title}</Text>
            <Text style={st.muted} numberOfLines={2}>{a.body.replace(/\s+/g, ' ')}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}
