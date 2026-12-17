// Promocja: tytuł, opis, cena pakietu, masaż i czas, wieczory w saunie (każdy w okresie albo wybrane), osoby, daty od–do,
// limit użyć (puste = bez limitu), dukaty, widoczność. Wszystko edytowalne w każdej chwili (0044).
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { A, as, Btn, Card, Field, Label, ModeBadge, OwnerGate, Pill, Row, Stepper, ToggleRow } from '@/src/admin-ui';
import { isBookable, useCatalog } from '@/src/catalog';
import { useDays } from '@/src/clock';
import { MonthCalendar } from '@/src/month-calendar';
import { PhotoEditor } from '@/src/photo-editor';
import { draftOf, MODE_LABEL, promoAdmin, validDate, type EveningMode, type PromoDraft } from '@/src/promotions';
import { isoDate } from '@/src/slots';
import { notify } from '@/src/ui';

export default function AdminPromotionScreen() {
  return <OwnerGate title="Promocja"><AdminPromotion /></OwnerGate>;
}

const addDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return isoDate(d); };

function AdminPromotion() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const cat = useCatalog();
  const DAYS = useDays(62);
  const [d, setD] = useState<PromoDraft | null>(id ? null : draftOf(null));
  const [price, setPrice] = useState('');
  const [limit, setLimit] = useState('');
  const [busy, setBusy] = useState(false);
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
      setPickDays(p.massageDates.length > 0); setPrice(String(p.price)); setLimit(p.maxUses == null ? '' : String(p.maxUses));
    }).catch((e) => setError((e as Error).message));
  }, [id]);

  const services = cat.services.filter(isBookable);
  if (!d) return <View style={[as.screen, as.content]}>{<Stack.Screen options={{ title: 'Promocja' }} />}<Text style={as.hint}>{error ?? 'Wczytuję…'}</Text></View>;
  const upd = (patch: Partial<PromoDraft>) => setD((cur) => (cur ? { ...cur, ...patch } : cur));
  const service = services.find((s) => s.id === d.serviceId) ?? null;
  const toggled = (list: string[], iso: string) => (list.includes(iso) ? list.filter((x) => x !== iso) : [...list, iso].sort());
  const cal = { first: isoDate(DAYS[0].date), last: isoDate(DAYS[DAYS.length - 1].date), enabled: () => true,
    colors: { text: A.text, muted: A.muted, accent: A.accent, onAccent: '#fff', soft: A.accentSoft } };

  const save = async () => {
    if (uploading) return notify('Zdjęcie jeszcze się wysyła', 'Zapisz za chwilę.');
    const p = Number(price.replace(',', '.'));
    if (!d.title.trim()) return notify('Wpisz tytuł promocji');
    if (!price.trim() || !Number.isFinite(p) || p < 0 || p > 10000) return notify('Cena', 'Wpisz cenę pakietu: od 0 do 10 000 zł.');
    const max = limit.trim() === '' ? null : Math.floor(Number(limit));
    if (max !== null && (!Number.isFinite(max) || max < 1)) return notify('Limit', 'Wpisz liczbę od 1 albo zostaw puste (bez limitu).');
    for (const v of [d.validFrom, d.validTo]) if (v && !validDate(v)) return notify('Data', 'Wpisz prawdziwą datę w formie 2026-12-31 albo zostaw puste.');
    if (d.serviceId && pickDays && !d.massageDates.length) return notify('Dni masażu', 'Zaznacz w kalendarzu co najmniej jeden dzień albo wybierz „Każdy dzień w okresie promocji”.');
    setBusy(true);
    try { await promoAdmin.save({ ...d, massageDates: d.serviceId && pickDays ? d.massageDates : [], price: p, maxUses: max }); notify('Zapisano'); router.back(); }
    catch (e) { notify('Nie udało się zapisać', (e as Error).message); }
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
          <Field label="Cena całego pakietu (zł)" value={price} onChangeText={setPrice} keyboardType="decimal-pad" max={8} placeholder="np. 199" />
        </Card>

        <PhotoEditor photos={d.photos} onChange={(p) => upd({ photos: p })} folder="promocje" label="Zdjęcia promocji" onBusy={setUploading} />

        <Card>
          <Label hint="Bez wyboru promocja ma tylko wieczór w saunie">Masaż</Label>
          <View style={as.wrap}>
            <Pill label="Bez masażu" selected={!d.serviceId} onPress={() => upd({ serviceId: null, variantId: null })} />
            {services.map((s) => <Pill key={s.id} label={s.name} selected={d.serviceId === s.id} onPress={() => upd({ serviceId: s.id, variantId: s.variants[0]?.id ?? null })} />)}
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
          <Label hint="Które wieczory wchodzą w pakiet — zmieniasz to, kiedy chcesz">Wieczór w saunie</Label>
          <View style={as.wrap}>
            {(['none', 'any', 'dates'] as EveningMode[]).map((m) => <Pill key={m} label={MODE_LABEL[m]} selected={d.eveningMode === m} onPress={() => upd({ eveningMode: m })} />)}
          </View>
          {d.eveningMode !== 'none' ? (
            <Row right={<Stepper label="Liczba osób" value={d.eveningSeats} step={1} min={1} max={20} format={(v) => String(v)} onChange={(v) => upd({ eveningSeats: v })} />}>
              <Label hint="Na wieczór w pakiecie">Liczba osób</Label>
            </Row>
          ) : null}
          {d.eveningMode === 'dates' ? (
            <>
              <Label hint="Dotknij dnia, żeby go zaznaczyć albo odznaczyć">{`Wieczory (wybrane: ${d.eveningDates.length})`}</Label>
              <MonthCalendar {...cal} selected={d.eveningDates} onPress={(iso) => upd({ eveningDates: toggled(d.eveningDates, iso) })} />
            </>
          ) : null}
        </Card>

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

        <Btn label={busy ? 'Zapisuję…' : uploading ? 'Wysyłam zdjęcie…' : 'Zapisz promocję'} onPress={busy ? undefined : save} disabled={busy || uploading} />
      </ScrollView>
    </View>
  );
}
