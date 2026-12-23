import { router, Stack } from 'expo-router';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { NotHere, useMine } from '@/src/no-connection';
import { deleteMessage, markRead, reloadInbox, useInbox, type InboxItem } from '@/src/push';
import { accountMissing, useSession } from '@/src/session';
import { formatDateTime } from '@/src/slots';
import { C } from '@/src/theme';
import { Button, Card, confirmAsk, notify, st } from '@/src/ui';

const ago = (iso: string) => {
  const min = Math.round((Date.now() - +new Date(iso)) / 60_000);
  if (min < 60) return min <= 1 ? 'przed chwilą' : `${min} min temu`;
  if (min < 24 * 60) return `${Math.round(min / 60)} godz. temu`;
  return formatDateTime(new Date(iso));
};

// Skrzynka: wszystkie wiadomości od Zapiecka (także te, które nie przyszły jako powiadomienie na telefon).
export default function InboxScreen() {
  const s = useSession();
  const { items, unread } = useInbox();
  const { done, error, again } = useMine((on) => reloadInbox(on));
  const open = (m: InboxItem) => {
    if (!m.read) markRead(m.id).catch(() => {});
    if (m.route === '/artykul' && m.routeId) router.push({ pathname: '/artykul', params: { id: m.routeId } });
    else if (m.route && m.route !== '/') router.push(m.route as '/sauna');
    else router.push('/');
  };

  const remove = (m: InboxItem) => confirmAsk('Usunąć wiadomość?', `„${m.title}” zniknie z Twojej skrzynki.`, 'Usuń', () => {
    deleteMessage(m.id).catch((e) => notify('Nie udało się usunąć', (e as Error).message));
  });
  const removeAll = () => confirmAsk('Usunąć wszystkie wiadomości?', 'Skrzynka będzie pusta. Tego nie da się cofnąć.', 'Usuń wszystkie', () => {
    deleteMessage().catch((e) => notify('Nie udało się usunąć', (e as Error).message));
  });

  return (
    <View style={st.screen}>
      <Stack.Screen options={{ title: 'Wiadomości', headerStyle: { backgroundColor: C.bg }, headerTintColor: C.text }} />
      <ScrollView contentContainerStyle={st.content}>
        {s.mode === 'live' && !s.me ? (
          <Card>
            <Text style={st.body}>{accountMissing(s) ? 'Brak połączenia. Nie udało się wczytać Twojego konta, spróbujesz jeszcze raz w zakładce Konto.' : 'Zaloguj się, żeby zobaczyć swoje wiadomości.'}</Text>
            <Button label="Przejdź do konta" onPress={() => router.push('/konto')} />
          </Card>
        ) : null}
        {s.mode === 'preview' ? <Text style={st.muted}>W podglądzie skrzynka jest pusta — klienci widzą tu swoje wiadomości po zalogowaniu.</Text> : null}
        {unread > 0 ? <Button label="Oznacz wszystkie jako przeczytane" variant="ghost" onPress={() => { markRead().catch((e) => notify('Nie udało się', (e as Error).message)); }} /> : null}
        {!items.length && (s.mode !== 'live' || s.me) ? <NotHere loaded={done} gone="Na razie pusto. Tu pojawią się wiadomości o wydarzeniach, wolnych miejscach i przypomnienia o wizytach." error={error} again={again} /> : null}
        {items.map((m) => (
          // „Usuń” stoi obok przycisku wiadomości, nie w nim (przycisk w przycisku myli czytnik ekranu)
          <Card key={m.id} style={{ borderColor: m.read ? C.line : C.accent }}>
            <Pressable accessibilityRole="button" accessibilityLabel={m.title} onPress={() => open(m)} style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ width: 8, height: 8, borderRadius: 4, marginTop: 7, backgroundColor: m.read ? 'transparent' : C.accent }} />
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={[st.body, { fontWeight: m.read ? '600' : '800' }]}>{m.title}</Text>
                <Text style={st.muted}>{m.body}</Text>
                <Text style={[st.muted, { fontSize: 11 }]}>{ago(m.createdAt)}</Text>
              </View>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={`Usuń wiadomość: ${m.title}`} onPress={() => remove(m)}
              style={{ alignSelf: 'flex-end', minHeight: 48, minWidth: 64, alignItems: 'flex-end', justifyContent: 'center' }}>
              <Text style={{ color: C.danger, fontSize: 13, fontWeight: '700' }}>Usuń</Text>
            </Pressable>
          </Card>
        ))}
        {items.length > 1 ? <Button label="Usuń wszystkie wiadomości" variant="ghost" onPress={removeAll} /> : null}
      </ScrollView>
    </View>
  );
}
