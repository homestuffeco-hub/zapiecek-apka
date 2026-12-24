import { Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Linking, ScrollView, Text, View } from 'react-native';
import { A, as, Btn, Card, DeskGate, Field, Label, ModeBadge, Pill, Row, Stepper } from '@/src/admin-ui';
import { deskMay } from '@/src/desk';
import { HistoryLink } from '@/src/history-ui';
import { EntryDots, PassBadge } from '@/src/pass-ui';
import { entriesText, leftText, PAID_WITH, passAdmin, willRemainText, type Pass } from '@/src/passes';
import { ItemPayments } from '@/src/pay-admin-ui';
import { plural } from '@/src/plural';
import { futureVisitsText, passRefund } from '@/src/refund-text';
import type { ApiError } from '@/src/backend';
import { failTitle, newSaver } from '@/src/request-id';
import { useSession } from '@/src/session';
import { formatDateTime, isoDate } from '@/src/slots';
import { HEALTH_HINT } from '@/src/remarks';
import { confirmAsk, notify } from '@/src/ui';
import { addMonths, earlyLine, money, plDate, type PaidWith } from '@/src/vouchers';

const METHODS: PaidWith[] = ['cash', 'card', 'blik', 'transfer', 'other'];

// Jeden karnet: opłacenie, „odbij wejście”, historia z cofnięciem, przedłużenie, poprawki, anulowanie.
// Recepcja (0094): opłacenie i wejścia, cofnięcie z przełącznikiem. Ważność, poprawki, wpłaty online i zwroty ma właściciel.
export default function AdminPassScreen() {
  return <DeskGate title="Karnet"><AdminPass /></DeskGate>;
}

function AdminPass() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const s = useSession(), owner = s.isOwner, canUndo = deskMay(s, 'undo');
  const [p, setP] = useState<Pass | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [method, setMethod] = useState<PaidWith>('cash');
  const [entries, setEntries] = useState(1);
  const [note, setNote] = useState('');
  const [edit, setEdit] = useState<{ holderName: string; holderPhone: string; note: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [once] = useState(newSaver);
  useFocusEffect(useCallback(() => {
    let cancelled = false;
    passAdmin.get(id).then((r) => { if (!cancelled) setP(r); }, (e) => { if (!cancelled) setError((e as Error).message); });
    return () => { cancelled = true; };
  }, [id]));
  const header = <Stack.Screen options={{ title: p ? `Karnet nr ${p.number}` : 'Karnet', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />;
  if (!p) return <View style={[as.screen, as.content]}>{header}<Text style={as.hint}>{error ?? 'Wczytuję…'}</Text></View>;

  const run = async (fn: () => Promise<Pass | void>, ok?: [string, string?] | ((r: Pass | void) => [string, string?])) => {
    setBusy(true);
    try {
      const r = await fn();
      if (r) setP(r);
      if (ok) notify(...(typeof ok === 'function' ? ok(r) : ok));
    } catch (e) {
      notify(failTitle(e), (e as Error).message);
      if ((e as ApiError).code !== 'unsure') passAdmin.get(id).then(setP, () => {}); // prawdziwy stan z bazy; przy „unsure” przeczytaliśmy go przed chwilą
    } finally {
      setBusy(false);
    }
  };
  // klient mógł właśnie zapłacić online: nie anulujemy ważnego karnetu z ekranu, który pokazuje jeszcze „do opłacenia”
  const cancel = async () => {
    const now = await passAdmin.get(p.id);
    if (now.state !== p.state) { setP(now); throw new Error('Stan tego karnetu właśnie się zmienił. Sprawdź go i zdecyduj jeszcze raz.'); }
    return passAdmin.cancel(p.id, p.state === 'pending' ? 'Brak wpłaty' : 'Zwrot');
  };
  // saldo w komunikacie jest z bazy, nie z ekranu: po zerwanej sieci ekran mógł jeszcze pokazywać stan sprzed zapisu
  const useEntries = () => run(async () => {
    const r = await once({ id: p.id, entries, note }, (requestId) => passAdmin.use(p.id, n, note, requestId), {
      seen: p.uses.map((u) => u.requestId),
      check: async (requestId) => { const now = await passAdmin.get(p.id); setP(now); return now.uses.some((u) => u.requestId === requestId) ? now : null; },
    });
    setNote(''); setEntries(1);
    return r;
  }, (r) => ['Odbite', r ? `Na karnecie ${leftText(r.left)}.` : undefined]);
  const n = Math.min(entries, Math.max(1, p.left));
  const future = futureVisitsText(p.futureVisits, 'karnet'), refund = passRefund(p);
  const base = p.validUntil && p.validUntil > isoDate(new Date()) ? p.validUntil : isoDate(new Date());
  const extend = (m: number) => {
    const d = addMonths(base, m);
    confirmAsk('Przedłużyć ważność?', `Nowa data: ${plDate(d)}`, 'Przedłuż', () => run(() => passAdmin.extend(p.id, d), ['Ważność przedłużona', `Do ${plDate(d)}`]));
  };

  return (
    <View style={as.screen}>
      {header}
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Card>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <PassBadge state={p.state} light />
            <Text style={as.hint}>{p.source === 'app' ? 'kupiony w aplikacji' : 'sprzedany w Zapiecku'} · {money(p.price)}</Text>
          </View>
          <Text style={as.h1}>{p.holderName ?? 'bez imienia'}</Text>
          <Text style={as.body}>{p.title}{p.therapist ? ` · u: ${p.therapist}` : ''}</Text>
          <EntryDots left={p.left} total={p.entries} color={A.accent} dim={A.line} />
          <Text style={as.body}>{plural(p.left, 'Zostało', 'Zostały', 'Zostało')} <Text style={{ fontWeight: '800' }}>{entriesText(p.left)}</Text> z {p.entries}{p.validUntil ? ` · ważny do ${plDate(p.validUntil)}` : ''}</Text>
          {p.holderPhone ? <Btn kind="link" label={`Zadzwoń: ${p.holderPhone}`} onPress={() => Linking.openURL(`tel:${p.holderPhone!.replace(/\s/g, '')}`)} style={{ alignSelf: 'flex-start' }} /> : null}
          {p.holderEmail ? <Text style={as.hint}>{p.holderEmail}{p.account ? ' · konto w aplikacji' : ''}</Text> : null}
          {earlyLine(p) ? <Text style={as.hint}>{earlyLine(p)}</Text> : null}
          {p.note ? <Text style={as.body}>Notatka: {p.note}</Text> : null}
        </Card>

        {p.state === 'pending' ? (
          <Card>
            <Text style={as.h2}>Klient zapłacił?</Text>
            <Text style={as.hint}>{p.payChoice === 'online' ? `Klient wybrał płatność online: po wpłacie karnet uruchomi się sam. Zaznacz tu tylko wtedy, gdy zapłacił Ci na miejscu ${money(p.price)}.` : p.payChoice === 'transfer' ? `Sprawdź przelew z tytułem „Karnet nr ${p.number}” na ${money(p.price)}.` : `Do zapłaty ${money(p.price)}.`}</Text>
            <View style={as.wrap}>{METHODS.map((m) => <Pill key={m} label={PAID_WITH[m]} selected={method === m} onPress={() => setMethod(m)} />)}</View>
            <Btn label={`Opłacony — ${PAID_WITH[method].toLowerCase()}`} onPress={busy ? undefined : () => run(() => passAdmin.markPaid(p.id, method), ['Karnet opłacony', 'Klient może nim płacić przy rezerwacji.'])} />
          </Card>
        ) : null}

        {owner ? <ItemPayments itemId={p.id} stamp={p.state} /> : null}

        {p.state === 'active' ? (
          <Card>
            <Text style={as.h2}>Odbij wejście</Text>
            <Row right={<Stepper value={n} onChange={setEntries} step={1} min={1} max={Math.max(1, p.left)} format={(x) => entriesText(x)} compact label="Liczba wejść" />}>
              <Label hint="np. 2 — gdy klient przyszedł z kimś">Ile wejść</Label>
            </Row>
            <Field label="Za co (opcjonalnie)" value={note} onChangeText={setNote} max={200} placeholder="np. wieczór w saunie" />
            <Btn label={`Odbij ${entriesText(n)}`} onPress={busy ? undefined : () => confirmAsk('Odbić wejście?', `${p.holderName ?? 'Karnet'}: ${entriesText(n)} (${willRemainText(p.left - n)})`, 'Odbij', useEntries)} />
          </Card>
        ) : null}

        {owner && (p.state === 'active' || p.state === 'expired') ? (
          <Card>
            <Label hint={p.validUntil ? `Teraz: do ${plDate(p.validUntil)}` : undefined}>Przedłuż ważność</Label>
            <View style={as.wrap}>{[1, 2, 3].map((m) => <Pill key={m} label={`+${m} ${m === 1 ? 'miesiąc' : 'miesiące'}`} onPress={() => extend(m)} />)}</View>
          </Card>
        ) : null}

        {p.uses.length ? (
          <Card>
            <Text style={as.h2}>Historia wejść</Text>
            {p.uses.map((u) => (
              <View key={u.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={[as.body, { flex: 1 }, u.undone && { textDecorationLine: 'line-through', color: A.muted }]}>
                  {u.visit ? formatDateTime(new Date(u.visit)) : plDate(u.at.slice(0, 10))} · {entriesText(u.entries)}{u.bookingCancelled && !u.undone ? ' · odwołana po terminie' : u.bookingId ? ' · rezerwacja' : ' · recepcja'}{u.note ? ` · ${u.note}` : ''}
                </Text>
                {canUndo && !u.undone && (!u.bookingId || u.bookingCancelled) && p.state !== 'cancelled' ? (
                  <Btn kind="link" label="Cofnij" onPress={() => (u.bookingCancelled
                    ? confirmAsk('Oddać wejście za odwołaną wizytę?', `Klient zrezygnował po terminie, więc wejście przepadło. Po cofnięciu ${entriesText(u.entries)} ${plural(u.entries, 'wróci', 'wrócą', 'wróci')} na karnet.`, 'Oddaj', () => run(() => passAdmin.undo(u.id), ['Oddane']))
                    : confirmAsk('Cofnąć?', 'Jeśli to była pomyłka — wejście wróci na karnet.', 'Cofnij', () => run(() => passAdmin.undo(u.id), ['Cofnięte'])))} />
                ) : null}
              </View>
            ))}
            <Text style={as.hint}>Wejście za rezerwację wraca samo, gdy odwołasz wizytę. Gdy klient zrezygnował po terminie, {canUndo ? 'oddasz je przez „Cofnij”.' : 'odda je właściciel.'}</Text>
          </Card>
        ) : null}

        {owner ? <Card>
          {edit ? (
            <>
              <Field label="Imię i nazwisko" value={edit.holderName} max={80} onChangeText={(t) => setEdit({ ...edit, holderName: t })} />
              <Field label="Telefon" value={edit.holderPhone} max={30} keyboardType="phone-pad" onChangeText={(t) => setEdit({ ...edit, holderPhone: t })} />
              <Field label="Notatka (tylko dla Ciebie)" hint={HEALTH_HINT} value={edit.note} max={500} multiline onChangeText={(t) => setEdit({ ...edit, note: t })} />
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Btn label="Anuluj" kind="secondary" style={{ flex: 1 }} onPress={() => setEdit(null)} />
                <Btn label="Zapisz" style={{ flex: 1 }} onPress={busy ? undefined : () => run(async () => {
                  const patch = p.account ? { note: edit.note } : edit;
                  const r = await passAdmin.update(p.id, patch);
                  setEdit(null);
                  return r;
                }, ['Zapisano'])} />
              </View>
              {p.account ? <Text style={as.hint}>Imię i telefon klienta z aplikacji pochodzą z jego konta — zmienisz tylko notatkę.</Text> : null}
            </>
          ) : (
            <Btn label="Popraw imię, telefon, notatkę" kind="link" style={{ alignSelf: 'flex-start' }}
              onPress={() => setEdit({ holderName: p.holderName ?? '', holderPhone: p.holderPhone ?? '', note: p.note ?? '' })} />
          )}
        </Card> : null}

        {owner && p.state === 'active' && (future || refund) ? (
          <Card>
            <Text style={as.h2}>Zwrot pieniędzy</Text>
            {future ? <Text style={[as.body, { fontWeight: '700' }]}>{future}</Text> : null}
            {refund ? <Text style={as.body}>{refund}</Text> : null}
          </Card>
        ) : null}
        {!owner && p.state !== 'cancelled' && p.state !== 'used' ? <Text style={as.hint}>Ważność, poprawki, anulowanie i zwroty prowadzi właściciel.</Text> : null}
        {owner && (p.state === 'pending' || p.state === 'active') ? (
          <Btn kind="danger" label={p.state === 'pending' ? 'Anuluj zamówienie' : 'Anuluj karnet (zwrot pieniędzy)'}
            onPress={() => confirmAsk(p.state === 'pending' ? 'Anulować zamówienie?' : 'Anulować karnet?',
              p.state === 'pending' ? 'Klient dostanie informację, że zamówienie anulowano.' : ['Karnetem nie da się już płacić.', future, refund ?? 'Zrób to tylko przy zwrocie pieniędzy albo pomyłce.'].filter(Boolean).join(' '),
              'Zatwierdź anulowanie', () => run(cancel, ['Anulowano']))} />
        ) : null}
        {p.state === 'cancelled' && p.cancelReason ? <Text style={as.hint}>Powód: {p.cancelReason}</Text> : null}
        <HistoryLink kind="pass" id={p.id} />
      </ScrollView>
    </View>
  );
}
