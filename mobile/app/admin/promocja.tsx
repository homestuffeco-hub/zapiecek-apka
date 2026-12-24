// Promocja: tytuł, opis, jedna cena albo kilka (1 osoba, para…), masaż i czas, wieczór w saunie albo wydarzenie, pora masażu, osoby, daty od–do,
// limit użyć (puste = bez limitu), dukaty, widoczność. Wszystko edytowalne w każdej chwili (0044).
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { A, as, Btn, Card, Field, Label, ModeBadge, OwnerGate, Pill, Row, Stepper, ToggleRow } from '@/src/admin-ui';
import { formatPrice, isBookable, serviceLabel, useCatalog } from '@/src/catalog';
import { useDays } from '@/src/clock';
import { MonthCalendar } from '@/src/month-calendar';
import { moneyFromText, numberFromText } from '@/src/number-text';
import { PhotoEditor } from '@/src/photo-editor';
import { draftOf, EVENT_MODE_LABEL, LowestNotSaved, lowestMissing, MODE_LABEL, promoAdmin, readLowest, TIMING_LABEL, validDate, type EveningMode, type EventMode, type LowestPrices, type MassageTiming, type PromoDraft } from '@/src/promotions';
import { reloadEvents, useSauna } from '@/src/sauna';
import { dayLabel, dayOf, isoDate, timeRange } from '@/src/slots';
import { confirmAsk, notify } from '@/src/ui';

export default function AdminPromotionScreen() {
  return <OwnerGate title="Promocja"><AdminPromotion /></OwnerGate>;
}

type OptionRow = { label: string; people: number; price: string; lowest: string };
const START_OPTIONS: OptionRow[] = [{ label: '1 osoba', people: 1, price: '', lowest: '' }, { label: 'Para', people: 2, price: '', lowest: '' }];
const LOWEST_HINT = 'Przy obniżce wpisz najniższą cenę, jaka obowiązywała w ciągu 30 dni przed nią. Klient zobaczy ją obok nowej ceny.';
const asText = (x: number | undefined) => (x === undefined ? '' : String(x).replace('.', ','));

const addDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return isoDate(d); };

function AdminPromotion() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const cat = useCatalog();
  const DAYS = useDays(62);
  const [d, setD] = useState<PromoDraft | null>(id ? null : draftOf(null));
  const [price, setPrice] = useState('');
  const [lowest, setLowest] = useState(''); // najniższa cena z 30 dni przy jednej cenie; przy kilku siedzi w wariantach
  const [savedLowest, setSavedLowest] = useState<LowestPrices>({});
  const [limit, setLimit] = useState('');
  const [busy, setBusy] = useState(false);
  const [options, setOptions] = useState<OptionRow[] | null>(null); // null = jedna cena
  const { events, types } = useSauna();
  useEffect(() => { reloadEvents().catch(() => {}); }, []);
  const [pickDays, setPickDays] = useState(false); // dni masażu: false = każdy w okresie, true = zaznaczone
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!id) return;
    promoAdmin.list().then((l) => {
      const p = l.find((x) => x.id === id);
      if (!p) return setError('Nie ma takiej promocji.');
      // minione wieczory wypadają: nie ma ich na liście, więc nie dałoby się ich odznaczyć
      const now = isoDate(new Date());
      setD({ ...draftOf(p), eveningDates: p.eveningDates.filter((x) => x >= now), massageDates: p.massageDates.filter((x) => x >= now) });
      setPickDays(p.massageDates.length > 0); setPrice(String(p.price));
      setLowest(asText(p.lowest[''])); setSavedLowest(p.lowest);
      setOptions(p.options.length ? p.options.map((o) => ({ ...o, price: String(o.price), lowest: asText(p.lowest[o.label]) })) : null); setLimit(p.maxUses == null ? '' : String(p.maxUses));
    }).catch((e) => setError((e as Error).message));
  }, [id]);

  const services = cat.services.filter(isBookable);
  if (!d) return <View style={[as.screen, as.content]}><Stack.Screen options={{ title: 'Promocja', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} /><Text style={as.hint}>{error ?? 'Wczytuję…'}</Text></View>;
  const upd = (patch: Partial<PromoDraft>) => setD((cur) => (cur ? { ...cur, ...patch } : cur));
  const service = services.find((s) => s.id === d.serviceId) ?? null;
  const part = d.eventMode !== 'none' ? 'event' : d.eveningMode !== 'none' ? 'evening' : 'none'; // co z sauny jest w pakiecie
  const setPart = (x: 'none' | 'evening' | 'event') => upd({ eveningMode: x === 'evening' ? (d.eveningDates.length ? 'dates' : 'any') : 'none', eventMode: x === 'event' ? 'any' : 'none' });
  const pickable = events.filter((e) => e.status !== 'private' && e.status !== 'started');
  const toggledId = (list: string[], x: string) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);
  const setOption = (i: number, patch: Partial<OptionRow>) => setOptions((cur) => (cur ? cur.map((o, k) => (k === i ? { ...o, ...patch } : o)) : cur));
  const toggled = (list: string[], iso: string) => (list.includes(iso) ? list.filter((x) => x !== iso) : [...list, iso].sort());
  const cal = { first: isoDate(DAYS[0].date), last: isoDate(DAYS[DAYS.length - 1].date), enabled: () => true,
    colors: { text: A.text, muted: A.muted, accent: A.accent, onAccent: '#fff', soft: A.accentSoft } };

  const usual = part === 'none' ? service?.variants.find((v) => v.id === d.variantId)?.price : undefined;

  const save = async (sure = false, noLowest = false) => {
    if (uploading) return notify('Zdjęcie jeszcze się wysyła', 'Zapisz za chwilę.');
    const num = (t: string) => moneyFromText(t) ?? NaN;
    const okPrice = (n: number) => Number.isFinite(n) && n >= 0 && n <= 10000;
    if (!d.title.trim()) return notify('Wpisz tytuł promocji');
    const opts = (options ?? []).map((o) => ({ label: o.label.trim(), people: o.people, price: num(o.price) }));
    for (const o of opts) if (!o.label || !okPrice(o.price)) return notify('Warianty ceny', `Wpisz nazwę i cenę każdego wariantu${o.label ? ` — sprawdź „${o.label}”` : ''}.`);
    const p = opts.length ? Math.min(...opts.map((o) => o.price)) : num(price);
    if (!okPrice(p)) return notify('Cena', 'Wpisz cenę pakietu: od 0 do 10 000 zł.');
    if (!d.serviceId && part === 'none') return notify('Co jest w promocji', 'Wybierz masaż, wieczór w saunie albo wydarzenie.');
    const low = readLowest(options ? options.map((o) => ({ label: o.label, text: o.lowest })) : [{ label: '', text: lowest }]);
    if (!low) return notify('Najniższa cena z 30 dni', 'Wpisz kwotę od 0,01 do 10 000 zł albo zostaw puste.');
    if (d.eventMode === 'types' && !d.eventTypes.length) return notify('Wydarzenia', 'Zaznacz co najmniej jeden rodzaj wydarzenia.');
    if (d.eventMode === 'events' && !d.eventIds.length) return notify('Wydarzenia', 'Zaznacz co najmniej jedno wydarzenie.');
    const max = numberFromText(limit);
    if (max !== null && !(Number.isInteger(max) && max >= 1)) return notify('Limit', 'Wpisz liczbę od 1 albo zostaw puste (bez limitu).');
    for (const v of [d.validFrom, d.validTo]) if (v && !validDate(v)) return notify('Data', 'Wpisz prawdziwą datę w formie 2026-12-31 albo zostaw puste.');
    if (d.serviceId && pickDays && !d.massageDates.length) return notify('Dni masażu', 'Zaznacz w kalendarzu co najmniej jeden dzień albo wybierz „Każdy dzień w okresie promocji”.');
    // częsta pomyłka: opis mówi o masażu, a masaż nie jest wybrany — klient rezerwuje wtedy samą saunę
    if (!sure && !d.serviceId && /masa[żz]/i.test(`${d.title} ${d.body}`)) {
      return confirmAsk('Promocja bez masażu?', 'W tytule albo opisie jest masaż, ale nie jest wybrany w polu „Masaż”. Klient zarezerwuje samą saunę, bez godziny u masażysty. Zapisać mimo to?', 'Zapisz', () => save(true));
    }
    if (!noLowest && d.visible && lowestMissing({ ...d, options: opts, lowest: low })) {
      return confirmAsk('Brakuje najniższej ceny', 'Gdy obniżasz cenę masażu, obok nowej ceny trzeba pokazać najniższą z 30 dni przed obniżką. Zapisać bez niej?', 'Zapisz bez niej', () => save(true, true));
    }
    setBusy(true);
    try { await promoAdmin.save({ ...d, massageDates: d.serviceId && pickDays ? d.massageDates : [], price: p, options: opts, maxUses: max, lowest: low }, savedLowest); notify('Zapisano'); router.back(); }
    catch (e) {
      if (e instanceof LowestNotSaved) { upd({ id: e.promoId }); notify('Zapisane bez najniższej ceny', `${e.message} Dotknij „Zapisz promocję” jeszcze raz.`); } else notify('Nie udało się zapisać', (e as Error).message);
    }
    finally { setBusy(false); }
  };

  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: id ? 'Edytuj promocję' : 'Nowa promocja', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Card>
          <Field label="Tytuł" value={d.title} onChangeText={(v) => upd({ title: v })} max={80} placeholder="np. Masaż + wieczór w saunie we dwoje" />
          <Field label="Opis" hint="Opcjonalnie — widoczny na karcie" value={d.body} onChangeText={(v) => upd({ body: v })} max={1000} multiline />
        </Card>

        <Card>
          <Label hint="Cena całego pakietu, nie za osobę">Cena</Label>
          <View style={as.wrap}>
            <Pill label="Jedna cena" selected={!options} onPress={() => setOptions(null)} />
            <Pill label="Kilka cen (np. 1 osoba, para)" selected={!!options} onPress={() => setOptions((cur) => cur ?? START_OPTIONS.map((o, i) => ({ ...o, price: i === 0 ? price : '', lowest: i === 0 ? lowest : '' })))} />
          </View>
          {options ? (
            <>
              {options.map((o, i) => (
                <View key={i} style={{ gap: 8, borderTopWidth: i ? 1 : 0, borderColor: A.line, paddingTop: i ? 10 : 0 }}>
                  <Field label={`Wariant ${i + 1}: nazwa`} value={o.label} onChangeText={(v) => setOption(i, { label: v })} max={40} placeholder="np. Para" />
                  <Field label={`Wariant ${i + 1}: cena razem (zł)`} value={o.price} onChangeText={(v) => setOption(i, { price: v })} keyboardType="decimal-pad" max={8} placeholder="np. 450" />
                  <Field label={`Wariant ${i + 1}: najniższa cena z 30 dni (zł)`} hint={i === 0 ? LOWEST_HINT : undefined} value={o.lowest} onChangeText={(v) => setOption(i, { lowest: v })} keyboardType="decimal-pad" max={8} placeholder="puste = to nie jest obniżka" />
                  <Row right={<Stepper label={`Wariant ${i + 1}: osoby`} value={o.people} step={1} min={1} max={20} format={(v) => String(v)} onChange={(v) => setOption(i, { people: v })} />}>
                    <Label hint="Tyle miejsc zajmie na saunie">Liczba osób</Label>
                  </Row>
                  {options.length > 1 ? <Btn kind="link" label={`Usuń wariant ${i + 1}`} onPress={() => setOptions(options.filter((_, k) => k !== i))} style={{ alignSelf: 'flex-start' }} /> : null}
                </View>
              ))}
              {options.length < 10 ? <Btn kind="secondary" label="+ Dodaj wariant" onPress={() => setOptions([...options, { label: '', people: 1, price: '', lowest: '' }])} /> : null}
            </>
          ) : (
            <>
              <Field label="Cena całego pakietu (zł)" value={price} onChangeText={setPrice} keyboardType="decimal-pad" max={8} placeholder="np. 199" />
              <Field label="Najniższa cena z 30 dni (zł)" hint={`${LOWEST_HINT}${usual ? ` Zwykła cena dziś: ${formatPrice(usual)}.` : ''}`} value={lowest} onChangeText={setLowest} keyboardType="decimal-pad" max={8}
                placeholder="puste = to nie jest obniżka" />
            </>
          )}
        </Card>

        <PhotoEditor photos={d.photos} onChange={(p) => upd({ photos: p })} folder="promocje" label="Zdjęcia promocji" onBusy={setUploading} />

        <Card>
          <Label hint="Bez wyboru promocja ma tylko saunę: wieczór albo wydarzenie">Masaż</Label>
          <View style={as.wrap}>
            <Pill label="Bez masażu" selected={!d.serviceId} onPress={() => upd({ serviceId: null, variantId: null })} />
            {services.map((s) => <Pill key={s.id} label={serviceLabel(s)} selected={d.serviceId === s.id} onPress={() => upd({ serviceId: s.id, variantId: s.variants[0]?.id ?? null })} />)}
          </View>
          {service && service.variants.length ? (
            <>
              <Label>Czas masażu</Label>
              <View style={as.wrap}>
                {service.variants.map((v) => <Pill key={v.id} label={`${v.minutes} min`} selected={d.variantId === v.id} onPress={() => upd({ variantId: v.id })} />)}
              </View>
              <Label hint="Klient zobaczy w kalendarzu tylko te dni (i tylko z wolnymi godzinami masażysty)">Kiedy można zarezerwować masaż</Label>
              <View style={as.wrap}>
                <Pill label="Każdy dzień w okresie promocji" selected={!pickDays} onPress={() => setPickDays(false)} />
                <Pill label="Wybrane dni" selected={pickDays} onPress={() => setPickDays(true)} />
              </View>
              {pickDays ? (
                <>
                  <Label hint="Dotknij dnia, żeby go zaznaczyć albo odznaczyć">{`Dni masażu (wybrane: ${d.massageDates.length})`}</Label>
                  <MonthCalendar {...cal} selected={d.massageDates} onPress={(iso) => upd({ massageDates: toggled(d.massageDates, iso) })} />
                </>
              ) : null}
            </>
          ) : null}
        </Card>

        <Card>
          <Label hint="Wieczór to zwykły dzień saunowy bez wydarzenia. W dniu wydarzenia wybierz „Wydarzenie”.">Sauna w pakiecie</Label>
          <View style={as.wrap}>
            <Pill label="Bez sauny" selected={part === 'none'} onPress={() => setPart('none')} />
            <Pill label="Wieczór w saunie" selected={part === 'evening'} onPress={() => setPart('evening')} />
            <Pill label="Wydarzenie" selected={part === 'event'} onPress={() => setPart('event')} />
          </View>
          {part === 'evening' ? <Label>Które wieczory</Label> : null}
          {part === 'event' ? <Label>Na które wydarzenia</Label> : null}
          {part === 'event' ? (
            <View style={as.wrap}>
              {(['any', 'types', 'events'] as Exclude<EventMode, 'none'>[]).map((m) => <Pill key={m} label={EVENT_MODE_LABEL[m]} selected={d.eventMode === m} onPress={() => upd({ eventMode: m })} />)}
            </View>
          ) : null}
          {d.eventMode === 'types' ? (
            <View style={as.wrap}>
              {types.map((t) => <Pill key={t.id} label={t.name} selected={d.eventTypes.includes(t.id)} onPress={() => upd({ eventTypes: toggledId(d.eventTypes, t.id) })} />)}
            </View>
          ) : null}
          {d.eventMode === 'events' ? (pickable.length ? (
            <View style={as.wrap}>
              {pickable.map((e) => <Pill key={e.id} label={`${dayLabel(dayOf(isoDate(e.start)))}, ${timeRange(e.start, e.end)} · ${e.title}`} selected={d.eventIds.includes(e.id)} onPress={() => upd({ eventIds: toggledId(d.eventIds, e.id) })} />)}
            </View>
          ) : <Text style={as.hint}>Nie ma nadchodzących wydarzeń — dodaj je w Panel → Wydarzenia.</Text>) : null}
          <View style={as.wrap}>
            {(part === 'evening' ? (['any', 'dates'] as EveningMode[]) : []).map((m) => <Pill key={m} label={MODE_LABEL[m]} selected={d.eveningMode === m} onPress={() => upd({ eveningMode: m })} />)}
          </View>
          {part !== 'none' && !options ? (
            <Row right={<Stepper label="Liczba osób" value={d.eveningSeats} step={1} min={1} max={20} format={(v) => String(v)} onChange={(v) => upd({ eveningSeats: v })} />}>
              <Label hint="Tyle miejsc na saunie obejmuje cena">Liczba osób</Label>
            </Row>
          ) : null}
          {d.eveningMode === 'dates' ? (
            <>
              <Label hint="Dotknij dnia, żeby go zaznaczyć albo odznaczyć">{`Wieczory (wybrane: ${d.eveningDates.length})`}</Label>
              <MonthCalendar {...cal} selected={d.eveningDates} onPress={(iso) => upd({ eveningDates: toggled(d.eveningDates, iso) })} />
            </>
          ) : null}
        </Card>

        {d.serviceId && part !== 'none' ? (
          <Card>
            <Label hint={part === 'event' ? 'Względem wydarzenia, które wybierze klient' : 'Względem wieczoru, który wybierze klient'}>Kiedy jest masaż</Label>
            <View style={as.wrap}>
              {(['any', 'same_day', 'before'] as MassageTiming[]).map((m) => <Pill key={m} label={TIMING_LABEL[m]} selected={d.massageTiming === m} onPress={() => upd({ massageTiming: m })} />)}
            </View>
            <Text style={as.hint}>{d.massageTiming === 'before' ? 'Klient zobaczy tylko godziny, po których masaż skończy się przed sauną.' : d.massageTiming === 'same_day' ? 'Klient wybierze godzinę masażu w dniu sauny, także w jej trakcie.' : 'Klient wybierze dzień masażu osobno.'} Masażysta musi mieć wtedy otwarty grafik.</Text>
          </Card>
        ) : null}

        <Card>
          <Label hint="Puste = bez ograniczenia. Po terminie promocja znika sama.">Od kiedy do kiedy</Label>
          <Field label="Od (RRRR-MM-DD)" value={d.validFrom ?? ''} onChangeText={(v) => upd({ validFrom: v.trim() || null })} max={10} placeholder="np. 2026-12-20" />
          <Field label="Do (RRRR-MM-DD)" value={d.validTo ?? ''} onChangeText={(v) => upd({ validTo: v.trim() || null })} max={10} placeholder="np. 2026-12-31" />
          <View style={as.wrap}>
            <Pill label="Od dziś" onPress={() => upd({ validFrom: addDays(0) })} />
            <Pill label="Do: za tydzień" onPress={() => upd({ validTo: addDays(7) })} />
            <Pill label="Do: za 2 tygodnie" onPress={() => upd({ validTo: addDays(14) })} />
            <Pill label="Do: za miesiąc" onPress={() => upd({ validTo: addDays(30) })} />
            <Pill label="Bez końca" onPress={() => upd({ validTo: null })} />
          </View>
          <Field label="Limit użyć" hint="Ile pakietów można sprzedać. Puste = bez limitu. Zmienisz w każdej chwili." value={limit} onChangeText={(v) => setLimit(v.replace(/\D/g, ''))} keyboardType="number-pad" max={5} placeholder="np. 10" />
        </Card>

        <Card>
          <ToggleRow label="Dukaty za tę promocję" hint="Wyłączone: wizyta z tej promocji nie daje dukatów" value={d.dukaty} onChange={(v) => upd({ dukaty: v })} />
          <ToggleRow label="Widoczna dla klientów" hint="Wyłącz, żeby schować promocję bez usuwania" value={d.visible} onChange={(v) => upd({ visible: v })} />
        </Card>

        <Btn label={busy ? 'Zapisuję…' : uploading ? 'Wysyłam zdjęcie…' : 'Zapisz promocję'} onPress={busy ? undefined : () => save()} disabled={busy || uploading} />
      </ScrollView>
    </View>
  );
}
