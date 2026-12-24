// Rozliczenie wizyty (z Planu dnia albo listy gości): ile klient zapłacił na miejscu i jak.
// Dopiero wtedy kwota wchodzi do utargu. Pomyłka? „Cofnij rozliczenie”.
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { A, as, Btn, Card, Field, ModeBadge, NoConnection, Pill } from '@/src/admin-ui';
import { deskMay } from '@/src/desk';
import { accountMissing, useSession } from '@/src/session';
import { METHOD_LABEL, METHODS, settleBooking, unsettleBooking, zl, type PayMethod } from '@/src/settlement';
import { moneyFromText } from '@/src/number-text';
import { confirmAsk, notify } from '@/src/ui';

type Params = { b?: string; name?: string; what?: string; price?: string; due?: string; pass?: string; voucher?: string; sa?: string; sm?: string };

// Właściciel i recepcja (0094) — każda wizyta; masażysta — swoje masaże (0026; baza sprawdza, czyja to wizyta).
export default function SettleScreen() {
  const s = useSession();
  if (s.isOwner || s.me?.therapistId || s.desk) return <Settle canUndo={deskMay(s, 'undo') || !!s.me?.therapistId} fixed={!s.isOwner && !s.me?.therapistId} />;
  return (
    <View style={[as.screen, as.content]}>
      <Stack.Screen options={{ title: 'Rozlicz wizytę', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      {s.ready && accountMissing(s) ? <NoConnection />
        : <Card><Text style={as.body}>{s.ready ? 'Rozliczać wizyty mogą właściciel, recepcja i masażyści.' : 'Wczytuję…'}</Text></Card>}
    </View>
  );
}

// canUndo: właściciel, recepcja z przełącznikiem „Może cofać rozliczenia” i masażysta przy swoich wizytach
// fixed: recepcja rozlicza dokładnie to, co jest do zapłaty; inną kwotę wpisuje właściciel, baza też tego pilnuje
function Settle({ canUndo, fixed }: { canUndo: boolean; fixed: boolean }) {
  const p = useLocalSearchParams<Params>();
  const due = p.due != null && p.due !== '' ? Number(p.due) : null;
  const settled = p.sa != null && p.sa !== '';
  const [amount, setAmount] = useState(due != null ? String(due).replace('.', ',') : '');
  const [method, setMethod] = useState<PayMethod | null>(null);
  const [busy, setBusy] = useState(false);
  const value = fixed ? due ?? NaN : moneyFromText(amount) ?? NaN;

  const save = async () => {
    if (!p.b) return;
    if (!Number.isFinite(value) || value < 0) return notify('Wpisz kwotę', 'Ile klient zapłacił na miejscu? Wpisz 0, jeśli nic (np. całość z bonu albo karnetu).');
    if (value > 0 && !method) return notify('Jak klient zapłacił?', 'Zaznacz: gotówka, karta, BLIK…');
    setBusy(true);
    try {
      await settleBooking(p.b, value, method);
      notify('Rozliczone ✓', `${zl(value)} w utargu.`);
      router.back();
    } catch (e) {
      notify('Nie udało się rozliczyć', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const undo = () => confirmAsk('Cofnąć rozliczenie?', 'Kwota zniknie z utargu, a wizytę rozliczysz jeszcze raz.', 'Cofnij', async () => {
    if (!p.b) return;
    try {
      const warn = await unsettleBooking(p.b);
      notify('Rozliczenie cofnięte', warn ?? 'Możesz rozliczyć wizytę jeszcze raz.');
      router.back();
    } catch (e) {
      notify('Nie udało się', (e as Error).message);
    }
  });

  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: 'Rozlicz wizytę', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Card style={{ gap: 6 }}>
          <Text style={as.h2}>{p.name ?? 'Wizyta'}</Text>
          {p.what ? <Text style={as.hint}>{p.what}</Text> : null}
          {p.price ? <Text style={as.body}>Cena: {zl(Number(p.price))}</Text> : null}
          {p.pass ? <Text style={as.body}>🎟️ Opłacone karnetem</Text> : null}
          {p.voucher ? <Text style={as.body}>🎁 {p.voucher}</Text> : null}
          <Text style={[as.body, { fontWeight: '800' }]}>{due == null ? (fixed ? 'Cena nieustalona, więc tę wizytę rozliczy właściciel.' : 'Cena nieustalona — wpisz, ile klient zapłacił.') : `Do zapłaty na miejscu: ${zl(due)}`}</Text>
        </Card>

        {settled ? (
          <Card>
            <Text style={[as.h2, { color: A.ok }]}>Rozliczona ✓</Text>
            <Text style={as.body}>{zl(Number(p.sa))}{p.sm ? ` · ${METHOD_LABEL[p.sm as PayMethod] ?? p.sm}` : ''}</Text>
            {/* baza i tak pyta o przełącznik i o to, czyja to wizyta */}
            {canUndo ? <Btn label="Cofnij rozliczenie" kind="danger" onPress={undo} /> : <Text style={as.hint}>Pomyłka? Rozliczenie cofnie właściciel.</Text>}
          </Card>
        ) : fixed && due == null ? null : (
          <Card>
            {fixed ? <Text style={as.hint}>Klient zapłacił inną kwotę? Taką wizytę rozlicza właściciel.</Text> : <Field label="Klient zapłacił na miejscu (zł)" hint="Zapłacił inaczej? Wpisz, ile faktycznie (bez napiwku)." value={amount}
              onChangeText={(t) => setAmount(t.replace(/[^0-9,.]/g, ''))} keyboardType="decimal-pad" placeholder="0" />}
            {fixed && due === 0 ? null : <>
              <Text style={as.label}>Jak zapłacił</Text>
              <View style={as.wrap}>
                {METHODS.map((m) => <Pill key={m} label={METHOD_LABEL[m]} selected={method === m} onPress={() => setMethod(m)} />)}
              </View>
            </>}
            <Btn label={busy ? 'Zapisuję…' : `Rozlicz${Number.isFinite(value) ? ` ${zl(value)}` : ''}`} onPress={busy ? undefined : save} disabled={busy} />
          </Card>
        )}
      </ScrollView>
    </View>
  );
}
