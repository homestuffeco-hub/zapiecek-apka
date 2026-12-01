import { Tabs } from 'expo-router';
import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C } from '@/src/theme';

export default function TabLayout() {
  // Wysokość paska = 56 + systemowy pasek telefonu (Android: przyciski / gest, iPhone: kreska na dole).
  // Stała wysokość 64 obcinała napisy: biblioteka i tak odejmuje od niej systemowy pasek (na Androidzie z przyciskami ~48).
  const insets = useSafeAreaInsets();
  // wąski telefon (360 pt, większość tańszych Androidów): „Wydarzenia” nie mieściło się (ucięte „Wydarze…”)
  const narrow = useWindowDimensions().width < 400;
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: C.accent,
        tabBarInactiveTintColor: C.muted,
        tabBarStyle: { backgroundColor: '#211B17', borderTopColor: C.line, height: 56 + insets.bottom },
        tabBarIconStyle: { display: 'none' },
        tabBarItemStyle: { justifyContent: 'center', paddingVertical: 8, paddingHorizontal: 0 },
        tabBarLabelStyle: { fontSize: narrow ? 10 : 11, fontWeight: '600', letterSpacing: narrow ? -0.2 : 0 },
        tabBarIcon: () => null,
      }}>
      <Tabs.Screen name="index" options={{ title: 'Start' }} />
      <Tabs.Screen name="rezerwuj" options={{ title: 'Rezerwuj' }} />
      <Tabs.Screen name="wydarzenia" options={{ title: 'Wydarzenia' }} />
      <Tabs.Screen name="wiedza" options={{ title: 'Wiedza' }} />
      <Tabs.Screen name="konto" options={{ title: 'Konto' }} />
    </Tabs>
  );
}
