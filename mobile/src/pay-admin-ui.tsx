// Wpłaty online w Panelu właściciela: jedna wpłata do wyjaśnienia (zwrot albo „Załatwione”) i lista wpłat przy bonie/karnecie.
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { A, as, Btn, Card, Field } from './admin-ui';
import { methodLabel, parseRefund, paymentAdmin, paymentState, problemText, providerName, receiptState, refundHint, usedText, type AdminPayment } from './payments';
import { formatDateTime } from './slots';
import { confirmAsk, notify } from './ui';
import { money } from './vouchers';

export const openItem = (x: AdminPayment) => { if (x.itemId) router.push({ pathname: x.kind === 'pass' ? '/admin/karnet' : '/admin/bon', params: { id: x.itemId } }); };
const when = (x: AdminPayment) => formatDateTime(new Date(x.paidAt ?? x.createdAt));
const how = (x: AdminPayment) => `${methodLabel(x.method)} przez ${providerName(x.provider)}${x.sandbox ? ' · PRÓBA, nie prawdziwe pieniądze' : ''}`;

/** Wpłata, z którą właściciel musi coś zrobić. */
export function ReviewCard({ x }: { x: AdminPayment }) {
  const [form, setForm] = useState<'refund' | 'resolve' | null>(null);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const running = x.refundStatus === 'requested' || x.refundStatus === 'pending';

  const run = async (fn: () => Promise<[string, string]>) => {
    setBusy(true);
    try {
      notify(...await fn());
    } catch (e) {
      notify('Nie udało się', (e as Error).message);
      paymentAdmin.load().catch(() => {}); // przerwane połączenie: serwer mógł już przyjąć polecenie, więc pokazujemy prawdziwy stan
    } finally { setBusy(false); }
  };
  const askRefund = () => {
    const r = parseRefund(amount, x.amount);
    if (r.error !== undefined) return notify('Sprawdź kwotę', r.error);
    confirmAsk('Oddać pieniądze?', `${money(r.amount)} wróci do klienta${x.client ? ` (${x.client})` : ''} przez ${providerName(x.provider)}. Zwrotu nie da się cofnąć.`, `Oddaj ${money(r.amount)}`, () => run(async () => {
      const out = await paymentAdmin.refund(x.id, r.amount);
      setForm(null);
      if (out.status === 'failed') return ['Zwrot nieudany', `${providerName(x.provider)} nie przyjął zwrotu. Powód jest przy wpłacie.`];
      return out.status === 'done' ? ['Pieniądze oddane', 'Klient zobaczy je na koncie zwykle w ciągu kilku dni.']
        : ['Zwrot zlecony', out.later ? `${providerName(x.provider)} chwilowo nie odpowiada. Ponowimy sami, nic więcej nie trzeba robić.` : 'Damy znać tutaj, gdy operator go zakończy.'];
    }));
  };
  const resolve = () => run(async () => { await paymentAdmin.resolve(x.id, note); return ['Załatwione', 'Wpłata zniknęła z listy „Do wyjaśnienia”.']; });

  return (
    <Card style={{ borderColor: A.danger }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
        <Text style={[as.h2, { flex: 1 }]}>{x.label}</Text>
        <Text style={as.h2}>{money(x.amount)}</Text>
      </View>
      <Text style={as.body}>{problemText(x)}</Text>
      <Text style={as.hint}>{[x.client, when(x), how(x)].filter(Boolean).join(' · ')}</Text>
      {usedText(x) ? <Text style={[as.body, { fontWeight: '700' }]}>{usedText(x)}</Text> : null}
      {x.resolvedNote ? <Text style={as.body}>Wcześniejsza notatka: {x.resolvedNote}</Text> : null}
      {x.refundStatus === 'done' ? <Text style={[as.body, { fontWeight: '700' }]}>Oddano już {money(x.refundAmount ?? 0)} w panelu {providerName(x.provider)}. Resztę oddaj też tam, a tutaj wybierz „Załatwione inaczej”.</Text> : null}
      {x.clientPhone ? <Btn kind="link" label={`Zadzwoń: ${x.clientPhone}`} onPress={() => Linking.openURL(`tel:${x.clientPhone!.replace(/\s/g, '')}`)} style={{ alignSelf: 'flex-start' }} /> : null}
      {x.refundStatus === 'failed' ? <Text style={[as.body, { color: A.danger }]}>Zwrot się nie udał{x.refundError ? `: ${x.refundError}` : '.'}</Text> : null}
      {x.refundStuck ? <Text style={[as.body, { fontWeight: '700' }]}>Zwrot {money(x.refundAmount ?? x.amount)} jest zlecony, ale od kilku dni nie wiemy, czy doszedł. Sprawdź go w panelu {providerName(x.provider)}. Gdy pieniądze wróciły do klienta, wybierz „Załatwione inaczej”.</Text> : null}
      {running && !x.refundStuck ? <Text style={[as.body, { fontWeight: '700' }]}>Zwrot {money(x.refundAmount ?? x.amount)} jest w trakcie. Sprawdzamy go sami, zwykle trwa to do kilku dni.</Text> : form === 'refund' ? (
        <>
          <Field label="Ile oddać (zł)" hint={`Najwyżej ${money(x.amount)}.`} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
          <Btn label={busy ? 'Zlecam zwrot…' : 'Oddaj pieniądze'} disabled={busy} onPress={askRefund} />
          <Btn label="Wróć" kind="secondary" disabled={busy} onPress={() => setForm(null)} />
        </>
      ) : form === 'resolve' ? (
        <>
          <Field label="Jak załatwione (opcjonalnie)" hint="Notatka tylko dla Ciebie, np. „oddane gotówką”." value={note} onChangeText={setNote} max={200} />
          <Btn label={busy ? 'Zapisuję…' : 'Załatwione, usuń z listy'} disabled={busy || note.length > 200} onPress={resolve} />
          <Btn label="Wróć" kind="secondary" disabled={busy} onPress={() => setForm(null)} />
        </>
      ) : (
        <>
          {x.refundStatus === 'done' || x.refundStuck ? null : <Btn label="Oddaj pieniądze" disabled={busy} onPress={() => { setAmount(String(refundHint(x) ?? '').replace('.', ',')); setForm('refund'); }} />}
          <Btn label="Załatwione inaczej" kind="secondary" disabled={busy} onPress={() => setForm('resolve')} />
        </>
      )}
      {x.itemId ? <Btn kind="link" label={x.kind === 'pass' ? 'Otwórz karnet' : 'Otwórz bon'} onPress={() => openItem(x)} style={{ alignSelf: 'flex-start' }} /> : null}
    </Card>
  );
}

/** Jedna wpłata na liście (bez działań poza `children`). */
export function PaymentLine({ x, title, children }: { x: AdminPayment; title: string; children?: React.ReactNode }) {
  const s = paymentState(x), mail = receiptState(x);
  return (
    <View style={{ gap: 2 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
        <Text style={[as.body, { flex: 1, fontWeight: '700' }]}>{title}</Text>
        <Text style={[as.body, { fontWeight: '700' }]}>{money(x.amount)}</Text>
      </View>
      <Text style={as.hint}>{[x.client, when(x), how(x)].filter(Boolean).join(' · ')}</Text>
      <Text style={[as.hint, { fontWeight: '700', color: s.tone === 'ok' ? A.ok : s.tone === 'bad' ? A.danger : A.muted }]}>{s.text}</Text>
      {x.resolvedNote ? <Text style={as.hint}>Notatka: {x.resolvedNote}</Text> : null}
      {x.externalId ? <Text selectable style={as.hint}>Numer w {providerName(x.provider)}: {x.externalId}</Text> : null}
      {mail ? <Text style={[as.hint, mail.bad && { color: A.danger, fontWeight: '700' }]}>{mail.text}</Text> : null}
      {children}
    </View>
  );
}

function Resend({ x, onDone }: { x: AdminPayment; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  if (!receiptState(x)?.again) return null;
  const send = async () => {
    setBusy(true);
    try { await paymentAdmin.resendReceipt(x.id); notify('Gotowe', 'E-mail z potwierdzeniem wyjdzie w ciągu kilku minut.'); onDone(); }
    catch (e) { notify('Nie udało się', (e as Error).message); } finally { setBusy(false); }
  };
  return <Btn kind="link" label={busy ? 'Chwileczkę…' : 'Wyślij potwierdzenie jeszcze raz'} disabled={busy} onPress={send} style={{ alignSelf: 'flex-start' }} />;
}

/** Wpłaty online za jeden bon albo karnet; nic nie pokazuje, gdy ich nie było. Świeże przy każdym wejściu na ekran i po zmianie bonu (`stamp`). */
export function ItemPayments({ itemId, stamp }: { itemId: string; stamp: string }) {
  const [list, setList] = useState<AdminPayment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const again = useCallback(() => setRound((r) => r + 1), []);
  useFocusEffect(useCallback(() => {
    let cancelled = false;
    paymentAdmin.forItem(itemId).then((r) => { if (!cancelled) { setList(r); setError(null); } }, (e) => { if (!cancelled) setError((e as Error).message); });
    return () => { cancelled = true; };
    // stamp, round: „wczytaj jeszcze raz”
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemId, stamp, round]));
  if (error) return <Card><Text style={as.hint}>Nie udało się wczytać wpłat online: {error}</Text><Btn kind="secondary" label="Spróbuj ponownie" onPress={again} /></Card>;
  if (!list.length) return null;
  const waits = list.some((x) => x.problem && !x.resolvedAt);
  return (
    <Card style={waits ? { borderColor: A.danger } : undefined}>
      <Text style={as.h2}>Wpłaty online</Text>
      {list.map((x) => <PaymentLine key={x.id} x={x} title={when(x)}><Resend x={x} onDone={again} /></PaymentLine>)}
      {waits ? <Btn label="Do wyjaśnienia" onPress={() => router.push('/admin/platnosci')} /> : null}
    </Card>
  );
}
