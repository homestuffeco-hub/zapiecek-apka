import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { A, act, AdminSwitch, as, Btn, Card, ModeBadge, OwnerGate, Pill, BottomBar } from '@/src/admin-ui';
import { badgeLabel, catalog, formatPrice, minPrice, serviceLabel, useCatalog, type Service } from '@/src/catalog';

type Filter = 'all' | 'visible' | 'hidden' | 'archived';
const FILTERS: [Filter, string][] = [['all', 'Wszystkie'], ['visible', 'Widoczne'], ['hidden', 'Ukryte'], ['archived', 'Archiwum']];

export default function AdminServicesScreen() {
  return <OwnerGate title="Masaże"><AdminServices /></OwnerGate>;
}

function AdminServices() {
  const cat = useCatalog();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');

  const match = (s: Service) => {
    if (filter === 'archived' ? !s.archived : s.archived) return false;
    if (filter === 'visible' && s.visible === false) return false;
    if (filter === 'hidden' && s.visible !== false) return false;
    const t = q.trim().toLowerCase();
    return !t || serviceLabel(s).toLowerCase().includes(t) || s.short.toLowerCase().includes(t);
  };
  const list = cat.services.filter(match);
  const groups = [...[...cat.categories].sort((a, b) => a.sort - b.sort), { id: null as string | null, name: 'Bez kategorii', sort: 999 }]
    .map((c) => ({ c, items: list.filter((s) => s.categoryId === c.id) }))
    .filter((g) => g.items.length);
  const live = cat.services.filter((s) => !s.archived);
  const visibleCount = live.filter((s) => s.visible !== false).length;
  const open = (id: string) => router.push({ pathname: '/admin/masaz', params: { id } });

  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: 'Masaże', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Text style={as.hint}>{visibleCount} widocznych dla klientów · {live.length - visibleCount} ukrytych · {cat.services.length - live.length} w archiwum</Text>
        <TextInput value={q} onChangeText={setQ} placeholder="Szukaj masażu…" placeholderTextColor="#A99A8C" style={as.input} accessibilityLabel="Szukaj masażu" />
        <View style={as.wrap}>
          {FILTERS.map(([id, label]) => <Pill key={id} label={label} selected={filter === id} onPress={() => setFilter(id)} />)}
        </View>

        {groups.map(({ c, items }) => (
          <View key={c.id ?? 'none'} style={{ gap: 8 }}>
            <Text style={[as.h2, { marginTop: 6 }]}>{c.name} <Text style={as.hint}>({items.length})</Text></Text>
            {items.map((s) => {
              const hidden = s.visible === false;
              return (
                <Card key={s.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, opacity: s.archived ? 0.7 : 1 }}>
                  <Pressable accessibilityRole="button" accessibilityLabel={`Edytuj ${s.name}`} onPress={() => open(s.id)} style={{ flex: 1, gap: 3 }}>
                    <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                      <Text style={[as.body, { fontWeight: '700' }, hidden && { color: A.muted }]}>{serviceLabel(s)}</Text>
                      {s.badge ? <Text style={{ fontSize: 11, fontWeight: '800', color: A.accent }}>{badgeLabel(s.badge)?.toUpperCase()}</Text> : null}
                    </View>
                    <Text style={as.hint}>
                      {s.variants.map((v) => v.minutes).join(' / ')} min · {s.variants.length > 1 ? 'od ' : ''}{formatPrice(minPrice(s))}
                      {hidden && !s.archived ? ' · ukryty' : ''}
                    </Text>
                  </Pressable>
                  {s.archived ? (
                    <Btn label="Przywróć" kind="secondary" onPress={() => act(catalog.restoreService(s.id))} style={{ minHeight: 40 }} />
                  ) : (
                    <>
                      {filter === 'all' && !q ? (
                        <View>
                          <Pressable accessibilityLabel="Przesuń wyżej" onPress={() => act(catalog.moveService(s.id, -1))} hitSlop={4} style={as.arrow}><Text style={{ fontSize: 18, color: A.muted }}>▲</Text></Pressable>
                          <Pressable accessibilityLabel="Przesuń niżej" onPress={() => act(catalog.moveService(s.id, 1))} hitSlop={4} style={as.arrow}><Text style={{ fontSize: 18, color: A.muted }}>▼</Text></Pressable>
                        </View>
                      ) : null}
                      <AdminSwitch value={!hidden} onChange={(v) => act(catalog.setVisible(s.id, v))} label={`${s.name} widoczny dla klientów`} />
                    </>
                  )}
                </Card>
              );
            })}
          </View>
        ))}
        {!groups.length ? <Text style={as.hint}>{filter === 'archived' ? 'Archiwum jest puste.' : 'Nic nie znaleziono.'}</Text> : null}

        <Btn label="Kategorie" kind="link" onPress={() => router.push('/admin/kategorie')} />
        <Text style={as.hint}>Przełącznik po prawej od razu chowa lub pokazuje masaż klientom. Strzałkami ustawiasz kolejność na liście.</Text>
      </ScrollView>
      <BottomBar>
        <Btn label="+ Dodaj masaż" onPress={() => open('new')} style={{ flex: 1 }} />
      </BottomBar>
    </View>
  );
}
