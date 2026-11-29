import { plural } from '../../src/plural';
import { useState } from 'react';
import { ScrollView, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { events } from '@/src/mock';
import { C } from '@/src/theme';
import { Button, Card, Chip, st, notify } from '@/src/ui';

const filters = ['Wszystkie', 'Noce saunowe', 'Ceremonie'];

export default function EventsScreen() {
  const [filter, setFilter] = useState(filters[0]);
  const [notifyOn, setNotifyOn] = useState(true); // domyślnie włączone (decyzja właściciela)
  const shown = events.filter((e) =>
    filter === 'Wszystkie' ? true : filter === 'Ceremonie' ? e.title.includes('Ceremonia') : !e.title.includes('Ceremonia'));

  return (
    <SafeAreaView style={st.screen} edges={['top']}>
      <ScrollView contentContainerStyle={st.content}>
        <Text style={st.h1}>Wydarzenia</Text>
        <Text style={st.muted}>Noce saunowe, ceremonie, warsztaty</Text>
        <View style={st.wrap}>
          {filters.map((f) => <Chip key={f} label={f} selected={f === filter} onPress={() => setFilter(f)} />)}
        </View>

        {shown.map((e) => (
          <Card key={e.id}>
            <Text style={st.label}>{e.day} {e.month} · {e.time}</Text>
            <Text style={st.h2}>{e.title}</Text>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ color: e.left === 0 ? C.danger : C.text, fontWeight: '700' }}>
                {e.left === 0 ? 'Brak miejsc' : `${plural(e.left, 'Został', 'Zostały', 'Zostało')} ${e.left} z ${e.total} biletów`}
              </Text>
              <Text style={{ color: C.text, fontWeight: '800' }}>{e.price}</Text>
            </View>
            <Button label={e.left === 0 ? 'Lista oczekujących' : 'Zarezerwuj bilet'}
              onPress={() => notify(e.left === 0 ? 'Zapisano na listę' : 'Masz bilet', 'Kod QR znajdziesz w zakładce Konto.')} />
          </Card>
        ))}

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Text style={[st.muted, { flex: 1 }]}>Powiadom mnie o nowych wydarzeniach</Text>
          <Switch value={notifyOn} onValueChange={setNotifyOn} trackColor={{ true: C.accent, false: C.line }}
            accessibilityLabel="Powiadomienia o wydarzeniach" />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
