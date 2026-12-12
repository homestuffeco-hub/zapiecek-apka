import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { formatPrice } from '@/src/catalog';
import { plural } from '@/src/plural';
import { PassToggle, useBestPass } from '@/src/pass-ui';
import { offerVoucherAfterBooking } from '@/src/voucher-pay';
import { leftText, loadMyPasses } from '@/src/passes';
import { bookEvening, eventDuring, includedList, joinWaitlist, leaveWaitlist, MAX_SEATS, useSauna, type Evening } from '@/src/sauna';
import { refreshBookings, refreshIfStale, useSession } from '@/src/session';
import { dayLabel, dayOf, timeRange } from '@/src/slots';
import { C } from '@/src/theme';
import { Button, Card, CheckRow, Counter, SectionTitle, TextLink, notify, st } from '@/src/ui';

const osob = (n: number) => `${n} ${plural(n, 'osoba', 'osoby', 'osób')}`;
const chipText = (e: Evening & { event?: boolean }) =>
  e.event ? 'wydarzenie' : e.status === 'open' ? `${e.left} ${plural(e.left, 'wolne', 'wolne', 'wolnych')}`
    : ({ full: 'pełne', closed: 'nieczynne', private: 'wynajęte', past: 'zamknięte' } as const)[e.status];

// Wieczór w saunie = jedno wejście na cały wieczór z dostępem do wszystkiego.
// Wolne miejsca liczy baza (app_sauna_evenings); rezerwacja: book_sauna_evening — limit pilnuje baza.
export default function SaunaScreen() {
  const { sauna, events, loaded } = useSauna();
  // wejście na ekran: świeże wolne terminy (dane starsze niż minuta pobieramy ponownie)
  useFocusEffect(useCallback(() => { refreshIfStale(); }, []));
  const session = useSession();
  // wieczór z wydarzeniem jest zajęty (chip „wydarzenie”, bez rezerwacji)
  const evenings = (sauna?.evenings ?? []).map((e) =>
    (e.status === 'open' || e.status === 'full') && eventDuring(events, e) ? { ...e, status: 'private' as const, event: true } : { ...e, event: false });
  const [picked, setPicked] = useState<string | null>(null);
  const [people, setPeople] = useState(2);
  const [healthOk, setHealthOk] = useState(false);
  const [saving, setSaving] = useState(false);
  const [payPass, setPayPass] = useState(true);
  const firstBookable = evenings.find((e) => e.status === 'open' || e.status === 'full') ?? evenings[0];
  const ev = evenings.find((e) => e.date === picked) ?? firstBookable ?? null;
  const maxPeople = ev?.status === 'open' ? Math.max(1, Math.min(MAX_SEATS, ev.left)) : MAX_SEATS;
  const n = Math.min(people, maxPeople);
  const pass = useBestPass(sauna && ev ? { serviceId: sauna.serviceId, entries: n, day: ev.date } : null);
  const header = <Stack.Screen options={{ title: 'Wieczór w saunie', headerStyle: { backgroundColor: C.bg }, headerTintColor: C.text }} />;

  if (!sauna || !ev) {
    return (
      <View style={st.screen}>
        {header}
        <View style={st.content}>
          <Text style={st.body}>{loaded || session.ready ? 'Wieczory w saunie pojawią się tu wkrótce.' : 'Wczytuję…'}</Text>
        </View>
      </View>
    );
  }

  const day = dayOf(ev.date);
  const hours = ev.start && ev.end ? timeRange(ev.start, ev.end) : '';
  const total = ev.price != null ? ev.price * n : null;
  const needLogin = () => {
    if (session.mode === 'live' && !session.me) {
      notify('Zaloguj się', 'Żeby zarezerwować wieczór, zaloguj się albo załóż konto — zajmie to minutę.');
      router.push('/konto');
      return true;
    }
    return false;
  };

  const book = async () => {
    if (!healthOk) return notify('Potwierdź brak przeciwwskazań', 'Jeśli masz wątpliwości (serce, ciśnienie, ciąża), zapytaj lekarza albo zadzwoń do nas.');
    if (needLogin()) return;
    setSaving(true);
    try {
      const usePass = payPass && pass ? pass : null;
      const bookingId = await bookEvening(ev.date, n, usePass?.id ?? null);
      await refreshBookings();
      if (usePass) await loadMyPasses(true).catch(() => {});
      notify('Zarezerwowano', `${dayLabel(day)} · ${hours}\n${osob(n)}${!usePass && total != null ? ` · ${formatPrice(total)}` : ''}\n\n${usePass
        ? `Opłacone karnetem — na karnecie ${leftText(usePass.left - n)}.` : 'Płatność na miejscu.'} Do zobaczenia w Zapiecku!`);
      if (!usePass && sauna) await offerVoucherAfterBooking(bookingId, { serviceId: sauna.serviceId, seats: n, day: ev.date });
    } catch (e) {
      notify('Nie udało się zarezerwować', (e as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const waitlist = async () => {
    if (needLogin() || !ev.sessionId) return;
    setSaving(true);
    try {
      if (ev.meWaiting) {
        await leaveWaitlist(ev.sessionId);
        notify('Wypisano z listy oczekujących');
      } else {
        await joinWaitlist(ev.sessionId, n);
        notify('Jesteś na liście oczekujących', 'Gdy zwolni się miejsce, damy znać.');
      }
    } catch (e) {
      notify('Nie udało się', (e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={st.screen}>
      {header}
      <ScrollView contentContainerStyle={st.content}>
        <Card style={{ gap: 6 }}>
          <Text style={st.label}>Jedno wejście na cały wieczór</Text>
          <Text style={st.h2}>{hours || 'Wieczór w saunie'}</Text>
          <Text style={st.muted}>{ev.price != null ? `${formatPrice(ev.price)} za osobę` : 'Cenę podamy wkrótce'} · korzystasz ze wszystkiego:</Text>
          {includedList(sauna).map((x) => <Text key={x} style={st.body}>·  {x}</Text>)}
        </Card>

        <SectionTitle>Wybierz wieczór</SectionTitle>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {evenings.map((e) => {
            const on = e.date === ev.date;
            const d = dayOf(e.date);
            const dim = e.status !== 'open' && e.status !== 'full';
            return (
              <Pressable key={e.date} accessibilityRole="button" accessibilityLabel={`${dayLabel(d)}, ${chipText(e)}`} onPress={() => setPicked(e.date)}
                style={{ width: 62, height: 72, borderRadius: 12, alignItems: 'center', justifyContent: 'center', gap: 1,
                  backgroundColor: on ? C.accent : C.surface, opacity: dim && !on ? 0.75 : 1 }}>
                <Text style={{ fontSize: 11, color: on ? C.onAccent : C.muted }}>{d.dow}</Text>
                <Text style={{ fontSize: 18, fontWeight: '800', color: on ? C.onAccent : C.text }}>{d.num}</Text>
                <Text style={{ fontSize: 10, fontWeight: '700', color: on ? C.onAccent : e.status === 'full' ? C.danger : e.status === 'open' && e.left <= 5 ? C.accent : C.muted }}>
                  {chipText(e)}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <Card style={{ gap: 8 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={{ color: C.text, fontWeight: '800' }}>{dayLabel(day)}{hours ? ` · ${hours}` : ''}</Text>
            <Text style={{ color: ev.status === 'open' ? (ev.left <= 5 ? C.accent : C.muted) : C.danger, fontWeight: '700' }}>
              {ev.status === 'open' ? `${ev.left} ${plural(ev.left, 'wolne miejsce', 'wolne miejsca', 'wolnych miejsc')}` : chipText(ev)}
            </Text>
          </View>
          {ev.status === 'open' || ev.status === 'full' ? (
            <View style={{ height: 6, borderRadius: 3, backgroundColor: C.line }}>
              <View style={{ height: 6, borderRadius: 3, width: `${Math.min(100, (ev.taken / Math.max(1, ev.capacity)) * 100)}%`,
                backgroundColor: ev.status === 'full' ? C.danger : C.accent }} />
            </View>
          ) : null}
          {ev.status === 'closed' ? <Text style={st.muted}>Tego dnia sauna jest nieczynna. Wybierz inny wieczór.</Text> : null}
          {ev.status === 'private' ? <Text style={st.muted}>{ev.event ? 'Tego wieczoru jest wydarzenie — zapisy w zakładce Wydarzenia.' : 'Tego dnia obiekt jest wynajęty na wydarzenie prywatne.'}</Text> : null}
          {ev.status === 'past' ? <Text style={st.muted}>Zapisy przez aplikację kończą się 2 godziny przed zamknięciem. Zadzwoń — może coś się znajdzie.</Text> : null}
          {ev.mine > 0 ? <Text style={{ color: C.accent, fontWeight: '700' }}>Masz rezerwację: {osob(ev.mine)} — szczegóły w zakładce Konto.</Text> : null}
          {ev.waiting > 0 && ev.status === 'full' ? <Text style={st.muted}>Na liście oczekujących: {osob(ev.waiting)}{ev.meWaiting ? ' (w tym Ty)' : ''}</Text> : null}
        </Card>

        {ev.status === 'open' || ev.status === 'full' ? (
          <>
            <Counter label="Liczba osób" value={n} min={1} max={maxPeople} onChange={setPeople} />
            {ev.status === 'open' ? (
              <>
                <CheckRow label="Nie mam przeciwwskazań do korzystania z sauny" checked={healthOk} onToggle={() => setHealthOk(!healthOk)} />
                <TextLink label="Kiedy nie korzystać z sauny — sprawdź" onPress={() => router.push('/wiedza')} />
                <PassToggle pass={pass} on={payPass} onChange={setPayPass} entries={n} />
                <Card style={{ gap: 4 }}>
                  <Text style={st.label}>Podsumowanie</Text>
                  <Text style={st.body}>{dayLabel(day)} · {hours}</Text>
                  <Text style={st.muted}>{osob(n)}{pass && payPass ? ' · płacisz karnetem' : `${total != null ? ` · razem ${formatPrice(total)}` : ''} · płatność na miejscu`}</Text>
                </Card>
                <Button label={saving ? 'Rezerwuję…' : 'Rezerwuję'} onPress={saving ? undefined : book}
                  style={!healthOk || saving ? { opacity: 0.5 } : undefined} />
              </>
            ) : (
              <Button label={saving ? 'Chwileczkę…' : ev.meWaiting ? 'Wypisz mnie z listy oczekujących' : 'Zapisz mnie na listę oczekujących'}
                variant={ev.meWaiting ? 'ghost' : 'primary'} onPress={saving ? undefined : waitlist} />
            )}
          </>
        ) : null}

        <Pressable accessibilityRole="button" onPress={() => router.push('/zapytanie')}
          style={{ borderWidth: 1, borderStyle: 'dashed', borderColor: C.dashed, borderRadius: 14, padding: 12, flexDirection: 'row', gap: 10 }}>
          <Text style={[st.muted, { flex: 1 }]}>Cały obiekt tylko dla Was? Wieczór dla grupy lub firmy</Text>
          <Text style={{ color: C.accent, fontWeight: '700' }}>Zapytaj</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}
