// Widoki dla ustawień właściciela (0071): karta „ta część aplikacji jest wyłączona” na ekranach wyłączonych funkcji.
// Właściciel wyłącza funkcję jednym przełącznikiem (Panel → Funkcje aplikacji); zakładki, skróty i karty znikają,
// a ktoś, kto wejdzie z linku albo z powiadomienia, widzi tę kartę zamiast pustego ekranu.
import { router } from 'expo-router';
import { Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useConfig, type FeatureKey } from './app-config';
import { Button, Card, st } from './ui';

export function useFeatureOn(key: FeatureKey): boolean {
  return useConfig().features[key];
}

export function FeatureOff({ label }: { label: string }) {
  const { brand } = useConfig();
  return (
    <SafeAreaView style={st.screen} edges={['top']}>
      <Card style={{ margin: 16 }}>
        <Text accessibilityRole="header" style={st.h2}>{label}</Text>
        <Text style={st.body}>Ta część aplikacji jest teraz wyłączona przez {brand.name}. Zajrzyj na Start, tam jest wszystko, co działa.</Text>
        <Button label="Przejdź na Start" onPress={() => router.replace('/')} />
      </Card>
    </SafeAreaView>
  );
}
