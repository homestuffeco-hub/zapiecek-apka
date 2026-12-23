// „Moje karnety” (0027): masażysta sam układa karnety na swoje masaże, oznacza zamówienia jako opłacone
// i widzi aktywne karnety swoich klientów. Klient płaci takim karnetem tylko za masaże u tej osoby.
import { Stack } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { A, as, Btn, Card, Field, Label, ModeBadge, Pill, Row, Stepper, ToggleRow } from '@/src/admin-ui';
import { offersVariant, priceFor, therapistDoes, useCatalog } from '@/src/catalog';
import {
  DEMO_THERAPIST, entriesText, leftText, loadTherapistPasses, PAID_WITH, passTitleQuestion, saveTherapistPassOffer, therapistMarkPassPaid, therapistPassOfferAction,
  withPassTitle,
  type PassOffer, type PassOfferDraft, type TherapistPasses,
} from '@/src/passes';
import { useSession } from '@/src/session';
import { confirmAsk, notify } from '@/src/ui';
import { money, plDate, TIME_OFF, type PaidWith } from '@/src/vouchers';

const EMPTY: PassOfferDraft = { id: null, title: '', description: '', serviceId: null, variantId: null, entries: 5, price: '', validMonths: 3, visible: true };
const draftOf = (o: PassOffer): PassOfferDraft => ({ id: o.id, title: o.title, description: o.description, serviceId: o.serviceId, variantId: o.variantId,
  entries: o.entries, price: String(o.price), validMonths: o.validMonths, visible: o.visible });

export default function MyPassesScreen() {
  const s = useSession();
  const cat = useCatalog();
  const meId = s.mode === 'demo' ? DEMO_THERAPIST : s.me?.therapistId ?? null;
  const me = cat.therapists.find((t) => t.id === meId) ?? null;
  const [data, setData] = useState<TherapistPasses | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<PassOfferDraft | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    loadTherapistPasses().then((d) => { setData(d); setError(null); }).catch((e) => setError((e as Error).message));
  }, []);
  useEffect(() => { if (meId) load(); }, [meId, load]);

  const massages = me ? cat.services.filter((x) => !x.archived && x.visible !== false && therapistDoes(me, x.id)) : [];
  const massage = form ? massages.find((x) => x.id === form.serviceId) ?? null : null;
  const variants = massage && me ? massage.variants.filter((v) => offersVariant(me, v)) : [];
  const variant = variants.find((v) => v.id === form?.variantId) ?? null;
  const single = variant ? priceFor(me, variant) : null;
  const set = (p: Partial<PassOfferDraft>) => form && setForm({ ...form, ...p });
  // na co jest karnet: ten sam opis w nazwie nadanej samoczynnie i w pytaniu przed zapisem (jak w Panelu, admin/karnet-rodzaj)
  const minutesOf = (x: PassOfferDraft) => cat.services.find((s) => s.id === x.serviceId)?.variants.find((v) => v.id === x.variantId)?.minutes ?? null;
  const what = (x: PassOfferDraft) => { const s = cat.services.find((m) => m.id === x.serviceId), min = minutesOf(x); return s ? `${s.name}${min ? ` ${min} min` : ''}` : ''; };
  const change = (p: Partial<PassOfferDraft>) => form && setForm(withPassTitle(form, { ...form, ...p }, what));

  const save = async (sure = false) => {
    if (!form) return;
    const ask = sure ? null : passTitleQuestion(form, what(form), { kind: 'massage', minutes: minutesOf(form) }, data?.offers.find((o) => o.id === form.id) ?? null);
    if (ask) return confirmAsk('Nazwa pasuje do karnetu?', ask, 'Zapisz', () => { save(true); });
    setBusy(true);
    try { await saveTherapistPassOffer(form); setForm(null); load(); notify('Zapisano', form.visible ? 'Karnet jest w sklepie w aplikacji.' : 'Karnet jest ukryty — klienci go nie widzą.'); }
    catch (e) { notify('Nie udało się zapisać', (e as Error).message); } finally { setBusy(false); }
  };
  const action = async (o: PassOffer, a: 'show' | 'hide' | 'delete') => {
    try {
      const r = await therapistPassOfferAction(o.id, a);
      if (r === 'archived') notify('Usunięto z oferty', 'Ten karnet był już sprzedawany — sprzedane karnety zostają ważne.');
      load();
    } catch (e) { notify('Nie udało się', (e as Error).message); }
  };
  const markPaid = (id: string, title: string, w: PaidWith) => confirmAsk(`Opłacony: ${PAID_WITH[w]}?`, `${title} — ważność liczy się od dziś.`, 'Opłacony', async () => {
    try { await therapistMarkPassPaid(id, w); load(); notify('Gotowe', 'Klient dostał powiadomienie, że karnet jest aktywny.'); }
    catch (e) { notify('Nie udało się', (e as Error).message); }
  });

  if (s.mode !== 'demo' && s.ready && !meId) {
    return (
      <View style={[as.screen, as.content]}>
        <Stack.Screen options={{ title: 'Moje karnety', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
        <Text style={as.hint}>Ten ekran jest dla masażystów. Zaloguj się kontem połączonym z Twoim profilem masażysty.</Text>
      </View>
    );
  }

  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: 'Moje karnety', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Text style={as.h1}>Moje karnety</Text>
        <Text style={as.hint}>Karnety na Twoje masaże. Klient kupuje je w aplikacji i płaci nimi tylko za masaże u Ciebie. Dostajesz powiadomienie o zamówieniu — po zapłacie oznacz karnet jako opłacony.</Text>
        {error ? <Text style={{ color: A.danger }}>{error}</Text> : null}
        {!data ? (!error ? <Text style={as.hint}>{s.ready ? 'Wczytuję…' : 'Wczytuję konto…'}</Text> : null) : (
          <>
            {data.pending.length ? (
              <Card>
                <Text style={as.h2}>Do opłacenia ({data.pending.length})</Text>
                {data.pending.map((p) => (
                  <View key={p.id} style={{ gap: 4, borderTopWidth: 1, borderColor: A.line, paddingTop: 8 }}>
                    <Text style={as.body}>{p.holderName ?? 'Klient'}{p.holderPhone ? ` · ${p.holderPhone}` : ''}</Text>
                    <Text style={as.hint}>{p.title} · {money(p.price)} · nr {p.number} · {p.payChoice === 'transfer' ? 'zapłaci przelewem' : 'zapłaci na miejscu'}</Text>
                    <View style={as.wrap}>
                      {(['cash', 'card', 'blik', 'transfer'] as PaidWith[]).map((w) => <Pill key={w} label={PAID_WITH[w]} onPress={() => markPaid(p.id, p.title, w)} />)}
                    </View>
                  </View>
                ))}
              </Card>
            ) : null}

            <Text style={as.h2}>Moja oferta</Text>
            {data.offers.map((o) => (
              <Card key={o.id}>
                <Row right={<Text style={[as.h2, { color: A.accent }]}>{money(o.price)}</Text>}>
                  <Text style={as.body}>{o.title}</Text>
                </Row>
                <Text style={as.hint}>{entriesText(o.entries)} · {o.service ?? ''}{o.minutes ? ` ${o.minutes} min` : ' — każdy czas'} · ważny {o.validMonths} mies.{o.visible ? '' : ' · UKRYTY'}</Text>
                {o.timeOff && o.visible ? <Text style={[as.hint, { color: A.danger }]}>{TIME_OFF}</Text> : null}
                <View style={as.wrap}>
                  <Pill label="Edytuj" onPress={() => setForm(draftOf(o))} />
                  <Pill label={o.visible ? 'Ukryj' : 'Pokaż w sklepie'} onPress={() => action(o, o.visible ? 'hide' : 'show')} />
                  <Pill label="Usuń" tone="danger" onPress={() => confirmAsk('Usunąć z oferty?', 'Sprzedane karnety zostają ważne.', 'Usuń', () => action(o, 'delete'))} />
                </View>
              </Card>
            ))}
            {!data.offers.length && !form ? <Text style={as.hint}>Nie masz jeszcze karnetów. Dobry początek: 5 masaży w cenie 4 — klient wraca do Ciebie regularnie.</Text> : null}

            {form ? (
              <Card>
                <Text style={as.h2}>{form.id ? 'Edytuj karnet' : 'Nowy karnet'}</Text>
                <Label hint="Tylko masaże, które robisz.">Na jaki masaż</Label>
                <View style={as.wrap}>
                  {massages.map((m) => (
                    <Pill key={m.id} label={m.name} selected={form.serviceId === m.id} onPress={() => {
                      const v = m.variants.find((x) => me && offersVariant(me, x)) ?? null;
                      change({ serviceId: m.id, variantId: v?.id ?? null });
                    }} />
                  ))}
                </View>
                {massage ? (
                  <View style={as.wrap}>
                    {variants.map((v) => <Pill key={v.id} label={`${v.minutes} min`} selected={form.variantId === v.id} onPress={() => change({ variantId: v.id })} />)}
                    <Pill label="Każdy czas" selected={form.variantId == null} onPress={() => change({ variantId: null })} />
                  </View>
                ) : null}
                <Row right={<Stepper value={form.entries} onChange={(x) => change({ entries: x })} step={1} min={2} max={50} format={(x) => entriesText(x)} compact label="Liczba wejść" />}>
                  <Label>Ile masaży</Label>
                </Row>
                <Field label="Nazwa" value={form.title} onChangeText={(x) => set({ title: x })} max={60} placeholder="np. Karnet 5 × masaż relaksacyjny" />
                <Field label="Opis" hint="Krótko: dla kogo, co obejmuje" value={form.description} onChangeText={(x) => set({ description: x })} max={400} multiline />
                <Field label="Cena karnetu (zł)" value={form.price} onChangeText={(x) => set({ price: x })} keyboardType="decimal-pad"
                  hint={single != null ? `Twoja cena za 1 masaż ${money(single)} → ${form.entries} bez karnetu = ${money(single * form.entries)}` : undefined} />
                {single != null && form.entries >= 3 ? (
                  <View style={as.wrap}>
                    <Pill label={`${form.entries} w cenie ${form.entries - 1} = ${money(single * (form.entries - 1))}`} onPress={() => set({ price: String(single * (form.entries - 1)) })} />
                    <Pill label={`−10% = ${money(Math.round(single * form.entries * 0.9))}`} onPress={() => set({ price: String(Math.round(single * form.entries * 0.9)) })} />
                  </View>
                ) : null}
                <Row right={<Stepper value={form.validMonths} onChange={(x) => set({ validMonths: x })} step={1} min={1} max={24} format={(x) => `${x} mies.`} compact label="Ważność" />}>
                  <Label hint="od dnia płatności">Ważność</Label>
                </Row>
                <ToggleRow label="Widoczny w sklepie" value={form.visible} onChange={(x) => set({ visible: x })} />
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Btn label="Anuluj" kind="secondary" onPress={() => setForm(null)} style={{ flex: 1 }} />
                  <Btn label={busy ? 'Zapisuję…' : 'Zapisz'} disabled={busy} onPress={() => save()} style={{ flex: 2 }} />
                </View>
              </Card>
            ) : <Btn label="+ Nowy karnet" kind="secondary" onPress={() => setForm({ ...EMPTY })} />}

            <Text style={as.h2}>Aktywne karnety klientów ({data.active.length})</Text>
            {data.active.map((p) => (
              <Card key={p.id}>
                <Text style={as.body}>{p.holderName ?? 'Klient'}{p.holderPhone ? ` · ${p.holderPhone}` : ''}</Text>
                <Text style={as.hint}>{p.title} · {leftText(p.left)} z {p.entries} · ważny do {plDate(p.validUntil)}</Text>
              </Card>
            ))}
            {!data.active.length ? <Text style={as.hint}>Nikt jeszcze nie ma aktywnego karnetu u Ciebie.</Text> : null}
          </>
        )}
      </ScrollView>
    </View>
  );
}
