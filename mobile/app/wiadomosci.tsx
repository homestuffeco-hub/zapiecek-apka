import { router, Stack } from 'expo-router';
import { useEffect } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { markRead, reloadInbox, useInbox, type InboxItem } from '@/src/push';
import { useSession } from '@/src/session';
import { formatDateTime } from '@/src/slots';
import { C } from '@/src/theme';
import { Button, Card, notify, st } from '@/src/ui';

const ago = (iso: string) => {
  const min = Math.round((Date.now() - +new Date(iso)) / 60_000);
  if (min < 60) return min <= 1 ? 'przed chwilą' : `${min} min temu`;
  if (min < 24 * 60) return `${Math.round(min / 60)} godz. temu`;
  return formatDateTime(new Date(iso));
};

// Skrzynka: wszystkie wiadomości od Zapiecka (także te, które nie przyszły jako powiadomienie na telefon).
export default function InboxScreen() {
  const s = useSession();
  const { items, unread, loaded } = useInbox();
  useEffect(() => { reloadInbox(!!s.me).catch(() => {}); }, [s.me?.id, s.mode]);
  const open = (m: InboxItem) => {
    if (!m.read) markRead(m.id).catch(() => {});
    if (m.route === '/artykul' && m.routeId) router.push({ pathname: '/artykul', params: { id: m.routeId } });
    else if (m.route && m.route !== '/') router.push(m.route as '/sauna');
    else router.push('/');
  };

  return (
    <View style={st.screen}>
      <Stack.Screen options={{ title: 'Wiadomości', headerStyle: { backgroundColor: C.bg }, headerTintColor: C.text }} />
      <ScrollView contentContainerStyle={st.content}>
        {s.mode === 'live' && !s.me ? (
          <Card>
            <Text style={st.body}>Zaloguj się, żeby zobaczyć swoje wiadomości.</Text>
            <Button label="Przejdź do konta" onPress={() => router.push('/konto')} />
          </Card>
        ) : null}
        {s.mode === 'preview' ? <Text style={st.muted}>W podglądzie skrzynka jest pusta — klienci widzą tu swoje wiadomości po zalogowaniu.</Text> : null}
        {unread > 0 ? <Button label="Oznacz wszystkie jako przeczytane" variant="ghost" onPress={() => { markRead().catch((e) => notify('Nie udało się', (e as Error).message)); }} /> : null}
        {loaded && !items.length && (s.mode !== 'live' || s.me) ? <Text style={st.muted}>Na razie pusto. Tu pojawią się wiadomości o wydarzeniach, wolnych miejscach i przypomnienia o wizytach.</Text> : null}
        {items.map((m) => (
          <Pressable key={m.id} accessibilityRole="button" accessibilityLabel={m.title} onPress={() => open(m)}>
            <Card style={{ flexDirection: 'row', gap: 10, borderColor: m.read ? C.line : C.accent }}>
              <View style={{ width: 8, height: 8, borderRadius: 4, marginTop: 7, backgroundColor: m.read ? 'transparent' : C.accent }} />
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={[st.body, { fontWeight: m.read ? '600' : '800' }]}>{m.title}</Text>
                <Text style={st.muted}>{m.body}</Text>
                <Text style={[st.muted, { fontSize: 11 }]}>{ago(m.createdAt)}</Text>
              </View>
            </Card>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}
