import { router } from 'expo-router';
import { Pressable, ScrollView, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useContent } from '@/src/content';
import { useSession } from '@/src/session';
import { C } from '@/src/theme';
import { st } from '@/src/ui';

// Wiedza: artykuły z bazy (właściciel dodaje i zmienia je w Panelu → Wiedza).
export default function KnowledgeScreen() {
  const { articles, loaded } = useContent();
  const s = useSession();
  return (
    <SafeAreaView style={st.screen} edges={['top']}>
      <ScrollView contentContainerStyle={st.content}>
        <Text style={st.h1}>Blog</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Ławka-forum — rozmowy gości" onPress={() => router.push('/lawka')}
          style={({ pressed }) => [st.card, { borderColor: C.accent }, pressed && { opacity: 0.85 }]}>
          <Text style={st.h2}>💬 Ławka-forum — rozmowy gości</Text>
          <Text style={st.muted}>Zapytaj, podziel się wrażeniami, podrzuć pomysł Zapieckowi ›</Text>
        </Pressable>
        <Text style={st.section}>Wiedza</Text>
        <Text style={st.muted}>Jak saunować, przeciwwskazania, ceremonie i masaże</Text>
        {!articles.length ? <Text style={st.muted}>{loaded || s.ready ? 'Wkrótce pierwsze artykuły.' : 'Wczytuję…'}</Text> : null}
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
