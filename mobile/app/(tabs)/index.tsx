import { seatsLeft } from '../../src/plural';
import { router } from 'expo-router';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { isBookable, useCatalog } from '@/src/catalog';
import { events } from '@/src/mock';
import { retry, useSession } from '@/src/session';
import { formatDateTime } from '@/src/slots';
import { C } from '@/src/theme';
import { Button, Card, st } from '@/src/ui';

const shortcuts = [
  { label: 'Masaż', to: '/masaz' },
  { label: 'Sauna', to: '/sauna' },
  { label: 'Wydarzenia', to: '/wydarzenia' },
  { label: 'Karnety', to: '/konto' },
] as const;

export default function StartScreen() {
  const next = events[0];
  const session = useSession();
  const cat = useCatalog();
  const visit = session.bookings[0];
  const offer = cat.services.filter(isBookable).length;
  return (
    <SafeAreaView style={st.screen} edges={['top']}>
      <ScrollView contentContainerStyle={st.content}>
        <View style={{ gap: 2 }}>
          <Text style={st.muted}>Dzień dobry</Text>
          <Text style={st.h1}>Witaj w Zapiecku</Text>
          <Text style={st.muted}>Studzianki · ul. Podgórna 11</Text>
        </View>

        {session.error && session.mode !== 'demo' ? (
          <Card style={{ borderColor: C.danger }}>
            <Text style={st.label}>Brak połączenia</Text>
            <Text style={st.body}>{session.error}</Text>
            <Button label="Spróbuj ponownie" variant="ghost" onPress={() => retry()} />
          </Card>
        ) : null}

        {visit ? (
          <Card>
            <Text style={st.label}>Twoja następna wizyta</Text>
            <Text style={st.h2}>{visit.service ?? 'Masaż'}{visit.minutes ? ` ${visit.minutes} min` : ''}</Text>
            <Text style={st.muted}>{visit.start ? formatDateTime(new Date(visit.start)) : ''}{visit.therapist ? ` · ${visit.therapist}` : ''}{visit.room ? ` · ${visit.room}` : ''}</Text>
            <View style={st.row}>
              <Button label="Moje wizyty" variant="ghost" style={{ flex: 1 }} onPress={() => router.push('/konto')} />
              <Button label="Dodaj saunę" style={{ flex: 1 }} onPress={() => router.push('/sauna')} />
            </View>
          </Card>
        ) : (
          <Card>
            <Text style={st.label}>Masaż w Zapiecku</Text>
            <Text style={st.h2}>Wybierz masaż, osobę i godzinę</Text>
            <Text style={st.muted}>{offer} masaży w ofercie · rezerwacja zajmie minutę</Text>
            <Button label="Zarezerwuj masaż" onPress={() => router.push('/masaz')} />
          </Card>
        )}

        <View style={st.row}>
          {shortcuts.map((s) => (
            <Pressable key={s.label} accessibilityRole="button" onPress={() => router.push(s.to)}
              style={{ flex: 1, backgroundColor: C.surface, borderRadius: 14, paddingVertical: 16, alignItems: 'center' }}>
              <Text style={{ color: C.text, fontSize: 12, fontWeight: '600' }}>{s.label}</Text>
            </Pressable>
          ))}
        </View>

        <Card style={{ backgroundColor: '#4A3020', borderColor: '#4A3020' }}>
          <Text style={[st.label, { color: C.text }]}>Promocja</Text>
          <Text style={st.h2}>Masaż + wieczór w saunie we dwoje</Text>
          <Text style={st.muted}>Voucher na święta, wyślesz od razu z aplikacji.</Text>
          <Button label="Zobacz ofertę" style={{ alignSelf: 'flex-start' }} />
        </Card>

        <Text style={st.h2}>Najbliższe wydarzenie</Text>
        <Pressable accessibilityRole="button" onPress={() => router.push('/wydarzenia')}>
          <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={{ width: 56, height: 56, borderRadius: 12, backgroundColor: C.line, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: C.text, fontSize: 18, fontWeight: '800' }}>{next.day}</Text>
              <Text style={st.muted}>{next.month}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: C.text, fontSize: 15, fontWeight: '700' }}>{next.title}</Text>
              <Text style={st.muted}>{next.time} · {seatsLeft(next.left).toLowerCase()}</Text>
            </View>
          </Card>
        </Pressable>

        <Pressable accessibilityRole="button" onPress={() => router.push('/wiedza')}
          style={{ borderWidth: 1, borderStyle: 'dashed', borderColor: '#4A3D34', borderRadius: 16, padding: 12, flexDirection: 'row', gap: 12 }}>
          <Text style={[st.muted, { flex: 1 }]}>Pierwszy raz w saunie? Przeczytaj 5 zasad dobrego saunowania</Text>
          <Text style={{ color: C.accent, fontWeight: '700' }}>Czytaj</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}
