import { router, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { A, act, AdminSwitch, as, Btn, Card, ModeBadge, OwnerGate, BottomBar } from '@/src/admin-ui';
import { contentAdmin, reloadAdminArticles, useContent, type Article } from '@/src/content';

// Artykuły w zakładce Wiedza: kolejność, publikacja, edycja.
export default function AdminArticlesScreen() {
  return <OwnerGate title="Wiedza"><AdminArticles /></OwnerGate>;
}

function AdminArticles() {
  const { adminArticles } = useContent();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { reloadAdminArticles().catch((e) => setError((e as Error).message)); }, []);
  const open = (id: string) => router.push({ pathname: '/admin/artykul', params: { id } });
  const publish = (a: Article, on: boolean) => act(contentAdmin.saveArticle({ id: a.id, title: a.title, topic: a.topic, body: a.body, published: on }));

  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: 'Wiedza', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content}>
        <ModeBadge />
        <Text style={as.h1}>Wiedza</Text>
        <Text style={as.hint}>Artykuły dla klientów: jak saunować, przeciwwskazania, ceremonie, masaże. Strzałkami ustawiasz kolejność.</Text>
        {error ? <Text style={{ color: A.danger }}>{error}</Text> : null}
        {adminArticles.map((a) => (
          <Card key={a.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 }}>
            <Pressable accessibilityRole="button" accessibilityLabel={`Edytuj ${a.title}`} onPress={() => open(a.id)} style={{ flex: 1, gap: 3 }}>
              {a.topic ? <Text style={as.hint}>{a.topic}</Text> : null}
              <Text style={[as.body, { fontWeight: '700' }, !a.published && { color: A.muted }]}>{a.title}</Text>
              {!a.published ? <Text style={as.hint}>Szkic — klienci nie widzą</Text> : null}
            </Pressable>
            <View>
              <Pressable accessibilityLabel="Przesuń wyżej" onPress={() => act(contentAdmin.moveArticle(a.id, -1))} hitSlop={4} style={as.arrow}><Text style={{ fontSize: 18, color: A.muted }}>▲</Text></Pressable>
              <Pressable accessibilityLabel="Przesuń niżej" onPress={() => act(contentAdmin.moveArticle(a.id, 1))} hitSlop={4} style={as.arrow}><Text style={{ fontSize: 18, color: A.muted }}>▼</Text></Pressable>
            </View>
            <AdminSwitch value={a.published} label={`${a.title} widoczny dla klientów`} onChange={(v) => publish(a, v)} />
          </Card>
        ))}
      </ScrollView>
      <BottomBar>
        <Btn label="+ Nowy artykuł" onPress={() => open('new')} style={{ flex: 1 }} />
      </BottomBar>
    </View>
  );
}
