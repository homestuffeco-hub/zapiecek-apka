import { router, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { A, act, AdminSwitch, as, Btn, Card, ModeBadge, OwnerGate, BottomBar } from '@/src/admin-ui';
import { contentAdmin, POST_KINDS, reloadAdminPosts, useContent, type Post } from '@/src/content';
import { dayLabel, dayOf } from '@/src/slots';

const STATE: Record<Post['state'], [string, string]> = { live: ['Na ekranie Start', A.ok], draft: ['Szkic — klienci nie widzą', A.muted], expired: ['Zakończony', A.muted] };

// Aktualności i promocje na ekranie Start.
export default function AdminPostsScreen() {
  return <OwnerGate title="Aktualności"><AdminPosts /></OwnerGate>;
}

function AdminPosts() {
  const { adminPosts } = useContent();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { reloadAdminPosts().catch((e) => setError((e as Error).message)); }, []);
  const open = (id: string) => router.push({ pathname: '/admin/wpis', params: { id } });
  const toggle = (p: Post, on: boolean) => act(contentAdmin.savePost({ id: p.id, kind: p.kind, title: p.title, body: p.body,
    ctaTarget: p.ctaTarget, published: on, showUntil: p.state === 'expired' ? null : p.showUntil }));

  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: 'Aktualności', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content}>
        <ModeBadge />
        <Text style={as.h1}>Aktualności i promocje</Text>
        <Text style={as.hint}>Wpisy na ekranie Start (klient widzi 3 najnowsze). Przełącznik od razu pokazuje albo chowa wpis.</Text>
        {error ? <Text style={{ color: A.danger }}>{error}</Text> : null}
        {!adminPosts.length && !error ? <Text style={as.hint}>Brak wpisów — dodaj pierwszy przyciskiem na dole.</Text> : null}
        {adminPosts.map((p) => {
          const [label, color] = STATE[p.state];
          return (
            <Card key={p.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 }}>
              <Pressable accessibilityRole="button" accessibilityLabel={`Edytuj ${p.title}`} onPress={() => open(p.id)} style={{ flex: 1, gap: 3 }}>
                <Text style={as.hint}>{POST_KINDS[p.kind]}</Text>
                <Text style={[as.body, { fontWeight: '700' }]}>{p.title}</Text>
                <Text style={[as.hint, { color }]}>{label}{p.state === 'live' && p.showUntil ? ` · do ${dayLabel(dayOf(p.showUntil))}` : ''}</Text>
              </Pressable>
              <AdminSwitch value={p.state === 'live'} label={`${p.title} na ekranie Start`} onChange={(v) => toggle(p, v)} />
            </Card>
          );
        })}
      </ScrollView>
      <BottomBar>
        <Btn label="+ Nowy wpis" onPress={() => open('new')} style={{ flex: 1 }} />
      </BottomBar>
    </View>
  );
}
