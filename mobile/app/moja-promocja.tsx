// Jedna promocja masażysty (0061): tytuł, opis, masaż i czas, cena, dni, daty od–do, limit, zdjęcia, dukaty, widoczność.
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { A, as, Btn, Card, Field, Label, ModeBadge, Pill, ToggleRow } from '@/src/admin-ui';
import { formatPrice, isBookable, offersVariant, priceFor, therapistDoes, useCatalog, variantLabel, type Therapist } from '@/src/catalog';
import { useDays } from '@/src/clock';
import { pickAndUploadProviderImage } from '@/src/media';
import { MonthCalendar } from '@/src/month-calendar';
import { moneyFromText } from '@/src/number-text';
import { PhotoEditor } from '@/src/photo-editor';
import { draftOf, LowestNotSaved, lowestText, myPromotions, readLowest, validDate, type LowestPrices, type PromoDraft } from '@/src/promotions';
import { useSession } from '@/src/session';
import { isoDate } from '@/src/slots';
import { confirmAsk, notify } from '@/src/ui';

const EMPTY: PromoDraft = { ...draftOf(null), eveningMode: 'none', eveningSeats: 1 };
const inDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return isoDate(d); };

export default function MyPromotionScreen() {
  const s = useSession();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const me = useCatalog().therapists.find((t) => t.id === s.me?.therapistId) ?? null;
  const header = <Stack.Screen options={{ title: id ? 'Edytuj promocję' : 'Nowa promocja', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />;
  if (!me) return <View style={[as.screen, as.content]}>{header}<Card><Text style={as.body}>{s.ready ? 'To konto nie jest kontem masażysty.' : 'Wczytuję…'}</Text></Card></View>;
  return <View style={as.screen}>{header}<PromotionForm me={me} id={id} /></View>;
}

function PromotionForm({ me, id }: { me: Therapist; id?: string }) {
  const cat = useCatalog();
  const DAYS = useDays(62);
  const [d, setD] = useState<PromoDraft | null>(id ? null : EMPTY);
  const [price, setPrice] = useState('');
  const [lowest, setLowest] = useState(''); // najniższa cena z 30 dni przed obniżką (0095)
  const [savedLowest, setSavedLowest] = useState<LowestPrices>({});
  const [limit, setLimit] = useState('');
  const [pickDays, setPickDays] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!id) return;
    myPromotions.list().then((l) => {
      const p = l.find((x) => x.id === id);
      if (!p) return setError('Nie ma takiej promocji.');
      const now = isoDate(new Date());
      setD({ ...draftOf(p), massageDates: p.massageDates.filter((x) => x >= now) }); // minionych dni nie widać w kalendarzu
      setLowest(p.lowest[''] === undefined ? '' : String(p.lowest['']).replace('.', ',')); setSavedLowest(p.lowest);
      setPickDays(p.massageDates.length > 0); setPrice(String(p.price)); setLimit(p.maxUses == null ? '' : String(p.maxUses));
    }).catch((e) => setError((e as Error).message));
  }, [id]);
  if (!d) return <View style={as.content}><Text style={as.hint}>{error ?? 'Wczytuję…'}</Text></View>;

  const upd = (patch: Partial<PromoDraft>) => setD((cur) => (cur ? { ...cur, ...patch } : cur));
  const services = cat.services.filter((x) => isBookable(x) && therapistDoes(me, x.id) && x.variants.some((v) => offersVariant(me, v)));
  const service = services.find((x) => x.id === d.serviceId) ?? null;
  const variants = service ? service.variants.filter((v) => offersVariant(me, v)) : [];
  const variant = variants.find((v) => v.id === d.variantId) ?? null;
  const usual = variant ? priceFor(me, variant) : null;
  const cost = moneyFromText(price) ?? NaN;

  const save = async (noLowest = false) => {
    if (uploading) return notify('Zdjęcie jeszcze się wysyła', 'Zapisz za chwilę.');
    if (!d.title.trim()) return notify('Wpisz tytuł promocji');
    if (!service || !variant) return notify('Wybierz masaż i czas');
    // promocja z kilkoma cenami (ustawiona przez właściciela): ceny wariantów zostają
    if (!d.options.length && (!Number.isFinite(cost) || cost < 0 || cost > 10000)) return notify('Cena', 'Wpisz cenę od 0 do 10 000 zł.');
    const max = limit.trim() === '' ? null : Number(limit);
    if (max !== null && max < 1) return notify('Limit', 'Wpisz liczbę od 1 albo zostaw puste (bez limitu).');
    for (const v of [d.validFrom, d.validTo]) if (v && !validDate(v)) return notify('Data', 'Wpisz prawdziwą datę w formie 2026-12-31 albo zostaw puste.');
    if (pickDays && !d.massageDates.length) return notify('Dni', 'Zaznacz w kalendarzu co najmniej jeden dzień albo wybierz „Każdy dzień”.');
    const low = d.options.length ? savedLowest : readLowest([{ label: '', text: lowest }]);
    if (!low) return notify('Najniższa cena z 30 dni', 'Wpisz kwotę od 0,01 do 10 000 zł albo zostaw puste.');
    if (!noLowest && d.visible && !d.options.length && low[''] === undefined) {
      return confirmAsk('Brakuje najniższej ceny', 'Gdy obniżasz cenę masażu, obok nowej ceny trzeba pokazać najniższą z 30 dni przed obniżką. Zapisać bez niej?', 'Zapisz bez niej', () => save(true));
    }
    setBusy(true);
    try { await myPromotions.save({ ...d, massageDates: pickDays ? d.massageDates : [], price: d.options.length ? d.price : cost, maxUses: max, lowest: low }, savedLowest); notify('Zapisano', d.visible ? 'Klienci widzą promocję na Start i w Twoim profilu.' : 'Promocja jest ukryta.'); router.back(); }
    catch (e) {
      if (e instanceof LowestNotSaved) { upd({ id: e.promoId }); notify('Zapisane bez najniższej ceny', `${e.message} Dotknij „Zapisz promocję” jeszcze raz.`); } else notify('Nie udało się zapisać', (e as Error).message);
    } finally { setBusy(false); }
  };

  return (
    <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
      <ModeBadge />
      <Card>
        <Field label="Tytuł" value={d.title} onChangeText={(title) => upd({ title })} max={80} placeholder="np. Zimowy relaks" />
        <Field label="Opis" hint="Opcjonalnie, widoczny na karcie" value={d.body} onChangeText={(body) => upd({ body })} max={1000} multiline />
      </Card>
      <Card>
        <Label>Masaż</Label>
        {services.length ? null : <Text style={as.hint}>Najpierw wybierz masaże w „Moje masaże i ceny”.</Text>}
        <View style={as.wrap}>{services.map((x) => <Pill key={x.id} label={x.name} selected={d.serviceId === x.id} onPress={() => upd({ serviceId: x.id, variantId: x.variants.find((v) => offersVariant(me, v))?.id ?? null })} />)}</View>
        {variants.length ? (
          <>
            <Label>Czas</Label>
            <View style={as.wrap}>{variants.map((v) => <Pill key={v.id} label={variantLabel(v)} selected={d.variantId === v.id} onPress={() => upd({ variantId: v.id })} />)}</View>
          </>
        ) : null}
        {d.options.length ? <Text style={as.hint}>Ta promocja ma kilka cen: {d.options.map((o) => `${o.label} ${formatPrice(o.price)}`).join(', ')}. {lowestText(d) ? `${lowestText(d)}. ` : ''}Zmieni je właściciel.</Text>
          : (
            <>
              <Field label="Cena w promocji (zł)" hint={usual == null ? undefined : `Zwykle: ${formatPrice(usual)}`} value={price} onChangeText={(x) => setPrice(x.replace(/[^\d.,]/g, ''))} keyboardType="decimal-pad" max={8} placeholder="np. 149" />
              <Field label="Najniższa cena z 30 dni (zł)" hint="Wpisz najniższą cenę tego masażu z 30 dni przed obniżką. Klient zobaczy ją obok nowej ceny." value={lowest}
                onChangeText={(x) => setLowest(x.replace(/[^\d.,]/g, ''))} keyboardType="decimal-pad" max={8} placeholder="np. 170" />
            </>
          )}
      </Card>
      <Card>
        <Label hint="Klient zobaczy tylko te dni i tylko wolne godziny z Twojego grafiku">Kiedy można rezerwować</Label>
        <View style={as.wrap}>
          <Pill label="Każdy dzień" selected={!pickDays} onPress={() => setPickDays(false)} />
          <Pill label="Wybrane dni" selected={pickDays} onPress={() => setPickDays(true)} />
        </View>
        {pickDays ? (
          <>
            <Label hint="Dotknij dnia, żeby go zaznaczyć albo odznaczyć">{`Wybrane dni: ${d.massageDates.length}`}</Label>
            <MonthCalendar first={isoDate(DAYS[0].date)} last={isoDate(DAYS[DAYS.length - 1].date)} enabled={() => true} colors={{ text: A.text, muted: A.muted, accent: A.accent, onAccent: '#fff', soft: A.accentSoft }}
              selected={d.massageDates} onPress={(iso) => upd({ massageDates: d.massageDates.includes(iso) ? d.massageDates.filter((x) => x !== iso) : [...d.massageDates, iso].sort() })} />
          </>
        ) : null}
        <Field label="Od (RRRR-MM-DD)" hint="Puste = od razu" value={d.validFrom ?? ''} onChangeText={(v) => upd({ validFrom: v.trim() || null })} max={10} placeholder="np. 2026-12-20" />
        <Field label="Do (RRRR-MM-DD)" hint="Puste = bez końca" value={d.validTo ?? ''} onChangeText={(v) => upd({ validTo: v.trim() || null })} max={10} placeholder="np. 2026-12-31" />
        <View style={as.wrap}>
          <Pill label="Do: za tydzień" onPress={() => upd({ validTo: inDays(7) })} />
          <Pill label="Do: za miesiąc" onPress={() => upd({ validTo: inDays(30) })} />
          <Pill label="Bez końca" onPress={() => upd({ validTo: null })} />
        </View>
        <Field label="Limit rezerwacji" hint="Puste = bez limitu" value={limit} onChangeText={(v) => setLimit(v.replace(/\D/g, ''))} keyboardType="number-pad" max={5} placeholder="np. 10" />
      </Card>
      <PhotoEditor photos={d.photos} onChange={(photos) => upd({ photos })} folder="" upload={() => pickAndUploadProviderImage(me.id, 'cover')} label="Zdjęcia promocji" onBusy={setUploading} />
      <Card>
        <ToggleRow label="Dukaty za tę promocję" hint="Wyłączone: wizyta z tej promocji nie daje dukatów" value={d.dukaty} onChange={(dukaty) => upd({ dukaty })} />
        <ToggleRow label="Widoczna dla klientów" hint="Wyłącz, żeby schować promocję bez usuwania" value={d.visible} onChange={(visible) => upd({ visible })} />
      </Card>
      <Btn label={busy ? 'Zapisuję…' : uploading ? 'Wysyłam zdjęcie…' : 'Zapisz promocję'} onPress={busy ? undefined : () => save()} disabled={busy || uploading} />
    </ScrollView>
  );
}
