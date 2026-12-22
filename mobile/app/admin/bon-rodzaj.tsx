import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { A, as, Btn, Card, Field, Label, ModeBadge, OwnerGate, Pill, Row, Stepper, ToggleRow, BottomBar } from '@/src/admin-ui';
import { offersVariant, priceFor, serviceLabel, therapistDoes, useCatalog } from '@/src/catalog';
import { useSauna } from '@/src/sauna';
import { confirmAsk, notify } from '@/src/ui';
import { money, useVouchers, voucherAdmin, type OfferDraft } from '@/src/vouchers';

// Jeden bon w ofercie: na kwotę albo na usługę (masaż z cennika, wieczór w saunie, pakiet), cena, ważność, widoczność.
export default function VoucherOfferScreen() {
  return <OwnerGate title="Bon w ofercie"><VoucherOffer /></OwnerGate>;
}

function VoucherOffer() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { adminOffers, settings } = useVouchers();
  const cat = useCatalog();
  const { sauna } = useSauna();
  const existing = adminOffers.find((o) => o.id === id) ?? null;
  const [d, setD] = useState<OfferDraft>(() => existing ? {
    id: existing.id, kind: existing.kind, title: existing.title, description: existing.description, price: String(existing.price),
    serviceId: existing.serviceId, variantId: existing.variantId, people: existing.people, validMonths: existing.ownValidity ? existing.validMonths : null,
    visible: existing.visible, providerId: existing.therapistId,
  } : { id: null, kind: 'amount', title: '', description: '', price: '', serviceId: null, variantId: null, people: 1, validMonths: null, visible: true, providerId: null });
  const [busy, setBusy] = useState(false);
  // a therapist's voucher (0082): used only with this person, so only the massages and lengths this person offers
  const provider = cat.therapists.find((t) => t.id === d.providerId) ?? null;
  const who = cat.therapists.filter((t) => t.active || t.id === d.providerId);
  const visible = cat.services.filter((s) => !s.archived && s.visible !== false);
  const massages = provider ? visible.filter((s) => therapistDoes(provider, s.id)).map((s) => ({ ...s, variants: s.variants.filter((v) => offersVariant(provider, v)) })) : visible;
  const picked = massages.find((s) => s.id === d.serviceId) ?? null;
  const isSauna = !!sauna && d.serviceId === sauna.serviceId;
  const header = <Stack.Screen options={{ title: existing ? 'Edytuj bon' : 'Nowy bon', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />;
  if (id !== 'new' && !existing) return <View style={[as.screen, as.content]}>{header}<Text style={as.hint}>Wczytuję…</Text></View>;

  // Wybór usługi podpowiada nazwę i cenę (można je zmienić).
  const pickMassage = (sid: string, vid: string) => {
    const s = massages.find((x) => x.id === sid);
    const v = s?.variants.find((x) => x.id === vid);
    setD({ ...d, serviceId: sid, variantId: vid, people: 1, title: s && v ? `${s.name} ${v.minutes} min`.slice(0, 60) : d.title, price: v && priceFor(provider, v) != null ? String(priceFor(provider, v)) : d.price });
  };
  // Another person: the massage stays only when this person does it in this length; a price still equal to the price list follows the new person.
  const pickPerson = (id: string | null) => {
    if (id === (d.providerId ?? null)) return;
    const t = cat.therapists.find((x) => x.id === id) ?? null;
    const s = visible.find((x) => x.id === d.serviceId), v = s?.variants.find((x) => x.id === d.variantId);
    if (!t || d.kind === 'amount' || (s && v && therapistDoes(t, s.id) && offersVariant(t, v))) {
      const old = v ? priceFor(provider, v) : null, next = v ? priceFor(t, v) : null;
      return setD({ ...d, providerId: id, price: old != null && next != null && Number(d.price.replace(',', '.')) === old ? String(next) : d.price });
    }
    setD({ ...d, providerId: id, serviceId: null, variantId: null, people: 1 });
  };
  const pickSauna = (people: number) => {
    if (!sauna) return;
    setD({ ...d, serviceId: sauna.serviceId, variantId: null, people, title: people === 2 ? 'Wieczór w saunie dla dwojga' : people === 1 ? 'Wieczór w saunie' : `Wieczór w saunie dla ${people} osób`,
      price: sauna.price != null ? String(sauna.price * people) : d.price });
  };
  const save = async () => {
    if (provider && d.kind === 'service' && !d.serviceId) return notify('Popraw bon', 'Wybierz masaż, na który jest bon.');
    setBusy(true);
    try {
      await voucherAdmin.saveOffer(d);
      router.back();
    } catch (e) {
      notify('Nie udało się zapisać', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const remove = () => confirmAsk('Usunąć z oferty?', 'Sprzedane już bony zostają ważne.', 'Usuń', async () => {
    try {
      const r = await voucherAdmin.deleteOffer(existing!.id);
      notify(r === 'archived' ? 'Usunięto z oferty' : 'Usunięto', r === 'archived' ? 'Ten bon był już sprzedawany — historia sprzedaży zostaje.' : undefined);
      router.back();
    } catch (e) {
      notify('Nie udało się', (e as Error).message);
    }
  });

  return (
    <View style={as.screen}>
      {header}
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Card>
          <Label>Rodzaj</Label>
          <View style={as.wrap}>
            <Pill label="Na kwotę" selected={d.kind === 'amount'} onPress={() => setD({ ...d, kind: 'amount', serviceId: null, variantId: null, people: 1 })} />
            <Pill label="Na usługę" selected={d.kind === 'service'} onPress={() => setD({ ...d, kind: 'service' })} />
          </View>
          <Text style={as.hint}>{d.kind === 'amount' ? (provider ? `Obdarowany wykorzysta kwotę na masaże u: ${provider.name}, także w częściach.` : 'Obdarowany wykorzysta kwotę na co chce, także w częściach.') : 'Konkretna usługa — wykorzystuje się w całości, bez dopłat.'}</Text>
        </Card>

        <Card>
          <Label hint="Bon masażysty działa tylko u tej osoby, klient płaci za niego na miejscu, a dukaty z zakupu trafiają do jej portfela.">U kogo</Label>
          <View style={as.wrap}>
            <Pill label="Zapiecek — u każdego" selected={!d.providerId} onPress={() => pickPerson(null)} />
            {who.map((t) => <Pill key={t.id} label={t.name} selected={d.providerId === t.id} onPress={() => pickPerson(t.id)} />)}
          </View>
        </Card>

        {d.kind === 'service' ? (
          <Card>
            <Label hint="Podpowie nazwę i cenę — możesz je potem zmienić.">Usługa</Label>
            {sauna && !provider ? (
              <View style={as.wrap}>
                {[1, 2, 4].map((n) => <Pill key={n} label={`Sauna · ${n} os.`} selected={isSauna && d.people === n} onPress={() => pickSauna(n)} />)}
              </View>
            ) : null}
            {provider && !massages.some((s) => s.variants.length) ? <Text style={as.hint}>{provider.name} nie ma teraz masaży do wyboru. Ustaw je w Panel → Masażyści.</Text> : null}
            {isSauna && sauna?.price == null ? <Text style={[as.hint, { color: A.danger }]}>Wejście na saunę nie ma jeszcze ceny — ustaw ją w Panel → Godziny pracy sauny albo wpisz cenę bonu niżej.</Text> : null}
            <View style={as.wrap}>
              {massages.flatMap((s) => s.variants.map((v) => (
                <Pill key={v.id} label={`${serviceLabel(s)} ${v.minutes} min`} selected={d.variantId === v.id} onPress={() => pickMassage(s.id, v.id)} />
              )))}
            </View>
            {picked ? <Text style={as.hint}>Wybrano: {picked.name}</Text> : null}
            <Row right={<Stepper value={d.people} onChange={(x) => setD({ ...d, people: x })} step={1} min={1} max={10} format={(x) => `${x} os.`} compact label="Liczba osób" />}>
              <Label>Dla ilu osób</Label>
            </Row>
          </Card>
        ) : null}

        <Card>
          <Field label="Nazwa" value={d.title} onChangeText={(x) => setD({ ...d, title: x })} max={60} placeholder={d.kind === 'amount' ? 'np. Bon 250 zł' : 'np. Masaż dla dwojga'} />
          <Field label="Opis" hint="Krótko: co obejmuje, dla kogo" value={d.description} onChangeText={(x) => setD({ ...d, description: x })} max={400} multiline />
          <Field label={d.kind === 'amount' ? 'Kwota bonu (zł)' : 'Cena (zł)'} value={d.price} onChangeText={(x) => setD({ ...d, price: x })} keyboardType="decimal-pad" />
          <ToggleRow label="Własna ważność" hint={`Inaczej: ${settings?.validMonths ?? 6} mies. jak w ustawieniach`} value={d.validMonths != null}
            onChange={(on) => setD({ ...d, validMonths: on ? settings?.validMonths ?? 6 : null })} />
          {d.validMonths != null ? (
            <Row right={<Stepper value={d.validMonths} onChange={(x) => setD({ ...d, validMonths: x })} step={1} min={1} max={36} format={(x) => `${x} mies.`} compact label="Ważność" />}>
              <Label>Ważność</Label>
            </Row>
          ) : null}
          <ToggleRow label="Widoczny w sklepie" value={d.visible} onChange={(x) => setD({ ...d, visible: x })} />
        </Card>
        {existing ? <Btn kind="danger" label="Usuń z oferty" onPress={remove} /> : null}
      </ScrollView>
      <BottomBar>
        <Btn label="Anuluj" kind="secondary" onPress={() => router.back()} style={{ flex: 1 }} />
        <Btn label={busy ? 'Zapisuję…' : `Zapisz${d.price ? ` · ${money(Number(d.price.replace(',', '.')) || 0)}` : ''}`} onPress={busy ? undefined : save} style={{ flex: 2 }} />
      </BottomBar>
    </View>
  );
}
