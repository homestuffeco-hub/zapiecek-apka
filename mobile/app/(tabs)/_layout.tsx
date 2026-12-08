import { Tabs } from 'expo-router';
import { Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSession } from '@/src/session';
import { C } from '@/src/theme';

export default function TabLayout() {
  // Wysokość paska = 56 + systemowy pasek telefonu (Android: przyciski / gest, iPhone: kreska na dole).
  // Stała wysokość 64 obcinała napisy: biblioteka i tak odejmuje od niej systemowy pasek (na Androidzie z przyciskami ~48).
  const insets = useSafeAreaInsets();
  // wąski telefon (360 pt, większość tańszych Androidów): „Wydarzenia” nie mieściło się (ucięte „Wydarze…”)
  const narrow = useWindowDimensions().width < 400;
  // Zakładka „Panel” tylko dla obsługi: właściciel (także podgląd na claude.ai) i masażyści z kontem.
  // Klient jej nie widzi; obsługa loguje się w Koncie (feedback klienta 08.12.2026: wejście do panelu było niewidoczne).
  const s = useSession();
  const staff = s.isOwner || !!s.me?.therapistId;
  // 6 zakładek (obsługa) — mniejszy napis, żeby „Wydarzenia” mieściło się także na 360 pt
  const small = narrow || staff;
  const item = { justifyContent: 'center', paddingVertical: 0, paddingHorizontal: 0 } as const;
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: C.accent,
        tabBarInactiveTintColor: C.muted,
        tabBarStyle: { backgroundColor: '#211B17', borderTopColor: C.line, height: 56 + insets.bottom },
        tabBarIconStyle: { display: 'none' },
        tabBarItemStyle: item,
        tabBarLabelStyle: { fontSize: small ? 10 : 11, fontWeight: '600', letterSpacing: small ? -0.2 : 0 },
        tabBarIcon: () => null,
      }}>
      <Tabs.Screen name="index" options={{ title: 'Start' }} />
      <Tabs.Screen name="rezerwuj" options={{ title: 'Rezerwuj' }} />
      {/* najdłuższy napis — przy 6 zakładkach na wąskim telefonie dostaje trochę więcej miejsca */}
      <Tabs.Screen name="wydarzenia" options={{ title: 'Wydarzenia', ...(small && staff ? { tabBarItemStyle: { ...item, flex: 1.4 } } : {}) }} />
      <Tabs.Screen name="wiedza" options={{ title: 'Wiedza' }} />
      <Tabs.Screen name="konto" options={{ title: 'Konto' }} />
      <Tabs.Screen name="panel" options={{
        // Ukryty tylko przycisk, nie trasa: `href: null` blokował wejście adresem /panel (odświeżenie strony,
        // link z powiadomienia), bo uprawnienia wczytują się chwilę po starcie.
        title: 'Panel', tabBarButton: staff ? undefined : () => null,
        tabBarItemStyle: staff ? undefined : { display: 'none' },
        // kolory napisów pasek bierze z aktywnej zakładki — dlatego Panel ma własną „pigułkę”, zawsze wyraźną
        tabBarLabel: ({ focused }) => (
          <View style={{ backgroundColor: C.accent, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4,
            borderWidth: 2, borderColor: focused ? '#fff' : C.accent }}>
            <Text style={{ color: '#1C1714', fontSize: small ? 10 : 11, fontWeight: '800' }}>Panel</Text>
          </View>
        ),
        tabBarAccessibilityLabel: s.isOwner ? 'Panel właściciela' : 'Panel masażysty',
      }} />
    </Tabs>
  );
}
