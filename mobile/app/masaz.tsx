import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { bookMassage, useAvailability } from '@/src/availability';
import { formatPrice, isBookable, offersVariant, priceFor, priceText, roomsOf, therapistDoes, useCatalog, variantLabel, type Service } from '@/src/catalog';
import { ServiceCard } from '@/src/components';
import { cancelPolicy } from '@/src/mock';
import { setMyBookingNote } from '@/src/owner';
import { PassToggle, useBestPass } from '@/src/pass-ui';
import { offerVoucherAfterBooking } from '@/src/voucher-pay';
import { atTherapist, leftText, loadMyPasses, passFits, usePasses } from '@/src/passes';
import { bookEvening, useSauna } from '@/src/sauna';
import { dayLabel, freeSlots, isoDate, nextDays, timeRange, worksOn, type DayItem, type Therapist as SlotTherapist } from '@/src/slots';
import { refreshBookings, refreshIfStale, useSession } from '@/src/session';
import { useDays } from '@/src/clock';
import { C } from '@/src/theme';
import { Button, Chip, SectionTitle, TextLink, notify, st } from '@/src/ui';


export default function MassageScreen() {
  const DAYS = useDays(14);
  const cat = useCatalog();
  // wejście na ekran: świeże wolne terminy (dane starsze niż minuta pobieramy ponownie)
  useFocusEffect(useCallback(() => { refreshIfStale(); }, []));
  const { busy, shifts } = useAvailability();
  const session = useSession();
  const { sauna } = useSauna();
  const rooms = roomsOf(cat);
  const [saving, setSaving] = useState(false);
  const services = cat.services.filter(isBookable);
  const categories = [...cat.categories].sort((a, b) => a.sort - b.sort).filter((c) => services.some((s) => s.categoryId === c.id));
  const staff = cat.therapists.filter((t) => t.active);

  // z profilu masażysty: /masaz?t=<masażysta>&s=<masaż>
  const params = useLocalSearchParams<{ t?: string; s?: string }>();
  const startService = services.find((x) => x.id === params.s) ?? services[0];
  const [catId, setCatId] = useState<string>('all');
  const [serviceId, setServiceId] = useState(startService?.id);
  const [variantId, setVariantId] = useState<string | undefined>(startService?.variants[0]?.id);
  const [who, setWho] = useState<string>(params.t && staff.some((x) => x.id === params.t) ? params.t : 'any');
  // null = sam wybierz pierwszy dzień z wolnymi godzinami (wcześniej zawsze „jutro”, nawet gdy jutro nikt nie pracuje)
  const [dayKey, setDayKey] = useState<string | null>(null);
  const [time, setTime] = useState<string | null>(null);
  const [addSauna, setAddSauna] = useState(false);
  const [healthOk, setHealthOk] = useState(false);
  const [note, setNote] = useState('');
  const passes = usePasses();
  const [payPass, setPayPass] = useState(true);

  const service = services.find((s) => s.id === serviceId) ?? services[0];
  const variant = service?.variants.find((v) => v.id === variantId) ?? service?.variants[0];
  // kto robi ten masaż w wybranym czasie (masażysta może nie robić np. 90 min — cennik 0025)
  const able = service ? staff.filter((t) => therapistDoes(t, service.id) && (!variant || offersVariant(t, variant))) : [];
  const pricedBy = who === 'any' ? able : able.filter((t) => t.id === who);
  const candidates: SlotTherapist[] = able.filter((t) => who === 'any' || t.id === who)
    .map((t) => ({ id: t.id, name: t.name, external: t.external, hours: t.hours }));
  const slotsOn = (d: DayItem) =>
    (service && variant ? freeSlots({ day: d.date, serviceId: service.id, durationMin: variant.minutes, rooms, therapists: candidates, shifts, busy }) : []);
  // pierwszy dzień z wolnymi godzinami (dziś też) — liczony dla wybranego masażu i osoby
  const autoDay = useMemo(() => DAYS.find((d) => slotsOn(d).length > 0) ?? DAYS[0],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [DAYS, service, variant, who, shifts, busy, cat]);
  // wybrany dzień mógł wypaść z listy po północy — wtedy znowu pierwszy wolny
  const day = (dayKey ? DAYS.find((d) => d.key === dayKey) : null) ?? autoDay;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const slots = useMemo(() => slotsOn(day), [day, service, variant, who, shifts, busy, cat]);
  const slot = slots.find((s) => s.time === time) ?? null;
  // Upsell: wieczór w saunie tego samego dnia (tylko gdy są wolne miejsca)
  const evening = sauna?.evenings.find((e) => e.date === isoDate(day.date) && e.status === 'open' && e.start && e.end) ?? null;
  const withSauna = addSauna && !!evening;
  const room = slot ? rooms.find((r) => r.id === slot.roomId)! : null;
  const therapist = slot ? staff.find((t) => t.id === slot.therapistId)! : null;
  // karnet u masażysty (0027) liczy się tylko u tej osoby: wybrana godzina → jej masażysta, inaczej wybrana osoba
  const passTherapist = slot?.therapistId ?? (who !== 'any' ? who : null);
  const pass = useBestPass(service && variant ? { serviceId: service.id, variantId: variant.id, entries: 1, day: isoDate(day.date), therapistId: passTherapist } : null);
  // klient ma karnet u konkretnej osoby, a wybrał „Dowolna osoba” → podpowiedź
  const passElsewhere = !pass && service && variant ? passes.mine.find((p) => p.therapistId && p.therapistId !== passTherapist && able.some((t) => t.id === p.therapistId)
    && passFits(p, { serviceId: service.id, variantId: variant.id, entries: 1, day: isoDate(day.date), therapistId: p.therapistId })) ?? null : null;

  if (!service || !variant) {
    return (
      <View style={st.screen}>
        <Stack.Screen options={{ title: 'Masaż', headerStyle: { backgroundColor: C.bg }, headerTintColor: C.text }} />
        <View style={st.content}><Text style={st.body}>Brak masaży w ofercie. Zajrzyj wkrótce!</Text></View>
      </View>
    );
  }

  // inny masaż albo osoba → znowu pierwszy dzień z wolnymi godzinami
  const pickService = (s: Service) => { setServiceId(s.id); setVariantId(s.variants[0]?.id); setTime(null); setDayKey(null);
    if (who !== 'any' && !staff.find((t) => t.id === who && therapistDoes(t, s.id))) setWho('any'); };
  const shown = services.filter((s) => catId === 'all' || s.categoryId === catId);

  const confirm = async () => {
    if (!slot) return notify('Wybierz godzinę');
    if (!healthOk) return notify('Potwierdź brak przeciwwskazań', 'Jeśli masz wątpliwości, opisz je w uwagach — masażysta oddzwoni.');
    if (session.mode === 'live' && !session.me) {
      notify('Zaloguj się', 'Żeby zarezerwować masaż, zaloguj się albo załóż konto — zajmie to minutę.');
      return router.push('/konto');
    }
    setSaving(true);
    try {
      const usePass = payPass && pass ? pass : null;
      const bookingId = await bookMassage({ serviceId: service.id, variantId: variant.id, roomId: slot.roomId, therapistId: slot.therapistId,
        start: slot.start, durationMin: variant.minutes, passId: usePass?.id ?? null });
      if (usePass) await loadMyPasses(true).catch(() => {});
      if (note.trim()) await setMyBookingNote(bookingId, note).catch(() => {});
      let saunaNote = '';
      if (withSauna && evening) {
        try {
          await bookEvening(evening.date, 1);
          saunaNote = `\n+ wieczór w saunie ${timeRange(evening.start!, evening.end!)}`;
        } catch (e) {
          saunaNote = `\n\nMasaż zarezerwowany, ale wieczoru w saunie nie udało się dodać: ${(e as Error).message}`;
        }
      }
      await refreshBookings();
      setTime(null);
      setAddSauna(false);
      setNote('');
      notify('Zarezerwowano', `${service.name} · ${variantLabel(variant)}\n${dayLabel(day)}, ${slot.time}\n${therapist!.name} · ${room!.name}${saunaNote}\n\n${usePass
        ? `Opłacone karnetem — na karnecie ${leftText(usePass.left - 1)}. ` : ''}Przypomnienie wyślemy dzień wcześniej.`);
      if (!usePass) await offerVoucherAfterBooking(bookingId, { serviceId: service.id, variantId: variant.id, seats: 1, day: isoDate(day.date) });
    } catch (e) {
      notify('Nie udało się zarezerwować', (e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={st.screen}>
      <Stack.Screen options={{ title: 'Masaż', headerStyle: { backgroundColor: C.bg }, headerTintColor: C.text }} />
      <ScrollView contentContainerStyle={st.content}>
        <SectionTitle>1. Wybierz masaż</SectionTitle>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          <Chip label="Wszystkie" selected={catId === 'all'} onPress={() => setCatId('all')} />
          {categories.map((c) => <Chip key={c.id} label={c.name} selected={catId === c.id} onPress={() => setCatId(c.id)} />)}
        </ScrollView>
        {shown.map((s) => <ServiceCard key={s.id} s={s} therapists={staff} selected={s.id === service.id} onPress={() => pickService(s)} />)}

        <View style={[st.card, { gap: 6 }]}>
          <Text style={st.h2}>{service.name}</Text>
          {service.description ? <Text style={st.muted}>{service.description}</Text> : null}
          {service.variants.length > 1 ? (
            <View style={st.wrap}>
              {service.variants.map((v) => (
                <Chip key={v.id} label={`${variantLabel(v)} · ${priceText(service ? staff.filter((t) => therapistDoes(t, service.id) && (who === 'any' || t.id === who)) : [], v)}`} selected={v.id === variant.id}
                  onPress={() => { setVariantId(v.id); setTime(null); }} />
              ))}
            </View>
          ) : <Text style={st.body}>{variantLabel(variant)} · {priceText(pricedBy, variant)}</Text>}
        </View>

        <SectionTitle>2. Kto masuje</SectionTitle>
        <View style={st.wrap}>
          <Chip label="Dowolna osoba" selected={who === 'any'} onPress={() => { setWho('any'); setTime(null); setDayKey(null); }} />
          {able.map((t) => <Chip key={t.id} label={t.name} selected={who === t.id} onPress={() => { setWho(t.id); setTime(null); setDayKey(null); }} />)}
        </View>
        {who !== 'any' ? <TextLink label={`Poznaj: ${staff.find((x) => x.id === who)?.name ?? ''} — profil ›`} onPress={() => router.push({ pathname: '/masazysta', params: { id: who } })} /> : null}

        <SectionTitle>3. Dzień</SectionTitle>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {DAYS.map((d) => {
            const on = d.key === day.key;
            const closed = !candidates.some((t) => worksOn(t, d.date, shifts));
            return (
              <Pressable key={d.key} accessibilityRole="button" accessibilityLabel={dayLabel(d)} accessibilityState={{ selected: on, disabled: closed }} disabled={closed} onPress={() => { setDayKey(d.key); setTime(null); }}
                style={{ width: 58, height: 64, borderRadius: 12, alignItems: 'center', justifyContent: 'center',
                  backgroundColor: on ? C.accent : C.surface, opacity: closed ? 0.35 : 1 }}>
                <Text style={{ fontSize: 11, color: on ? C.onAccent : C.muted }}>{d.dow}</Text>
                <Text style={{ fontSize: 18, fontWeight: '800', color: on ? C.onAccent : C.text }}>{d.num}</Text>
                <Text style={{ fontSize: 10, color: on ? C.onAccent : C.muted }}>{closed ? 'brak' : d.mon}</Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <SectionTitle>4. Godzina</SectionTitle>
        {slots.length ? (
          <View style={st.wrap}>
            {slots.map((s) => <Chip key={s.time} label={s.time} selected={s.time === time} onPress={() => setTime(s.time)} />)}
          </View>
        ) : (
          <View style={st.card}>
            <Text style={st.body}>{who === 'any' ? 'Brak wolnych terminów tego dnia.' : 'Ta osoba nie ma wolnych terminów tego dnia.'}</Text>
            <Text style={st.muted}>Wybierz inny dzień albo zapisz się na listę — damy znać, gdy coś się zwolni.</Text>
          </View>
        )}

        {evening ? (
          <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: addSauna }} aria-checked={addSauna} onPress={() => setAddSauna(!addSauna)}
            style={[st.card, { borderStyle: 'dashed', borderColor: C.accent, flexDirection: 'row', alignItems: 'center', gap: 12 }]}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ color: C.text, fontWeight: '700' }}>Zostań na wieczór w saunie</Text>
              <Text style={st.muted}>{timeRange(evening.start!, evening.end!)} · sauny, basen, ognisko{evening.price != null ? ` · ${formatPrice(evening.price)} / os.` : ''}</Text>
            </View>
            {/* sam wygląd przycisku — dotyka się całej karty (przycisk w przycisku przeszkadzał czytnikom ekranu) */}
            <View style={[st.chip, addSauna && { backgroundColor: C.accent, borderColor: C.accent }]}>
              <Text style={[st.chipText, addSauna && { color: C.onAccent }]}>{addSauna ? 'Dodano' : 'Dodaj'}</Text>
            </View>
          </Pressable>
        ) : null}

        <SectionTitle>5. Przed masażem</SectionTitle>
        <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: healthOk }} aria-checked={healthOk} accessibilityLabel="Nie mam przeciwwskazań do masażu" onPress={() => setHealthOk(!healthOk)}
          style={{ flexDirection: 'row', gap: 12, alignItems: 'center', minHeight: 48 }}>
          <View style={{ width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: C.accent, backgroundColor: healthOk ? C.accent : 'transparent' }} />
          <Text style={[st.body, { flex: 1 }]}>Nie mam przeciwwskazań do masażu</Text>
        </Pressable>
        <TextLink label="Sprawdź listę przeciwwskazań" onPress={() => router.push('/wiedza')} />
        <TextInput value={note} onChangeText={setNote} multiline placeholder="Uwagi dla masażysty (np. uraz, ciąża, alergia na olejki) — opcjonalnie"
          placeholderTextColor="#8A7B6E"
          style={{ minHeight: 70, borderWidth: 1, borderColor: C.line, borderRadius: 12, padding: 12, color: C.text, backgroundColor: C.surface, textAlignVertical: 'top' }} />

        <PassToggle pass={pass} on={payPass} onChange={setPayPass} entries={1} />
        {passElsewhere ? (
          <TextLink label={`Masz karnet ${atTherapist(passElsewhere)} — wybierz tę osobę, żeby nim zapłacić ›`}
            onPress={() => { setWho(passElsewhere.therapistId!); setTime(null); setDayKey(null); }} />
        ) : null}
        {slot ? (
          <View style={[st.card, { gap: 4 }]}>
            <Text style={st.label}>Podsumowanie</Text>
            <Text style={st.h2}>{service.name}</Text>
            <Text style={st.body}>{dayLabel(day)} · {slot.time} · {variantLabel(variant)}</Text>
            <Text style={st.muted}>{therapist!.name} · {room!.name} · {pass && payPass ? 'karnet' : formatPrice(priceFor(therapist, variant))}{withSauna && evening ? ` + wieczór w saunie${evening.price != null ? ` ${formatPrice(evening.price)}` : ''}` : ''}</Text>
          </View>
        ) : null}

        <Text style={st.muted}>{pass && payPass ? 'Płacisz karnetem.' : 'Płatność na miejscu.'} {cancelPolicy}</Text>
        <Button label={saving ? 'Rezerwuję…' : 'Rezerwuję'} onPress={saving ? undefined : confirm} style={!slot || !healthOk || saving ? { opacity: 0.5 } : undefined} />
      </ScrollView>
    </View>
  );
}
