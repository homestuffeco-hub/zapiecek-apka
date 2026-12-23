import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Platform, ScrollView, Text, View } from 'react-native';
import { PayInProgress, PayOrder } from '@/src/pay-ui';
import { useSession } from '@/src/session';
import { C } from '@/src/theme';
import { Button, Card, confirmAsk, notify, st } from '@/src/ui';
import { printVoucher, shareVoucherPdf, shareVoucherWhatsApp, VoucherCard } from '@/src/voucher-ui';
import { useCatalog } from '@/src/catalog';
import { cancelMyOrder, loadMyVouchers, loadShop, massageParams, money, plDate, useVouchers, voucherAt } from '@/src/vouchers';

// Mój bon: karta z kodem, wysyłka (PDF / WhatsApp), druk, historia wykorzystania, dane do przelewu.
export default function MyVoucherScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const s = useSession();
  const { mine, mineLoaded, shop } = useVouchers();
  const v = mine.find((x) => x.id === id) ?? null;
  const [busy, setBusy] = useState(false);
  // a voucher for one length of a massage that has several: the booking screen opens on the first length, so say which one to pick
  const lengths = useCatalog().services.find((x) => x.id === v?.serviceId)?.variants ?? [];
  const minutes = lengths.length > 1 ? lengths.find((x) => x.id === v?.variantId)?.minutes : undefined;
  // dopiero gdy wiadomo, kto jest zalogowany: inaczej ekran przez chwilę twierdzi „Nie ma takiego bonu”
  useEffect(() => { if (s.ready && !mineLoaded) loadMyVouchers(!!s.me).catch(() => {}); }, [s.ready, mineLoaded, s.me?.id]);
  // zapłata mogła dojść, gdy ekran leżał pod spodem albo aplikacja była w tle
  const pending = v?.state === 'pending';
  useFocusEffect(useCallback(() => {
    if (!pending) return;
    const load = () => { loadMyVouchers(true).catch(() => {}); loadShop().catch(() => {}); };
    load();
    const sub = AppState.addEventListener('change', (x) => { if (x === 'active') load(); });
    return () => sub.remove();
  }, [pending]));
  const header = <Stack.Screen options={{ title: 'Bon podarunkowy', headerStyle: { backgroundColor: C.bg }, headerTintColor: C.text }} />;
  if (!v) return <View style={[st.screen, st.content]}>{header}<Text style={st.body}>{mineLoaded ? 'Nie ma takiego bonu.' : 'Wczytuję…'}</Text></View>;

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try { await fn(); } catch (e) { notify('Nie udało się', (e as Error).message); } finally { setBusy(false); }
  };
  const used = v.redemptions.filter((r) => !r.undone);
  const t = v.transfer;

  return (
    <View style={st.screen}>
      {header}
      <ScrollView contentContainerStyle={st.content}>
        <VoucherCard v={v} />

        {v.state === 'pending' ? (
          <Card style={{ borderColor: C.accent }}>
            <Text style={st.label}>Czeka na płatność · zamówienie nr {v.number}</Text>
            {t ? (
              <>
                <Text style={st.body}>Przelej {money(t.amount)}:</Text>
                <Text selectable style={st.body}>{t.name}</Text>
                <Text selectable style={[st.body, { fontWeight: '700' }]}>{t.account}</Text>
                <Text selectable style={st.body}>Tytuł: <Text style={{ fontWeight: '700' }}>{t.title}</Text></Text>
                <Text style={st.muted}>Gdy przelew dotrze, pokażemy tu kod i wyślemy powiadomienie.</Text>
              </>
            ) : v.payment ? null : v.payChoice === 'online' ? (
              <Text style={st.body}>Dokończ płatność. Kod bonu pojawi się tu, gdy bank potwierdzi wpłatę, zwykle w kilka minut.</Text>
            ) : (
              <Text style={st.body}>{v.therapistId ? `Zapłać na miejscu ${voucherAt(v) ?? 'u masażysty'}` : 'Zapłać przy wizycie w Zapiecku'} — od razu po opłaceniu zobaczysz tu kod bonu.</Text>
            )}
            {v.payment ? null : <Button label="Anuluj zamówienie" variant="ghost" onPress={busy ? undefined : () => confirmAsk('Anulować zamówienie?', `${v.title} (nr ${v.number})`, 'Zatwierdź anulowanie',
              () => run(async () => { await cancelMyOrder(v.id); notify('Zamówienie anulowane'); router.back(); }))} />}
          </Card>
        ) : null}
        {v.state === 'pending' && v.payment ? <PayInProgress payment={v.payment} /> : null}
        {v.state === 'pending' && !v.payment && !v.therapistId ? (
          <PayOrder kind="voucher" item={{ ...v, amount: v.value }} online={shop?.payOnline ?? []} hours={shop?.payHours ?? null} onChanged={() => loadMyVouchers(true)} />
        ) : null}

        {v.state === 'active' ? (
          <>
            <Card>
              <Text style={st.label}>Podaruj bon</Text>
              <Text style={st.muted}>Wyślij obdarowanemu bon w PDF albo wiadomość z kodem. Możesz też wydrukować go do koperty.</Text>
              <Button label={Platform.OS === 'web' ? 'Drukuj albo zapisz PDF' : 'Wyślij bon (PDF)'} onPress={busy ? undefined : () => run(() => shareVoucherPdf(v))} />
              <Button label="Wyślij kod na WhatsApp" variant="ghost" onPress={() => run(() => shareVoucherWhatsApp(v))} />
              {Platform.OS !== 'web' ? <Button label="Drukuj" variant="ghost" onPress={busy ? undefined : () => run(() => printVoucher(v))} /> : null}
            </Card>
            <Card>
              <Text style={st.label}>Wykorzystaj bon</Text>
              <Text style={st.muted}>{v.evening ? 'Zapłać tym bonem przy rezerwacji masażu — wejście na saunę tego dnia jest w cenie.' : v.therapistId ? 'Zarezerwuj termin i zapłać bonem w aplikacji albo pokaż kod na miejscu.' : 'Zarezerwuj termin i pokaż kod w recepcji.'} {v.kind === 'amount' ? 'Bon na kwotę możesz dzielić na kilka wizyt.' : ''}</Text>
              {v.therapistId ? (
                <>
                  <Text style={st.body}>Ten bon wykorzystasz tylko przy masażu {voucherAt(v) ?? 'u tej osoby'}.{minutes ? ` Przy rezerwacji wybierz czas: ${minutes} min.` : ''}</Text>
                  <Button label="Wykorzystaj" onPress={() => router.push({ pathname: '/masaz', params: massageParams(v) })} />
                </>
              ) : (
                <>
                  {v.evening && minutes ? <Text style={st.body}>Przy rezerwacji wybierz czas: {minutes} min.</Text> : null}
                  <View style={st.row}>
                    <Button label="Masaż" style={{ flex: 1 }} onPress={() => router.push(v.evening ? { pathname: '/masaz', params: massageParams(v) } : '/masaz')} />
                    {v.evening ? null : <Button label="Wydarzenia" style={{ flex: 1 }} onPress={() => router.push('/wydarzenia')} />}
                  </View>
                </>
              )}
            </Card>
          </>
        ) : null}

        {v.state === 'expired' ? (
          <Card><Text style={st.body}>Ten bon był ważny do {plDate(v.validUntil)}. Zadzwoń do nas — porozmawiamy, co da się zrobić.</Text></Card>
        ) : null}
        {v.state === 'cancelled' ? <Card><Text style={st.body}>Bon anulowany{v.cancelReason ? `: ${v.cancelReason}` : ''}.</Text></Card> : null}

        {used.length ? (
          <Card>
            <Text style={st.label}>Wykorzystanie</Text>
            {used.map((r) => (
              <Text key={r.id} style={st.body}>{r.at.slice(8, 10)}.{r.at.slice(5, 7)}.{r.at.slice(0, 4)} · {r.amount == null ? 'w całości' : money(r.amount)}</Text>
            ))}
            {v.kind === 'amount' ? <Text style={st.muted}>Zostało {money(v.balance)} z {money(v.value)}</Text> : null}
          </Card>
        ) : null}
        <Text style={st.muted}>{v.mine === 'received' ? 'Bon dodany do Twojego konta kodem.' : v.mine === 'both' ? 'Kupiony przez Ciebie i dodany do Twojego konta.' : 'Kupiony przez Ciebie.'}</Text>
      </ScrollView>
    </View>
  );
}
