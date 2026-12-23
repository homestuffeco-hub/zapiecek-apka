import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { BuyInfo, orderLabel, payNewOrder, payNote, PayPicker, termsMissing, usePay } from '@/src/pay-ui';
import { useSession } from '@/src/session';
import { C } from '@/src/theme';
import { Button, Card, notify, st } from '@/src/ui';
import { loadShop, money, orderVoucher, packageLine, useVouchers, voucherAt, voucherFor, type Voucher } from '@/src/vouchers';

const input = { minHeight: 48, borderWidth: 1, borderColor: C.line, borderRadius: 12, paddingHorizontal: 12, color: C.text, backgroundColor: C.bg, fontSize: 16 } as const;

// Zamówienie bonu: dla kogo, od kogo, życzenia, sposób płatności. Kod pojawi się po opłaceniu.
export default function OrderVoucherScreen() {
  const { offer } = useLocalSearchParams<{ offer: string }>();
  const s = useSession();
  const { offers, shop } = useVouchers();
  const o = offers.find((x) => x.id === offer) ?? null;
  const custom = offer === 'kwota';
  const at = (o && voucherAt(o)) ?? 'u masażysty';
  const [amount, setAmount] = useState('');
  const [recipientName, setRecipient] = useState('');
  const [fromName, setFrom] = useState('');
  const [message, setMessage] = useState('');
  const pay = usePay({ online: shop?.payOnline ?? [], transfer: !!shop?.transfer, onsiteOnly: !!o?.therapistId }); // a therapist's voucher is paid on site only
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Voucher | null>(null);
  useEffect(() => { if (!shop) loadShop().catch(() => {}); }, [shop]);
  const header = <Stack.Screen options={{ title: 'Zamów bon', headerStyle: { backgroundColor: C.bg }, headerTintColor: C.text }} />;

  if (done) {
    const t = done.transfer;
    return (
      <View style={st.screen}>
        {header}
        <ScrollView contentContainerStyle={st.content}>
          <Card style={{ borderColor: C.accent }}>
            <Text style={st.label}>Zamówienie przyjęte · nr {done.number}</Text>
            <Text style={st.h2}>Dziękujemy! 🎁</Text>
            <Text style={st.body}>{done.title}{done.recipientName ? ` dla: ${done.recipientName}` : ''} — {money(done.value)}.</Text>
          </Card>
          {t ? (
            <Card>
              <Text style={st.label}>Dane do przelewu</Text>
              <Text style={st.muted}>Odbiorca</Text>
              <Text selectable style={st.body}>{t.name}</Text>
              <Text style={st.muted}>Numer konta</Text>
              <Text selectable style={[st.body, { fontWeight: '700' }]}>{t.account}</Text>
              <Text style={st.muted}>Tytuł przelewu</Text>
              <Text selectable style={[st.body, { fontWeight: '700' }]}>{t.title}</Text>
              <Text style={st.muted}>Kwota</Text>
              <Text style={[st.body, { fontWeight: '700' }]}>{money(t.amount)}</Text>
              <Text style={st.muted}>Gdy przelew dotrze, bon z kodem pojawi się w aplikacji i dostaniesz powiadomienie. Zwykle w ciągu 1–2 dni roboczych.</Text>
            </Card>
          ) : (
            <Card>
              <Text style={st.body}>{done.therapistId ? `Zapłać na miejscu ${voucherAt(done) ?? 'u masażysty'}` : 'Zapłać przy najbliższej wizycie w Zapiecku'} (gotówka, karta albo BLIK). Od razu po opłaceniu bon z kodem pojawi się w aplikacji.</Text>
            </Card>
          )}
          <Button label="Moje bony" onPress={() => (router.canGoBack() ? router.back() : router.replace('/bony'))} />
        </ScrollView>
      </View>
    );
  }

  if (!o && !custom) {
    return <View style={[st.screen, st.content]}>{header}<Text style={st.body}>{offers.length ? 'Tego bonu nie ma już w ofercie.' : 'Wczytuję…'}</Text></View>;
  }

  const price = o ? o.price : Number(amount.replace(',', '.')) || 0;
  const submit = async () => {
    if (s.mode === 'live' && !s.me) {
      notify('Zaloguj się', 'Bon zamówisz po zalogowaniu — wtedy pokażemy Ci go w aplikacji z kodem i przypomnimy o płatności.');
      router.push('/konto');
      return;
    }
    if (custom && !amount.trim()) return notify('Wpisz kwotę bonu');
    if (termsMissing(pay)) return;
    setBusy(true);
    try {
      const v = await orderVoucher({ offerId: o?.id ?? null, amount, recipientName, fromName, message, payChoice: pay.choice });
      if (pay.choice === 'online') await payNewOrder('voucher', v.id, pay); else setDone(v);
    } catch (e) {
      notify('Nie udało się zamówić', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={st.screen}>
      {header}
      <ScrollView contentContainerStyle={st.content} keyboardShouldPersistTaps="handled">
        <Card>
          <Text style={st.label}>Bon podarunkowy</Text>
          <Text style={st.h2}>{o ? o.title : 'Bon na wybraną kwotę'}</Text>
          {o?.therapistId ? <Text style={[st.body, { color: C.accent, fontWeight: '700' }]}>{at}</Text> : null}
          <Text style={st.body}>{voucherFor(o)}</Text>
          {o?.evening ? <Text style={st.body}>W cenie: {packageLine(o)}</Text> : null}
          {o?.description ? <Text style={st.muted}>{o.description}</Text> : null}
          {custom ? (
            <>
              <Text style={st.muted}>Kwota od {money(shop?.minAmount ?? 50)} do {money(shop?.maxAmount ?? 2000)}</Text>
              <TextInput value={amount} onChangeText={setAmount} keyboardType="number-pad" placeholder="np. 250" placeholderTextColor="#8A7B6E"
                style={input} accessibilityLabel="Kwota bonu" />
            </>
          ) : null}
          <Text style={st.muted}>Ważny {o?.validMonths ?? shop?.validMonths ?? 6} miesięcy od opłacenia</Text>
        </Card>

        <Text style={st.section}>Na bonie (możesz pominąć)</Text>
        <TextInput value={recipientName} onChangeText={setRecipient} placeholder="Dla kogo, np. Kasia" placeholderTextColor="#8A7B6E" maxLength={60}
          style={input} accessibilityLabel="Dla kogo" />
        <TextInput value={fromName} onChangeText={setFrom} placeholder="Od kogo, np. Tomek" placeholderTextColor="#8A7B6E" maxLength={60}
          style={input} accessibilityLabel="Od kogo" />
        <TextInput value={message} onChangeText={setMessage} placeholder="Życzenia, np. Wszystkiego najlepszego!" placeholderTextColor="#8A7B6E" maxLength={200}
          multiline style={[input, { minHeight: 80, paddingTop: 12, textAlignVertical: 'top' }]} accessibilityLabel="Życzenia" />

        <Text style={st.section}>Płatność</Text>
        {o?.therapistId ? <Text style={st.body}>Płatność na miejscu {at}.</Text> : <PayPicker pay={pay} />}
        <Text style={st.muted}>{pay.choice === 'online' ? payNote(pay, 'Bon z kodem', shop?.payHours)
          : pay.choice === 'transfer'
          ? 'Po zamówieniu pokażemy dane do przelewu. Bon z kodem dostaniesz, gdy przelew dotrze.'
          : o?.therapistId ? 'Gotówka, karta albo BLIK. Kod dostaniesz od razu po opłaceniu.'
          : 'Zapłacisz w Zapiecku gotówką, kartą albo BLIK-iem. Kod bonu dostaniesz od razu po opłaceniu.'}</Text>
        {o?.therapistId ? <Text style={st.body}>Ten bon wykorzystasz tylko przy masażu {at}.{shop?.terms ? ' Poza tym obowiązują zasady bonów Zapiecka:' : ''}</Text> : null}
        {shop?.terms ? <Text style={st.muted}>{shop.terms}</Text> : null}
        <Card><BuyInfo pay={pay} /></Card>

        <Button label={busy ? 'Chwileczkę…' : orderLabel(pay, price, 'Zamawiam')} onPress={busy ? undefined : submit} />
      </ScrollView>
    </View>
  );
}
