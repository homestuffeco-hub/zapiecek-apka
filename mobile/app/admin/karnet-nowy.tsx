import { router, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { A, as, Btn, Card, DeskGate, Field, Label, ModeBadge, Pill, ToggleRow, BottomBar } from '@/src/admin-ui';
import { deskMay } from '@/src/desk';
import { entriesText, PAID_WITH, passAdmin, usePasses, type ClientHit } from '@/src/passes';
import { failTitle, newSaver } from '@/src/request-id';
import { HEALTH_HINT } from '@/src/remarks';
import { useSession } from '@/src/session';
import { notify } from '@/src/ui';
import { money, type PaidWith } from '@/src/vouchers';

const METHODS: PaidWith[] = ['cash', 'card', 'blik', 'transfer', 'other'];

// Sprzedaż karnetu w recepcji: na konto klienta z aplikacji (wtedy płaci nim przy rezerwacji) albo na imię i telefon.
export default function SellPassScreen() {
  return <DeskGate title="Sprzedaj karnet"><SellPass /></DeskGate>;
}

function SellPass() {
  const s = useSession(), phones = deskMay(s, 'phones');
  const { adminOffers } = usePasses();
  const [offersError, setOffersError] = useState<string | null>(null);
  useEffect(() => { passAdmin.offers().catch((e) => setOffersError((e as Error).message)); }, []);
  const offers = adminOffers.filter((o) => o.visible);
  const [offerId, setOfferId] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<ClientHit[]>([]);
  const [client, setClient] = useState<ClientHit | null>(null);
  const [holderName, setName] = useState('');
  const [holderPhone, setPhone] = useState('');
  const [note, setNote] = useState('');
  const [paid, setPaid] = useState(true);
  const [paidWith, setPaidWith] = useState<PaidWith>('cash');
  const [busy, setBusy] = useState(false);
  const [once] = useState(newSaver);
  const offer = offers.find((o) => o.id === offerId) ?? null;

  const find = async () => {
    try { setHits(await passAdmin.findClients(q)); } catch (e) { notify('Nie udało się', (e as Error).message); }
  };
  const sell = async () => {
    if (!offer) return notify('Wybierz karnet');
    setBusy(true);
    try {
      const sale = { offerId: offer.id, clientId: client?.id ?? null, holderName, holderPhone, note, paid, paidWith };
      const p = await once(sale, (requestId) => passAdmin.sell(sale, requestId));
      router.replace({ pathname: '/admin/karnet', params: { id: p.id } });
    } catch (e) {
      notify(failTitle(e), (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: 'Sprzedaj karnet', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Card>
          <Label>Karnet</Label>
          <View style={as.wrap}>
            {offers.map((o) => <Pill key={o.id} label={`${o.title} · ${money(o.price)}`} selected={offerId === o.id} onPress={() => setOfferId(o.id)} />)}
          </View>
          {offersError ? <Text style={{ color: A.danger }}>Nie udało się wczytać oferty: {offersError}</Text>
            : !offers.length ? <Text style={as.hint}>{s.isOwner ? 'Brak karnetów w ofercie — dodaj je w Panel → Karnety → Karnety w ofercie.' : 'Brak karnetów w ofercie. Dodaje je właściciel.'}</Text> : null}
          {offer ? <Text style={as.hint}>{entriesText(offer.entries)} · ważny {offer.validMonths} mies. od dnia płatności</Text> : null}
        </Card>

        <Card>
          <Label hint="Klient z aplikacji płaci karnetem sam przy rezerwacji. Bez aplikacji — odbijasz wejścia w recepcji.">Dla kogo</Label>
          {client ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Text style={[as.body, { fontWeight: '700' }]}>{client.name}</Text>
                <Text style={as.hint}>{[client.email, client.phone].filter(Boolean).join(' · ')}</Text>
              </View>
              <Btn kind="link" label="Zmień" onPress={() => { setClient(null); setHits([]); }} />
            </View>
          ) : (
            <>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TextInput value={q} onChangeText={setQ} placeholder={phones ? 'Klient z aplikacji: imię, e-mail, telefon' : 'Klient z aplikacji: imię i nazwisko'} placeholderTextColor="#A99A8C"
                  style={[as.input, { flex: 1 }]} accessibilityLabel="Szukaj klienta" onSubmitEditing={find} returnKeyType="search" />
                <Btn label="Szukaj" kind="secondary" onPress={find} />
              </View>
              {hits.map((h) => (
                <Pressable key={h.id} accessibilityRole="button" accessibilityLabel={`Wybierz ${h.name}`} onPress={() => setClient(h)}
                  style={({ pressed }) => [as.card, { paddingVertical: 8, gap: 2 }, pressed && { borderColor: A.accent }]}>
                  <Text style={[as.body, { fontWeight: '700' }]}>{h.name}</Text>
                  <Text style={as.hint}>{[h.email, h.phone].filter(Boolean).join(' · ')}</Text>
                </Pressable>
              ))}
              <Text style={as.hint}>Klient bez aplikacji:</Text>
              <Field label="Imię i nazwisko" value={holderName} onChangeText={setName} max={80} />
              <Field label="Telefon" value={holderPhone} onChangeText={setPhone} max={30} keyboardType="phone-pad" />
            </>
          )}
        </Card>

        <Card>
          <ToggleRow label="Klient już zapłacił" hint={paid ? 'Karnet od razu aktywny' : 'Karnet czeka na płatność'} value={paid} onChange={setPaid} />
          {paid ? <View style={as.wrap}>{METHODS.map((x) => <Pill key={x} label={PAID_WITH[x]} selected={paidWith === x} onPress={() => setPaidWith(x)} />)}</View> : null}
          <Field label={s.isOwner ? 'Notatka (tylko dla Ciebie)' : 'Notatka (zobaczy ją tylko właściciel)'} hint={HEALTH_HINT} value={note} onChangeText={setNote} max={500} />
        </Card>
      </ScrollView>
      <BottomBar>
        <Btn label={busy ? 'Chwileczkę…' : `Sprzedaj${offer ? ` · ${money(offer.price)}` : ''}`} onPress={busy ? undefined : sell} style={{ flex: 1 }} />
      </BottomBar>
    </View>
  );
}
