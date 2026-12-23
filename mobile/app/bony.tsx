import { router, Stack } from 'expo-router';
import { FeatureOff, useFeatureOn } from '@/src/config-ui';
import { useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { needAccount } from '@/src/need-account';
import { LoadFailed, useMine } from '@/src/no-connection';
import { useSession } from '@/src/session';
import { C } from '@/src/theme';
import { Button, Card, notify, st } from '@/src/ui';
import { StateBadge } from '@/src/voucher-ui';
import { claimVoucher, loadMyVouchers, loadShop, money, packageLine, plDate, useVouchers, voucherAtLine, voucherWorth, type Voucher } from '@/src/vouchers';

const input = { minHeight: 48, borderWidth: 1, borderColor: C.line, borderRadius: 12, paddingHorizontal: 12, color: C.text, backgroundColor: C.bg, fontSize: 16 } as const;

// Bony podarunkowe: oferta (kwota albo usługa), „Moje bony” i dodanie otrzymanego bonu kodem.
export default function VouchersScreen() {
  // wyłączone przez właściciela (Panel → Funkcje aplikacji): karta zamiast sklepu, także z linku i powiadomienia
  return useFeatureOn('bony') ? <VouchersBody /> : <FeatureOff label="Bony podarunkowe" />;
}

function VouchersBody() {
  const s = useSession();
  const { offers, shop, mine, mineLoaded } = useVouchers();
  const [code, setCode] = useState('');
  const [terms, setTerms] = useState(false);
  const [busy, setBusy] = useState(false);
  const loggedIn = s.mode === 'demo' || !!s.me;
  const { lost, error, again } = useMine((on) => Promise.all([loadShop(), loadMyVouchers(on)]));
  const failed = !!error && (lost || !shop || !mineLoaded); // to, co już jest na ekranie, zostaje bez karty z błędem
  const header = <Stack.Screen options={{ title: 'Bony podarunkowe', headerStyle: { backgroundColor: C.bg }, headerTintColor: C.text }} />;
  const open = (v: Voucher) => router.push({ pathname: '/bon', params: { id: v.id } });
  const order = (offerId: string | null) => router.push({ pathname: '/bon-zamow', params: { offer: offerId ?? 'kwota' } });

  const claim = async () => {
    if (needAccount('Bon dodasz do konta po zalogowaniu — wtedy zawsze będziesz wiedzieć, ile zostało i do kiedy jest ważny.')) return;
    if (code.replace(/[^a-z0-9]/gi, '').length < 8) return notify('Wpisz cały kod', 'Kod jest na bonie, np. ZAP-K7M2-9QX4.');
    setBusy(true);
    try {
      const v = await claimVoucher(code);
      setCode('');
      notify('Bon dodany 🎁', `${v.title} — ważny do ${plDate(v.validUntil)}. Przypomnimy Ci, zanim straci ważność.`);
      open(v);
    } catch (e) {
      notify('Nie udało się', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const active = mine.filter((v) => v.state === 'active' || v.state === 'pending');
  const other = mine.filter((v) => !(v.state === 'active' || v.state === 'pending'));

  return (
    <View style={st.screen}>
      {header}
      <ScrollView contentContainerStyle={st.content} keyboardShouldPersistTaps="handled">
        <Card style={{ borderColor: C.accent }}>
          <Text style={st.label}>Prezent, który się pamięta</Text>
          <Text style={st.h2}>Podaruj komuś wieczór ciepła 🎁</Text>
          <Text style={st.body}>Masaż, wydarzenie saunowe albo kwota do wykorzystania na wszystko w Zapiecku. Bon wyślesz z telefonu albo wydrukujesz do koperty.</Text>
        </Card>

        {active.length ? (
          <>
            <Text style={st.section}>Moje bony</Text>
            {active.map((v) => <MyVoucherRow key={v.id} v={v} onPress={() => open(v)} />)}
          </>
        ) : null}

        {failed ? <LoadFailed why={error} again={again} /> : null}
        <Text style={st.section}>Wybierz bon</Text>
        {offers.map((o) => (
          <Pressable key={o.id} accessibilityRole="button" accessibilityLabel={`Wybierz ${[o.title, voucherAtLine(o)].filter(Boolean).join(', ')}`} onPress={() => order(o.id)}
            style={({ pressed }) => [st.card, { flexDirection: 'row', alignItems: 'center', gap: 12 }, pressed && { borderColor: C.accent }]}>
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={st.h2}>{o.title}</Text>
              {voucherAtLine(o) ? <Text style={[st.muted, { color: C.accent, fontWeight: '700' }]}>{voucherAtLine(o)}</Text> : null}
              {o.description ? <Text style={st.muted}>{o.description}</Text> : null}
              {o.evening ? <Text style={st.body}>{packageLine(o)}</Text> : null}
              <Text style={st.muted}>Ważny {o.validMonths} mies.{o.people > 1 && !o.evening ? ` · dla ${o.people} osób` : ''}</Text>
            </View>
            <Text style={{ color: C.accent, fontSize: 18, fontWeight: '800' }}>{money(o.price)}</Text>
          </Pressable>
        ))}
        {shop?.customAmount ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Wybierz inną kwotę" onPress={() => order(null)}
            style={({ pressed }) => [st.card, { borderStyle: 'dashed' }, pressed && { borderColor: C.accent }]}>
            <Text style={st.h2}>Inna kwota</Text>
            <Text style={st.muted}>Od {money(shop.minAmount)} do {money(shop.maxAmount)} — Ty decydujesz</Text>
          </Pressable>
        ) : null}
        {offers.length || shop?.customAmount || (failed && !shop) ? null : <Text style={st.muted}>{shop ? 'Bony pojawią się tu wkrótce. Zapytaj o nie na miejscu.' : 'Wczytuję…'}</Text>}

        <Card>
          <Text style={st.label}>Jak to działa</Text>
          <Text style={st.body}>1. Wybierasz bon i wpisujesz, dla kogo jest.</Text>
          <Text style={st.body}>2. Płacisz {shop?.payOnline.length ? `w aplikacji (BLIK, karta, Google Pay)${shop.transfer ? ', przelewem' : ''} albo na miejscu w Zapiecku` : `na miejscu w Zapiecku${shop?.transfer ? ' albo przelewem' : ''}`}.</Text>
          <Text style={st.body}>3. Po opłaceniu dostajesz bon z kodem — wysyłasz go albo drukujesz.</Text>
          {offers.some((o) => o.therapistId) ? <Text style={st.body}>Bon z dopiskiem „u: …” opłacisz na miejscu i wykorzystasz tylko u tej osoby.</Text> : null}
          <Text style={st.muted}>Obdarowany sam wybiera termin. Bon na kwotę można wykorzystać w częściach.</Text>
        </Card>

        <Card>
          <Text style={st.label}>Dostałeś bon?</Text>
          <Text style={st.muted}>Dodaj go do konta — zobaczysz, ile zostało i do kiedy jest ważny. Przypomnimy, zanim straci ważność.</Text>
          <TextInput value={code} onChangeText={setCode} placeholder="ZAP-XXXX-XXXX" placeholderTextColor="#8A7B6E" autoCapitalize="characters"
            autoCorrect={false} style={input} accessibilityLabel="Kod bonu" onSubmitEditing={claim} />
          <Button label={busy ? 'Sprawdzam…' : 'Dodaj bon do konta'} variant="ghost" onPress={busy ? undefined : claim} />
          {!loggedIn ? <Text style={st.muted}>Wymaga zalogowania.</Text> : null}
        </Card>

        {other.length ? (
          <>
            <Text style={st.section}>Wykorzystane i nieaktualne</Text>
            {other.map((v) => <MyVoucherRow key={v.id} v={v} onPress={() => open(v)} />)}
          </>
        ) : null}

        {shop?.terms ? (
          <Pressable accessibilityRole="button" onPress={() => setTerms(!terms)} style={{ minHeight: 48, justifyContent: 'center' }}>
            <Text style={[st.muted, { color: C.accent, fontWeight: '700' }]}>{terms ? 'Ukryj regulamin bonu' : 'Regulamin bonu'}</Text>
            {terms ? <Text style={[st.muted, { marginTop: 6 }]}>{shop.terms}</Text> : null}
          </Pressable>
        ) : null}
      </ScrollView>
    </View>
  );
}

function MyVoucherRow({ v, onPress }: { v: Voucher; onPress: () => void }) {
  const sub = v.state === 'pending' ? (v.payment ? 'Płatność w toku' : v.payChoice === 'online' ? 'Dokończ płatność' : v.payChoice === 'transfer' ? 'Czekamy na przelew' : v.therapistId ? 'Zapłać na miejscu' : 'Zapłać przy wizycie w Zapiecku')
    : v.state === 'active' ? `${voucherWorth(v)} · ważny do ${plDate(v.validUntil)}`
      : v.state === 'expired' ? `Był ważny do ${plDate(v.validUntil)}` : '';
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Mój bon: ${[v.title, voucherAtLine(v)].filter(Boolean).join(', ')}`} onPress={onPress}
      style={({ pressed }) => [st.card, { flexDirection: 'row', alignItems: 'center', gap: 12 }, pressed && { borderColor: C.accent }]}>
      <Text style={{ fontSize: 26 }}>🎁</Text>
      <View style={{ flex: 1, gap: 2 }}>
        <StateBadge state={v.state} />
        <Text style={[st.body, { fontWeight: '700' }]}>{v.title}{v.recipientName ? ` · dla: ${v.recipientName}` : ''}</Text>
        {voucherAtLine(v) ? <Text style={[st.muted, { color: C.accent, fontWeight: '700' }]}>{voucherAtLine(v)}</Text> : null}
        {v.evening ? <Text style={st.muted}>{packageLine(v)}</Text> : null}
        {sub ? <Text style={st.muted}>{sub}</Text> : null}
      </View>
      <Text style={{ color: C.accent, fontWeight: '700' }}>Pokaż</Text>
    </Pressable>
  );
}
