import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useCatalog } from '@/src/catalog';
import { ownerTasks } from '@/src/mock';
import { C } from '@/src/theme';

// Panel właściciela (jasny motyw). Docelowo dostęp tylko dla roli admin.
const rows = [
  { name: 'Gabinet 1', blocks: [[10, 11, 'Relaks'], [13, 14.5, 'Kamienie'], [16, 17, 'Relaks']] },
  { name: 'Gabinet 2', blocks: [[11.5, 12.5, 'Sportowy'], [17, 18, 'Plecy']] },
  { name: 'Strefa saun', blocks: [[17, 23, 'Wieczór 19/23 os.']] },
] as const;
const DAY_START = 10, DAY_LEN = 13; // 10:00–23:00

export default function OwnerPanel() {
  const [done, setDone] = useState<boolean[]>(ownerTasks.map(() => false));
  const cat = useCatalog();
  const tiles = [
    { label: 'Masaże', sub: `${cat.services.filter((x) => !x.archived && x.visible !== false).length} w ofercie`, to: '/admin/masaze' },
    { label: 'Masażyści', sub: `${cat.therapists.filter((x) => x.active).length} przyjmuje`, to: '/admin/masazysci' },
    { label: 'Kategorie', sub: `${cat.categories.length} grup`, to: '/admin/kategorie' },
  ] as const;
  const t = { color: C.panelText };
  return (
    <View style={{ flex: 1, backgroundColor: C.panelBg }}>
      <Stack.Screen options={{ title: 'Panel właściciela' }} />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 12 }}>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {[['9', 'masaży'], ['19/23', 'osób na wieczór'], ['2', 'zapytania']].map(([n, l]) => (
            <View key={l} style={{ flex: 1, backgroundColor: '#fff', borderRadius: 14, padding: 12 }}>
              <Text style={[t, { fontSize: 22, fontWeight: '800' }]}>{n}</Text>
              <Text style={{ color: '#6B5A4C', fontSize: 12 }}>{l}</Text>
            </View>
          ))}
        </View>

        <Text style={[t, { fontWeight: '800' }]}>Zarządzaj ofertą</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {tiles.map((x) => (
            <Pressable key={x.label} accessibilityRole="button" onPress={() => router.push(x.to)}
              style={({ pressed }) => ({ flex: 1, backgroundColor: '#fff', borderRadius: 14, padding: 12, gap: 2, borderWidth: 1, borderColor: pressed ? '#9A5F24' : '#E6DCCF' })}>
              <Text style={[t, { fontSize: 15, fontWeight: '800' }]}>{x.label}</Text>
              <Text style={{ color: '#6B5A4C', fontSize: 12 }}>{x.sub}</Text>
            </Pressable>
          ))}
        </View>

        <Text style={[t, { fontWeight: '800' }]}>Kalendarz pokoi</Text>
        <View style={{ backgroundColor: '#fff', borderRadius: 14, padding: 12, gap: 8 }}>
          {rows.map((r) => (
            <View key={r.name} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text style={{ width: 72, fontSize: 12, fontWeight: '700', color: '#4A3D34' }}>{r.name}</Text>
              <View style={{ flex: 1, height: 26, borderRadius: 6, backgroundColor: '#F1EAE1', overflow: 'hidden' }}>
                {r.blocks.map(([s, e, label]) => (
                  <View key={`${s}`} style={{ position: 'absolute', top: 0, bottom: 0, left: `${((s - DAY_START) / DAY_LEN) * 100}%`,
                    width: `${((e - s) / DAY_LEN) * 100}%`, backgroundColor: label.startsWith('Najem') || label.startsWith('Prywatna') ? '#557366' : '#9A5F24',
                    borderRadius: 6, justifyContent: 'center', paddingHorizontal: 4 }}>
                    <Text numberOfLines={1} style={{ color: '#fff', fontSize: 10, fontWeight: '700' }}>{label}</Text>
                  </View>
                ))}
              </View>
            </View>
          ))}
        </View>

        <Text style={[t, { fontWeight: '800' }]}>Do zrobienia</Text>
        <View style={{ backgroundColor: '#fff', borderRadius: 14, paddingHorizontal: 12 }}>
          {ownerTasks.map((task, i) => (
            <Pressable key={task} accessibilityRole="checkbox" accessibilityState={{ checked: done[i] }}
              onPress={() => setDone(done.map((d, j) => (j === i ? !d : d)))}
              style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={{ width: 20, height: 20, borderRadius: 6, borderWidth: 2, borderColor: '#9A5F24', backgroundColor: done[i] ? '#9A5F24' : 'transparent' }} />
              <Text style={{ flex: 1, fontSize: 14, color: done[i] ? '#8A7B6E' : C.panelText, textDecorationLine: done[i] ? 'line-through' : 'none' }}>{task}</Text>
            </Pressable>
          ))}
        </View>

        <View style={{ backgroundColor: C.bg, borderRadius: 14, padding: 14, gap: 6 }}>
          <Text style={{ color: C.text, fontWeight: '800' }}>Nowe zapytanie: wynajem całego obiektu</Text>
          <Text style={{ color: C.muted, fontSize: 12 }}>Firma · 14 osób · pt 19 gru, 16:00–22:00</Text>
        </View>
      </ScrollView>
    </View>
  );
}
