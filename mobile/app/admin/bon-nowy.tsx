import { router, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { A, as, Btn, Card, DeskGate, Field, Label, ModeBadge, Pill, Row, Stepper, ToggleRow, BottomBar } from '@/src/admin-ui';
import { moneyFromText } from '@/src/number-text';
import { failTitle, newSaver } from '@/src/request-id';
import { HEALTH_HINT } from '@/src/remarks';
import { useSession } from '@/src/session';
import { notify } from '@/src/ui';
import { money, PAID_WITH, useVouchers, voucherAdmin, voucherAt, type PaidWith, type VoucherKind } from '@/src/vouchers';

const METHODS: PaidWith[] = ['cash', 'card', 'blik', 'transfer', 'other'];

// Sprzedaż bonu w recepcji albo przez telefon. Po zapisaniu — karta bonu do pokazania, wysłania albo druku.
// Recepcja (0094): bon z oferty albo na kwotę w granicach z ustawień; własna nazwa, usługa i ważność tylko u właściciela.
export default function SellVoucherScreen() {
  return <DeskGate title="Sprzedaj bon"><SellVoucher /></DeskGate>;
}

function SellVoucher() {
  const owner = useSession().isOwner;
  const { adminOffers, settings } = useVouchers();
  const [offersError, setOffersError] = useState<string | null>(null);
  useEffect(() => { voucherAdmin.offers().catch((e) => setOffersError((e as Error).message)); }, []);
  const offers = adminOffers.filter((o) => o.visible);
  const [offerId, setOfferId] = useState<string | null>(null);
  const [custom, setCustom] = useState(false);
  const [kind, setKind] = useState<VoucherKind>('amount');
  const [value, setValue] = useState('');
  const [title, setTitle] = useState('');
  const [recipientName, setRecipient] = useState('');
  const [fromName, setFrom] = useState('');
  const [message, setMessage] = useState('');
  const [buyerName, setBuyer] = useState('');
  const [buyerPhone, setPhone] = useState('');
  const [note, setNote] = useState('');
  const [paid, setPaid] = useState(true);
  const [paidWith, setPaidWith] = useState<PaidWith>('cash');
  const [months, setMonths] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [once] = useState(newSaver);
  const offer = offers.find((o) => o.id === offerId) ?? null;
  const defMonths = offer?.validMonths ?? settings?.validMonths ?? 6;
  const m = months ?? defMonths;

  const sell = async () => {
    if (!offer && !custom) return notify('Wybierz bon', owner ? 'Z oferty albo „Inny bon”.' : 'Z oferty albo na dowolną kwotę.');
    setBusy(true);
    try {
      const sale = { offerId: offer?.id ?? null, kind, title, value, recipientName, fromName, message, buyerName, buyerPhone, note,
        paid, paidWith, validMonths: months };
      const v = await once(sale, (requestId) => voucherAdmin.sell(sale, requestId));
      router.replace({ pathname: '/admin/bon', params: { id: v.id } });
    } catch (e) {
      notify(failTitle(e), (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: 'Sprzedaj bon', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Card>
          <Label>Bon</Label>
          <View style={as.wrap}>
            {offers.map((o) => (
              <Pill key={o.id} label={[o.title, voucherAt(o), money(o.price)].filter(Boolean).join(' · ')} selected={offerId === o.id && !custom}
                onPress={() => { setOfferId(o.id); setCustom(false); setMonths(null); }} />
            ))}
            <Pill label={owner ? 'Inny bon' : 'Na dowolną kwotę'} selected={custom} onPress={() => { setCustom(true); setOfferId(null); setMonths(null); }} />
          </View>
          {offersError ? <Text style={{ color: A.danger }}>Nie udało się wczytać oferty: {offersError}</Text> : null}
          {offer?.therapist && !custom ? <Text style={as.hint}>Ten bon klient wykorzysta tylko przy masażu {voucherAt(offer)}.</Text> : null}
          {custom && !owner ? (
            <Field label="Kwota bonu (zł)" hint={settings ? `Od ${money(settings.minAmount)} do ${money(settings.maxAmount)}` : undefined} value={value} onChangeText={setValue} keyboardType="decimal-pad" placeholder="np. 250" />
          ) : null}
          {custom && owner ? (
            <>
              <View style={as.wrap}>
                <Pill label="Na kwotę" selected={kind === 'amount'} onPress={() => setKind('amount')} />
                <Pill label="Na usługę" selected={kind === 'service'} onPress={() => setKind('service')} />
              </View>
              <Field label={kind === 'amount' ? 'Kwota bonu (zł)' : 'Cena (zł)'} value={value} onChangeText={setValue} keyboardType="decimal-pad" placeholder="np. 250" />
              <Field label={kind === 'amount' ? 'Nazwa (opcjonalnie)' : 'Na co jest bon'} hint={kind === 'amount' ? 'Puste = „Bon 250 zł”' : 'np. Masaż dla dwojga'}
                value={title} onChangeText={setTitle} max={60} />
            </>
          ) : null}
        </Card>

        <Card>
          <Label hint="Pojawi się na bonie. Możesz pominąć.">Na bonie</Label>
          <Field label="Dla kogo" value={recipientName} onChangeText={setRecipient} max={60} placeholder="np. Kasia" />
          <Field label="Od kogo" value={fromName} onChangeText={setFrom} max={60} placeholder="np. Tomek" />
          <Field label="Życzenia" value={message} onChangeText={setMessage} max={200} multiline placeholder="np. Wszystkiego najlepszego!" />
        </Card>

        <Card>
          <ToggleRow label="Klient już zapłacił" hint={paid ? 'Bon od razu aktywny' : 'Bon czeka na płatność (np. zamówienie przez telefon)'} value={paid} onChange={setPaid} />
          {paid ? <View style={as.wrap}>{METHODS.map((x) => <Pill key={x} label={PAID_WITH[x]} selected={paidWith === x} onPress={() => setPaidWith(x)} />)}</View> : null}
          {owner ? (
            <Row right={<Stepper value={m} onChange={setMonths} step={1} min={1} max={36} format={(x) => `${x} mies.`} compact label="Ważność" />}>
              <Label hint="od dnia płatności">Ważność</Label>
            </Row>
          ) : <Text style={as.hint}>Ważny {m} mies. od dnia płatności</Text>}
        </Card>

        <Card>
          <Label hint="Gdyby bon zginął — znajdziesz go po imieniu albo telefonie.">Kupujący (opcjonalnie)</Label>
          <Field label="Imię i nazwisko" value={buyerName} onChangeText={setBuyer} max={80} />
          <Field label="Telefon" value={buyerPhone} onChangeText={setPhone} max={30} keyboardType="phone-pad" />
          <Field label={owner ? 'Notatka (tylko dla Ciebie)' : 'Notatka (zobaczy ją tylko właściciel)'} hint={HEALTH_HINT} value={note} onChangeText={setNote} max={500} />
        </Card>
      </ScrollView>
      <BottomBar>
        <Btn label={busy ? 'Chwileczkę…' : `Sprzedaj${offer ? ` · ${money(offer.price)}` : custom && value ? ` · ${money(moneyFromText(value) || 0)}` : ''}`}
          onPress={busy ? undefined : sell} style={{ flex: 1 }} />
      </BottomBar>
    </View>
  );
}
