import { Tabs } from 'expo-router';
import { Text, useWindowDimensions, View, type ColorValue } from 'react-native';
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
  // flexGrow, nie flex: biblioteka przekazuje `flex` zakładki także do przycisku w środku — przy flex < 1 przycisk był
  // niższy i krótkie napisy (Start, Blog) stały kilka punktów niżej niż reszta (zrzut budującego 10.12.2026)
  const w = (grow: number) => (small ? { tabBarItemStyle: { ...item, flexGrow: grow } } : {});
  // Napis zakładki: zawsze jedna linia; gdy się nie mieści — zmniejsza się zamiast ucinać („Wydarzen…”).
  // Z czcionką telefonu rośnie najwyżej o 15% (duża czcionka w telefonie łamała „Pan el”).
  const label = (title: string) => ({ color }: { color: ColorValue }) => (
    <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={1.15}
      style={{ color, fontSize: small ? 10 : 11, fontWeight: '600', letterSpacing: small ? -0.2 : 0, textAlign: 'center' }}>{title}</Text>
  );
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarHideOnKeyboard: true, // przy pisaniu pasek nie zabiera miejsca nad klawiaturą
        tabBarActiveTintColor: C.accent,
        tabBarInactiveTintColor: C.muted,
        tabBarStyle: { backgroundColor: C.bar, borderTopColor: C.line, height: 56 + insets.bottom },
        tabBarIconStyle: { display: 'none' },
        tabBarItemStyle: item,
        tabBarLabelStyle: { fontSize: small ? 10 : 11, fontWeight: '600', letterSpacing: small ? -0.2 : 0 },
        // Pasek prawie nie rośnie z czcionką telefonu (jak systemowe paski w Androidzie i iPhonie): przy powiększonej
        // czcionce 7 napisów nie mieściło się — „Wydarzen…”, „Pan el” (zrzuty budującego 10.12.2026). Treść ekranów rośnie normalnie.
        tabBarAllowFontScaling: false,
        tabBarIcon: () => null,
      }}>
      {/* kolejność wg kartki klienta (08.12.2026): Wydarzenia saunowe, Sauna na wyłączność, Masaż, Blog — wiedza */}
      <Tabs.Screen name="index" options={{ title: 'Start', tabBarLabel: label('Start'), ...w(0.85) }} />
      <Tabs.Screen name="wydarzenia" options={{ title: 'Wydarzenia', tabBarLabel: label('Wydarzenia'), tabBarAccessibilityLabel: 'Wydarzenia saunowe', ...w(1.35) }} />
      <Tabs.Screen name="wynajem" options={{ title: 'Wynajem', tabBarLabel: label('Wynajem'), tabBarAccessibilityLabel: 'Sauna na wyłączność', ...w(1.15) }} />
      <Tabs.Screen name="rezerwuj" options={{ title: 'Masaż', tabBarLabel: label('Masaż') }} />
      <Tabs.Screen name="wiedza" options={{ title: 'Blog', tabBarLabel: label('Blog'), tabBarAccessibilityLabel: 'Blog — wiedza', ...w(0.85) }} />
      <Tabs.Screen name="konto" options={{ title: 'Konto', tabBarLabel: label('Konto') }} />
      <Tabs.Screen name="panel" options={{
        // Ukryty tylko przycisk, nie trasa: `href: null` blokował wejście adresem /panel (odświeżenie strony,
        // link z powiadomienia), bo uprawnienia wczytują się chwilę po starcie.
        title: 'Panel', tabBarButton: staff ? undefined : () => null,
        // `undefined` kasowało tu wspólne zerowe marginesy i „Panel” ucinał się do „Pa…” (zrzut Pawła 19.12.2026)
        tabBarItemStyle: staff ? { ...item, flexGrow: 1.1 } : { display: 'none' },
        // kolory napisów pasek bierze z aktywnej zakładki — dlatego Panel ma własną „pigułkę”, zawsze wyraźną
        tabBarLabel: ({ focused }) => (
          <View style={{ backgroundColor: C.accent, borderRadius: 12, paddingHorizontal: small ? 4 : 10, paddingVertical: 4,
            borderWidth: 2, borderColor: focused ? C.text : C.accent }}>
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={1.15} style={{ color: C.onAccent, fontSize: small ? 10 : 11, fontWeight: '800' }}>Panel</Text>
          </View>
        ),
        tabBarAccessibilityLabel: s.isOwner ? 'Panel właściciela' : 'Panel masażysty',
      }} />
    </Tabs>
  );
}
