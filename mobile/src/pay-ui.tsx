// Wybór sposobu płatności za bon albo karnet (klient). Ekran samej płatności: app/platnosc.tsx, logika: src/payments.ts.
import { router } from 'expo-router';
import { useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { PRIVACY_URL, RETURNS_URL, SHOP_RULES_URL, TERMS_URL } from './config';
import { acceptTerms, beginPayment, hoursText, isOnline, METHODS, payOnsite, payUntil, payWay, providerName, termsAccepted, type PayChoice, type PayKind, type PayMethod, type Payment, type PayWay } from './payments';
import { formatDateTime } from './slots';
import { C } from './theme';
import { Button, Card, CheckRow, Chip, confirmAsk, notify, st, TextLink } from './ui';
import { money } from './vouchers';

type Can = { online: string[]; transfer: boolean; onsiteOnly?: boolean };
export type Pay = {
  can: Can; way: PayWay; choice: PayChoice; provider: string; agreed: boolean; // agreed = zgoda na regulamin
  setWay: (w: PayWay) => void; setProvider: (p: string) => void; setAgreed: (v: boolean) => void;
};

/** Stan wyboru: domyślnie BLIK (gdy właściciel włączył płatności online), inaczej „na miejscu”. `last` = operator poprzedniej próby. */
export function usePay(can: Can, last: string | null = null): Pay {
  const [chosen, setWay] = useState<PayWay | null>(null);
  const [picked, setProvider] = useState<string | null>(last);
  const [agreed, setAgreed] = useState(false);
  const way = payWay(chosen, can);
  return { can, way, choice: way === 'onsite' || way === 'transfer' ? way : 'online', provider: picked && can.online.includes(picked) ? picked : can.online[0] ?? '', agreed, setWay, setProvider, setAgreed };
}

function RadioRow({ label, hint, checked, onPress }: { label: string; hint: string; checked: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ checked }} aria-checked={checked} accessibilityLabel={`${label}, ${hint}`} onPress={onPress}
      style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingVertical: 6, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: checked ? C.accent : C.line }, pressed && { opacity: 0.8 }]}>
      <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: checked ? C.accent : C.muted, alignItems: 'center', justifyContent: 'center' }}>
        {checked ? <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: C.accent }} /> : null}
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[st.body, { fontWeight: '700' }]}>{label}</Text>
        <Text style={st.muted}>{hint}</Text>
      </View>
    </Pressable>
  );
}

/** BLIK, Google Pay, karta… i wybór operatora, gdy właściciel włączył więcej niż jednego. */
function OnlineMethods({ pay }: { pay: Pay }) {
  return (
    <>
      <View accessibilityRole="radiogroup" style={{ gap: 8 }}>
        {METHODS.map((m) => <RadioRow key={m.key} label={m.label} hint={m.hint} checked={pay.way === m.key} onPress={() => pay.setWay(m.key)} />)}
      </View>
      {pay.can.online.length > 1 && isOnline(pay.way) ? (
        <>
          <Text style={st.muted}>Płatność obsłuży</Text>
          <View style={st.wrap}>
            {pay.can.online.map((id) => <Chip key={id} label={providerName(id)} selected={pay.provider === id} onPress={() => pay.setProvider(id)} />)}
          </View>
        </>
      ) : null}
    </>
  );
}

/** Płatność przy nowym zamówieniu. Bez płatności online wygląda jak dotąd: „Na miejscu” i „Przelewem”. */
export function PayPicker({ pay }: { pay: Pay }) {
  if (!pay.can.online.length) {
    return (
      <View style={st.wrap}>
        <Chip label="Na miejscu" selected={pay.way === 'onsite'} onPress={() => pay.setWay('onsite')} />
        {pay.can.transfer ? <Chip label="Przelewem" selected={pay.way === 'transfer'} onPress={() => pay.setWay('transfer')} /> : null}
      </View>
    );
  }
  return (
    <Card>
      <Text style={st.label}>Zapłać teraz</Text>
      <OnlineMethods pay={pay} />
      <Text style={[st.label, { marginTop: 6 }]}>Zapłać później</Text>
      <View accessibilityRole="radiogroup" style={{ gap: 8 }}>
        <RadioRow label="Na miejscu" hint="w Zapiecku: gotówka, karta albo BLIK" checked={pay.way === 'onsite'} onPress={() => pay.setWay('onsite')} />
        {pay.can.transfer ? <RadioRow label="Przelewem" hint="dane do przelewu pokażemy po zamówieniu" checked={pay.way === 'transfer'} onPress={() => pay.setWay('transfer')} /> : null}
      </View>
    </Card>
  );
}

const DOCS: [string, string][] = [['Regulamin', TERMS_URL], ['Zasady bonów i karnetów', SHOP_RULES_URL], ['Rezygnacja i reklamacje', RETURNS_URL], ['Polityka prywatności', PRIVACY_URL]];

/** Co klient musi wiedzieć przed zakupem (ustawa o prawach konsumenta): kto sprzedaje, 14 dni na rezygnację, dokumenty; przy płatności online także zgoda na regulamin. */
export function BuyInfo({ pay }: { pay: Pay }) {
  const online = pay.choice === 'online';
  return (
    <View style={{ gap: 8 }}>
      <Text style={st.label}>Zanim kupisz</Text>
      <Text style={st.muted}>Masz 14 dni od zapłaty, żeby zrezygnować bez podania powodu. Jeśli część już wykorzystasz, oddamy resztę.</Text>
      <Text style={st.muted}>Sprzedawca: PG HORYZONT Sp. z o.o., ul. Podgórna 11, 16-010 Studzianki, Polska, NIP 5273097538. Telefon 793 463 105, e-mail saunazapiecek@gmail.com.</Text>
      <Text style={st.muted}>Potrzebujesz faktury na firmę? Podaj nam NIP przed zapłatą. Nie masz 18 lat? Poproś o zgodę rodzica.</Text>
      {online ? <Text style={st.muted}>Do {providerName(pay.provider)} przekażemy Twój e-mail, adres IP, kwotę oraz nazwę i numer zamówienia. Potwierdzenie zakupu wyślemy Ci e-mailem.</Text> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 18 }}>
        {DOCS.map(([label, url]) => <TextLink key={url} label={label} onPress={() => { Linking.openURL(url).catch(() => notify('Nie udało się otworzyć strony', url)); }} />)}
      </View>
      {online ? <CheckRow label="Akceptuję regulamin oraz zasady bonów i karnetów" checked={pay.agreed} onToggle={() => pay.setAgreed(!pay.agreed)} /> : null}
    </View>
  );
}
/** Płatność online bez zgody na regulamin: mówimy, czego brakuje, i nie składamy zamówienia. */
export function termsMissing(pay: Pay): boolean {
  if (pay.choice !== 'online' || pay.agreed) return false;
  notify('Zaznacz zgodę na regulamin', 'Pole jest tuż nad przyciskiem. Bez zgody nie możemy przyjąć płatności online.');
  return true;
}

/** Po zerwanej sieci baza oddaje tamto zamówienie. Gdy klient zdążył je opłacić, nowego nie ma i trzeba to powiedzieć. `what` = „bon” / „karnet”. */
export function paidBefore(order: { state: string }, what: string): boolean {
  if (order.state === 'pending') return false;
  notify(`Ten ${what} jest już opłacony`, 'To zamówienie doszło przy poprzedniej próbie i jest już zapłacone. Chcesz kupić drugi taki sam? Dotknij przycisku jeszcze raz.');
  return true;
}

/** Co się stanie po dotknięciu przycisku; `what` = „Bon z kodem” / „Karnet”. „Od razu” nie obiecujemy: bank bywa wolny. */
export function payNote(pay: Pay, what: string, hours: number | null | undefined): string {
  return `${pay.way === 'blik' ? 'Kod BLIK wpiszesz' : 'Zapłacisz'} na bezpiecznej stronie ${providerName(pay.provider)}. ${what} pojawi się w aplikacji, gdy bank potwierdzi wpłatę, zwykle w kilka minut.${hours ? ` Na zapłatę masz ${hoursText(hours)}, potem zamówienie anuluje się samo.` : ''}`;
}
/** Napis na przycisku: przy płatności od razu musi być jasne, że zamówienie oznacza zapłatę. */
export const orderLabel = (pay: Pay, price: number, plain: string) => `${pay.choice === 'online' ? 'Zamawiam i płacę' : plain}${price > 0 ? ` · ${money(price)}` : ''}`;

/** Rozpoczyna płatność i otwiera ekran „Płatność”, który otworzy stronę operatora. */
export async function goPay(kind: PayKind, itemId: string, provider: string, method: PayMethod, replace = false) {
  const p = await beginPayment(kind, itemId, provider, method);
  const to = { pathname: '/platnosc', params: { id: p.id } } as const;
  if (replace) router.replace(to); else router.push(to);
}

/** Świeże zamówienie „Zapłać teraz”: płatność, a gdy się nie otworzy — bon albo karnet, gdzie można spróbować jeszcze raz (bez drugiego zamówienia). */
export async function payNewOrder(kind: PayKind, itemId: string, pay: Pay) {
  if (pay.agreed) acceptTerms(itemId);
  try {
    await goPay(kind, itemId, pay.provider, isOnline(pay.way) ? pay.way : 'any', true);
  } catch (e) {
    notify('Zamówienie czeka na zapłatę', `Płatność się nie otworzyła. ${(e as Error).message}`);
    router.replace({ pathname: kind === 'voucher' ? '/bon' : '/karnet', params: { id: itemId } });
  }
}

type Item = { id: string; amount: number; payChoice: PayChoice | null; payment: Payment | null; createdAt: string };

/** Zapłata za zamówienie, które już czeka (Mój bon, Mój karnet, ekran płatności). `replace`: jesteśmy już na ekranie płatności. */
export function PayOrder({ kind, item, online, hours, method = null, provider = null, replace = false, onChanged }: {
  kind: PayKind; item: Item; online: string[]; hours: number | null; method?: PayMethod | null; provider?: string | null; replace?: boolean; onChanged: () => Promise<unknown>;
}) {
  const pay = usePay({ online, transfer: false }, provider);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const way: PayMethod = !touched && method ? method : isOnline(pay.way) ? pay.way : 'blik';
  const shown: Pay = { ...pay, way, setWay: (w) => { setTouched(true); pay.setWay(w); } };
  const until = item.payChoice === 'online' ? payUntil(item.createdAt, hours) : null;

  const asked = termsAccepted(item.id); // zgoda sprzed chwili, przy składaniu zamówienia

  const start = async () => {
    if (!asked && termsMissing(pay)) return;
    acceptTerms(item.id);
    setBusy(true);
    try { await goPay(kind, item.id, pay.provider, way, replace); } catch (e) { notify('Nie udało się rozpocząć płatności', (e as Error).message); } finally { setBusy(false); }
  };
  const later = () => confirmAsk('Zapłacisz na miejscu?', 'Zamówienie poczeka, aż zapłacisz w Zapiecku gotówką, kartą albo BLIK-iem.', 'Zapłacę na miejscu', async () => {
    setBusy(true);
    try {
      await payOnsite(kind, item.id);
      await onChanged().catch(() => {}); // zapisane; świeża lista może poczekać
      notify('Gotowe', 'Zapłacisz przy wizycie w Zapiecku. Damy znać, gdy wszystko będzie gotowe.');
      if (replace) router.replace({ pathname: kind === 'voucher' ? '/bon' : '/karnet', params: { id: item.id } });
    } catch (e) { notify('Nie udało się', (e as Error).message); } finally { setBusy(false); }
  });

  // właściciel wyłączył płatności online w trakcie: zamówienie „Zapłać teraz” można wtedy przełożyć na zapłatę na miejscu
  const off = !online.length;
  if (off && !until) return null;
  return (
    <Card>
      <Text style={st.label}>{off ? 'Płatności online są teraz wyłączone' : 'Zapłać teraz'}</Text>
      {off ? null : <OnlineMethods pay={shown} />}
      {until ? <Text style={st.muted}>Zamówienie czeka na zapłatę do: {formatDateTime(until)}. Potem anuluje się samo.</Text> : null}
      {off || asked ? null : <BuyInfo pay={pay} />}
      {off ? null : <Button label={busy ? 'Chwileczkę…' : `Płacę · ${money(item.amount)}`} onPress={busy ? undefined : start} />}
      {/* gdy bank już pracuje, serwer nie pozwala zmienić sposobu zapłaty */}
      {item.payChoice === 'online' && !item.payment ? <Button label="Zapłacę na miejscu" variant={off ? 'primary' : 'ghost'} onPress={busy ? undefined : later} /> : null}
    </Card>
  );
}

/** Płatność, nad którą bank już pracuje: zamiast płacić drugi raz, klient sprawdza wynik. */
export function PayInProgress({ payment }: { payment: Payment }) {
  return (
    <Card style={{ borderColor: C.accent }}>
      <Text style={st.label}>Płatność w toku</Text>
      <Text style={st.body}>Czekamy na potwierdzenie z banku. Zwykle trwa to chwilę, czasem kilka minut.</Text>
      <Button label="Sprawdź płatność" onPress={() => router.push({ pathname: '/platnosc', params: { id: payment.id } })} />
    </Card>
  );
}
