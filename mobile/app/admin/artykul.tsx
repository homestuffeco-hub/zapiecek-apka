import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { A, as, Btn, Card, Field, ModeBadge, OwnerGate, ToggleRow, BottomBar } from '@/src/admin-ui';
import { contentAdmin, getContentState, type ArticleDraft } from '@/src/content';
import { ArticleBody } from '@/src/content-ui';
import { C } from '@/src/theme';
import { confirmAsk, notify } from '@/src/ui';

// Jeden artykuł w zakładce Wiedza.
export default function AdminArticleScreen() {
  return <OwnerGate title="Artykuł"><AdminArticle /></OwnerGate>;
}

function AdminArticle() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const existing = id && id !== 'new' ? getContentState().adminArticles.find((a) => a.id === id) ?? null : null;
  const [d, setD] = useState<ArticleDraft>(() => existing
    ? { id: existing.id, title: existing.title, topic: existing.topic, body: existing.body, published: existing.published }
    : { id: null, title: '', topic: '', body: '', published: false });
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState(false);
  const [changed, setChanged] = useState<Partial<ArticleDraft>>({}); // zapis istniejącego artykułu bierze resztę świeżo z bazy
  const set = (patch: Partial<ArticleDraft>) => { setD((x) => ({ ...x, ...patch })); setChanged((x) => ({ ...x, ...patch })); };

  const save = async () => {
    if (!d.title.trim()) return notify('Wpisz tytuł');
    if (!d.body.trim()) return notify('Wpisz treść');
    setSaving(true);
    try {
      const id = existing ? await contentAdmin.editArticle(existing.id, changed) : await contentAdmin.saveArticle(d);
      if (existing || !d.published) { router.back(); return; }
      confirmAsk('Powiadomić klientów?', 'Przygotuję wiadomość o nowym artykule do osób, które lubią czytać. Przed wysłaniem zobaczysz ją i poprawisz.',
        'Przygotuj wiadomość', () => router.replace({ pathname: '/admin/push-nowa', params: {
          template: 'article', title: `Nowy artykuł: ${d.title.trim()}`.slice(0, 62) + ' 📖', route: '/artykul', routeId: id } }),
        () => router.back());
    } catch (e) {
      notify('Nie udało się zapisać', (e as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const remove = () => existing && confirmAsk('Usunąć artykuł?', `„${existing.title}” zniknie z Wiedzy.`, 'Usuń', async () => {
    try { await contentAdmin.deleteArticle(existing.id); router.back(); } catch (e) { notify('Nie udało się usunąć', (e as Error).message); }
  });

  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: existing ? 'Edytuj artykuł' : 'Nowy artykuł', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Card>
          <Field label="Tytuł" max={120} value={d.title} onChangeText={(title) => set({ title })} placeholder="np. Jak schładzać się po saunie" autoFocus={!existing} />
          <Field label="Temat" hint="np. Saunowanie, Bezpieczeństwo, Ceremonie, Masaże" max={40} value={d.topic} onChangeText={(topic) => set({ topic })} />
          <Field label="Treść" hint="Pusta linia = nowy akapit; linia zaczynająca się od „•” = punkt listy; krótka linia bez kropki nad akapitem = śródtytuł"
            max={10000} value={d.body} onChangeText={(body) => set({ body })} multiline style={[as.input, { minHeight: 220, textAlignVertical: 'top' }]} />
          <ToggleRow label="Widoczny dla klientów" hint="Wyłączony = szkic" value={d.published} onChange={(published) => set({ published })} />
        </Card>
        <Btn label={preview ? 'Ukryj podgląd' : 'Podgląd — tak zobaczy klient'} kind="secondary" onPress={() => setPreview(!preview)} />
        {preview ? (
          <View style={{ backgroundColor: C.bg, borderRadius: 16, padding: 16, gap: 10 }}>
            <Text style={{ color: C.text, fontSize: 22, fontWeight: '800' }}>{d.title || 'Tytuł'}</Text>
            <ArticleBody body={d.body} />
          </View>
        ) : null}
        {existing ? <Btn label="Usuń artykuł" kind="danger" onPress={remove} /> : null}
      </ScrollView>
      <BottomBar>
        <Btn label="Anuluj" kind="secondary" onPress={() => router.back()} style={{ flex: 1 }} />
        <Btn label={saving ? 'Zapisuję…' : 'Zapisz'} onPress={save} disabled={saving} style={{ flex: 2 }} />
      </BottomBar>
    </View>
  );
}
