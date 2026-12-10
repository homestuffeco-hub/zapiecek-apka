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
  // od 08.12.2026 zakładek jest 6 (obsługa: 7) — mniejszy napis na telefonach węższych niż 430 pt
  const narrow = useWindowDimensions().width < 430;
  // Zakładka „Panel” tylko dla obsługi: właściciel (także podgląd na claude.ai) i masażyści z kontem.
  // Klient jej nie widzi; obsługa loguje się w Koncie (feedback klienta 08.12.2026: wejście do panelu było niewidoczne).
  const s = useSession();
  const staff = s.isOwner || !!s.me?.therapistId;
  // 6–7 zakładek — mniejszy napis, żeby „Wydarzenia” mieściło się także na 360 pt
  const small = narrow || staff;
  const item = { justifyContent: 'center', paddingVertical: 0, paddingHorizontal: 0 } as const;
  // na wąskim pasku szerokość zakładki wg długości napisu (inaczej „Wynajem” ucinało się przy 7 zakładkach)
  const w = (flex: number) => (small ? { tabBarItemStyle: { ...item, flex } } : {});
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: C.accent,
        tabBarInactiveTintColor: C.muted,
        tabBarStyle: { backgroundColor: C.bar, borderTopColor: C.line, height: 56 + insets.bottom },
        tabBarIconStyle: { display: 'none' },
        tabBarItemStyle: item,
        tabBarLabelStyle: { fontSize: small ? 10 : 11, fontWeight: '600', letterSpacing: small ? -0.2 : 0 },
        // Pasek nie rośnie z czcionką telefonu (jak systemowe paski w Androidzie i iPhonie): przy powiększonej czcionce
        // 7 napisów nie mieściło się — „Wydarzen…”, „Pan el” (zrzut budującego 10.12.2026). Treść ekranów dalej rośnie.
        tabBarAllowFontScaling: false,
        tabBarIcon: () => null,
      }}>
      {/* kolejność wg kartki klienta (08.12.2026): Wydarzenia saunowe, Sauna na wyłączność, Masaż, Blog — wiedza */}
      <Tabs.Screen name="index" options={{ title: 'Start', ...w(0.85) }} />
      <Tabs.Screen name="wydarzenia" options={{ title: 'Wydarzenia', tabBarAccessibilityLabel: 'Wydarzenia saunowe', ...w(1.35) }} />
      <Tabs.Screen name="wynajem" options={{ title: 'Wynajem', tabBarAccessibilityLabel: 'Sauna na wyłączność', ...w(1.15) }} />
      <Tabs.Screen name="rezerwuj" options={{ title: 'Masaż' }} />
      <Tabs.Screen name="wiedza" options={{ title: 'Blog', tabBarAccessibilityLabel: 'Blog — wiedza', ...w(0.85) }} />
      <Tabs.Screen name="konto" options={{ title: 'Konto' }} />
      <Tabs.Screen name="panel" options={{
        // Ukryty tylko przycisk, nie trasa: `href: null` blokował wejście adresem /panel (odświeżenie strony,
        // link z powiadomienia), bo uprawnienia wczytują się chwilę po starcie.
        title: 'Panel', tabBarButton: staff ? undefined : () => null,
        tabBarItemStyle: staff ? undefined : { display: 'none' },
        // kolory napisów pasek bierze z aktywnej zakładki — dlatego Panel ma własną „pigułkę”, zawsze wyraźną
        tabBarLabel: ({ focused }) => (
          <View style={{ backgroundColor: C.accent, borderRadius: 12, paddingHorizontal: small ? 6 : 10, paddingVertical: 4,
            borderWidth: 2, borderColor: focused ? C.text : C.accent }}>
            <Text allowFontScaling={false} numberOfLines={1} style={{ color: C.onAccent, fontSize: small ? 10 : 11, fontWeight: '800' }}>Panel</Text>
          </View>
        ),
        tabBarAccessibilityLabel: s.isOwner ? 'Panel właściciela' : 'Panel masażysty',
      }} />
    </Tabs>
  );
}
