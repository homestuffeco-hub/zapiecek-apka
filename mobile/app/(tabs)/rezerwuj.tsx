import { router } from 'expo-router';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { routeOn, textOf, useConfig } from '@/src/app-config';
import { useCatalog } from '@/src/catalog';
import { NotDoctorsLine } from '@/src/disclaimer-ui';
import { Avatar } from '@/src/profile-ui';
import { C } from '@/src/theme';
import { st } from '@/src/ui';

// Nowe menu wg kartki klienta (08.12.2026): ta zakładka to „Masaż” — rezerwacja, nasi masażyści, karnety i bony.
// Sauna: bilety na wydarzenia (pojedynczych wieczorów nie sprzedajemy — Paweł, 17.12.2026) i wynajem — tu zostają skróty.
const options = [
  { title: 'Karnety 🎟️', desc: 'Kilka masaży taniej — także u wybranego masażysty', to: '/karnety' },
  { title: 'Bon podarunkowy 🎁', desc: 'Masaż, sauna albo kwota — wyślesz z telefonu', to: '/bony' },
] as const;
const more = [
  { title: 'Wydarzenia saunowe', desc: 'Noce saunowe, ceremonie, warsztaty — zarezerwuj miejsce', to: '/wydarzenia' },
  { title: 'Sauna na wyłączność', desc: 'Tylko dla Twojej grupy — cennik i kalkulator', to: '/wynajem' },
] as const;

export default function BookScreen() {
  const team = useCatalog().therapists.filter((t) => t.active);
  // nagłówki od właściciela i tylko włączone części (0071): wyłączone karnety, bony, wydarzenia albo wynajem znikają z listy
  const cfg = useConfig();
  const T = (key: string) => textOf(cfg, key);
  const optionsOn = options.filter((o) => routeOn(cfg.features, o.to));
  const moreOn = more.filter((o) => routeOn(cfg.features, o.to));
  return (
    <SafeAreaView style={st.screen} edges={['top']}>
      <ScrollView contentContainerStyle={st.content}>
        <Text style={st.h1}>{T('masaz.title')}</Text>
        <Pressable accessibilityRole="button" onPress={() => router.push('/masaz')}
          style={({ pressed }) => [st.card, { backgroundColor: C.accent, borderColor: C.accent }, pressed && { opacity: 0.85 }]}>
          <Text style={[st.h2, { color: C.onAccent }]}>{T('masaz.cta')}</Text>
          <Text style={{ color: C.onAccent }}>{T('masaz.ctaHint')}</Text>
        </Pressable>
        <NotDoctorsLine />
        {team.length ? (
          <>
            <Text style={[st.h2, { marginTop: 8 }]}>Nasi masażyści</Text>
            <Text style={st.muted}>Dotknij, żeby poznać osobę, jej masaże i ceny.</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
              {team.map((t) => (
                <Pressable key={t.id} accessibilityRole="button" accessibilityLabel={`${t.name} — profil`} onPress={() => router.push({ pathname: '/masazysta', params: { id: t.id } })}
                  style={{ width: 120, alignItems: 'center', gap: 6, padding: 10, borderRadius: 16, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line }}>
                  <Avatar t={t} size={64} />
                  <Text style={st.body} numberOfLines={1}>{t.name}</Text>
                  {t.bio ? <Text style={[st.muted, { textAlign: 'center' }]} numberOfLines={2}>{t.bio}</Text> : <View />}
                </Pressable>
              ))}
            </ScrollView>
          </>
        ) : null}
        {optionsOn.map((o) => (
          <Pressable key={o.title} accessibilityRole="button" onPress={() => router.push(o.to)}
            style={({ pressed }) => [st.card, pressed && { borderColor: C.accent }]}>
            <Text style={st.h2}>{o.title}</Text>
            <Text style={st.muted}>{o.desc}</Text>
          </Pressable>
        ))}
        {moreOn.length ? <Text style={[st.h2, { marginTop: 8 }]}>Także w Zapiecku</Text> : null}
        {moreOn.map((o) => (
          <Pressable key={o.title} accessibilityRole="button" onPress={() => router.push(o.to)}
            style={({ pressed }) => [st.card, pressed && { borderColor: C.accent }]}>
            <Text style={st.h2}>{o.title}</Text>
            <Text style={st.muted}>{o.desc}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}
