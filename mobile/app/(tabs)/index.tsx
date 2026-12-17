import { router, useFocusEffect } from 'expo-router';
import { Fragment, useCallback } from 'react';
import { Image, Pressable, ScrollView, Text, View } from 'react-native';
import { loadHomeLayout, useHomeLayout, type Panel } from '@/src/home';
import { mediaUrl } from '@/src/media';
import { SafeAreaView } from 'react-native-safe-area-context';
import { isBookable, useCatalog } from '@/src/catalog';
import { plural, seatsLeft } from '@/src/plural';
import { useContent } from '@/src/content';
import { PostCard } from '@/src/content-ui';
import { PromoCard } from '@/src/promo-ui';
import { reloadPromotions, usePromotions } from '@/src/promotions';
import { useInbox } from '@/src/push';
import { eventDuring, nextEvent, useSauna } from '@/src/sauna';
import { notOver, retry, useSession, type MyBooking } from '@/src/session';
import { dayOf, formatDateTime, formatTime, isoDate, timeRange } from '@/src/slots';
import { C } from '@/src/theme';
import { Button, Card, st } from '@/src/ui';
import { useWallet } from '@/src/loyalty';
import { WalletCard } from '@/src/loyalty-ui';
import { BrandBanner } from '@/src/brand-ui';

const shortcuts = [
  { label: 'Masaż', to: '/masaz' },
  { label: 'Sauna', to: '/o-saunie' },
  { label: 'Karnety', to: '/karnety' },
  { label: 'Bony 🎁', to: '/bony' },
  { label: 'Forum 💬', to: '/lawka' },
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
  const promos = usePromotions();
  const { unread } = useInbox();
  const wallet = useWallet();
  const next = nextEvent(events);
  const tonight = sauna?.evenings[0];
  const tonightOpen = tonight && (tonight.status === 'open' || tonight.status === 'full') && tonight.start && tonight.end && !eventDuring(events, tonight) ? tonight : null;
  // najbliższa wizyta, która jeszcze się nie skończyła (lista z bazy zawiera też wizyty z ostatniej doby)
  const visit = session.bookings.find((b) => notOver(b));
  const offer = cat.services.filter(isBookable).length;
  const { panels } = useHomeLayout();
  // wejście na ekran: świeży układ od właściciela
  useFocusEffect(useCallback(() => { loadHomeLayout(); reloadPromotions(); }, []));

  const linkCard = (label: string, title: string, action: string, onPress: () => void) => (
    <Pressable accessibilityRole="button" onPress={onPress}>
      <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={st.label}>{label}</Text>
          <Text style={{ color: C.text, fontSize: 15, fontWeight: '700' }}>{title}</Text>
        </View>
        <Text style={{ color: C.accent, fontWeight: '700' }}>{action}</Text>
      </Card>
    </Pressable>
  );

  const renderPanel = (p: Panel) => {
    switch (p.id) {
      case 'masaz':
        return visit ? (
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
        );
      case 'portfel':
        return <WalletCard w={wallet} loggedIn={session.mode === 'demo' || !!session.me} />;
      case 'dzis':
        return tonightOpen ? (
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
        ) : null;
      case 'skroty':
        return (
          <View style={st.row}>
            {shortcuts.map((s) => (
              <Pressable key={s.label} accessibilityRole="button" onPress={() => router.push(s.to)}
                style={{ flex: 1, minHeight: 48, backgroundColor: C.surface, borderRadius: 14, paddingVertical: 16, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ color: C.text, fontSize: 12, fontWeight: '600' }}>{s.label}</Text>
              </Pressable>
            ))}
          </View>
        );
      case 'promocje':
        return (
          <>
            {promos.list.map((pr) => <PromoCard key={pr.id} p={pr} onPress={() => router.push({ pathname: '/promocja', params: { id: pr.id } })} />)}
            {posts.slice(0, 3).map((post) => {
              // dotknięcie karty albo przycisku otwiera kartę ze szczegółami; dopiero stamtąd przycisk prowadzi do rezerwacji
              const open = () => router.push({ pathname: '/aktualnosc', params: { id: post.id } });
              return <Pressable key={post.id} onPress={open}><PostCard p={post} onCta={post.ctaTarget ? open : undefined} /></Pressable>;
            })}
          </>
        );
      case 'wydarzenia':
        return next ? (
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
        ) : null;
      case 'wylacznosc':
        return linkCard('Sauna na wyłączność', 'Cały obiekt tylko dla Was', 'Zarezerwuj', () => router.push('/wynajem'));
      case 'profil':
        return linkCard('Mój profil', 'Rezerwacje, karnety i ustawienia', 'Otwórz', () => router.push('/konto'));
      case 'zasady':
        return (
          <Pressable accessibilityRole="button" onPress={() => router.push('/wiedza')}
            style={{ borderWidth: 1, borderStyle: 'dashed', borderColor: C.dashed, borderRadius: 16, padding: 12, flexDirection: 'row', gap: 12 }}>
            <Text style={[st.muted, { flex: 1 }]}>Pierwszy raz w saunie? Przeczytaj 5 zasad dobrego saunowania</Text>
            <Text style={{ color: C.accent, fontWeight: '700' }}>Czytaj</Text>
          </Pressable>
        );
      default: {
        const uri = mediaUrl(p.image);
        return (
          <Card>
            {uri ? <Image source={{ uri }} style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: 12 }} /> : null}
            <Text style={st.h2}>{p.title}</Text>
            {p.text ? <Text style={st.muted}>{p.text}</Text> : null}
            {p.button && p.to ? <Button label={p.button} onPress={() => router.push(p.to as '/masaz')} /> : null}
          </Card>
        );
      }
    }
  };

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

        {panels.filter((p) => !p.hidden).map((p) => <Fragment key={p.id}>{renderPanel(p)}</Fragment>)}
      </ScrollView>
    </SafeAreaView>
  );
}
