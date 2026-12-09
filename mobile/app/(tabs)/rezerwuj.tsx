import { router } from 'expo-router';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useCatalog } from '@/src/catalog';
import { Avatar } from '@/src/profile-ui';
import { C } from '@/src/theme';
import { st } from '@/src/ui';

const options = [
  { title: 'Masaż', desc: '2 gabinety · wybierz masaż, dzień i godzinę', to: '/masaz' },
  { title: 'Wieczór w saunie', desc: '17:00–23:00 · sauny, basen, domki, ognisko', to: '/sauna' },
  { title: 'Wydarzenie', desc: 'Noce saunowe i ceremonie', to: '/wydarzenia' },
  { title: 'Wynajem dla grupy lub firmy', desc: 'Cały obiekt na wieczór — na zapytanie', to: '/zapytanie' },
  { title: 'Karnety 🎟️', desc: 'Kilka wejść taniej — płacisz nimi przy rezerwacji', to: '/karnety' },
  { title: 'Bon podarunkowy 🎁', desc: 'Masaż, sauna albo kwota — wyślesz z telefonu', to: '/bony' },
] as const;

export default function BookScreen() {
  const team = useCatalog().therapists.filter((t) => t.active);
  return (
    <SafeAreaView style={st.screen} edges={['top']}>
      <ScrollView contentContainerStyle={st.content}>
        <Text style={st.h1}>Rezerwuj</Text>
        {options.map((o) => (
          <Pressable key={o.title} accessibilityRole="button" onPress={() => router.push(o.to)}
            style={({ pressed }) => [st.card, pressed && { borderColor: C.accent }]}>
            <Text style={st.h2}>{o.title}</Text>
            <Text style={st.muted}>{o.desc}</Text>
          </Pressable>
        ))}
        {team.length ? (
          <>
            <Text style={[st.h2, { marginTop: 8 }]}>Nasi masażyści</Text>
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
      </ScrollView>
    </SafeAreaView>
  );
}
