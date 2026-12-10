import { router } from 'expo-router';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { isBookable, useCatalog } from '@/src/catalog';
import { plural, seatsLeft } from '@/src/plural';
import { useContent } from '@/src/content';
import { PostCard } from '@/src/content-ui';
import { useInbox } from '@/src/push';
import { nextEvent, useSauna } from '@/src/sauna';
import { notOver, retry, useSession, type MyBooking } from '@/src/session';
import { dayOf, formatDateTime, formatTime, isoDate, timeRange } from '@/src/slots';
import { C } from '@/src/theme';
import { Button, Card, st } from '@/src/ui';
import { useWallet } from '@/src/loyalty';
import { WalletCard } from '@/src/loyalty-ui';
import { BrandBanner } from '@/src/brand-ui';

const shortcuts = [
  { label: 'Masaż', to: '/masaz' },
  { label: 'Sauna', to: '/sauna' },
  { label: 'Karnety', to: '/karnety' },
  { label: 'Bony 🎁', to: '/bony' },
  { label: 'Ławka 💬', to: '/lawka' },
] as const;

const visitTitle = (v: MyBooking) =>
  v.kind === 'masaz' ? `${v.service ?? 'Masaż'}${v.minutes ? ` ${v.minutes} min` : ''}`
    : `${v.service ?? 'Wieczór w saunie'}${v.seats ? ` · ${v.seats} ${plural(v.seats, 'osoba', 'osoby', 'osób')}` : ''}`;
const visitWhen = (v: MyBooking) => {
  if (!v.start) return '';
  const start = new Date(v.start);
  if (v.kind === 'masaz') return `${formatDateTime(start)}${v.therapist ? ` · ${v.therapist}` : ''}${v.room ? ` · ${v.room}` : ''}`;
  return `${formatDateTime(start)}${v.end ? `–${formatTime(new Date(v.end))}` : ''}`;
};

export default function StartScreen() {
  const session = useSession();
  const cat = useCatalog();
  const { sauna, events } = useSauna();
  const { posts } = useContent();
  const { unread } = useInbox();
  const wallet = useWallet();
  const next = nextEvent(events);
  const tonight = sauna?.evenings[0];
  const tonightOpen = tonight && (tonight.status === 'open' || tonight.status === 'full') && tonight.start && tonight.end ? tonight : null;
  // najbliższa wizyta, która jeszcze się nie skończyła (lista z bazy zawiera też wizyty z ostatniej doby)
  const visit = session.bookings.find((b) => notOver(b));
  const offer = cat.services.filter(isBookable).length;
  return (
    <SafeAreaView style={st.screen} edges={['top']}>
      <ScrollView contentContainerStyle={st.content}>
        <BrandBanner />
        <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
          <View style={{ gap: 2, flex: 1 }}>
            <Text style={st.muted}>Dzień dobry</Text>
            <Text style={st.h1}>Witaj w Zapiecku</Text>
            <Text style={st.muted}>Studzianki · ul. Podgórna 11</Text>
          </View>
          {session.mode === 'demo' || session.me ? (
            <Pressable accessibilityRole="button" accessibilityLabel={unread ? `Wiadomości: ${unread} nowe` : 'Wiadomości'} onPress={() => router.push('/wiadomosci')}
              style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: C.surface, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontSize: 20 }}>🔔</Text>
              {unread ? (
                <View style={{ position: 'absolute', top: 2, right: 2, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: C.danger, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 }}>
                  <Text style={{ color: C.onDanger, fontSize: 11, fontWeight: '800' }}>{unread > 9 ? '9+' : unread}</Text>
                </View>
              ) : null}
            </Pressable>
          ) : null}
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
            <Text style={st.label}>{visit.kind === 'masaz' ? 'Twoja następna wizyta' : 'Twoja najbliższa rezerwacja'}</Text>
            <Text style={st.h2}>{visitTitle(visit)}</Text>
            <Text style={st.muted}>{visitWhen(visit)}</Text>
            <View style={st.row}>
              <Button label="Moje wizyty" variant="ghost" style={{ flex: 1 }} onPress={() => router.push('/konto')} />
              {visit.kind === 'masaz'
                ? <Button label="Dodaj saunę" style={{ flex: 1 }} onPress={() => router.push('/sauna')} />
                : <Button label="Dodaj masaż" style={{ flex: 1 }} onPress={() => router.push('/masaz')} />}
            </View>
          </Card>
        ) : (
          <Card>
            <Text style={st.label}>Masaż w Zapiecku</Text>
            <Text style={st.h2}>Wybierz masaż, osobę i godzinę</Text>
            <Text style={st.muted}>{offer} {plural(offer, 'masaż', 'masaże', 'masaży')} w ofercie · rezerwacja zajmie minutę</Text>
            <Button label="Zarezerwuj masaż" onPress={() => router.push('/masaz')} />
          </Card>
        )}

        <WalletCard w={wallet} loggedIn={session.mode === 'demo' || !!session.me} />

        {tonightOpen ? (
          <Pressable accessibilityRole="button" onPress={() => router.push('/sauna')}>
            <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={st.label}>Dziś wieczorem w saunie</Text>
                <Text style={{ color: C.text, fontSize: 15, fontWeight: '700' }}>{timeRange(tonightOpen.start!, tonightOpen.end!)}</Text>
                <Text style={[st.muted, tonightOpen.status === 'full' && { color: C.danger }]}>
                  {tonightOpen.status === 'full' ? 'Brak miejsc — zapisz się na listę oczekujących' : seatsLeft(tonightOpen.left)}
                </Text>
              </View>
              <Text style={{ color: C.accent, fontWeight: '700' }}>{tonightOpen.status === 'full' ? 'Zobacz' : 'Rezerwuj'}</Text>
            </Card>
          </Pressable>
        ) : null}

        <View style={st.row}>
          {shortcuts.map((s) => (
            <Pressable key={s.label} accessibilityRole="button" onPress={() => router.push(s.to)}
              style={{ flex: 1, minHeight: 48, backgroundColor: C.surface, borderRadius: 14, paddingVertical: 16, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: C.text, fontSize: 12, fontWeight: '600' }}>{s.label}</Text>
            </Pressable>
          ))}
        </View>

        {posts.slice(0, 3).map((p) => (
          <PostCard key={p.id} p={p} onCta={p.ctaTarget ? () => router.push(p.ctaTarget as '/masaz') : undefined} />
        ))}

        {next ? (
          <>
            <Text style={st.h2}>Najbliższe wydarzenie</Text>
            <Pressable accessibilityRole="button" onPress={() => router.push('/wydarzenia')}>
              <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={{ width: 56, height: 56, borderRadius: 12, backgroundColor: C.line, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ color: C.text, fontSize: 18, fontWeight: '800' }}>{dayOf(isoDate(next.start)).num}</Text>
                  <Text style={[st.muted, { textTransform: 'uppercase' }]}>{dayOf(isoDate(next.start)).mon}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: C.text, fontSize: 15, fontWeight: '700' }}>{next.title}</Text>
                  <Text style={st.muted}>{timeRange(next.start, next.end)} · {next.status === 'full' ? 'brak miejsc' : seatsLeft(next.left).toLowerCase()}</Text>
                </View>
              </Card>
            </Pressable>
          </>
        ) : null}

        <Pressable accessibilityRole="button" onPress={() => router.push('/wiedza')}
          style={{ borderWidth: 1, borderStyle: 'dashed', borderColor: C.dashed, borderRadius: 16, padding: 12, flexDirection: 'row', gap: 12 }}>
          <Text style={[st.muted, { flex: 1 }]}>Pierwszy raz w saunie? Przeczytaj 5 zasad dobrego saunowania</Text>
          <Text style={{ color: C.accent, fontWeight: '700' }}>Czytaj</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}
