// Konto → Wygląd: własne kolory na tym telefonie (zapis tylko na urządzeniu). „Jak w Zapiecku” = paleta właściciela.
import { Stack } from 'expo-router';
import { ScrollView, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { saveMyTheme, useAppearance } from '@/src/appearance';
import { C } from '@/src/theme';
import { ThemePicker } from '@/src/theme-ui';
import { notify } from '@/src/ui';

export default function MyLookScreen() {
  const ap = useAppearance();
  const choose = async (c: Parameters<typeof saveMyTheme>[0]) => {
    const ok = await saveMyTheme(c);
    if (!ok) notify('Zapisano', 'Nowe kolory pojawią się po ponownym otwarciu aplikacji.');
  };
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={['bottom']}>
      <Stack.Screen options={{ title: 'Wygląd' }} />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 14 }} keyboardShouldPersistTaps="handled">
        <Text style={{ color: C.text, fontSize: 22, fontWeight: '800' }}>Kolory aplikacji</Text>
        <Text style={{ color: C.muted }}>Wybierz kolory, które lubisz. Zmiana dotyczy tylko tego telefonu — aplikacja odświeży się na chwilę.</Text>
        <ThemePicker value={ap.mine} onChange={choose} allowDefault ownerChoice={ap.owner} frame={C.accent} textColor={C.text} mutedColor={C.muted} />
      </ScrollView>
    </SafeAreaView>
  );
}
