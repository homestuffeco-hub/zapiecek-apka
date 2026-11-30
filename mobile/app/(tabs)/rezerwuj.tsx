import { router } from 'expo-router';
import { Pressable, ScrollView, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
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
      </ScrollView>
    </SafeAreaView>
  );
}
