import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Image, ScrollView, Text, View } from 'react-native';
import { mediaUrl } from '@/src/media';
import { nearestEventHref } from '@/src/sauna';
import { loadSaunaPage, type SaunaPage } from '@/src/sauna-page';
import { C } from '@/src/theme';
import { Button, st } from '@/src/ui';

// Przycisk „Sauna” na ekranie Start: opis i zdjęcia od właściciela oraz rezerwacje.
export default function AboutSaunaScreen() {
  const [page, setPage] = useState<SaunaPage | null>(null);
  useFocusEffect(useCallback(() => { loadSaunaPage().then(setPage).catch(() => setPage({ text: '', photos: [] })); }, []));
  return (
    <View style={st.screen}>
      <Stack.Screen options={{ title: 'Sauna', headerStyle: { backgroundColor: C.bg }, headerTintColor: C.text }} />
      <ScrollView contentContainerStyle={st.content}>
        {!page ? <Text style={st.muted}>Wczytuję…</Text> : null}
        {page?.text ? <Text style={st.body}>{page.text}</Text> : null}
        {page?.photos.map((p) => <Image key={p} source={{ uri: mediaUrl(p)! }} style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: 16 }} />)}
        <Button label="Zarezerwuj saunę na wyłączność" onPress={() => router.push('/wynajem')} />
        <Button label="Zarezerwuj miejsce na wydarzenie" variant="ghost" onPress={() => router.push(nearestEventHref())} />
      </ScrollView>
    </View>
  );
}
