import { router, Stack } from 'expo-router';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { A, act, AdminSwitch, as, Btn, Card, ModeBadge, OwnerGate, BottomBar } from '@/src/admin-ui';
import { catalog, useCatalog } from '@/src/catalog';

export default function AdminTherapistsScreen() {
  return <OwnerGate title="Masażyści"><AdminTherapists /></OwnerGate>;
}

function AdminTherapists() {
  const cat = useCatalog();
  const live = cat.services.filter((s) => !s.archived && !s.providerId).length;
  const open = (id: string) => router.push({ pathname: '/admin/masazysta', params: { id } });
  const active = cat.therapists.filter((t) => t.active).length;

  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: 'Masażyści', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content}>
        <ModeBadge />
        <Text style={as.hint}>{active} przyjmuje klientów · {cat.therapists.length - active} wyłączonych. Wyłączony masażysta nie pojawia się w rezerwacji.</Text>
        {cat.therapists.map((t, i) => (
          <Card key={t.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, opacity: t.active ? 1 : 0.65 }}>
            <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: t.color, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: '#fff', fontWeight: '800', fontSize: 16 }}>{t.name.trim().charAt(0).toUpperCase() || '?'}</Text>
            </View>
            <Pressable style={{ flex: 1, gap: 2 }} onPress={() => open(t.id)} accessibilityRole="button" accessibilityLabel={`Edytuj ${t.name}`}>
              <Text style={[as.body, { fontWeight: '700' }]}>{t.name}</Text>
              <Text style={as.hint}>
                {t.external ? 'Dochodzi · sam otwiera grafik' : 'Na etacie · stałe godziny'} · {t.allServices ? 'wszystkie masaże' : `${t.serviceIds.length} z ${live} masaży`}{(() => { const n = cat.services.filter((s) => s.providerId === t.id && !s.archived).length; return n ? ` · własne: ${n}` : ''; })()}
              </Text>
            </Pressable>
            <View>
              <Pressable disabled={i === 0} onPress={() => act(catalog.moveTherapist(t.id, -1))} accessibilityLabel="Wyżej" hitSlop={4} style={as.arrow}><Text style={{ fontSize: 18, color: i === 0 ? A.line : A.muted }}>▲</Text></Pressable>
              <Pressable disabled={i === cat.therapists.length - 1} onPress={() => act(catalog.moveTherapist(t.id, 1))} accessibilityLabel="Niżej" hitSlop={4} style={as.arrow}><Text style={{ fontSize: 18, color: i === cat.therapists.length - 1 ? A.line : A.muted }}>▼</Text></Pressable>
            </View>
            <AdminSwitch value={t.active} onChange={(v) => act(catalog.editTherapist(t.id, { active: v }))} label={`${t.name} przyjmuje klientów`} />
          </Card>
        ))}
        <Text style={as.hint}>Kolejność tutaj = kolejność wyboru „Kto masuje” u klienta.</Text>
      </ScrollView>
      <BottomBar>
        <Btn label="+ Dodaj masażystę" onPress={() => open('new')} style={{ flex: 1 }} />
      </BottomBar>
    </View>
  );
}
