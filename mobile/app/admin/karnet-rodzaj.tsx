import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { A, as, Btn, Card, Field, Label, ModeBadge, OwnerGate, Pill, Row, Stepper, ToggleRow } from '@/src/admin-ui';
import { useCatalog } from '@/src/catalog';
import { entriesText, passAdmin, usePasses, type PassOfferDraft } from '@/src/passes';
import { useSauna } from '@/src/sauna';
import { confirmAsk, notify } from '@/src/ui';
import { money } from '@/src/vouchers';

// Karnet w ofercie: na co (sauna / masaż z czasem / rodzaj wydarzenia), ile wejść, cena, ważność, widoczność.
export default function PassOfferScreen() {
  return <OwnerGate title="Karnet w ofercie"><PassOffer /></OwnerGate>;
}

function PassOffer() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { adminOffers } = usePasses();
  const cat = useCatalog();
  const { sauna, types } = useSauna();
  const existing = adminOffers.find((o) => o.id === id) ?? null;
  const [d, setD] = useState<PassOfferDraft>(() => existing ? {
    id: existing.id, title: existing.title, description: existing.description, serviceId: existing.serviceId, variantId: existing.variantId,
    entries: existing.entries, price: String(existing.price), validMonths: existing.validMonths, visible: existing.visible,
  } : { id: null, title: '', description: '', serviceId: null, variantId: null, entries: 5, price: '', validMonths: 3, visible: true });
  const [busy, setBusy] = useState(false);
  const massages = cat.services.filter((s) => !s.archived && s.visible !== false);
  const massage = massages.find((s) => s.id === d.serviceId) ?? null;
  const header = <Stack.Screen options={{ title: existing ? 'Edytuj karnet' : 'Nowy karnet', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />;
  if (id !== 'new' && !existing) return <View style={[as.screen, as.content]}>{header}<Text style={as.hint}>Wczytuję…</Text></View>;

  // Cena pojedynczego wejścia — do podpowiedzi „5 w cenie 4”.
  const single = sauna && d.serviceId === sauna.serviceId ? sauna.price
    : massage ? (massage.variants.find((v) => v.id === d.variantId) ?? massage.variants[0])?.price ?? null
      : null;
  const title = (base: string, n: number) => `Karnet ${n} × ${base}`.slice(0, 60);
  const pickSauna = () => sauna && setD({ ...d, serviceId: sauna.serviceId, variantId: null, title: d.title || title('wieczór w saunie', d.entries) });
  const pickMassage = (sid: string, vid: string | null) => {
    const s = massages.find((x) => x.id === sid);
    const v = s?.variants.find((x) => x.id === vid);
    setD({ ...d, serviceId: sid, variantId: vid, title: d.title || (s ? title(`${s.name}${v ? ` ${v.minutes} min` : ''}`, d.entries) : '') });
  };
  const pickType = (tid: string) => {
    const t = types.find((x) => x.id === tid);
    setD({ ...d, serviceId: tid, variantId: null, title: d.title || (t ? title(t.name.toLowerCase(), d.entries) : '') });
  };
  const save = async () => {
    setBusy(true);
    try { await passAdmin.saveOffer(d); router.back(); } catch (e) { notify('Nie udało się zapisać', (e as Error).message); } finally { setBusy(false); }
  };
  const remove = () => confirmAsk('Usunąć z oferty?', 'Sprzedane karnety zostają ważne.', 'Usuń', async () => {
    try {
      const r = await passAdmin.deleteOffer(existing!.id);
      notify(r === 'archived' ? 'Usunięto z oferty' : 'Usunięto', r === 'archived' ? 'Ten karnet był już sprzedawany — historia zostaje.' : undefined);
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
          <Label hint="Karnetem klient zapłaci tylko za to, co tu wybierzesz.">Na co jest karnet</Label>
          {sauna ? <View style={as.wrap}><Pill label="Wieczór w saunie" selected={d.serviceId === sauna.serviceId} onPress={pickSauna} /></View> : null}
          {sauna && d.serviceId === sauna.serviceId && sauna.price == null ? (
            <Text style={[as.hint, { color: A.danger }]}>Wieczór w saunie nie ma jeszcze ceny — ustaw ją w Panel → Sauna, wtedy podpowiem cenę karnetu.</Text>
          ) : null}
          <Text style={as.hint}>Masaż:</Text>
          <View style={as.wrap}>
            {massages.map((s) => <Pill key={s.id} label={s.name} selected={d.serviceId === s.id} onPress={() => pickMassage(s.id, s.variants[0]?.id ?? null)} />)}
          </View>
          {massage ? (
            <View style={as.wrap}>
              {massage.variants.map((v) => <Pill key={v.id} label={`${v.minutes} min`} selected={d.variantId === v.id} onPress={() => pickMassage(massage.id, v.id)} />)}
              <Pill label="Każdy czas" selected={d.variantId == null} onPress={() => setD({ ...d, variantId: null })} />
            </View>
          ) : null}
          {types.length ? (
            <>
              <Text style={as.hint}>Wydarzenia:</Text>
              <View style={as.wrap}>{types.map((t) => <Pill key={t.id} label={t.name} selected={d.serviceId === t.id} onPress={() => pickType(t.id)} />)}</View>
            </>
          ) : null}
        </Card>

        <Card>
          <Row right={<Stepper value={d.entries} onChange={(x) => setD({ ...d, entries: x })} step={1} min={2} max={50} format={(x) => entriesText(x)} compact label="Liczba wejść" />}>
            <Label>Ile wejść</Label>
          </Row>
          <Field label="Nazwa" value={d.title} onChangeText={(x) => setD({ ...d, title: x })} max={60} placeholder="np. Karnet 5 wieczorów w saunie" />
          <Field label="Opis" hint="Krótko: dla kogo, co obejmuje" value={d.description} onChangeText={(x) => setD({ ...d, description: x })} max={400} multiline />
          <Field label="Cena karnetu (zł)" value={d.price} onChangeText={(x) => setD({ ...d, price: x })} keyboardType="decimal-pad"
            hint={single != null ? `Pojedyncze wejście ${money(single)} → ${d.entries} wejść bez karnetu = ${money(single * d.entries)}` : undefined} />
          {single != null && d.entries >= 3 ? (
            <View style={as.wrap}>
              <Pill label={`${d.entries} w cenie ${d.entries - 1} = ${money(single * (d.entries - 1))}`} onPress={() => setD({ ...d, price: String(single * (d.entries - 1)) })} />
              <Pill label={`−10% = ${money(Math.round(single * d.entries * 0.9))}`} onPress={() => setD({ ...d, price: String(Math.round(single * d.entries * 0.9)) })} />
            </View>
          ) : null}
          <Row right={<Stepper value={d.validMonths} onChange={(x) => setD({ ...d, validMonths: x })} step={1} min={1} max={24} format={(x) => `${x} mies.`} compact label="Ważność" />}>
            <Label hint="od dnia płatności">Ważność</Label>
          </Row>
          <ToggleRow label="Widoczny w sklepie" value={d.visible} onChange={(x) => setD({ ...d, visible: x })} />
        </Card>
        {existing ? <Btn kind="danger" label="Usuń z oferty" onPress={remove} /> : null}
      </ScrollView>
      <View style={as.bottomBar}>
        <Btn label="Anuluj" kind="secondary" onPress={() => router.back()} style={{ flex: 1 }} />
        <Btn label={busy ? 'Zapisuję…' : 'Zapisz'} onPress={busy ? undefined : save} style={{ flex: 2 }} />
      </View>
    </View>
  );
}
