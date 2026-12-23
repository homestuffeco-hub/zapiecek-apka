import { Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { A, as, Btn, Card, ModeBadge, NumberField, OwnerGate, Pill } from '@/src/admin-ui';
import { openItem, PaymentLine, ReviewCard } from '@/src/pay-admin-ui';
import { hoursText, keysRejected, modeBlock, OPERATORS, paymentAdmin, providerName, usePayments, type MailState, type OperatorId, type OperatorState, type PayMode, type ServerState } from '@/src/payments';
import { useSession } from '@/src/session';
import { confirmAsk, notify } from '@/src/ui';

const MODES: [PayMode, string][] = [['off', 'Wyłączone'], ['test', 'Tylko dla mnie (próba)'], ['on', 'Dla wszystkich']];
const ABOUT: Record<PayMode, string> = {
  off: 'Klienci płacą za bony i karnety jak dotąd: na miejscu albo przelewem.',
  test: '„Zapłać teraz” widzisz tylko Ty na swoim koncie. Kup bon jak klient i sprawdź całą drogę.',
  on: 'Każdy klient może od razu zapłacić BLIK-iem, Google Pay albo kartą. Bon lub karnet uruchamia się sam.',
};
// Obaj operatorzy robią to samo i każdy ma własną umowę; wystarczy jeden.
const TITLE: Record<OperatorId, string> = { payu: 'PayU: BLIK, Google Pay, karta', p24: 'Przelewy24: BLIK, Google Pay, karta' };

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
  const [server, setServer] = useState<ServerState | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [hours, setHours] = useState<number | null>(null); // null = bez zmian
  const [busy, setBusy] = useState(false);
  const [pulling, setPulling] = useState(false);

  const load = useCallback(async () => {
    await Promise.all([
      paymentAdmin.load().then(() => setError(null), (e) => setError((e as Error).message)),
      paymentAdmin.server().then((r) => { setServer(r); setServerError(null); }, (e) => { setServer(null); setServerError((e as Error).message); }),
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
  const everyone = OPERATORS.filter((id) => settings[id] === 'on');
  // co widzą klienci, gdy ten operator ma tryb `m`, a drugi może być włączony dla wszystkich
  const about = (id: OperatorId, m: PayMode) => {
    const other = everyone.find((x) => x !== id);
    if (!other || m === 'on') return ABOUT[m];
    return m === 'off' ? `Klienci płacą przez ${providerName(other)}.`
      : `${providerName(id)} widzisz tylko Ty, a klienci płacą przez ${providerName(other)}. Kup bon jak klient i przy „Płatność obsłuży” wybierz ${providerName(id)}.`;
  };
  const choose = (id: OperatorId, m: PayMode) => {
    if (m === settings[id]) return;
    const block = modeBlock(id, m, server && server[id], mode);
    if (block) return notify('Jeszcze nie można włączyć', block);
    const other = everyone.find((x) => x !== id); // drugi operator, który klientom zostaje
    if (m === 'on') confirmAsk('Włączyć dla wszystkich?', (other ? `Klienci będą wybierać między ${providerName(other)} a ${providerName(id)}.` : 'Klienci od razu zobaczą „Zapłać teraz” przy bonach i karnetach.') + ` Pieniądze trafią na konto w ${providerName(id)}.` + (server && server.mail !== 'ok' ? ' Uwaga: poczta aplikacji nie działa, więc po każdej wpłacie trzeba samemu wysłać klientowi e-mail z potwierdzeniem zakupu.' : ''), 'Włącz płatności', () => save({ [id]: m }, ABOUT.on));
    else if (settings[id] === 'on') confirmAsk('Wyłączyć klientom?', (other ? `Będą płacić przez ${providerName(other)}.` : 'Nie zobaczą już „Zapłać teraz”.') + ' Rozpoczęte płatności dokończą się normalnie.', 'Wyłącz klientom', () => save({ [id]: m }, about(id, m)));
    else save({ [id]: m }, about(id, m));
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

        {OPERATORS.map((id) => (
          <Card key={id}>
            <Text accessibilityRole="header" style={as.h2}>{TITLE[id]}</Text>
            <View style={as.wrap}>{MODES.map(([m, label]) => <Pill key={m} label={label} selected={settings[id] === m} disabled={busy} onPress={() => choose(id, m)} />)}</View>
            <Text style={as.body}>{about(id, settings[id])}</Text>
            {mode === 'live' && !serverError ? <Keys id={id} op={server && server[id]} /> : null}
          </Card>
        ))}
        {serverError ? (
          <Card>
            <Text style={[as.hint, { color: A.danger }]}>Nie udało się sprawdzić, czy płatności i poczta działają. {serverError}</Text>
            <Btn kind="secondary" label="Sprawdź ponownie" onPress={load} />
          </Card>
        ) : mode === 'live' && server ? (
          <Card>
            <Text accessibilityRole="header" style={as.h2}>E-mail z potwierdzeniem zakupu</Text>
            <Text style={[as.hint, { color: MAIL[server.mail][1], fontWeight: '700' }]}>{MAIL[server.mail][0]}</Text>
          </Card>
        ) : null}
        <Text style={as.hint}>Wystarczy jeden operator. Gdy włączysz obu, klient sam wybierze, przez którego płaci.</Text>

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

/** Czy serwer ma działające klucze tego operatora. */
function Keys({ id, op }: { id: OperatorId; op: OperatorState | null }) {
  const name = providerName(id);
  if (!op) return <Text style={as.hint}>Sprawdzam połączenie z {name}…</Text>;
  const [text, color] = op.rejected ? [keysRejected(id), A.danger]
    : op.down ? [`${name} teraz nie odpowiada. Pociągnij ekran w dół, żeby sprawdzić ponownie.`, A.danger]
    : !op.ready ? [`Konto ${name} nie jest jeszcze podłączone.`, A.muted]
    : op.sandbox ? [`Połączone ze środowiskiem testowym ${name}. Płatności są na niby.`, A.muted]
    // sprawdzenie Przelewy24 nie obejmuje klucza CRC: zły wychodzi dopiero przy płaceniu
    : [id === 'p24' ? 'Połączenie z Przelewy24 działa. Zanim włączysz je wszystkim, zrób jedną płatność na próbę.' : `Konto ${name} podłączone i działa.`, A.ok];
  return <Text style={[as.hint, { color, fontWeight: '700' }]}>{text}</Text>;
}
