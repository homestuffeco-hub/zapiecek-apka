// „Moje bony” (0082): the therapist's own gift vouchers - offer, orders to be paid, sale on the spot, finding by code, redeeming.
// The client buys in the app or from the therapist and uses the voucher only with this person.
// The owner sees the same screen for every person (?id= or the choice at the top).
import { Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { A, as, Btn, Card, Field, Label, ModeBadge, Pill, Row, ToggleRow } from '@/src/admin-ui';
import { offersVariant, priceFor, therapistDoes, useCatalog, variantLabel, type Service, type Therapist, type Variant } from '@/src/catalog';
import { moneyFromText } from '@/src/number-text';
import { undoneText, undoQuestion, usedText } from '@/src/refund-text';
import { failTitle, newSaver } from '@/src/request-id';
import { accountMissing, retry, useSession } from '@/src/session';
import { confirmAsk, notify } from '@/src/ui';
import { shareVoucherPdf, shareVoucherWhatsApp, StateBadge, VoucherCard } from '@/src/voucher-ui';
import {
  deskEveningHint, money, PAID_WITH, plDate, therapistVouchers, voucherWorth,
  type PaidWith, type TherapistVoucherLists, type TherapistVoucherSettings, type Voucher, type VoucherKind, type VoucherOffer,
  TIME_OFF,
} from '@/src/vouchers';

const METHODS: PaidWith[] = ['cash', 'card', 'blik', 'transfer', 'other'];
const line = { gap: 6, borderTopWidth: 1, borderColor: A.line, paddingTop: 10 } as const;

export default function MyVouchersScreen() {
  const s = useSession();
  const header = <Stack.Screen options={{ title: s.isOwner ? 'Bony masażysty' : 'Moje bony', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />;
  const problem = !s.ready ? 'Wczytuję…' : accountMissing(s) ? 'Brak połączenia. Nie udało się wczytać Twojego konta.' : !s.isOwner && !s.me?.therapistId ? 'Ten ekran jest dla masażystów i właściciela. Zaloguj się swoim kontem.' : null;
  if (problem) return <View style={[as.screen, as.content]}>{header}<Card><Text style={as.body}>{problem}</Text>{s.ready && s.error ? <Btn label="Spróbuj ponownie" onPress={() => { retry(); }} /> : null}</Card></View>;
  return <View style={as.screen}>{header}<Person owner={s.isOwner} myId={s.me?.therapistId ?? null} /></View>;
}

function Person({ owner, myId }: { owner: boolean; myId: string | null }) {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const cat = useCatalog();
  const staff = cat.therapists.filter((t) => t.active || t.id === id);
  const [picked, setPicked] = useState<string | null>(null);
  const personId = owner ? picked ?? id ?? myId ?? staff[0]?.id ?? null : myId; // an owner who also gives massages starts with their own
  const t = cat.therapists.find((x) => x.id === personId) ?? null;
  return (
    <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
      <ModeBadge />
      <Text accessibilityRole="header" style={as.h1}>{owner ? 'Bony masażysty' : 'Moje bony'}</Text>
      {owner ? <View style={as.wrap}>{staff.map((x) => <Pill key={x.id} label={x.name} selected={x.id === personId} onPress={() => setPicked(x.id)} />)}</View> : null}
      {/* key: another person = a fresh screen, a late answer for the previous one has nowhere to land */}
      {t ? <Vouchers key={t.id} t={t} owner={owner} />
        : <Card><Text style={as.body}>{owner ? 'Wybierz osobę.' : 'Nie widzę Twojego profilu masażysty. Napisz do właściciela Zapiecka.'}</Text></Card>}
    </ScrollView>
  );
}

// ---------- forms ----------
type OfferForm = { id: string | null; kind: VoucherKind; title: string; description: string; price: string; serviceId: string | null; variantId: string | null; people: number; months: string; visible: boolean;
  evening: boolean; split: string | null }; // massage + sauna (0084): the owner sets the price and the split, here they are only shown
const NEW_OFFER: OfferForm = { id: null, kind: 'amount', title: '', description: '', price: '', serviceId: null, variantId: null, people: 1, months: '', visible: true, evening: false, split: null };
const splitText = (o: VoucherOffer) => (o.evening ? `Masaż + wejście na saunę. Podział ustala właściciel: masaż ${money(o.massagePart ?? o.price)}, sauna ${money(o.saunaPart ?? 0)}.` : null);
const formOf = (o: VoucherOffer): OfferForm => ({ id: o.id, kind: o.kind, title: o.title, description: o.description, price: String(o.price).replace('.', ','),
  serviceId: o.serviceId, variantId: o.variantId, people: o.people, months: o.ownValidity ? String(o.validMonths) : '', visible: o.visible,
  evening: o.evening, split: splitText(o) });
// offerId null = „Inny bon”
type SellForm = { offerId: string | null; kind: VoucherKind; title: string; price: string; serviceId: string | null; variantId: string | null;
  recipientName: string; buyerName: string; buyerPhone: string; paid: boolean; paidWith: PaidWith };
const NEW_SALE: SellForm = { offerId: null, kind: 'amount', title: '', price: '', serviceId: null, variantId: null, recipientName: '', buyerName: '', buyerPhone: '', paid: true, paidWith: 'cash' };

type Priced = { kind: VoucherKind; title: string; price: string; serviceId: string | null; variantId: string | null };
const amountOf = (v: string) => { const x = v.replace(/\s/g, '').replace(',', '.'); return /^\d+(\.\d{1,2})?$/.test(x) ? Number(x) : NaN; };
// The same texts as in the database (0082); the database checks everything again.
function priceError(f: Priced): string | null {
  const n = amountOf(f.price);
  if (!(n > 0)) return f.kind === 'amount' ? 'Podaj kwotę bonu.' : 'Podaj cenę bonu.';
  if (n > 10000) return 'Kwota jest za wysoka (najwyżej 10 000 zł).';
  return null;
}
function offerError(f: OfferForm): string | null {
  if (!f.title.trim()) return 'Wpisz nazwę bonu.';
  if (f.title.trim().length > 60) return 'Nazwa może mieć najwyżej 60 znaków.';
  const price = priceError(f);
  if (price) return price;
  if (f.kind === 'service' && !f.serviceId) return 'Wybierz masaż, na który jest bon.';
  if (f.months && (Number(f.months) < 1 || Number(f.months) > 36)) return 'Ważność: od 1 do 36 miesięcy.';
  return null;
}
function saleError(f: SellForm): string | null {
  if (f.offerId) return null;
  const price = priceError(f);
  if (price) return price;
  if (f.kind === 'service' && !f.serviceId) return 'Wybierz masaż, na który jest bon.';
  if (f.kind === 'service' && !f.title.trim()) return 'Wpisz, na co jest bon (np. „Masaż dla dwojga”).';
  return null;
}
// A picked massage fills in the name and the price, but never overwrites what the person typed.
const autoTitle = (s: Service, v: Variant) => `${s.name} ${v.minutes} min`.slice(0, 60);
const autoPrice = (t: Therapist, v: Variant) => { const p = priceFor(t, v); return p == null ? '' : String(p).replace('.', ','); };
function autoOf(f: Priced, t: Therapist, services: Service[]) {
  const s = services.find((x) => x.id === f.serviceId), v = s?.variants.find((x) => x.id === f.variantId);
  return s && v ? { title: autoTitle(s, v), price: autoPrice(t, v) } : { title: '', price: '' };
}
function pickMassage<F extends Priced>(f: F, t: Therapist, services: Service[], s: Service, v: Variant): F {
  const old = autoOf(f, t, services);
  return { ...f, serviceId: s.id, variantId: v.id, title: !f.title.trim() || f.title === old.title ? autoTitle(s, v) : f.title, price: !f.price.trim() || f.price === old.price ? autoPrice(t, v) : f.price };
}
function pickKind<F extends Priced>(f: F, t: Therapist, services: Service[], kind: VoucherKind): F {
  if (f.kind === kind) return f;
  const old = autoOf(f, t, services);
  return { ...f, kind, serviceId: null, variantId: null, title: f.title === old.title ? '' : f.title, price: f.price === old.price ? '' : f.price };
}

function KindAndMassage({ f, t, services, onKind, onMassage }: {
  f: Priced; t: Therapist; services: Service[]; onKind: (k: VoucherKind) => void; onMassage: (s: Service, v: Variant) => void;
}) {
  const variants = services.find((s) => s.id === f.serviceId)?.variants.filter((v) => offersVariant(t, v)) ?? [];
  const service = services.find((s) => s.id === f.serviceId);
  return (
    <>
      <View style={as.wrap}>
        <Pill label="Na kwotę" selected={f.kind === 'amount'} onPress={() => onKind('amount')} />
        <Pill label="Na masaż" selected={f.kind === 'service'} onPress={() => onKind('service')} />
      </View>
      <Text style={as.hint}>{f.kind === 'amount' ? 'Kwota do wykorzystania na dowolne masaże, także w częściach.' : 'Konkretny masaż, wykorzystywany w całości, bez dopłat.'}</Text>
      {f.kind === 'service' ? (
        <>
          <Label hint="Podpowie nazwę i cenę. Możesz je zmienić.">Na jaki masaż</Label>
          {!services.length ? <Text style={as.hint}>Nie ma jeszcze masaży z ceną i czasem. Dodaj je w „Masaże i ceny”.</Text> : null}
          <View style={as.wrap}>
            {services.map((s) => <Pill key={s.id} label={s.name} selected={f.serviceId === s.id} onPress={() => onMassage(s, s.variants.find((v) => offersVariant(t, v))!)} />)}
          </View>
          {service && variants.length ? (
            <View style={as.wrap}>{variants.map((v) => <Pill key={v.id} label={variantLabel(v)} selected={f.variantId === v.id} onPress={() => onMassage(service, v)} />)}</View>
          ) : null}
        </>
      ) : null}
    </>
  );
}

// ---------- one voucher: card, use, undo, send ----------
function VoucherDetails({ v, owner, canEdit, busy, onRedeem, onUndo, onShare, onClose }: {
  v: Voucher; owner: boolean; canEdit: boolean; busy: boolean; onRedeem: (amount: number | null, note: string) => void; onUndo: (redemptionId: number) => void;
  onShare: (how: 'pdf' | 'whatsapp') => void; onClose: () => void;
}) {
  const [amount, setAmount] = useState(String(v.balance ?? '').replace('.', ','));
  const [note, setNote] = useState('');
  const last = v.redemptions.filter((r) => !r.undone).reduce<Voucher['redemptions'][number] | null>((m, r) => (!m || r.id > m.id ? r : m), null);
  const what = (r: { amount: number | null; note: string | null }) => `${r.amount == null ? 'w całości' : money(r.amount)}${r.note ? ` · ${r.note}` : ''}`;
  return (
    <View style={{ gap: 12 }}>
      <VoucherCard v={v} />
      {v.state === 'pending' ? <Text style={as.hint}>Bon czeka na zapłatę. Oznacz ją na górze, w „Do opłacenia”.</Text> : null}
      {v.state === 'expired' ? <Text style={as.hint}>Ważność tego bonu minęła. Przedłużyć może ją właściciel (Panel → Bony).</Text> : null}
      {v.state === 'active' && canEdit ? (
        <>
          {v.kind === 'amount'
            ? <Field label="Kwota do odjęcia" hint={`Na bonie: ${money(v.balance)}`} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="np. 100" />
            : <Text style={as.hint}>Bon na masaż wykorzystuje się w całości.</Text>}
          {v.evening ? <Text style={as.body}>{deskEveningHint(v, owner)}</Text> : null}
          <Field label="Za co (opcjonalnie)" value={note} onChangeText={setNote} max={200} placeholder="np. masaż 60 min" />
          <Btn label={busy ? 'Zapisuję…' : 'Wykorzystaj'} disabled={busy} onPress={() => onRedeem(v.kind === 'amount' ? moneyFromText(amount) ?? 0 : null, note)} />
        </>
      ) : null}
      {v.redemptions.length ? (
        <View style={{ gap: 4 }}>
          <Label>Historia</Label>
          {v.redemptions.map((r) => (
            <Text key={r.id} style={[as.body, r.undone && { textDecorationLine: 'line-through', color: A.muted }]}>{plDate(r.at.slice(0, 10))} · {what(r)}{r.undone ? ' (cofnięte)' : ''}</Text>
          ))}
        </View>
      ) : null}
      {last && canEdit && v.state !== 'cancelled' ? (
        <Btn label="Cofnij ostatnie użycie" kind="secondary" disabled={busy} onPress={() => confirmAsk('Cofnąć ostatnie użycie?', `${what(last)}. ${undoQuestion(v, last)}`, 'Cofnij użycie', () => onUndo(last.id))} />
      ) : null}
      {v.state === 'active' && v.code ? (
        <>
          <Btn label={Platform.OS === 'web' ? 'Drukuj albo zapisz PDF' : 'Wyślij bon (PDF)'} kind="secondary" disabled={busy} onPress={() => onShare('pdf')} />
          <Btn label="Wyślij kod na WhatsApp" kind="secondary" disabled={busy} onPress={() => onShare('whatsapp')} />
        </>
      ) : null}
      <Btn label="Zamknij" kind="link" onPress={onClose} />
    </View>
  );
}

function VoucherRow({ v, open, onPress, children }: { v: Voucher; open: boolean; onPress: () => void; children?: React.ReactNode }) {
  const who = [v.recipientName ? `dla: ${v.recipientName}` : null, v.holderName && v.holderName !== v.recipientName ? `na koncie: ${v.holderName}` : null,
    v.buyerName ? `kupił(a): ${v.buyerName}` : null].filter(Boolean).join(' · ');
  return (
    <Card>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} aria-expanded={open} accessibilityLabel={`Bon nr ${v.number}: ${v.title}`} onPress={onPress} style={{ gap: 3, minHeight: 48 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
          <StateBadge state={v.state} light />
          <Text style={as.hint}>nr {v.number} {open ? '▲' : '▼'}</Text>
        </View>
        <Text style={[as.body, { fontWeight: '700' }]}>{v.title}</Text>
        <Text style={as.hint}>{who || 'bez imion'}</Text>
        <Text style={as.hint}>{voucherWorth(v)}{v.validUntil ? ` · ważny do ${plDate(v.validUntil)}` : ''}</Text>
      </Pressable>
      {children}
    </Card>
  );
}

// ---------- the screen of one person ----------
type Data = { offers: VoucherOffer[]; settings: TherapistVoucherSettings; lists: TherapistVoucherLists };
type Opened = { where: 'find' | 'sold' | 'list'; v: Voucher };

function Vouchers({ t, owner }: { t: Therapist; owner: boolean }) {
  const cat = useCatalog();
  const target = owner ? t.id : undefined; // the owner names the person, a therapist = the signed-in account
  const canEdit = owner || t.selfManage !== false;
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<OfferForm | null>(null);
  const [sale, setSale] = useState<SellForm | null>(null);
  const [code, setCode] = useState('');
  const [opened, setOpened] = useState<Opened | null>(null);
  const [showUsed, setShowUsed] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false); // two quick taps: the second one comes before `busy` is on the screen
  const turn = useRef(0);
  const [onceSale] = useState(newSaver);
  const [onceUse] = useState(newSaver);

  const load = useCallback(async () => {
    const mine = ++turn.current;
    try {
      const [o, lists] = await Promise.all([therapistVouchers.offers(target), therapistVouchers.list(target)]);
      if (mine === turn.current) { setData({ ...o, lists }); setError(null); }
    } catch (e) { if (mine === turn.current) setError((e as Error).message); }
  }, [target]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const services = cat.services.filter((s) => !s.archived && s.visible !== false && therapistDoes(t, s.id) && s.variants.some((v) => offersVariant(t, v)));
  const run = async (fail: string, fn: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try { await fn(); } catch (e) { notify(failTitle(e, fail), (e as Error).message); load(); } finally { lock.current = false; setBusy(false); }
  };
  const refreshOpened = (v: Voucher) => setOpened((cur) => (cur && cur.v.id === v.id ? { ...cur, v } : cur));

  const saveOffer = () => {
    if (!form) return;
    const bad = offerError(form);
    if (bad) return notify('Popraw bon', bad);
    run('Nie udało się zapisać', async () => {
      const service = form.kind === 'service';
      await therapistVouchers.saveOffer(target, { id: form.id, kind: form.kind, title: form.title.trim(), description: form.description, price: String(amountOf(form.price)),
        serviceId: service ? form.serviceId : null, variantId: service ? form.variantId : null, people: service ? form.people : 1, validMonths: form.months ? Number(form.months) : null, visible: form.visible });
      setForm(null);
      await load();
      notify('Zapisano', form.visible ? 'Bon jest w sklepie w aplikacji.' : 'Bon jest ukryty, klienci go nie widzą.');
    });
  };
  const offerAction = (o: VoucherOffer, a: 'show' | 'hide' | 'delete') => run('Nie udało się', async () => {
    const r = await therapistVouchers.offerAction(target, o.id, a);
    if (a === 'delete') {
      setForm((cur) => (cur?.id === o.id ? null : cur));
      setSale((cur) => (cur?.offerId === o.id ? { ...cur, offerId: null } : cur));
    } else {
      setForm((cur) => (cur?.id === o.id ? { ...cur, visible: a === 'show' } : cur)); // the open editor must not undo it
    }
    await load();
    if (r === 'archived') notify('Usunięto z oferty', 'Ten bon był już sprzedawany. Sprzedane bony zostają ważne.');
  });
  const sell = () => {
    if (!sale) return;
    const bad = saleError(sale);
    if (bad) return notify('Popraw bon', bad);
    run('Nie udało się sprzedać', async () => {
      const own = !sale.offerId;
      const v = await onceSale(sale, (requestId) => therapistVouchers.sell(target, { offerId: sale.offerId, kind: sale.kind, title: own ? sale.title : '', value: own ? String(amountOf(sale.price)) : '',
        serviceId: own ? sale.serviceId : null, variantId: own ? sale.variantId : null, recipientName: sale.recipientName, fromName: '', message: '',
        buyerName: sale.buyerName, buyerPhone: sale.buyerPhone, note: '', paid: sale.paid, paidWith: sale.paidWith, validMonths: null }, requestId));
      setSale(null);
      setOpened({ where: 'sold', v });
      await load();
    });
  };
  const markPaid = (v: Voucher, w: PaidWith) => confirmAsk(`Opłacony: ${PAID_WITH[w]}?`, `${v.title}, ${money(v.value)}. Ważność liczy się od dziś.`, 'Opłacony', () => run('Nie udało się', async () => {
    const r = await therapistVouchers.markPaid(target, v.id, w);
    refreshOpened(r);
    await load();
    notify('Bon opłacony', r.buyerAccount ? 'Klient dostał powiadomienie i widzi kod w aplikacji.' : 'Kod jest aktywny. Bon znajdziesz niżej, w „Aktywne”.');
  }));
  const cancel = (v: Voucher) => confirmAsk('Anulować zamówienie?', `${v.title}, nr ${v.number}.${v.buyerAccount ? ' Klient dostanie informację, że zamówienie anulowano.' : ''}`, 'Zatwierdź anulowanie', () => run('Nie udało się anulować', async () => {
    refreshOpened(await therapistVouchers.cancel(target, v.id, 'Brak wpłaty'));
    await load();
  }));
  const find = () => {
    if (code.replace(/[^a-z0-9]/gi, '').length < 8) return notify('Wpisz cały kod', 'Np. ZAP-K7M2-9QX4 (wielkość liter i kreski nie mają znaczenia).');
    run('Nie udało się', async () => {
      setOpened((cur) => (cur?.where === 'find' ? null : cur)); // a miss must not leave the previous voucher under the new code
      const v = await therapistVouchers.find(target, code);
      setCode('');
      setOpened({ where: 'find', v });
    });
  };
  const redeem = (v: Voucher, amount: number | null, note: string) => {
    if (Number.isNaN(amount)) return notify('Popraw kwotę', 'Nie rozumiem kwoty. Wpisz np. 1200 albo 1200,50.'); // „1.200” to nie 1,20 zł
    if (amount != null && amount <= 0) return notify('Popraw kwotę', 'Podaj kwotę większą od zera.');
    if (amount != null && amount > (v.balance ?? 0)) return notify('Popraw kwotę', `Na bonie zostało tylko ${money(v.balance)}.`);
    const name = `${v.title}, nr ${v.number}`;
    const what = amount != null ? `${name}: ${money(amount)} (zostanie ${money(Math.round(((v.balance ?? 0) - amount) * 100) / 100)}).` : [`${name}, w całości.`, deskEveningHint(v, owner)].filter(Boolean).join(' ');
    confirmAsk('Wykorzystać bon?', what, 'Wykorzystaj', () => run('Nie udało się', async () => {
      const r = await onceUse([v.id, amount, note], (requestId) => therapistVouchers.redeem(target, v.id, amount, note, requestId), {
        seen: v.redemptions.map((x) => x.requestId),
        check: async (requestId) => {
          const now = Object.values(await therapistVouchers.list(target)).flat().find((x) => x.id === v.id);
          if (now) refreshOpened(now);
          return now?.redemptions.some((x) => x.requestId === requestId) ? now : null;
        },
      });
      refreshOpened(r);
      await load();
      notify('Gotowe', usedText(r));
    }));
  };
  const undo = (redemptionId: number) => run('Nie udało się cofnąć', async () => {
    const v = await therapistVouchers.undo(target, redemptionId);
    refreshOpened(v);
    await load();
    notify('Cofnięte', [undoneText(v), 'Bon znowu można wykorzystać.'].filter(Boolean).join(' '));
  });
  const share = (v: Voucher, how: 'pdf' | 'whatsapp') => run('Nie udało się wysłać', async () => { await (how === 'pdf' ? shareVoucherPdf(v) : shareVoucherWhatsApp(v)); });

  // key: after each use the amount field starts from what is left
  const details = (v: Voucher) => (
    <VoucherDetails key={`${v.id}-${v.state}-${v.balance}`} v={v} owner={owner} canEdit={canEdit} busy={busy} onRedeem={(a, n) => redeem(v, a, n)} onUndo={undo} onShare={(how) => share(v, how)} onClose={() => setOpened(null)} />
  );
  const row = (v: Voucher) => {
    const open = opened?.where === 'list' && opened.v.id === v.id;
    return <VoucherRow key={v.id} v={v} open={open} onPress={() => setOpened(open ? null : { where: 'list', v })}>{open ? details(opened.v) : null}</VoucherRow>;
  };
  const validity = (o: VoucherOffer) => `ważny ${o.validMonths} mies.`;
  const saleOffer = data?.offers.find((o) => o.id === sale?.offerId) ?? null;
  const lists = data?.lists;
  const usedOpen = showUsed || (opened?.where === 'list' && !!lists?.used.some((v) => v.id === opened.v.id));

  return (
    <>
      <Text style={as.hint}>{owner ? `Bony na masaże u: ${t.name}. Klient kupuje w aplikacji albo na miejscu, a wykorzystuje tylko u tej osoby.`
        : 'Bony na Twoje masaże. Klient kupuje w aplikacji albo u Ciebie, a wykorzystuje tylko u Ciebie.'}</Text>
      {!canEdit ? <Card><Text style={as.body}>Samodzielna zmiana oferty jest teraz wyłączona, więc bony tylko oglądasz. Napisz do właściciela Zapiecka.</Text></Card> : null}
      {error ? <Card><Text style={[as.body, { color: A.danger }]}>{error}</Text><Btn label="Spróbuj ponownie" kind="secondary" onPress={load} /></Card> : null}
      {!data && !error ? <Text style={as.hint}>Wczytuję…</Text> : null}
      {data && lists ? (
        <>
          <Card>
            <Text accessibilityRole="header" style={as.h2}>Do opłacenia ({lists.pending.length})</Text>
            {!lists.pending.length ? <Text style={as.hint}>Nikt teraz nie czeka na opłacenie bonu.</Text> : null}
            {lists.pending.map((v) => (
              <View key={v.id} style={line}>
                <Text style={[as.body, { fontWeight: '700' }]}>{v.title} · {money(v.value)}</Text>
                <Text style={as.hint}>{[v.buyerName ?? 'Klient', v.buyerPhone, `nr ${v.number}`, v.source === 'app' ? 'zamówiony w aplikacji' : 'sprzedany na miejscu'].filter(Boolean).join(' · ')}</Text>
                {canEdit ? (
                  <>
                    <Text style={as.hint}>Klient zapłacił? Wybierz, jak:</Text>
                    <View style={as.wrap}>{METHODS.map((w) => <Pill key={w} label={PAID_WITH[w]} accessibilityLabel={`Opłacony: ${PAID_WITH[w]}, bon nr ${v.number}`} disabled={busy} onPress={() => markPaid(v, w)} />)}</View>
                    <Btn label="Anuluj zamówienie" kind="danger" accessibilityLabel={`Anuluj zamówienie nr ${v.number}`} disabled={busy} onPress={() => cancel(v)} style={{ alignSelf: 'flex-start', paddingHorizontal: 4 }} />
                  </>
                ) : null}
              </View>
            ))}
          </Card>

          <Text accessibilityRole="header" style={as.h2}>Oferta</Text>
          {data.offers.map((o) => (
            <Card key={o.id}>
              <Row right={<Text style={[as.h2, { color: A.accent }]}>{money(o.price)}</Text>}><Text style={[as.body, { fontWeight: '700' }]}>{o.title}</Text></Row>
              <Text style={as.hint}>{[o.kind === 'amount' ? 'na kwotę' : `${o.service ?? 'na masaż'}${o.minutes ? ` ${o.minutes} min` : ''}`, o.people > 1 ? `${o.people} os.` : null, validity(o), o.visible ? 'w sklepie' : 'UKRYTY'].filter(Boolean).join(' · ')}</Text>
              {o.evening ? <Text style={as.hint}>{splitText(o)}</Text> : null}
              {o.timeOff && o.visible ? <Text style={[as.hint, { color: A.danger }]}>{TIME_OFF}</Text> : null}
              {canEdit ? (
                <View style={as.wrap}>
                  <Pill label="Edytuj" accessibilityLabel={`Edytuj: ${o.title}`} disabled={busy} onPress={() => setForm(formOf(o))} />
                  <Pill label={o.visible ? 'Ukryj' : 'Pokaż w sklepie'} accessibilityLabel={`${o.visible ? 'Ukryj' : 'Pokaż w sklepie'}: ${o.title}`} disabled={busy} onPress={() => offerAction(o, o.visible ? 'hide' : 'show')} />
                  <Pill label="Usuń" tone="danger" accessibilityLabel={`Usuń: ${o.title}`} disabled={busy} onPress={() => confirmAsk('Usunąć z oferty?', 'Sprzedane bony zostają ważne.', 'Usuń', () => offerAction(o, 'delete'))} />
                </View>
              ) : null}
            </Card>
          ))}
          {!data.offers.length && !form ? <Text style={as.hint}>Oferta jest pusta. Na początek wystarczy bon na najpopularniejszy masaż i bon na okrągłą kwotę.</Text> : null}
          {form && canEdit ? (
            <Card>
              <Text accessibilityRole="header" style={as.h2}>{form.id ? 'Edytuj bon' : 'Nowy bon w ofercie'}</Text>
              {form.split ? <Text style={as.body}>{form.split}</Text> : null}
              <KindAndMassage f={form} t={t} services={services}
                onKind={(k) => (form.evening && k !== 'service' ? notify('Popraw bon', 'Bon z sauną musi być bonem na masaż.') : setForm((cur) => cur && pickKind(cur, t, services, k)))}
                onMassage={(s, v) => setForm((cur) => { if (!cur) return cur; const next = pickMassage(cur, t, services, s, v); return cur.evening ? { ...next, price: cur.price } : next; })} />
              <Field label="Nazwa" value={form.title} max={60} placeholder={form.kind === 'amount' ? 'np. Bon 200 zł' : 'np. Masaż relaksacyjny 60 min'} onChangeText={(title) => setForm((cur) => cur && { ...cur, title })} />
              <Field label="Opis" hint="Krótko: co obejmuje, dla kogo" value={form.description} max={400} multiline onChangeText={(description) => setForm((cur) => cur && { ...cur, description })} />
              <Field label={form.kind === 'amount' ? 'Kwota bonu (zł)' : 'Cena (zł)'} hint={!form.evening ? undefined : owner ? 'Cenę i podział zmienisz w Panel → Bony → Oferta bonów.' : 'Cenę bonu z sauną ustala właściciel.'} value={form.price} keyboardType="decimal-pad" onChangeText={(price) => setForm((cur) => cur && { ...cur, price })}
                {...(form.evening ? { editable: false, accessibilityState: { disabled: true }, style: [as.input, { color: A.muted, backgroundColor: A.bg }] } : {})} />
              <Field label="Ważność (miesiące)" hint={`Od dnia zapłaty. Puste = ${data.settings.validMonths} mies., jak w Zapiecku`} value={form.months} keyboardType="number-pad" maxLength={2} placeholder={String(data.settings.validMonths)}
                onChangeText={(x) => setForm((cur) => cur && { ...cur, months: x.replace(/\D/g, '') })} />
              <ToggleRow label="Widoczny w sklepie" value={form.visible} onChange={(visible) => setForm((cur) => cur && { ...cur, visible })} />
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Btn label="Anuluj" kind="secondary" disabled={busy} onPress={() => setForm(null)} style={{ flex: 1 }} />
                <Btn label={busy ? 'Zapisuję…' : 'Zapisz'} disabled={busy} onPress={saveOffer} style={{ flex: 2 }} />
              </View>
            </Card>
          ) : canEdit ? <Btn label="+ Nowy bon w ofercie" kind="secondary" onPress={() => setForm({ ...NEW_OFFER })} /> : null}

          {canEdit ? (
            <Card>
              <Text accessibilityRole="header" style={as.h2}>Sprzedaj bon</Text>
              {opened?.where === 'sold' && !sale ? (
                <>
                  <Text style={as.body}>{opened.v.state === 'pending' ? 'Zapisane. Gdy klient zapłaci, oznacz to w „Do opłacenia”.' : 'Sprzedane. Przekaż klientowi bon albo kod.'}</Text>
                  {details(opened.v)}
                </>
              ) : null}
              {!sale ? (
                <>
                  <Text style={as.hint}>Gdy klient kupuje bon na miejscu albo przez telefon.</Text>
                  <Btn label="Sprzedaj bon" onPress={() => { setSale({ ...NEW_SALE }); setOpened((cur) => (cur?.where === 'sold' ? null : cur)); }} />
                </>
              ) : (
                <>
                  <View style={as.wrap}>
                    {data.offers.map((o) => <Pill key={o.id} label={`${o.title} · ${money(o.price)}`} selected={sale.offerId === o.id} onPress={() => setSale((cur) => cur && { ...cur, offerId: o.id })} />)}
                    <Pill label="Inny bon" selected={!sale.offerId} onPress={() => setSale((cur) => cur && { ...cur, offerId: null })} />
                  </View>
                  {!sale.offerId ? (
                    <>
                      <KindAndMassage f={sale} t={t} services={services} onKind={(k) => setSale((cur) => cur && pickKind(cur, t, services, k))} onMassage={(s, v) => setSale((cur) => cur && pickMassage(cur, t, services, s, v))} />
                      <Field label={sale.kind === 'amount' ? 'Kwota bonu (zł)' : 'Cena (zł)'} value={sale.price} keyboardType="decimal-pad" placeholder="np. 250" onChangeText={(price) => setSale((cur) => cur && { ...cur, price })} />
                      <Field label={sale.kind === 'amount' ? 'Nazwa (opcjonalnie)' : 'Na co jest bon'} hint={sale.kind === 'amount' ? 'Puste = „Bon 250 zł”' : undefined} value={sale.title} max={60} onChangeText={(title) => setSale((cur) => cur && { ...cur, title })} />
                    </>
                  ) : null}
                  <Field label="Dla kogo (opcjonalnie)" hint="Imię pojawi się na bonie" value={sale.recipientName} max={60} onChangeText={(recipientName) => setSale((cur) => cur && { ...cur, recipientName })} />
                  <Field label="Kupujący (opcjonalnie)" value={sale.buyerName} max={80} placeholder="Imię i nazwisko" onChangeText={(buyerName) => setSale((cur) => cur && { ...cur, buyerName })} />
                  <Field label="Telefon kupującego (opcjonalnie)" value={sale.buyerPhone} max={30} keyboardType="phone-pad" onChangeText={(buyerPhone) => setSale((cur) => cur && { ...cur, buyerPhone })} />
                  <ToggleRow label="Klient już zapłacił" hint={sale.paid ? 'Bon od razu aktywny' : 'Bon poczeka w „Do opłacenia”'} value={sale.paid} onChange={(paid) => setSale((cur) => cur && { ...cur, paid })} />
                  {sale.paid ? <View style={as.wrap}>{METHODS.map((w) => <Pill key={w} label={PAID_WITH[w]} selected={sale.paidWith === w} onPress={() => setSale((cur) => cur && { ...cur, paidWith: w })} />)}</View> : null}
                  <Text style={as.hint}>Ważność: {saleOffer?.validMonths ?? data.settings.validMonths} mies. od dnia zapłaty.</Text>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Btn label="Anuluj" kind="secondary" disabled={busy} onPress={() => setSale(null)} style={{ flex: 1 }} />
                    <Btn label={busy ? 'Zapisuję…' : `Sprzedaj${saleOffer ? ` · ${money(saleOffer.price)}` : amountOf(sale.price) > 0 ? ` · ${money(amountOf(sale.price))}` : ''}`} disabled={busy} onPress={sell} style={{ flex: 2 }} />
                  </View>
                </>
              )}
            </Card>
          ) : null}

          <Card>
            <Text accessibilityRole="header" style={as.h2}>Znajdź bon po kodzie</Text>
            <Field label="Kod z bonu" value={code} onChangeText={setCode} placeholder="np. ZAP-K7M2-9QX4" autoCapitalize="characters" autoCorrect={false} returnKeyType="search" onSubmitEditing={find} />
            <Btn label={busy ? 'Chwileczkę…' : 'Sprawdź kod'} kind="secondary" disabled={busy} onPress={find} />
            {opened?.where === 'find' ? details(opened.v) : null}
          </Card>

          <Text accessibilityRole="header" style={as.h2}>Aktywne ({lists.active.length})</Text>
          {lists.active.map(row)}
          {!lists.active.length ? <Text style={as.hint}>Nie ma teraz aktywnych bonów. Sprzedane i opłacone pojawią się tutaj.</Text> : null}

          <Text accessibilityRole="header" style={as.h2}>{owner ? 'Nagrody z karty' : 'Nagrody z mojej karty'} ({lists.rewards.length})</Text>
          {lists.rewards.map(row)}
          {!lists.rewards.length ? <Text style={as.hint}>Gdy klient uzbiera pełną kartę wizyt, jego nagroda pojawi się tutaj.</Text> : null}

          {lists.used.length ? (
            <>
              <Btn label={usedOpen ? 'Ukryj wykorzystane i wygasłe' : `Wykorzystane i wygasłe (${lists.used.length})`} kind="secondary"
                onPress={() => { setShowUsed(!usedOpen); if (usedOpen) setOpened((cur) => (cur?.where === 'list' && lists.used.some((v) => v.id === cur.v.id) ? null : cur)); }} />
              {usedOpen ? lists.used.map(row) : null}
            </>
          ) : null}
        </>
      ) : null}
    </>
  );
}
