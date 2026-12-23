import { Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { A, as, Btn, Card, ModeBadge, NumberField, OwnerGate, Pill } from '@/src/admin-ui';
import { openItem, PaymentLine, ReviewCard } from '@/src/pay-admin-ui';
import { hoursText, modeBlock, paymentAdmin, usePayments, type MailState, type OperatorState, type PayMode } from '@/src/payments';
import { useSession } from '@/src/session';
import { confirmAsk, notify } from '@/src/ui';

const MODES: [PayMode, string][] = [['off', 'Wyłączone'], ['test', 'Tylko dla mnie (próba)'], ['on', 'Dla wszystkich']];
const ABOUT: Record<PayMode, string> = {
  off: 'Klienci płacą za bony i karnety jak dotąd: na miejscu albo przelewem.',
  test: '„Zapłać teraz” widzisz tylko Ty na swoim koncie. Kup bon jak klient i sprawdź całą drogę.',
  on: 'Każdy klient może od razu zapłacić BLIK-iem, Google Pay albo kartą. Bon lub karnet uruchamia się sam.',
};

// Prawo wymaga e-maila z potwierdzeniem zakupu; wysyła go serwer z Gmaila Zapiecka.
const MAIL: Record<MailState, [string, string]> = {
  ok: ['Poczta działa. Klient dostaje e-mail z potwierdzeniem zakupu.', A.ok],
  none: ['Poczta nie jest jeszcze podłączona. Potwierdzenia zakupu trzeba wysyłać klientom samemu.', A.danger],
  rejected: ['Gmail nie przyjmuje hasła aplikacji wpisanego na serwerze. Trzeba je poprawić.', A.danger],
  down: ['Nie udało się teraz połączyć z pocztą. Potwierdzenia wyjdą, gdy znów zadziała.', A.muted],
};

// Płatności online: wpłaty do wyjaśnienia, włącznik, czas na zapłatę i ostatnie wpłaty.
export default function AdminPaymentsScreen() {
  return <OwnerGate title="Płatności online"><AdminPayments /></OwnerGate>;
}

function AdminPayments() {
  const { mode } = useSession();
  const { admin } = usePayments();
  const [error, setError] = useState<string | null>(null);
  const [op, setOp] = useState<OperatorState | null>(null);
  const [opError, setOpError] = useState<string | null>(null);
  const [hours, setHours] = useState<number | null>(null); // null = bez zmian
  const [busy, setBusy] = useState(false);
  const [pulling, setPulling] = useState(false);

  const load = useCallback(async () => {
    await Promise.all([
      paymentAdmin.load().then(() => setError(null), (e) => setError((e as Error).message)),
      paymentAdmin.operator().then((r) => { setOp(r); setOpError(null); }, (e) => { setOp(null); setOpError((e as Error).message); }),
    ]);
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const save = async (p: Parameters<typeof paymentAdmin.saveSettings>[0], done: string) => {
    setBusy(true);
    try { await paymentAdmin.saveSettings(p); setHours(null); notify('Zapisane', done); } catch (e) { notify('Nie udało się zapisać', (e as Error).message); } finally { setBusy(false); }
  };
  const header = <Stack.Screen options={{ title: 'Płatności online', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />;
  if (!admin) {
    return (
      <View style={[as.screen, as.content]}>
        {header}
        {error ? <Card><Text style={as.body}>{error}</Text><Btn label="Spróbuj ponownie" onPress={load} /></Card> : <Text style={as.hint}>Wczytuję…</Text>}
      </View>
    );
  }
  const { settings, review, recent } = admin;
  const choose = (m: PayMode) => {
    if (m === settings.payu) return;
    const block = modeBlock(m, op, mode);
    if (block) return notify('Jeszcze nie można włączyć', block);
    if (m === 'on') confirmAsk('Włączyć dla wszystkich?', 'Klienci od razu zobaczą „Zapłać teraz” przy bonach i karnetach. Pieniądze trafią na konto w PayU.' + (op && op.mail !== 'ok' ? ' Uwaga: poczta aplikacji nie działa, więc po każdej wpłacie trzeba samemu wysłać klientowi e-mail z potwierdzeniem zakupu.' : ''), 'Włącz płatności', () => save({ payu: m }, ABOUT.on));
    else if (settings.payu === 'on') confirmAsk('Wyłączyć klientom?', 'Nie zobaczą już „Zapłać teraz”. Rozpoczęte płatności dokończą się normalnie.', 'Wyłącz klientom', () => save({ payu: m }, ABOUT[m]));
    else save({ payu: m }, ABOUT[m]);
  };
  const h = hours ?? settings.expireHours;

  return (
    <View style={as.screen}>
      {header}
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={async () => { setPulling(true); await load(); setPulling(false); }} tintColor={A.accent} />}>
        <ModeBadge />
        {error ? <Card style={{ borderColor: A.danger }}><Text style={as.body}>Nie udało się odświeżyć: {error}</Text><Btn kind="secondary" label="Spróbuj ponownie" onPress={load} /></Card> : null}

        {review.length ? (
          <>
            <Text accessibilityRole="header" style={as.h1}>Do wyjaśnienia ({review.length})</Text>
            {review.map((x) => <ReviewCard key={x.id} x={x} />)}
          </>
        ) : null}

        <Card>
          <Text accessibilityRole="header" style={as.h2}>PayU: BLIK, Google Pay, karta</Text>
          <View style={as.wrap}>{MODES.map(([m, label]) => <Pill key={m} label={label} selected={settings.payu === m} disabled={busy} onPress={() => choose(m)} />)}</View>
          <Text style={as.body}>{ABOUT[settings.payu]}</Text>
          {mode === 'live' ? <Keys op={op} error={opError} retry={load} /> : null}
        </Card>

        <Card>
          <NumberField label="Ile godzin na zapłatę" hint="Zamówienie „Zapłać teraz” bez wpłaty anuluje się potem samo. Od 1 do 720 godzin." value={h} onChange={setHours} suffix="godz." integer />
          {h !== settings.expireHours ? <Btn label={busy ? 'Zapisuję…' : 'Zapisz'} disabled={busy} onPress={() => save({ expireHours: h }, `Klient ma na zapłatę ${hoursText(h)}.`)} /> : null}
        </Card>

        <Text accessibilityRole="header" style={as.h1}>Ostatnie wpłaty</Text>
        {recent.length ? recent.map((x) => (
          <Pressable key={x.id} accessibilityRole="button" disabled={!x.itemId} onPress={() => openItem(x)} style={({ pressed }) => [as.card, pressed && { borderColor: A.accent }]}>
            <PaymentLine x={x} title={x.label} />
          </Pressable>
        )) : <Card><Text style={as.hint}>{review.length ? 'Poza wpłatami do wyjaśnienia nie ma innych.' : 'Jeszcze nikt nie zapłacił online. Wpłaty pojawią się tutaj same.'}</Text></Card>}
        <Text style={as.hint}>Zwrot za opłacony bon albo karnet: otwórz go, anuluj, a wpłata pojawi się na górze w „Do wyjaśnienia”.</Text>
      </ScrollView>
    </View>
  );
}

/** Czy serwer ma działające klucze PayU. */
function Keys({ op, error, retry }: { op: OperatorState | null; error: string | null; retry: () => void }) {
  if (error) return <><Text style={[as.hint, { color: A.danger }]}>Nie udało się sprawdzić połączenia z PayU. {error}</Text><Btn kind="secondary" label="Sprawdź ponownie" onPress={retry} /></>;
  if (!op) return <Text style={as.hint}>Sprawdzam połączenie z PayU…</Text>;
  const [text, color] = op.rejected ? ['PayU nie przyjmuje kluczy wpisanych na serwerze. Trzeba je poprawić.', A.danger]
    : !op.ready ? ['Konto PayU nie jest jeszcze podłączone.', A.danger]
    : op.sandbox ? ['Połączone ze środowiskiem testowym PayU. Płatności są na niby.', A.muted] : ['Konto PayU podłączone i działa.', A.ok];
  const [mail, mailColor] = MAIL[op.mail];
  return (
    <>
      <Text style={[as.hint, { color, fontWeight: '700' }]}>{text}</Text>
      <Text style={[as.hint, { color: mailColor, fontWeight: '700' }]}>{mail}</Text>
    </>
  );
}
