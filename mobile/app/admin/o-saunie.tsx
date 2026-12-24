import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { Image, ScrollView, View } from 'react-native';
import { A, as, BottomBar, Btn, Card, Field, ModeBadge, OwnerGate } from '@/src/admin-ui';
import { mediaUrl, pickAndUploadSiteImage } from '@/src/media';
import { loadSaunaPage, saveSaunaPage, type SaunaPage } from '@/src/sauna-page';
import { notify } from '@/src/ui';

// Właściciel sam pisze opis sauny i dodaje zdjęcia (ekran pod przyciskiem „Sauna”).
export default function AdminAboutSaunaScreen() {
  return <OwnerGate title="Opis sauny"><AdminAboutSauna /></OwnerGate>;
}

function AdminAboutSauna() {
  const [page, setPage] = useState<SaunaPage | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { loadSaunaPage().then(setPage).catch((e) => notify('Nie udało się wczytać', (e as Error).message)); }, []);
  const header = <Stack.Screen options={{ title: 'Opis sauny', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />;
  if (!page) return <View style={as.screen}>{header}</View>;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); } catch (e) { notify('Nie udało się', (e as Error).message); } finally { setBusy(false); }
  };
  const addPhoto = () => run(async () => {
    const path = await pickAndUploadSiteImage('sauna');
    if (path) setPage({ ...page, photos: [...page.photos, path] });
  });
  const save = () => run(async () => {
    setPage(await saveSaunaPage(page));
    notify('Zapisano', 'Klienci widzą nowy opis.');
  });

  return (
    <View style={as.screen}>
      {header}
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Card>
          <Field label="Krótki opis sauny" max={2000} multiline value={page.text} onChangeText={(text) => setPage({ ...page, text })} />
        </Card>
        {page.photos.map((p) => (
          <Card key={p}>
            <Image source={{ uri: mediaUrl(p)! }} style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: 12 }} />
            <Btn label="Usuń zdjęcie" kind="danger" onPress={() => setPage({ ...page, photos: page.photos.filter((x) => x !== p) })} />
          </Card>
        ))}
        {page.photos.length < 10 ? <Btn label="Dodaj zdjęcie" kind="secondary" onPress={addPhoto} disabled={busy} /> : null}
      </ScrollView>
      <BottomBar>
        <Btn label={busy ? 'Chwileczkę…' : 'Zapisz'} style={{ flex: 1 }} onPress={save} disabled={busy} />
      </BottomBar>
    </View>
  );
}
