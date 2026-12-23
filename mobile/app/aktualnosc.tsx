// Karta wpisu z ekranu Start (aktualność / promocja): pełny opis, a dopiero stąd przycisk do rezerwacji (uwaga Pawła 17.12:
// „jak wybieram daną promocję, wrzuca mnie do opisu promocji — obecnie do wyboru masażu, to błąd”).
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Text, View } from 'react-native';
import { ScrollView } from 'react-native';
import { POST_KINDS, useContent } from '@/src/content';
import { NotHere, useStartLoad } from '@/src/no-connection';
import { PromoCard } from '@/src/promo-ui';
import { usePromotions } from '@/src/promotions';
import { C } from '@/src/theme';
import { Button, Card, st } from '@/src/ui';

export default function PostDetailScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { posts, loaded } = useContent();
  const start = useStartLoad();
  const { list: promotions } = usePromotions();
  const p = posts.find((x) => x.id === id) ?? null;
  const header = <Stack.Screen options={{ title: p ? POST_KINDS[p.kind] : 'Aktualność', headerStyle: { backgroundColor: C.bg }, headerTintColor: C.text }} />;
  if (!p) {
    return (
      <View style={st.screen}>
        {header}
        <View style={st.content}>
          <NotHere loaded={loaded} gone="Tego wpisu już nie ma." {...start} />
          <Button label="Wróć na Start" onPress={() => router.replace('/')} />
        </View>
      </View>
    );
  }
  const promo = p.kind === 'promo';
  return (
    <View style={st.screen}>
      {header}
      <ScrollView contentContainerStyle={st.content}>
        <Card style={promo ? { backgroundColor: C.promo, borderColor: C.promo } : undefined}>
          <Text style={[st.label, promo && { color: C.text }]}>{POST_KINDS[p.kind]}</Text>
          <Text style={st.h1}>{p.title}</Text>
          {p.body ? <Text style={[st.body, { lineHeight: 22 }]} selectable>{p.body}</Text> : null}
        </Card>
        {/* uwaga Pawła 17.12: na karcie promocji widać wszystkie promocje, a „Zarezerwuj” otwiera kalendarz z wyznaczonymi dniami.
            Ogólny przycisk wpisu zostaje tylko wtedy, gdy nie ma żadnej promocji do zarezerwowania. */}
        {promo ? promotions.map((x) => <PromoCard key={x.id} p={x} onPress={() => router.push({ pathname: '/promocja', params: { id: x.id } })} />) : null}
        {p.ctaLabel && p.ctaTarget && !(promo && promotions.length) ? <Button label={p.ctaLabel} onPress={() => router.push(p.ctaTarget as '/masaz')} /> : null}
      </ScrollView>
    </View>
  );
}
