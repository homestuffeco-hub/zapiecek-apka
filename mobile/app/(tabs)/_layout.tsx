import { Tabs } from 'expo-router';
import { C } from '@/src/theme';

export default function TabLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: C.accent,
        tabBarInactiveTintColor: C.muted,
        tabBarStyle: { backgroundColor: '#211B17', borderTopColor: C.line, height: 64 },
        tabBarIconStyle: { display: 'none' },
        tabBarItemStyle: { justifyContent: 'center', paddingVertical: 8, paddingHorizontal: 0 },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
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
