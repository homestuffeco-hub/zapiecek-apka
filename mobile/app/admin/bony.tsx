import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { A, as, Btn, Card, DeskGate, ModeBadge, Pill, BottomBar } from '@/src/admin-ui';
import { deskMay } from '@/src/desk';
import { choiceText } from '@/src/payments';
import { useSession } from '@/src/session';
import { notify } from '@/src/ui';
import { StateBadge } from '@/src/voucher-ui';
import { FILTERS, money, plDate, useVouchers, voucherAdmin, voucherAt, voucherWorth, type Voucher, type VoucherFilter } from '@/src/vouchers';

// Bony podarunkowe: podsumowanie, sprawdzenie kodu w recepcji, lista z filtrami, sprzedaż.
export default function AdminVouchersScreen() {
  return <DeskGate title="Bony podarunkowe"><AdminVouchers /></DeskGate>;
}

function AdminVouchers() {
  const s = useSession(), sums = deskMay(s, 'reports'); // recepcja bez przełącznika „raporty” nie widzi sum (baza ich nie poda)
  const { list, overview } = useVouchers();
  const [filter, setFilter] = useState<VoucherFilter>('active');
  const [whose, setWhose] = useState<string>('all'); // 'all' | 'zapiecek' | therapist id
  const [search, setSearch] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback((f: VoucherFilter, q: string) => {
    setError(null);
    Promise.all([voucherAdmin.list(f, q), voucherAdmin.overview()]).catch((e) => setError((e as Error).message));
  }, []);
  useFocusEffect(useCallback(() => { reload(filter, search); }, [filter])); // eslint-disable-line react-hooks/exhaustive-deps
  const open = (v: Voucher) => router.push({ pathname: '/admin/bon', params: { id: v.id } });
  const find = async () => {
    if (code.replace(/[^a-z0-9]/gi, '').length < 8) return notify('Wpisz cały kod', 'Np. ZAP-K7M2-9QX4 (wielkość liter i kreski nie mają znaczenia).');
    try {
      const v = await voucherAdmin.find(code);
      if (!v) return notify('Nie ma takiego bonu', 'Sprawdź kod jeszcze raz — litery O i I nie występują w kodach (są tylko cyfry 2–9).');
      setCode('');
      open(v);
    } catch (e) {
      notify('Nie udało się', (e as Error).message);
    }
  };
  const o = overview;
  // whose vouchers: the choice appears only when the list has a therapist's voucher (0082)
  const people = [...new Map(list.filter((v) => v.therapistId).map((v) => [v.therapistId!, v.therapist ?? 'masażysta'] as const)).entries()];
  const who = whose === 'zapiecek' || people.some(([id]) => id === whose) ? whose : 'all';
  const shown = !people.length || who === 'all' ? list : list.filter((v) => (v.therapistId ?? 'zapiecek') === who);

  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: 'Bony podarunkowe', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        {s.isOwner ? <Btn label="Oferta bonów i ustawienia (ważność, konto do przelewu) ›" kind="link" onPress={() => router.push('/admin/bony-oferta')} style={{ alignSelf: 'flex-start' }} /> : null}
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Stat n={String(o?.pending ?? '–')} l="do opłacenia" warn={!!o?.pending} onPress={() => setFilter('pending')} />
          <Stat n={String(o?.active ?? '–')} l={sums ? `aktywnych · ${money(o?.activeValue ?? 0)}` : 'aktywnych'} onPress={() => setFilter('active')} />
        </View>
        {sums ? (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Stat n={String(o?.soldMonth ?? '–')} l={`sprzedanych w tym miesiącu · ${money(o?.soldMonthValue ?? 0)}`} />
            <Stat n={money(o?.redeemedMonthValue ?? 0) || '0 zł'} l="wykorzystanych w tym miesiącu" />
          </View>
        ) : null}
        {o?.expiringSoon ? <Text style={[as.hint, { color: A.danger }]}>{o.expiringSoon} {o.expiringSoon === 1 ? 'bon traci' : 'bony tracą'} ważność w ciągu 30 dni — klienci dostaną przypomnienie.</Text> : null}

        <Card>
          <Text style={as.h2}>Klient przyszedł z bonem</Text>
          <TextInput value={code} onChangeText={setCode} placeholder="Kod z bonu, np. ZAP-K7M2-9QX4" placeholderTextColor="#A99A8C" autoCapitalize="characters"
            autoCorrect={false} style={as.input} accessibilityLabel="Kod bonu do sprawdzenia" onSubmitEditing={find} />
          <Btn label="Sprawdź kod" kind="secondary" onPress={find} />
        </Card>

        <View style={as.wrap}>
          {FILTERS.map((f) => <Pill key={f.key} label={f.label} selected={filter === f.key} onPress={() => setFilter(f.key)} />)}
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TextInput value={search} onChangeText={setSearch} placeholder={s.isOwner ? 'Szukaj: imię, telefon, numer, kod' : deskMay(s, 'phones') ? 'Imię, telefon, numer, koniec kodu' : 'Szukaj: imię, numer, koniec kodu'} placeholderTextColor="#A99A8C"
            style={[as.input, { flex: 1 }]} accessibilityLabel="Szukaj bonu" onSubmitEditing={() => reload(filter, search)} returnKeyType="search" />
          <Btn label="Szukaj" kind="secondary" onPress={() => reload(filter, search)} />
        </View>
        {error ? <Text style={{ color: A.danger }}>{error}</Text> : null}
        {!list.length && !error ? <Text style={as.hint}>{search ? 'Nic nie znaleziono.' : 'Brak bonów w tej grupie.'}</Text> : null}
        {people.length ? (
          <View style={as.wrap}>
            <Pill label="Czyje: wszystkie" selected={who === 'all'} onPress={() => setWhose('all')} />
            <Pill label="Zapiecka" selected={who === 'zapiecek'} onPress={() => setWhose('zapiecek')} />
            {people.map(([id, name]) => <Pill key={id} label={`u: ${name}`} selected={who === id} onPress={() => setWhose(id)} />)}
          </View>
        ) : null}
        {list.length && !shown.length ? <Text style={as.hint}>Brak bonów w tej grupie.</Text> : null}
        {shown.map((v) => (
          <Pressable key={v.id} accessibilityRole="button" accessibilityLabel={`Bon nr ${v.number}: ${v.title}`} onPress={() => open(v)}
            style={({ pressed }) => [as.card, { gap: 3, paddingVertical: 10 }, pressed && { borderColor: A.accent }]}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <StateBadge state={v.state} light />
              <Text style={as.hint}>nr {v.number}</Text>
            </View>
            <Text style={[as.body, { fontWeight: '700' }]}>{v.title}</Text>
            <Text style={as.hint}>{[voucherAt(v), v.recipientName ? `dla: ${v.recipientName}` : null, v.buyerName ? `kupił(a): ${v.buyerName}` : null].filter(Boolean).join(' · ') || 'bez imion'}</Text>
            <Text style={as.hint}>{v.state === 'pending' ? `${choiceText(v.payChoice)} · ${money(v.value)}`
              : `${voucherWorth(v)}${v.validUntil ? ` · ważny do ${plDate(v.validUntil)}` : ''}`}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <BottomBar>
        <Btn label="+ Sprzedaj bon" onPress={() => router.push('/admin/bon-nowy')} style={{ flex: 1 }} />
      </BottomBar>
    </View>
  );
}

function Stat({ n, l, warn, onPress }: { n: string; l: string; warn?: boolean; onPress?: () => void }) {
  return (
    <Pressable accessibilityRole={onPress ? 'button' : undefined} onPress={onPress} disabled={!onPress}
      style={{ flex: 1, backgroundColor: A.card, borderRadius: 14, padding: 12, borderWidth: 1, borderColor: warn ? A.danger : A.line }}>
      <Text style={{ fontSize: 20, fontWeight: '800', color: warn ? A.danger : A.text }}>{n}</Text>
      <Text style={as.hint}>{l}</Text>
    </Pressable>
  );
}
