import { router, Stack, useLocalSearchParams } from 'expo-router';
import { ScrollView, Text, View } from 'react-native';
import { reloadContent, useContent } from '@/src/content';
import { ArticleBody } from '@/src/content-ui';
import { NotDoctorsLine } from '@/src/disclaimer-ui';
import { NotHere, useLoad } from '@/src/no-connection';
import { useSession } from '@/src/session';
import { C } from '@/src/theme';
import { Button, st } from '@/src/ui';

// Jeden artykuł z zakładki Wiedza.
export default function ArticleScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { articles } = useContent();
  const a = articles.find((x) => x.id === id);
  // artykuł z powiadomienia bywa nowszy niż lista w telefonie, więc zanim napiszemy „nie ma”, pytamy bazę
  const { done, error, again } = useLoad(async () => { if (!a) await reloadContent(); }, [id], useSession().ready);
  return (
    <View style={st.screen}>
      <Stack.Screen options={{ title: a?.topic || 'Wiedza', headerStyle: { backgroundColor: C.bg }, headerTintColor: C.text }} />
      <ScrollView contentContainerStyle={st.content}>
        {a ? (
          <>
            <Text style={st.h1}>{a.title}</Text>
            <ArticleBody body={a.body} />
            <NotDoctorsLine />
            <View style={{ gap: 8, marginTop: 8 }}>
              <Button label="Zobacz wydarzenia saunowe" onPress={() => router.push('/wydarzenia')} />
              <Button label="Wróć do Wiedzy" variant="ghost" onPress={() => router.back()} />
            </View>
          </>
        ) : (
          <NotHere loaded={done} gone="Tego artykułu już nie ma." error={error} again={again} />
        )}
      </ScrollView>
    </View>
  );
}
