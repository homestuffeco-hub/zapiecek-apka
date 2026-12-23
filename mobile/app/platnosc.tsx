import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, ScrollView, Text, View } from 'react-native';
import { loadWallet } from '@/src/loyalty';
import { loadMyPasses, loadPassShop, usePasses } from '@/src/passes';
import { PayOrder } from '@/src/pay-ui';
import { checkPayment, firstOpen, hasPage, methodLabel, nextCheck, openPage, payPhase, providerName, type Payment } from '@/src/payments';
import { retry, useSession } from '@/src/session';
import { C } from '@/src/theme';
import { Button, Card, notify, st } from '@/src/ui';
import { loadMyVouchers, loadShop, money, useVouchers } from '@/src/vouchers';

// Płatność online: otwiera stronę operatora, a po powrocie pyta serwer o wynik (saunazapiecek://platnosc?id=… także z linku).
export default function PaymentScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <View style={st.screen}>
      <Stack.Screen options={{ title: 'Płatność', headerStyle: { backgroundColor: C.bg }, headerTintColor: C.text }} />
      <ScrollView contentContainerStyle={st.content}>
        {/* key: ponowna próba to nowa płatność, więc ekran zaczyna od zera */}
        {id ? <PaymentBody key={id} id={id} /> : <Failure text="Nie wiemy, o którą płatność chodzi. Zajrzyj do swoich bonów albo karnetów." />}
      </ScrollView>
    </View>
  );
}

const Wait = ({ title, text }: { title: string; text: string }) => (
  <Card style={{ borderColor: C.accent, alignItems: 'center', paddingVertical: 28 }}>
    <ActivityIndicator color={C.accent} size="large" />
    <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={[st.h2, { textAlign: 'center' }]}>{title}</Text>
    <Text style={[st.body, { textAlign: 'center' }]}>{text}</Text>
  </Card>
);
const Result = ({ mark, title, children, color = C.accent }: { mark: string; title: string; children: React.ReactNode; color?: string }) => (
  <Card style={{ borderColor: color }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View style={{ width: 40, height: 40, borderRadius: 20, borderWidth: 2, borderColor: color, alignItems: 'center', justifyContent: 'center' }}>
        <Text importantForAccessibility="no" style={{ color, fontSize: 20, fontWeight: '800' }}>{mark}</Text>
      </View>
      <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={[st.h2, { flex: 1 }]}>{title}</Text>
    </View>
    {children}
  </Card>
);
const Failure = ({ text }: { text: string }) => (
  <Card>
    <Text style={st.body}>{text}</Text>
    <Button label="Moje bony" variant="ghost" onPress={() => router.replace('/bony')} />
    <Button label="Moje karnety" variant="ghost" onPress={() => router.replace('/karnety')} />
  </Card>
);

function PaymentBody({ id }: { id: string }) {
  const s = useSession();
  const { mine: vouchers, shop } = useVouchers();
  const { mine: passes, payOnline, payHours } = usePasses();
  const [p, setP] = useState<Payment | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checks, setChecks] = useState(0); // ile odpowiedzi od powrotu klienta
  const [stage, setStage] = useState<'start' | 'page' | 'ask'>('start');
  const [round, setRound] = useState(0);
  const alive = useRef(true);
  const askNow = useCallback(() => { if (alive.current) { setStage('ask'); setChecks(0); setRound((r) => r + 1); } }, []);
  const open = useCallback(async () => {
    setStage('page');
    try { await openPage(id); } catch (e) { if (alive.current) notify('Strona płatności się nie otworzyła', (e as Error).message); }
    askNow();
  }, [id, askNow]);

  useEffect(() => {
    alive.current = true;
    if (firstOpen(id)) open(); else setStage('ask');
    return () => { alive.current = false; };
  }, [id, open]);
  // powrót do aplikacji z banku albo ze strony płatności: pytamy od razu
  const started = stage !== 'start';
  useEffect(() => {
    if (!started) return;
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') askNow(); });
    return () => sub.remove();
  }, [started, askNow]);

  const loggedIn = s.mode !== 'live' || !!s.me;
  const kind = p?.kind;
  useFocusEffect(useCallback(() => {
    if (stage !== 'ask' || !loggedIn) return;
    let cancelled = false, n = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = async () => {
      let done = false;
      try {
        const x = await checkPayment(id);
        done = x.status === 'paid' || x.status === 'cancelled' || x.status === 'failed';
        // świeży bon albo karnet, zanim pokażemy wynik: przycisk prowadzi do gotowego kodu
        if (done) await Promise.all([x.kind === 'pass' ? loadMyPasses(true) : loadMyVouchers(true), loadWallet(true)].map((q) => q.catch(() => {})));
        if (cancelled) return;
        setP(x); setError(null);
      } catch (e) {
        if (cancelled) return;
        setError((e as Error).message);
      }
      n++;
      setChecks(n);
      const wait = done ? null : nextCheck(n);
      if (wait != null) timer = setTimeout(ask, wait);
    };
    ask();
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
    // round: „pytaj od nowa”
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, stage, round, loggedIn]));
  // sposoby płatności do ponownej próby (ekran otwarty prosto z linku mógł ich jeszcze nie wczytać)
  useEffect(() => { if (kind === 'voucher') loadShop().catch(() => {}); if (kind === 'pass') loadPassShop().catch(() => {}); }, [kind]);

  if (!loggedIn) {
    if (!s.ready) return <Wait title="Chwileczkę…" text="Wczytuję Twoje konto." />;
    return (
      <Card>
        <Text accessibilityRole="header" style={st.h2}>{s.error ? 'Nie udało się połączyć' : 'Zaloguj się'}</Text>
        <Text style={st.body}>{s.error ?? 'Wynik płatności pokażemy po zalogowaniu na konto, z którego było zamówienie.'}</Text>
        {s.error ? <Button label="Spróbuj ponownie" onPress={() => { retry().catch(() => {}); }} /> : <Button label="Przejdź do Konta" onPress={() => router.push('/konto')} />}
      </Card>
    );
  }
  if (stage !== 'ask') return <Wait title="Otwieram stronę płatności…" text="Po zapłacie wróć do aplikacji, a pokażemy wynik." />;
  // bez sieci nie wiemy, czy klient zapłacił: lepiej „nie udało się sprawdzić” niż „płatność niedokończona”
  if (!p || (error && payPhase(p, checks) === 'unfinished')) {
    if (!error) return <Wait title="Sprawdzam płatność…" text="To potrwa chwilę." />;
    return (
      <Card>
        <Text accessibilityRole="header" style={st.h2}>Nie udało się sprawdzić płatności</Text>
        <Text style={st.body}>{error}</Text>
        <Text style={st.muted}>Jeśli zapłacono, nic nie przepadło: sprawdzimy to sami i damy znać powiadomieniem.</Text>
        <Button label="Sprawdź ponownie" onPress={askNow} />
      </Card>
    );
  }

  const isPass = p.kind === 'pass';
  const voucher = isPass ? null : vouchers.find((x) => x.id === p.itemId) ?? null;
  const pass = isPass ? passes.find((x) => x.id === p.itemId) ?? null : null;
  const order = voucher ?? pass;
  const amount = p.amount ?? voucher?.value ?? pass?.price ?? null;
  const thing = isPass ? 'karnet' : 'bon';
  const show = () => router.replace(p.itemId ? { pathname: isPass ? '/karnet' : '/bon', params: { id: p.itemId } } : isPass ? '/karnety' : '/bony');
  const phase = payPhase(p, checks);
  const again = order?.state === 'pending' ? (
    <PayOrder kind={p.kind} replace method={p.method} provider={p.provider} online={isPass ? payOnline : shop?.payOnline ?? []} hours={isPass ? payHours : shop?.payHours ?? null}
      item={{ id: order.id, amount: amount ?? 0, payChoice: order.payChoice, payment: p.waiting ? p : null, createdAt: order.createdAt }}
      onChanged={() => (isPass ? loadMyPasses(true) : loadMyVouchers(true))} />
  ) : null;
  const offline = error ? <Text style={[st.muted, { color: C.danger }]}>{error}</Text> : null;

  if (phase === 'checking') return <Wait title="Sprawdzam płatność…" text={error ?? 'To potrwa chwilę.'} />;
  if (phase === 'paid') {
    return (
      <Result mark="✓" title="Zapłacone, dziękujemy!">
        {order ? <Text style={[st.body, { fontWeight: '700' }]}>{order.title}</Text> : null}
        <Text style={st.body}>{amount ? `${money(amount)} · ` : ''}{methodLabel(p.method)} przez {providerName(p.provider)}</Text>
        <Text style={st.muted}>{isPass ? 'Karnet jest gotowy. Przy rezerwacji wybierz „Zapłać karnetem”.' : 'Bon jest gotowy. Możesz go wysłać albo wydrukować.'}</Text>
        <Button label={isPass ? 'Pokaż karnet' : 'Pokaż bon z kodem'} onPress={show} />
      </Result>
    );
  }
  if (phase === 'problem') {
    return (
      <Result mark="!" title="Mamy Twoją wpłatę i ją wyjaśniamy">
        <Text style={st.body}>Pieniądze{amount ? ` (${money(amount)})` : ''} do nas dotarły, ale nie dało się nimi opłacić tego zamówienia, np. było już opłacone albo anulowane.</Text>
        <Text style={st.body}>Nie płać drugi raz. Odezwiemy się do Ciebie w sprawie zwrotu.</Text>
        <Button label={isPass ? 'Pokaż karnet' : 'Pokaż bon'} variant="ghost" onPress={show} />
      </Result>
    );
  }
  if (phase === 'bank') {
    return (
      <>
        <Wait title="Czekamy na potwierdzenie" text={p.method === 'blik' ? 'Wpisz kod BLIK na stronie płatności i potwierdź go w aplikacji swojego banku.' : 'Bank potwierdza płatność. Zwykle trwa to chwilę, czasem kilka minut.'} />
        {offline}
        {hasPage(id) ? <Button label="Otwórz stronę płatności" onPress={open} /> : null}
        <Button label="Sprawdź teraz" variant={hasPage(id) ? 'ghost' : 'primary'} onPress={askNow} />
        <Text style={st.muted}>Możesz zamknąć ten ekran. Gdy bank potwierdzi, {thing} będzie gotowy i dostaniesz powiadomienie.</Text>
        {checks >= 6 ? <Text style={st.section}>Płatność się nie udała? Spróbuj jeszcze raz. Poprzednią próbę zamkniemy, więc nie zapłacisz dwa razy.</Text> : null}
        {checks >= 6 ? again : null}
      </>
    );
  }
  const refused = phase === 'refused';
  // starsza próba za coś, co jest już opłacone inną albo anulowane: nie namawiamy do płacenia
  const settled = !!order && order.state !== 'pending';
  const page = !settled && hasPage(id);
  return (
    <>
      <Result mark={refused ? '×' : '…'} title={refused ? 'Płatność nie doszła do skutku' : 'Płatność jeszcze niedokończona'} color={refused ? C.danger : C.accent}>
        <Text style={st.body}>{refused
          ? order?.state === 'pending' ? 'Bank ją odrzucił albo została przerwana. Zamówienie dalej czeka, więc możesz spróbować ponownie.' : 'Bank ją odrzucił albo została przerwana.'
          : settled ? 'To zamówienie nie czeka już na zapłatę. Nic więcej nie musisz robić.'
          : `Jeśli płatność jest potwierdzona w banku, poczekaj: wynik pokaże się tu sam i nie płać drugi raz. Jeśli nie jest potwierdzona, ${page ? 'wróć na stronę płatności i dokończ albo wybierz inny sposób' : 'zapłać jeszcze raz'}.`}</Text>
        {offline}
        {!refused && page ? <Button label="Otwórz stronę płatności" onPress={open} /> : null}
        {!refused ? <Button label="Sprawdź ponownie" variant="ghost" onPress={askNow} /> : null}
      </Result>
      {again}
      <Button label={isPass ? 'Moje karnety' : 'Moje bony'} variant="ghost" onPress={() => router.replace(isPass ? '/karnety' : '/bony')} />
    </>
  );
}
