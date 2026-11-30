import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { A, act, AdminSwitch, as, Btn, Card, Field, Label, ModeBadge, OwnerGate, Row, Stepper, ToggleRow } from '@/src/admin-ui';
import { notify } from '@/src/ui';
import { money, useVouchers, voucherAdmin, type VoucherSettings } from '@/src/vouchers';

// Oferta bonów (co klient może kupić) i ustawienia: ważność, dowolna kwota, dane do przelewu, regulamin.
export default function VoucherOffersScreen() {
  return <OwnerGate title="Oferta bonów"><VoucherOffers /></OwnerGate>;
}

type Draft = { validMonths: number; onlineOrders: boolean; customAmount: boolean; minAmount: string; maxAmount: string; transferName: string; transferAccount: string; terms: string };
const toDraft = (s: VoucherSettings): Draft => ({
  validMonths: s.validMonths, onlineOrders: s.onlineOrders, customAmount: s.customAmount, minAmount: String(s.minAmount), maxAmount: String(s.maxAmount),
  transferName: s.transferName ?? '', transferAccount: s.transferAccount ?? '', terms: s.terms,
});

function VoucherOffers() {
  const { adminOffers, settings } = useVouchers();
  const [d, setD] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useFocusEffect(useCallback(() => { voucherAdmin.offers().catch((e) => setError((e as Error).message)); }, []));
  const draft = d ?? (settings ? toDraft(settings) : null);
  const edit = (id: string) => router.push({ pathname: '/admin/bon-rodzaj', params: { id } });
  const save = async () => {
    if (!draft) return;
    const min = Number(draft.minAmount), max = Number(draft.maxAmount);
    if (!Number.isInteger(min) || !Number.isInteger(max)) return notify('Popraw kwoty', 'Najmniejsza i największa kwota — pełne złote.');
    setBusy(true);
    try {
      await voucherAdmin.saveSettings({ validMonths: draft.validMonths, onlineOrders: draft.onlineOrders, customAmount: draft.customAmount,
        minAmount: min, maxAmount: max, transferName: draft.transferName, transferAccount: draft.transferAccount, terms: draft.terms });
      setD(null);
      notify('Zapisano', 'Klienci od razu widzą nowe ustawienia.');
    } catch (e) {
      notify('Nie udało się zapisać', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: 'Oferta bonów', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Text style={as.h1}>Bony w ofercie</Text>
        <Text style={as.hint}>To widzi klient w aplikacji (Rezerwuj → Bon podarunkowy). Przełącznik chowa bon, strzałki zmieniają kolejność.</Text>
        {error ? <Text style={{ color: A.danger }}>{error}</Text> : null}
        {adminOffers.map((o, i) => (
          <Card key={o.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10 }}>
            <Pressable accessibilityRole="button" accessibilityLabel={`Edytuj bon ${o.title}`} onPress={() => edit(o.id)} style={{ flex: 1, gap: 2 }}>
              <Text style={as.hint}>{o.kind === 'amount' ? 'Na kwotę' : 'Na usługę'}{o.people > 1 ? ` · ${o.people} os.` : ''} · ważny {o.validMonths} mies.</Text>
              <Text style={[as.body, { fontWeight: '700' }]}>{o.title}</Text>
              <Text style={as.hint}>{money(o.price)}</Text>
            </Pressable>
            <View style={{ gap: 2 }}>
              <Btn kind="link" label="↑" onPress={i > 0 ? () => act(voucherAdmin.moveOffer(o.id, -1)) : undefined} disabled={i === 0} />
              <Btn kind="link" label="↓" onPress={i < adminOffers.length - 1 ? () => act(voucherAdmin.moveOffer(o.id, 1)) : undefined} disabled={i === adminOffers.length - 1} />
            </View>
            <AdminSwitch value={o.visible} label={`${o.title} w sklepie`} onChange={(v) => act(voucherAdmin.setOfferVisible(o.id, v))} />
          </Card>
        ))}
        <Btn label="+ Dodaj bon do oferty" kind="secondary" onPress={() => edit('new')} />

        {draft ? (
          <Card>
            <Text style={as.h2}>Ustawienia</Text>
            <Row right={<Stepper value={draft.validMonths} onChange={(x) => setD({ ...draft, validMonths: x })} step={1} min={1} max={36} format={(x) => `${x} mies.`} compact label="Ważność bonu" />}>
              <Label hint="Liczona od dnia płatności. Bon może mieć też własną.">Ważność bonu</Label>
            </Row>
            <ToggleRow label="Zamawianie w aplikacji" hint="Wyłącz, gdy bony sprzedajesz tylko na miejscu" value={draft.onlineOrders} onChange={(x) => setD({ ...draft, onlineOrders: x })} />
            <ToggleRow label="Dowolna kwota" hint="Klient sam wpisuje kwotę bonu" value={draft.customAmount} onChange={(x) => setD({ ...draft, customAmount: x })} />
            {draft.customAmount ? (
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}><Field label="Od (zł)" value={draft.minAmount} onChangeText={(x) => setD({ ...draft, minAmount: x })} keyboardType="number-pad" /></View>
                <View style={{ flex: 1 }}><Field label="Do (zł)" value={draft.maxAmount} onChangeText={(x) => setD({ ...draft, maxAmount: x })} keyboardType="number-pad" /></View>
              </View>
            ) : null}
            <Label hint="Bez numeru konta klienci płacą tylko na miejscu.">Płatność przelewem</Label>
            <Field label="Odbiorca przelewu" value={draft.transferName} onChangeText={(x) => setD({ ...draft, transferName: x })} max={120} placeholder="np. Sauna Zapiecek Paweł Kowalski" />
            <Field label="Numer konta" hint="26 cyfr — sprawdzimy, czy nie ma literówki" value={draft.transferAccount} onChangeText={(x) => setD({ ...draft, transferAccount: x })}
              keyboardType="number-pad" placeholder="PL00 0000 0000 0000 0000 0000 0000" />
            <Field label="Regulamin bonu" hint="Widzi go klient przy zamawianiu. Puste = tekst domyślny." value={draft.terms} onChangeText={(x) => setD({ ...draft, terms: x })} max={2000} multiline />
            <Btn label={busy ? 'Zapisuję…' : 'Zapisz ustawienia'} onPress={busy ? undefined : save} />
          </Card>
        ) : null}
      </ScrollView>
    </View>
  );
}
