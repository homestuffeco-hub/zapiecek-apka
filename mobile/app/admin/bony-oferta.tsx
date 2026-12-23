import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { A, act, AdminSwitch, as, Btn, Card, Field, Label, ModeBadge, OwnerGate, Row, Stepper, ToggleRow } from '@/src/admin-ui';
import { DOCUMENTS_DEFAULTS, saveConfig, useSavedConfig } from '@/src/app-config';
import { moneyFromText } from '@/src/number-text';
import { SWATCHES } from '@/src/theme-ui';
import { notify } from '@/src/ui';
import { money, TIME_OFF, useVouchers, voucherAdmin, voucherAt, type VoucherSettings } from '@/src/vouchers';

// Oferta bonów (co klient może kupić) i ustawienia: ważność, dowolna kwota, dane do przelewu, regulamin,
// a od 0071 także wygląd bonu do druku i PDF (logo, nagłówek, stopka, kolor) — zapis w ustawieniach aplikacji (documents).
type DocDraft = { logoOn: boolean; headline: string; footer: string; accent: string };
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
  // wygląd bonu (PDF i druk): z ustawień aplikacji; puste pole = domyślne
  const { saved, cfg } = useSavedConfig();
  const [doc, setDoc] = useState<DocDraft | null>(null);
  const docDraft: DocDraft = doc ?? { logoOn: cfg.documents.voucherLogoOn, headline: saved.documents.voucherHeadline ?? '', footer: saved.documents.voucherFooter ?? '', accent: cfg.documents.voucherAccent };
  const edit = (id: string) => router.push({ pathname: '/admin/bon-rodzaj', params: { id } });
  const save = async () => {
    if (!draft) return;
    const min = moneyFromText(draft.minAmount), max = moneyFromText(draft.maxAmount);
    if (min == null || max == null || !Number.isInteger(min) || !Number.isInteger(max)) return notify('Popraw kwoty', 'Najmniejsza i największa kwota — pełne złote.');
    if (!/^#[0-9A-Fa-f]{6}$/.test(docDraft.accent)) return notify('Kolor bonu', 'Wybierz kolor z listy albo wpisz w zapisie #RRGGBB, np. #9A5F24.');
    setBusy(true);
    try {
      await voucherAdmin.saveSettings({ validMonths: draft.validMonths, onlineOrders: draft.onlineOrders, customAmount: draft.customAmount,
        minAmount: min, maxAmount: max, transferName: draft.transferName, transferAccount: draft.transferAccount,
        ...(draft.terms !== settings?.terms ? { terms: draft.terms } : {}) }); // nietknięty tekst domyślny nie staje się własnym tekstem właściciela
      await saveConfig('documents', { voucherLogoOn: docDraft.logoOn, voucherHeadline: docDraft.headline.trim() || null, voucherFooter: docDraft.footer.trim() || null, voucherAccent: docDraft.accent.toUpperCase() });
      setD(null);
      setDoc(null);
      notify('Zapisano', 'Klienci od razu widzą nowe ustawienia; nowy wygląd ma każdy bon wysłany albo wydrukowany od teraz.');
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
              <Text style={as.hint}>{o.kind === 'amount' ? 'Na kwotę' : 'Na usługę'}{o.evening ? ' · z sauną' : ''}{o.people > 1 ? ` · ${o.people} os.` : ''} · ważny {o.validMonths} mies.{o.therapist ? ` · ${voucherAt(o)}` : ''}</Text>
              <Text style={[as.body, { fontWeight: '700' }]}>{o.title}</Text>
              <Text style={as.hint}>{money(o.price)}</Text>
              {o.timeOff && o.visible ? <Text style={[as.hint, { color: A.danger }]}>{TIME_OFF}</Text> : null}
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
          </Card>
        ) : null}
        {draft ? (
          <Card>
            <Text style={as.h2}>Wygląd bonu (PDF i druk)</Text>
            <Text style={as.hint}>Tak wygląda bon, który klient wysyła albo drukuje z aplikacji (Moje bony → bon → Wyślij PDF / Drukuj).</Text>
            <ToggleRow label="Logo na bonie" hint="Logo z Panel → Marka i logo (własne albo z aplikacji)" value={docDraft.logoOn} onChange={(logoOn) => setDoc({ ...docDraft, logoOn })} />
            <Field label="Nagłówek" placeholder={DOCUMENTS_DEFAULTS.voucherHeadline} placeholderTextColor={A.muted} value={docDraft.headline} max={40} onChangeText={(headline) => setDoc({ ...docDraft, headline })} />
            <Field label="Stopka" hint="Pod kodem; nazwa z Marki dopisuje się sama na początku" placeholder={DOCUMENTS_DEFAULTS.voucherFooter} placeholderTextColor={A.muted} value={docDraft.footer} max={200} multiline
              onChangeText={(footer) => setDoc({ ...docDraft, footer })} />
            <Label hint="Ramka, nazwa i kwota na bonie">Kolor</Label>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
              {[DOCUMENTS_DEFAULTS.voucherAccent, ...SWATCHES].map((c) => (
                <Pressable key={c} accessibilityRole="radio" accessibilityState={{ selected: docDraft.accent.toUpperCase() === c.toUpperCase() }} accessibilityLabel={`Kolor ${c}`}
                  onPress={() => setDoc({ ...docDraft, accent: c.toUpperCase() })}
                  style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: c, borderWidth: docDraft.accent.toUpperCase() === c.toUpperCase() ? 4 : 0, borderColor: A.text }} />
              ))}
            </View>
            <Field label="Własny kolor" hint="Zapis #RRGGBB" value={docDraft.accent} max={7} autoCapitalize="characters" autoCorrect={false} onChangeText={(accent) => setDoc({ ...docDraft, accent: accent.trim() })} />
          </Card>
        ) : null}
        {draft ? <Btn label={busy ? 'Zapisuję…' : 'Zapisz ustawienia'} onPress={busy ? undefined : save} /> : null}
      </ScrollView>
    </View>
  );
}
