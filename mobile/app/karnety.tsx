import { router, Stack } from 'expo-router';
import { useConfig } from '@/src/app-config';
import { FeatureOff, useFeatureOn } from '@/src/config-ui';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useAvailability } from '@/src/availability';
import { returnText } from '@/src/massage-rules';
import { needAccount } from '@/src/need-account';
import { LoadFailed, useMine } from '@/src/no-connection';
import { PassRow } from '@/src/pass-ui';
import { BuyInfo, orderLabel, paidBefore, payNewOrder, payNote, PayPicker, termsMissing, usePay } from '@/src/pay-ui';
import { atTherapist, entriesText, loadMyPasses, loadPassShop, orderPass, saving, usePasses, type PassOffer } from '@/src/passes';
import { failTitle, newSaver } from '@/src/request-id';
import { useSession } from '@/src/session';
import { C } from '@/src/theme';
import { Button, Card, notify, st } from '@/src/ui';
import { money } from '@/src/vouchers';

// Karnety: płacisz z góry za kilka wejść (taniej), potem rezerwujesz w aplikacji jednym dotknięciem „Zapłać karnetem”.
export default function PassesScreen() {
  // wyłączone przez właściciela (Panel → Funkcje aplikacji): karta zamiast sklepu, także z linku i powiadomienia
  return useFeatureOn('karnety') ? <PassesBody /> : <FeatureOff label="Karnety" />;
}

function PassesBody() {
  const s = useSession();
  const { rules } = useAvailability();
  const { offers, shopLoaded, orderable, transfer, payOnline, payHours, mine, mineLoaded } = usePasses();
  const [open, setOpen] = useState<string | null>(null);
  // karnet u masażysty opłaca się u niego: ani płatnością online, ani przelewem na konto Zapiecka
  const own = !!offers.find((o) => o.id === open)?.therapistId;
  const pay = usePay({ online: own ? [] : payOnline, transfer: transfer && !own });
  const [busy, setBusy] = useState(false);
  const [once] = useState(newSaver);
  // regulamin karnetu od właściciela (0071): rozwijany pod nagłówkiem sklepu, gdy jest wpisany
  const { documents } = useConfig();
  const [showRules, setShowRules] = useState(false);
  const { lost, error, again } = useMine((on) => Promise.all([loadPassShop(), loadMyPasses(on)]));
  const failed = !!error && (lost || !shopLoaded || !mineLoaded); // to, co już jest na ekranie, zostaje bez karty z błędem
  const current = mine.filter((p) => p.state === 'active' || p.state === 'pending');
  const old = mine.filter((p) => !(p.state === 'active' || p.state === 'pending'));

  const buy = async (o: PassOffer) => {
    if (needAccount('Karnet jest imienny — kupisz go po zalogowaniu, a potem płacisz nim przy rezerwacji.')) return;
    if (termsMissing(pay)) return;
    setBusy(true);
    try {
      const p = await once([o.id, pay.choice], (requestId) => orderPass(o.id, pay.choice, requestId));
      if (paidBefore(p, 'karnet')) { loadMyPasses(!!s.me).catch(() => {}); return; }
      if (pay.choice === 'online') { await payNewOrder('pass', p.id, pay); return; }
      setOpen(null);
      const t = p.transfer;
      notify('Zamówienie przyjęte 🎟️', t
        ? `Przelej ${money(t.amount)} na konto ${t.account} (${t.name}), tytuł: ${t.title}. Gdy przelew dotrze, karnet będzie gotowy.`
        : `Zapłać ${money(p.price)} przy najbliższej wizycie w Zapiecku — od razu po opłaceniu karnet będzie gotowy.`);
      router.push({ pathname: '/karnet', params: { id: p.id } });
    } catch (e) {
      notify(failTitle(e), (e as Error).message);
      loadMyPasses(!!s.me).catch(() => {}); // przerwane połączenie: zamówienie mogło się zapisać, wtedy będzie na liście wyżej
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={st.screen}>
      <Stack.Screen options={{ title: 'Karnety', headerStyle: { backgroundColor: C.bg }, headerTintColor: C.text }} />
      <ScrollView contentContainerStyle={st.content}>
        <Card style={{ borderColor: C.accent }}>
          <Text style={st.label}>Częściej znaczy taniej</Text>
          <Text style={st.h2}>Karnety 🎟️</Text>
          <Text style={st.body}>Płacisz raz za kilka wejść, a potem przy rezerwacji w aplikacji wybierasz „Zapłać karnetem”. Nic nie nosisz, niczego nie zgubisz.</Text>
        </Card>

        {current.length ? (
          <>
            <Text style={st.section}>Moje karnety</Text>
            {current.map((p) => <PassRow key={p.id} p={p} />)}
          </>
        ) : null}

        {failed ? <LoadFailed why={error} again={again} /> : null}
        <Text style={st.section}>Kup karnet</Text>
        {documents.passRules ? (
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: showRules }} onPress={() => setShowRules(!showRules)} style={{ minHeight: 48, justifyContent: 'center' }}>
            <Text style={[st.muted, { color: C.accent, fontWeight: '700' }]}>{showRules ? 'Ukryj regulamin karnetu' : 'Regulamin karnetu'}</Text>
            {showRules ? <Text style={[st.muted, { marginTop: 6 }]}>{documents.passRules}</Text> : null}
          </Pressable>
        ) : null}
        {offers.map((o) => {
          const save = saving(o);
          const isOpen = open === o.id;
          return (
            <Card key={o.id} style={isOpen ? { borderColor: C.accent } : undefined}>
              <Pressable accessibilityRole="button" accessibilityState={{ expanded: isOpen }}
                accessibilityLabel={[`Wybierz ${o.title}`, money(o.price), o.therapist ? `karnet ${atTherapist(o)}, płacisz nim za masaże u tej osoby` : null, o.description,
                  entriesText(o.entries), o.service, o.minutes ? `${o.minutes} min` : null, `ważny ${o.validMonths} mies. od zapłaty`].filter(Boolean).join(', ')}
                onPress={() => setOpen(isOpen ? null : o.id)} style={{ gap: 3 }}>
                <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
                  <Text style={[st.h2, { flex: 1 }]}>{o.title}</Text>
                  <Text style={{ color: C.accent, fontSize: 18, fontWeight: '800' }}>{money(o.price)}</Text>
                </View>
                {o.therapist ? <Text style={{ color: o.therapistColor ?? C.accent, fontWeight: '800' }}>Karnet {atTherapist(o)} — płacisz nim za masaże u tej osoby</Text> : null}
                {o.description ? <Text style={st.muted}>{o.description}</Text> : null}
                <Text style={st.muted}>{entriesText(o.entries)}{o.service ? `: ${o.service}${o.minutes ? `, ${o.minutes} min` : ''}` : ''} · ważny {o.validMonths} mies. od zapłaty{save ? ` · o ${money(save)} taniej niż osobno` : ''}</Text>
              </Pressable>
              {isOpen ? (
                orderable ? (
                  <>
                    <PayPicker pay={pay} />
                    {pay.choice === 'online' ? <Text style={st.muted}>{payNote(pay, 'Karnet', payHours)}</Text> : null}
                    <BuyInfo pay={pay} />
                    <Button label={busy ? 'Chwileczkę…' : orderLabel(pay, o.price, 'Zamawiam')} onPress={busy ? undefined : () => buy(o)} />
                  </>
                ) : <Text style={st.muted}>Ten karnet kupisz na miejscu w Zapiecku.</Text>
              ) : null}
            </Card>
          );
        })}
        {offers.length || (failed && !shopLoaded) ? null : <Text style={st.muted}>{shopLoaded ? 'Karnety pojawią się tu wkrótce. Zapytaj o nie na miejscu.' : 'Wczytuję…'}</Text>}

        <Card>
          <Text style={st.label}>Jak to działa</Text>
          <Text style={st.body}>1. Wybierasz karnet i płacisz {payOnline.length ? `w aplikacji (BLIK, karta, Google Pay)${transfer ? ', przelewem' : ''} albo na miejscu` : `na miejscu${transfer ? ' albo przelewem' : ''}`}.</Text>
          <Text style={st.body}>2. Rezerwujesz masaż albo wydarzenie — włączasz „Zapłać karnetem”.</Text>
          <Text style={st.body}>3. {returnText(rules, 'wejście wróci na karnet', 'przepada')}</Text>
          <Text style={st.muted}>Na wydarzenie możesz zabrać kogoś bliskiego: 2 osoby = 2 wejścia z karnetu.</Text>
        </Card>

        {old.length ? (
          <>
            <Text style={st.section}>Wykorzystane i nieaktualne</Text>
            {old.map((p) => <PassRow key={p.id} p={p} />)}
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}
