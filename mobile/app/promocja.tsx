// Rezerwacja promocji (0044): masaż i/lub wieczór w saunie w jednej cenie pakietu. Cenę, daty i limit ustawia właściciel.
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useAvailability } from '@/src/availability';
import { formatPrice, offersVariant, roomsOf, therapistDoes, useCatalog, variantLabel } from '@/src/catalog';
import { useDays } from '@/src/clock';
import { PhotoGallery } from '@/src/photo-gallery';
import { promoContents } from '@/src/promo-ui';
import { bookPromotion, periodText, usePromotions } from '@/src/promotions';
import { useSauna } from '@/src/sauna';
import { refreshBookings, useSession } from '@/src/session';
import { dayLabel, dayOf, freeSlots, isoDate, timeRange, worksOn, type DayItem, type Therapist as SlotTherapist } from '@/src/slots';
import { C } from '@/src/theme';
import { Button, Card, Chip, SectionTitle, TextLink, notify, st } from '@/src/ui';

export default function PromotionScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { list, loaded } = usePromotions();
  const promo = list.find((p) => p.id === id) ?? null;
  const header = <Stack.Screen options={{ title: 'Promocja', headerStyle: { backgroundColor: C.bg }, headerTintColor: C.text }} />;
  if (!promo) {
    return (
      <View style={st.screen}>
        {header}
        <View style={st.content}>
          <Text style={st.body}>{loaded ? 'Ta promocja nie jest już dostępna.' : 'Wczytuję…'}</Text>
          <Button label="Wróć na Start" onPress={() => router.replace('/')} />
        </View>
      </View>
    );
  }
  return <PromotionBooking key={promo.id} promoId={promo.id} />;
}

function PromotionBooking({ promoId }: { promoId: string }) {
  const promo = usePromotions().list.find((p) => p.id === promoId)!;
  const DAYS = useDays(14);
  const cat = useCatalog();
  const { busy, shifts } = useAvailability();
  const { sauna } = useSauna();
  const session = useSession();
  const rooms = roomsOf(cat);
  const staff = cat.therapists.filter((t) => t.active);
  const withMassage = !!promo.serviceId;
  const service = cat.services.find((s) => s.id === promo.serviceId) ?? null;
  const variant = service ? (service.variants.find((v) => v.id === promo.variantId) ?? service.variants[0] ?? null) : null;
  const able = service ? staff.filter((t) => therapistDoes(t, service.id) && (!variant || offersVariant(t, variant))) : [];
  const [who, setWho] = useState('any');
  const [dayKey, setDayKey] = useState<string | null>(null);
  const [time, setTime] = useState<string | null>(null);
  const [eveningDate, setEveningDate] = useState<string | null>(null);
  const [healthOk, setHealthOk] = useState(false);
  const [saving, setSaving] = useState(false);

  const candidates: SlotTherapist[] = able.filter((t) => who === 'any' || t.id === who).map((t) => ({ id: t.id, name: t.name, external: t.external, hours: t.hours }));
  const slotsOn = (d: DayItem) => (service && variant ? freeSlots({ day: d.date, serviceId: service.id, durationMin: variant.minutes, rooms, therapists: candidates, shifts, busy }) : []);
  const autoDay = useMemo(() => DAYS.find((d) => slotsOn(d).length > 0) ?? DAYS[0],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [DAYS, service, variant, who, shifts, busy, cat]);
  const day = (dayKey ? DAYS.find((d) => d.key === dayKey) : null) ?? autoDay;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const slots = useMemo(() => slotsOn(day), [day, service, variant, who, shifts, busy, cat]);
  const slot = slots.find((s) => s.time === time) ?? null;

  // wieczory dozwolone w promocji, na które są wolne miejsca
  const evenings = (sauna?.evenings ?? []).filter((e) => e.status === 'open' && e.start && e.end && e.left >= promo.eveningSeats
    && (promo.eveningMode === 'dates' ? promo.eveningDates.includes(e.date)
      : (!promo.validFrom || e.date >= promo.validFrom) && (!promo.validTo || e.date <= promo.validTo)));
  const evening = evenings.find((e) => e.date === eveningDate) ?? null;
  const needEvening = promo.eveningMode !== 'none';
  const therapist = slot ? staff.find((t) => t.id === slot.therapistId) ?? null : null;
  const room = slot ? rooms.find((r) => r.id === slot.roomId) ?? null : null;
  const period = periodText(promo);

  const confirm = async () => {
    if (withMassage && !slot) return notify('Wybierz godzinę masażu');
    if (needEvening && !evening) return notify('Wybierz wieczór w saunie');
    if (withMassage && !healthOk) return notify('Potwierdź brak przeciwwskazań', 'Jeśli masz wątpliwości, napisz do nas — masażysta oddzwoni.');
    if (session.mode === 'live' && !session.me) {
      notify('Zaloguj się', 'Żeby zarezerwować promocję, zaloguj się albo załóż konto — zajmie to minutę.');
      return router.push('/konto');
    }
    setSaving(true);
    try {
      await bookPromotion({ promoId: promo.id, roomId: slot?.roomId ?? null, therapistId: slot?.therapistId ?? null, start: slot?.start ?? null, eveningDate: evening?.date ?? null });
      await refreshBookings();
      notify('Zarezerwowano', `${promo.title}\n${slot ? `${dayLabel(day)}, ${slot.time} · ${therapist?.name ?? ''} · ${room?.name ?? ''}\n` : ''}${evening ? `Wieczór w saunie: ${dayLabel(dayOf(evening.date))}, ${timeRange(evening.start!, evening.end!)}\n` : ''}Cena pakietu: ${formatPrice(promo.price)}, płatność na miejscu.`);
      router.replace('/');
    } catch (e) {
      notify('Nie udało się zarezerwować', (e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={st.screen}>
      <Stack.Screen options={{ title: 'Promocja', headerStyle: { backgroundColor: C.bg }, headerTintColor: C.text }} />
      <ScrollView contentContainerStyle={st.content}>
        <Card style={{ backgroundColor: C.promo, borderColor: C.promo }}>
          <PhotoGallery photos={promo.photos} />
          <Text style={st.h1}>{promo.title}</Text>
          <Text style={[st.body, { fontWeight: '700' }]}>{promoContents(promo)}</Text>
          {promo.body ? <Text style={st.muted}>{promo.body}</Text> : null}
          <Text style={[st.h2, { color: C.text }]}>{formatPrice(promo.price)}</Text>
          <Text style={st.muted}>{[period, promo.left != null ? `zostało ${promo.left}` : null].filter(Boolean).join(' · ')}</Text>
        </Card>

        {withMassage ? (
          !service || !variant ? <Text style={st.body}>Ten masaż jest chwilowo niedostępny. Zajrzyj wkrótce!</Text> : (
            <>
              <SectionTitle>1. Kto masuje</SectionTitle>
              <View style={st.wrap}>
                <Chip label="Dowolna osoba" selected={who === 'any'} onPress={() => { setWho('any'); setTime(null); setDayKey(null); }} />
                {able.map((t) => <Chip key={t.id} label={t.name} selected={who === t.id} onPress={() => { setWho(t.id); setTime(null); setDayKey(null); }} />)}
              </View>
              <Text style={st.muted}>{service.name} · {variantLabel(variant)}</Text>
              <SectionTitle>2. Dzień masażu</SectionTitle>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {DAYS.map((d) => {
                  const on = d.key === day.key;
                  const closed = !candidates.some((t) => worksOn(t, d.date, shifts));
                  return (
                    <Pressable key={d.key} accessibilityRole="button" accessibilityLabel={dayLabel(d)} accessibilityState={{ selected: on, disabled: closed }} disabled={closed}
                      onPress={() => { setDayKey(d.key); setTime(null); }}
                      style={{ width: 58, height: 64, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? C.accent : C.surface, opacity: closed ? 0.35 : 1 }}>
                      <Text style={{ fontSize: 11, color: on ? C.onAccent : C.muted }}>{d.dow}</Text>
                      <Text style={{ fontSize: 18, fontWeight: '800', color: on ? C.onAccent : C.text }}>{d.num}</Text>
                      <Text style={{ fontSize: 10, color: on ? C.onAccent : C.muted }}>{closed ? 'brak' : d.mon}</Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
              <SectionTitle>3. Godzina</SectionTitle>
              {slots.length ? (
                <View style={st.wrap}>{slots.map((s) => <Chip key={s.time} label={s.time} selected={s.time === time} onPress={() => setTime(s.time)} />)}</View>
              ) : <Text style={st.muted}>Brak wolnych terminów tego dnia — wybierz inny dzień.</Text>}
            </>
          )
        ) : null}

        {needEvening ? (
          <>
            <SectionTitle>{withMassage ? '4. Wieczór w saunie' : '1. Wieczór w saunie'}</SectionTitle>
            {evenings.length ? (
              <View style={st.wrap}>
                {evenings.map((e) => <Chip key={e.date} label={`${dayLabel(dayOf(e.date))} · ${timeRange(e.start!, e.end!)}`} selected={e.date === eveningDate} onPress={() => setEveningDate(e.date)} />)}
              </View>
            ) : <Text style={st.muted}>Teraz nie ma wolnych wieczorów w tej promocji. Zajrzyj wkrótce.</Text>}
          </>
        ) : null}

        {withMassage ? (
          <>
            <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: healthOk }} aria-checked={healthOk} accessibilityLabel="Nie mam przeciwwskazań do masażu" onPress={() => setHealthOk(!healthOk)}
              style={{ flexDirection: 'row', gap: 12, alignItems: 'center', minHeight: 48 }}>
              <View style={{ width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: C.accent, backgroundColor: healthOk ? C.accent : 'transparent' }} />
              <Text style={[st.body, { flex: 1 }]}>Nie mam przeciwwskazań do masażu</Text>
            </Pressable>
            <TextLink label="Sprawdź listę przeciwwskazań" onPress={() => router.push('/wiedza')} />
          </>
        ) : null}

        <Text style={st.muted}>Cena pakietu: {formatPrice(promo.price)}. Płatność na miejscu.</Text>
        <Button label={saving ? 'Rezerwuję…' : 'Rezerwuję'} onPress={saving ? undefined : confirm}
          style={(withMassage && (!slot || !healthOk)) || (needEvening && !evening) || saving ? { opacity: 0.5 } : undefined} />
      </ScrollView>
    </View>
  );
}
