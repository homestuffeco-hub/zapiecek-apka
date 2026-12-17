import { router, Stack, useLocalSearchParams } from 'expo-router';
import { ScrollView, Text, View } from 'react-native';
import { useContent } from '@/src/content';
import { ArticleBody } from '@/src/content-ui';
import { C } from '@/src/theme';
import { Button, st } from '@/src/ui';

// Jeden artykuł z zakładki Wiedza.
export default function ArticleScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { articles } = useContent();
  const a = articles.find((x) => x.id === id);
  return (
    <View style={st.screen}>
      <Stack.Screen options={{ title: a?.topic || 'Wiedza', headerStyle: { backgroundColor: C.bg }, headerTintColor: C.text }} />
      <ScrollView contentContainerStyle={st.content}>
        {a ? (
          <>
            <Text style={st.h1}>{a.title}</Text>
            <ArticleBody body={a.body} />
            <View style={{ gap: 8, marginTop: 8 }}>
              <Button label="Zobacz wydarzenia saunowe" onPress={() => router.push('/wydarzenia')} />
              <Button label="Wróć do Wiedzy" variant="ghost" onPress={() => router.back()} />
            </View>
          </>
        ) : (
          <Text style={st.muted}>Wczytuję…</Text>
        )}
      </ScrollView>
    </View>
  );
}
