import { Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Linking, Platform, ScrollView, Text, View } from 'react-native';
import { A, as, Btn, Card, DeskGate, Field, Label, ModeBadge, Pill } from '@/src/admin-ui';
import { deskMay } from '@/src/desk';
import { HistoryLink } from '@/src/history-ui';
import { moneyFromText } from '@/src/number-text';
import { ItemPayments } from '@/src/pay-admin-ui';
import type { ApiError } from '@/src/backend';
import { futureVisitsText, undoneText, undoQuestion, usedText, voucherRefund } from '@/src/refund-text';
import { failTitle, newSaver } from '@/src/request-id';
import { useSession } from '@/src/session';
import { isoDate } from '@/src/slots';
import { confirmAsk, notify } from '@/src/ui';
import { printVoucher, shareVoucherPdf, shareVoucherWhatsApp, StateBadge, VoucherCard } from '@/src/voucher-ui';
import { addMonths, deskEveningHint, earlyLine, money, PAID_WITH, plDate, voucherAdmin, voucherAt, type PaidWith, type Voucher } from '@/src/vouchers';

const METHODS: PaidWith[] = ['cash', 'card', 'blik', 'transfer', 'other'];

// Jeden bon: pokaż / wyślij / wydrukuj, opłacenie, wykorzystanie (całość albo część), cofnięcie, ważność, poprawki.
// Recepcja (0094): opłacenie i wykorzystanie, cofnięcie z przełącznikiem. Ważność, poprawki, wpłaty online i zwroty ma właściciel.
export default function AdminVoucherScreen() {
  return <DeskGate title="Bon"><AdminVoucher /></DeskGate>;
}

function AdminVoucher() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const s = useSession(), owner = s.isOwner, canUndo = deskMay(s, 'undo');
  const [v, setV] = useState<Voucher | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [method, setMethod] = useState<PaidWith>('cash');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [edit, setEdit] = useState<Record<string, string> | null>(null);
  const [busy, setBusy] = useState(false);
  const [once] = useState(newSaver);
  useFocusEffect(useCallback(() => {
    let cancelled = false;
    voucherAdmin.get(id).then((r) => { if (!cancelled) setV(r); }, (e) => { if (!cancelled) setError((e as Error).message); });
    return () => { cancelled = true; };
  }, [id]));
  const header = <Stack.Screen options={{ title: v ? `Bon nr ${v.number}` : 'Bon', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />;
  if (!v) return <View style={[as.screen, as.content]}>{header}<Text style={as.hint}>{error ?? 'Wczytuję…'}</Text></View>;

  const run = async (fn: () => Promise<Voucher | void>, ok?: [string, string?] | ((r: Voucher | void) => [string, string?])) => {
    setBusy(true);
    try {
      const r = await fn();
      if (r) setV(r);
      if (ok) notify(...(typeof ok === 'function' ? ok(r) : ok));
    } catch (e) {
      notify(failTitle(e), (e as Error).message);
      if ((e as ApiError).code !== 'unsure') voucherAdmin.get(id).then(setV, () => {}); // prawdziwy stan z bazy; przy „unsure” przeczytaliśmy go przed chwilą
    } finally {
      setBusy(false);
    }
  };
  // klient mógł właśnie zapłacić online: nie anulujemy ważnego bonu z ekranu, który pokazuje jeszcze „do opłacenia”
  const cancel = async () => {
    const now = await voucherAdmin.get(v.id);
    if (now.state !== v.state) { setV(now); throw new Error('Stan tego bonu właśnie się zmienił. Sprawdź go i zdecyduj jeszcze raz.'); }
    return voucherAdmin.cancel(v.id, v.state === 'pending' ? 'Brak wpłaty' : 'Zwrot');
  };
  const live = v.state === 'active' || v.state === 'expired';
  const redeem = () => {
    let a: number | null = null;
    if (v.kind === 'amount') {
      a = amount.trim() ? moneyFromText(amount) : v.balance;
      if (a == null || !Number.isFinite(a) || a <= 0) return notify('Wpisz kwotę', 'Ile złotych klient płaci bonem?');
    }
    const what = v.kind === 'amount' ? `${money(a)} z bonu (zostanie ${money(Math.max(0, (v.balance ?? 0) - (a ?? 0)))})` : [`${v.title} — w całości.`, deskEveningHint(v, true)].filter(Boolean).join(' ');
    confirmAsk('Wykorzystać bon?', what, 'Wykorzystaj', () => run(async () => {
      const r = await once({ id: v.id, amount, note }, (requestId) => voucherAdmin.redeem(v.id, a, note, requestId), {
        seen: v.redemptions.map((x) => x.requestId),
        check: async (requestId) => { const now = await voucherAdmin.get(v.id); setV(now); return now.redemptions.some((x) => x.requestId === requestId) ? now : null; },
      });
      setAmount(''); setNote('');
      return r;
    }, (r) => ['Gotowe', usedText(r)]));
  };
  const future = futureVisitsText(v.futureVisits, 'bon'), refund = voucherRefund(v);
  const base = v.validUntil && v.validUntil > isoDate(new Date()) ? v.validUntil : isoDate(new Date());
  const extend = (m: number) => {
    const d = addMonths(base, m);
    confirmAsk('Przedłużyć ważność?', `Nowa data: ${plDate(d)}`, 'Przedłuż', () => run(() => voucherAdmin.extend(v.id, d), ['Ważność przedłużona', `Do ${plDate(d)}`]));
  };
  const fields: [keyof Voucher, string, number][] = [
    ['recipientName', 'Dla kogo', 60], ['fromName', 'Od kogo', 60], ['message', 'Życzenia', 200], ['buyerName', 'Kupujący', 80], ['buyerPhone', 'Telefon kupującego', 30], ['note', 'Notatka (tylko dla Ciebie)', 500],
  ];

  return (
    <View style={as.screen}>
      {header}
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
          <StateBadge state={v.state} light />
          <Text style={[as.hint, { flexShrink: 1, textAlign: 'right' }]}>
            {[v.source === 'app' ? 'zamówiony w aplikacji' : v.source === 'reward' ? 'nagroda z karty wizyt' : 'sprzedany na miejscu', voucherAt(v), plDate(v.createdAt.slice(0, 10))].filter(Boolean).join(' · ')}
          </Text>
        </View>
        <VoucherCard v={v} />
        {v.codeHidden ? <Text style={as.hint}>Cały kod widzi właściciel i osoba, która sprzedała bon. Klient ma kod na swoim bonie.</Text> : null}

        {v.state === 'pending' ? (
          <Card>
            <Text style={as.h2}>Klient zapłacił?</Text>
            <Text style={as.hint}>{v.payChoice === 'online' ? `Klient wybrał płatność online: po wpłacie bon uruchomi się sam. Zaznacz tu tylko wtedy, gdy zapłacił Ci na miejscu ${money(v.value)}.` : v.payChoice === 'transfer' ? `Sprawdź przelew z tytułem „Bon nr ${v.number}” na ${money(v.value)}.` : `Do zapłaty ${money(v.value)}.`} Po opłaceniu klient dostanie kod i powiadomienie.</Text>
            <View style={as.wrap}>{METHODS.map((m) => <Pill key={m} label={PAID_WITH[m]} selected={method === m} onPress={() => setMethod(m)} />)}</View>
            <Btn label={`Opłacony — ${PAID_WITH[method].toLowerCase()}`} onPress={busy ? undefined : () => run(() => voucherAdmin.markPaid(v.id, method), ['Bon opłacony', 'Kod jest aktywny.'])} />
          </Card>
        ) : null}

        {owner ? <ItemPayments itemId={v.id} stamp={v.state} /> : null}

        {v.state === 'active' ? (
          <Card>
            <Text style={as.h2}>Wykorzystaj bon</Text>
            {v.kind === 'amount' ? (
              <Field label="Kwota" hint={`Na bonie: ${money(v.balance)}. Puste = cała reszta.`} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder={String(v.balance ?? '')} />
            ) : <Text style={as.hint}>Bon na usługę wykorzystuje się w całości.</Text>}
            {v.evening ? <Text style={as.body}>{deskEveningHint(v, true)}</Text> : null}
            <Field label="Za co (opcjonalnie)" value={note} onChangeText={setNote} max={200} placeholder="np. masaż 60 min, Ania" />
            <Btn label="Wykorzystaj" onPress={busy ? undefined : redeem} />
          </Card>
        ) : null}

        {v.code && !v.codeHidden && (v.state === 'active' || v.state === 'pending') ? (
          <Card>
            <Text style={as.h2}>Wyślij albo wydrukuj</Text>
            <Btn label={Platform.OS === 'web' ? 'Drukuj albo zapisz PDF' : 'Wyślij bon (PDF)'} kind="secondary" onPress={busy ? undefined : () => run(() => shareVoucherPdf(v))} />
            <Btn label="Wyślij kod na WhatsApp" kind="secondary" onPress={() => run(() => shareVoucherWhatsApp(v))} />
            {Platform.OS !== 'web' ? <Btn label="Drukuj" kind="secondary" onPress={busy ? undefined : () => run(() => printVoucher(v))} /> : null}
            {v.state === 'pending' ? <Text style={[as.hint, { color: A.danger }]}>Bon jest jeszcze nieopłacony — kod zadziała dopiero po opłaceniu.</Text> : null}
          </Card>
        ) : null}

        {live && owner ? (
          <Card>
            <Label hint={v.validUntil ? `Teraz: do ${plDate(v.validUntil)}` : undefined}>Przedłuż ważność</Label>
            <View style={as.wrap}>
              {[1, 3, 6].map((m) => <Pill key={m} label={`+${m} ${m === 1 ? 'miesiąc' : 'miesiące'}`} onPress={() => extend(m)} />)}
            </View>
          </Card>
        ) : null}

        <Card>
          <Text style={as.h2}>Kto kupił</Text>
          <Text style={as.body}>{v.buyerName ?? 'bez imienia'}{v.buyerAccount ? ' (konto w aplikacji)' : ''}</Text>
          {v.buyerPhone ? <Btn kind="link" label={`Zadzwoń: ${v.buyerPhone}`} onPress={() => Linking.openURL(`tel:${v.buyerPhone!.replace(/\s/g, '')}`)} style={{ alignSelf: 'flex-start' }} /> : null}
          {v.buyerEmail ? <Text style={as.hint}>{v.buyerEmail}</Text> : null}
          {v.holderName ? <Text style={as.hint}>Dodany do konta: {v.holderName}</Text> : null}
          <Text style={as.hint}>{v.paidAt ? `Opłacony ${plDate(v.paidAt.slice(0, 10))}${v.paidWith ? ` · ${PAID_WITH[v.paidWith].toLowerCase()}` : ''}` : 'Nieopłacony'}</Text>
          {earlyLine(v) ? <Text style={as.hint}>{earlyLine(v)}</Text> : null}
          {v.note ? <Text style={as.body}>Notatka: {v.note}</Text> : null}
          {edit ? (
            <>
              {fields.map(([k, label, max]) => (
                <Field key={k} label={label} value={edit[k] ?? ''} max={max} multiline={k === 'message' || k === 'note'}
                  onChangeText={(t) => setEdit({ ...edit, [k]: t })} />
              ))}
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Btn label="Anuluj" kind="secondary" style={{ flex: 1 }} onPress={() => setEdit(null)} />
                <Btn label="Zapisz" style={{ flex: 1 }} onPress={busy ? undefined : () => run(async () => {
                  const r = await voucherAdmin.update(v.id, edit);
                  setEdit(null);
                  return r;
                }, ['Zapisano'])} />
              </View>
            </>
          ) : !owner ? null : (
            <Btn label="Popraw imiona, życzenia, notatkę" kind="link" style={{ alignSelf: 'flex-start' }}
              onPress={() => setEdit(Object.fromEntries(fields.map(([k]) => [k, String(v[k] ?? '')])))} />
          )}
        </Card>

        {v.redemptions.length ? (
          <Card>
            <Text style={as.h2}>Historia</Text>
            {v.redemptions.map((r) => (
              <View key={r.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={[as.body, { flex: 1 }, r.undone && { textDecorationLine: 'line-through', color: A.muted }]}>
                  {plDate(r.at.slice(0, 10))} · {r.amount == null ? 'w całości' : money(r.amount)}{r.note ? ` · ${r.note}` : ''}
                </Text>
                {canUndo && !r.undone && v.state !== 'cancelled' ? (
                  <Btn kind="link" label="Cofnij" onPress={() => confirmAsk('Cofnąć użycie bonu?', undoQuestion(v, r), 'Cofnij',
                    () => run(() => voucherAdmin.undo(r.id), (x) => ['Cofnięte', x ? undoneText(x) : undefined]))} />
                ) : null}
              </View>
            ))}
          </Card>
        ) : null}

        {owner && v.state === 'active' && (future || refund) ? (
          <Card>
            <Text style={as.h2}>Zwrot pieniędzy</Text>
            {future ? <Text style={[as.body, { fontWeight: '700' }]}>{future}</Text> : null}
            {refund ? <Text style={as.body}>{refund}</Text> : null}
          </Card>
        ) : null}
        {!owner && (v.state === 'pending' || live) ? <Text style={as.hint}>Ważność, poprawki, anulowanie i zwroty prowadzi właściciel.</Text> : null}
        {owner && (v.state === 'pending' || v.state === 'active') ? (
          <Btn kind="danger" label={v.state === 'pending' ? 'Anuluj zamówienie' : 'Anuluj bon (zwrot pieniędzy)'}
            onPress={() => confirmAsk(v.state === 'pending' ? 'Anulować zamówienie?' : 'Anulować bon?',
              v.state === 'pending' ? 'Klient dostanie informację, że zamówienie anulowano.' : ['Kod przestanie działać.', future, refund ?? 'Zrób to tylko, gdy oddajesz pieniądze albo to pomyłka.'].filter(Boolean).join(' '),
              'Zatwierdź anulowanie', () => run(cancel, ['Anulowano']))} />
        ) : null}
        {v.cancelReason && v.state === 'cancelled' ? <Text style={as.hint}>Powód: {v.cancelReason}</Text> : null}
        <HistoryLink kind="voucher" id={v.id} />
      </ScrollView>
    </View>
  );
}
