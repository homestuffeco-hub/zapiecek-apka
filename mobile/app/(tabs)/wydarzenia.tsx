import { router, useLocalSearchParams } from 'expo-router';
import { textOf, useConfig } from '@/src/app-config';
import { FeatureOff, useFeatureOn } from '@/src/config-ui';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAvailability } from '@/src/availability';
import { refreshed } from '@/src/backend';
import { bookLabel, RULES_LINK, RULES_MISSING } from '@/src/booking-terms';
import { BookingTerms } from '@/src/booking-terms-ui';
import { notifyBooked } from '@/src/calendar-link';
import { formatPrice } from '@/src/catalog';
import { cancelText } from '@/src/massage-rules';
import { needAccount } from '@/src/need-account';
import { plural } from '@/src/plural';
import { PassToggle, useBestPass } from '@/src/pass-ui';
import { CoverImage, PhotoGallery } from '@/src/photo-gallery';
import { offerVoucherAfterBooking } from '@/src/voucher-pay';
import { earlyPassOk } from '@/src/early-use';
import { leftText as passLeft, loadMyPasses } from '@/src/passes';
import { nearestClosure, useClosures } from '@/src/closures';
import { ClosureBanner } from '@/src/closure-ui';
import { LoadFailed, useStartLoad } from '@/src/no-connection';
import { bookEvent, joinWaitlist, leaveWaitlist, maxTickets, nextEvent, seatsNote, useSauna, type SaunaEvent } from '@/src/sauna';
import { refreshBookings, useSession } from '@/src/session';
import { setEventsNotify, useMySettings } from '@/src/settings';
import { dayOf, isoDate, timeRange } from '@/src/slots';
import { failTitle, startsAt, sureBooking } from '@/src/sure-booking';
import { C } from '@/src/theme';
import { AppSwitch, Button, Card, CheckRow, Chip, Counter, notify, st, TextLink } from '@/src/ui';

const bilety = (n: number) => `${n} ${plural(n, 'bilet', 'bilety', 'biletów')}`;
const leftText = (e: SaunaEvent) =>
  e.status === 'full' ? 'Brak miejsc' : e.status === 'started' ? 'Trwa — zapisy zamknięte' : e.status === 'private' ? 'Wydarzenie prywatne'
    : seatsNote(e) ?? `${plural(e.left, 'Został', 'Zostały', 'Zostało')} ${e.left} z ${e.capacity} ${plural(e.capacity, 'biletu', 'biletów', 'biletów')}`;

export default function EventsScreen() {
  // wyłączone przez właściciela (Panel → Funkcje aplikacji): karta zamiast listy, także z linku i powiadomienia
  return useFeatureOn('wydarzenia') ? <EventsBody /> : <FeatureOff label="Wydarzenia saunowe" />;
}

function EventsBody() {
  const { events, types, loaded } = useSauna();
  const { rules, loadedAt } = useAvailability(); // miejsca w jednej rezerwacji i zasada odwołania: Panel, Przerwy i godziny
  const { eventMaxSeats } = rules;
  const cfg = useConfig();
  const T = (key: string) => textOf(cfg, key);
  const session = useSession();
  const start = useStartLoad();
  // zamknięcie sauny albo całego obiektu (0073), trwające albo w ciągu 14 dni — komunikat pod nagłówkiem
  const closing = nearestClosure(useClosures(), 'sauna', new Date(), 14);
  const [filter, setFilter] = useState('all');
  const [openId, setOpenId] = useState<string | null>(null);
  const [seats, setSeats] = useState(1);
  const [wait, setWait] = useState({ id: '', seats: 1 }); // na ile miejsc zapis na listę oczekujących tego wydarzenia; przy każdym innym 1
  const [healthOk, setHealthOk] = useState(false);
  const [saving, setSaving] = useState(false);
  const [payPass, setPayPass] = useState(true);
  const settings = useMySettings(); // domyślnie włączone (decyzja właściciela); zalogowany — zapis w bazie
  const usedTypes = types.filter((t) => events.some((e) => e.typeId === t.id));
  const shown = events.filter((e) => filter === 'all' || e.typeId === filter);
  const openEvent = events.find((e) => e.id === openId) ?? null;
  const cancelRule = session.mode === 'demo' || loadedAt ? cancelText(rules, openEvent?.start) : ''; // dopiero po wczytaniu zasad właściciela, nigdy z domyślnych
  const openSeats = openEvent ? Math.min(seats, maxTickets(openEvent, eventMaxSeats)) : 1;
  const evPass = useBestPass(openEvent ? { serviceId: openEvent.typeId, entries: openSeats, day: isoDate(openEvent.start) } : null);

  // wejście „do najbliższego wydarzenia” (ekran Sauna, karta na Start, starsze linki): rozwiń je i przewiń do niego
  const { najblizsze } = useLocalSearchParams<{ najblizsze?: string }>();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const tops = useRef<Record<string, number>>({});
  const entered = useRef<string | undefined>(undefined);
  const nearestId = nextEvent(events)?.id ?? null;
  useEffect(() => {
    if (!najblizsze || !nearestId || entered.current === najblizsze) return;
    entered.current = najblizsze;
    setFilter('all'); setOpenId(nearestId); setSeats(1); setHealthOk(false);
    // karty przed najbliższym (np. trwające wydarzenie) — dopiero po ułożeniu ekranu znamy jego miejsce
    const t = setTimeout(() => scroll.current?.scrollTo({ y: Math.max(0, (tops.current[nearestId] ?? 0) - 12), animated: true }), 250);
    return () => clearTimeout(t);
  }, [najblizsze, nearestId]);

  const needLogin = () => needAccount('Żeby zarezerwować bilet, zaloguj się albo załóż konto — zajmie to minutę.');
  const book = async (e: SaunaEvent) => {
    const n = Math.min(seats, maxTickets(e, eventMaxSeats));
    const tooMany = () => notify('Nie ma już tylu miejsc', 'Wybierz mniej biletów albo zadzwoń do nas.');
    if (cfg.bookingForm.eventHealthOn && !healthOk) return notify(...RULES_MISSING);
    if (needLogin()) return;
    if (n > e.left) return tooMany();
    setSaving(true);
    try {
      const usePass = payPass && evPass ? evPass : null;
      if (usePass && !await earlyPassOk(usePass, isoDate(e.start))) return;
      const bookingId = await sureBooking(() => bookEvent(e.id, n, usePass?.id ?? null),
        (b) => b.kind === 'wydarzenie' && startsAt(b, e.start) && b.seats === n && (!b.serviceId || b.serviceId === e.typeId), (b) => b.id);
      await refreshBookings();
      if (usePass) await refreshed(loadMyPasses(true));
      setOpenId(null); setSeats(1);
      notifyBooked('Masz bilet', `${e.title}\n${timeRange(e.start, e.end)} · ${bilety(n)}${!usePass && e.price != null ? ` · ${formatPrice(e.price * n)}` : ''}\n\nRezerwację znajdziesz w zakładce Konto. ${usePass
        ? `Opłacone karnetem — na karnecie ${passLeft(usePass.left - n)}.` : 'Płatność na miejscu.'}`, [bookingId]);
      if (!usePass) await offerVoucherAfterBooking(bookingId, { serviceId: e.typeId, seats: n, day: isoDate(e.start) });
    } catch (err) {
      // baza odpowiada „Wolnych miejsc: 3.” — przy ukrytej liczbie klient jej nie zobaczy
      if (e.hideSeats && /Wolnych miejsc/.test((err as Error).message)) tooMany();
      else notify(failTitle(err), (err as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const waitlist = async (e: SaunaEvent) => {
    if (needLogin()) return;
    try {
      if (e.meWaiting) { await leaveWaitlist(e.id); notify('Wypisano z listy oczekujących'); }
      else {
        const n = wait.id === e.id ? wait.seats : 1;
        await joinWaitlist(e.id, n);
        setWait({ id: '', seats: 1 });
        notify('Jesteś na liście oczekujących', n === 1 ? 'Gdy zwolni się miejsce, damy znać.' : `Damy znać, gdy zwolni się tyle miejsc naraz: ${n}.`);
      }
    } catch (err) {
      notify('Nie udało się', (err as Error).message);
    }
  };

  return (
    <SafeAreaView style={st.screen} edges={['top']}>
      <ScrollView ref={scroll} contentContainerStyle={st.content}>
        <Text style={st.h1}>{T('wydarzenia.title')}</Text>
        <Text style={st.muted}>{T('wydarzenia.intro')}</Text>
        {closing ? <ClosureBanner closure={closing} /> : null}
        {usedTypes.length > 1 ? (
          <View style={st.wrap}>
            <Chip label="Wszystkie" selected={filter === 'all'} onPress={() => setFilter('all')} />
            {usedTypes.map((t) => <Chip key={t.id} label={t.name} selected={filter === t.id} onPress={() => setFilter(t.id)} />)}
          </View>
        ) : null}

        {!shown.length ? (!loaded && start.error ? <LoadFailed why={start.error} again={start.again} /> : (
          <Card>
            <Text style={st.body}>{loaded ? 'Wkrótce nowe wydarzenia.' : 'Wczytuję…'}</Text>
            <Text style={st.muted}>Włącz powiadomienia poniżej — damy znać, gdy ruszą zapisy.</Text>
          </Card>
        )) : null}

        {shown.map((e) => {
          const d = dayOf(isoDate(e.start));
          const open = openId === e.id;
          const max = maxTickets(e, eventMaxSeats);
          const noPrice = !(evPass && payPass) && e.price == null;
          return (
            <View key={e.id} onLayout={(ev) => { tops.current[e.id] = ev.nativeEvent.layout.y; }}>
            <Card>
              <View style={{ flexDirection: 'row', gap: 12 }}>
                <View style={{ minWidth: 52, minHeight: 56, padding: 6, borderRadius: 12, backgroundColor: C.line, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ color: C.text, fontSize: 18, fontWeight: '800' }}>{d.num}</Text>
                  <Text style={[st.muted, { fontSize: 11, textTransform: 'uppercase' }]}>{d.mon}</Text>
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={st.label}>{e.type} · {d.dow} {timeRange(e.start, e.end)}</Text>
                  <Text style={st.h2}>{e.title}</Text>
                </View>
              </View>
              {e.photos.length ? (open ? <PhotoGallery photos={e.photos} /> : <CoverImage photos={e.photos} height={140} />) : null}
              {e.description ? <Text style={st.muted} numberOfLines={open ? undefined : 2}>{e.description}</Text> : null}
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                <Text style={{ color: e.status === 'open' ? C.text : C.danger, fontWeight: '700', flex: 1 }}>{leftText(e)}</Text>
                <Text style={{ color: C.text, fontWeight: '800' }}>{formatPrice(e.price ?? null)}</Text>
              </View>
              {e.mine > 0 ? <Text style={{ color: C.accent, fontWeight: '700' }}>Masz {bilety(e.mine)} — szczegóły w zakładce Konto.</Text> : null}

              {e.status === 'open' && !open ? (
                <Button label="Zarezerwuj bilet" onPress={() => { setOpenId(e.id); setSeats(1); setHealthOk(false); }} />
              ) : null}
              {e.status === 'open' && open ? (
                <View style={{ gap: 8 }}>
                  <Counter label="Liczba biletów" value={Math.min(seats, max)} min={1} max={max} onChange={setSeats} />
                  {cfg.bookingForm.eventHealthOn ? (
                    <>
                      <CheckRow label={cfg.bookingForm.eventHealthText} checked={healthOk} onToggle={() => setHealthOk(!healthOk)} />
                      <TextLink label={RULES_LINK} onPress={() => router.push('/wiedza')} />
                    </>
                  ) : null}
                  <PassToggle pass={evPass} on={payPass} onChange={setPayPass} entries={openSeats} start={e.start} />
                  {cancelRule && !noPrice ? <Text style={st.muted}>{cancelRule}</Text> : null}
                  <BookingTerms noPrice={noPrice} />
                  <Button label={saving ? 'Rezerwuję…' : bookLabel({ price: e.price == null ? null : e.price * Math.min(seats, max), pass: !!(evPass && payPass) })}
                    style={(cfg.bookingForm.eventHealthOn && !healthOk) || saving ? { opacity: 0.5 } : undefined} onPress={saving ? undefined : () => book(e)} />
                  <Button label="Anuluj" variant="ghost" onPress={() => { setOpenId(null); setSeats(1); }} />
                </View>
              ) : null}
              {e.status === 'full' && !e.meWaiting ? (
                <Counter label="Na ile miejsc czekasz" value={wait.id === e.id ? wait.seats : 1} min={1} max={Math.min(eventMaxSeats, 20, e.capacity || 20)} onChange={(n) => setWait({ id: e.id, seats: n })} />
              ) : null}
              {e.status === 'full' ? (
                <Button label={e.meWaiting ? 'Wypisz mnie z listy oczekujących' : 'Lista oczekujących'} variant={e.meWaiting ? 'ghost' : 'primary'}
                  onPress={() => waitlist(e)} />
              ) : null}
            </Card>
            </View>
          );
        })}

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Text style={[st.muted, { flex: 1 }]}>Powiadom mnie o nowych wydarzeniach</Text>
          <AppSwitch value={settings.events} label="Powiadomienia o wydarzeniach"
            onChange={(v) => { setEventsNotify(v).catch((err) => notify('Nie udało się zapisać', (err as Error).message)); }} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
