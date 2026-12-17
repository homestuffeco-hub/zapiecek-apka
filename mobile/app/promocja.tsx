// Rezerwacja promocji (0044): masaż i/lub wieczór w saunie w jednej cenie pakietu. Cenę, daty i limit ustawia właściciel.
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { fetchAvailability, reloadAvailability } from '@/src/availability';
import { formatPrice, offersVariant, roomsOf, therapistDoes, useCatalog, variantLabel } from '@/src/catalog';
import { useDays, useToday } from '@/src/clock';
import { MonthCalendar } from '@/src/month-calendar';
import { PhotoGallery } from '@/src/photo-gallery';
import { promoContents } from '@/src/promo-ui';
import { bookPromotion, eveningDaysNeeded, massageDayAllowed, periodText, reloadPromotions, usePromotions, type Promotion } from '@/src/promotions';
import { eventDuring, fetchEvenings, reloadSauna, useSauna, type Evening } from '@/src/sauna';
import { refreshBookings, useSession } from '@/src/session';
import { dayLabel, dayOf, freeSlots, isoDate, timeRange, type DayItem, type Therapist as SlotTherapist } from '@/src/slots';
import { C } from '@/src/theme';
import { Button, Card, CheckRow, Chip, SectionTitle, TextLink, notify, st } from '@/src/ui';

const DAYS_SHOWN = 61; // kalendarz: dwa miesiące w przód (baza oddaje najwyżej 62 dni naraz)
const CAL = { text: C.text, muted: C.muted, accent: C.accent, onAccent: C.onAccent, soft: C.soft };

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
  return <PromotionBooking key={promo.id} promo={promo} />;
}

function PromotionBooking({ promo }: { promo: Promotion }) {
  const DAYS = useDays(DAYS_SHOWN);
  const cat = useCatalog();
  const [avail, setAvail] = useState<Awaited<ReturnType<typeof fetchAvailability>> | null>(null);
  const [availError, setAvailError] = useState(false);
  const { events } = useSauna();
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
  useEffect(() => {
    if (!withMassage) return;
    let on = true;
    fetchAvailability(DAYS_SHOWN + 1).then((a) => { if (on) { setAvail(a); setAvailError(false); } }).catch(() => { if (on) setAvailError(true); });
    return () => { on = false; };
  }, [withMassage, DAYS]);
  // dni wyznaczone przez właściciela, w których jest choć jedna wolna godzina
  const slotsOn = (d: DayItem) => (service && variant && avail && massageDayAllowed(promo, isoDate(d.date))
    ? freeSlots({ day: d.date, serviceId: service.id, durationMin: variant.minutes, rooms, therapists: candidates, shifts: avail.shifts, busy: avail.busy }) : []);
  const byDay = useMemo(() => new Map(DAYS.map((d) => [isoDate(d.date), slotsOn(d)] as const)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [DAYS, service, variant, who, avail, cat, promo]);
  const day = dayKey ? dayOf(dayKey) : null;
  const slots = dayKey ? byDay.get(dayKey) ?? [] : [];
  const anyDay = [...byDay.values()].some((x) => x.length);
  const slot = slots.find((s) => s.time === time) ?? null;

  // wieczory dozwolone w promocji, na które są wolne miejsca (do 62 dni w przód; ekran Sauna wczytuje tylko 14)
  const today = useToday();
  const need = eveningDaysNeeded(promo, isoDate(new Date()));
  const [allEvenings, setAllEvenings] = useState<Evening[] | null>(null);
  const [eveningsError, setEveningsError] = useState(false);
  useEffect(() => {
    if (!need) return;
    let on = true;
    fetchEvenings(need).then((l) => { if (on) { setAllEvenings(l); setEveningsError(false); } }).catch(() => { if (on) setEveningsError(true); });
    return () => { on = false; };
  }, [need, today]);
  const evenings = (allEvenings ?? []).filter((e) => e.status === 'open' && e.start && e.end && e.left >= promo.eveningSeats && !eventDuring(events, e)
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
    if (!healthOk) return notify('Potwierdź brak przeciwwskazań', 'Jeśli masz wątpliwości (serce, ciśnienie, ciąża), zapytaj lekarza albo zadzwoń do nas.');
    if (session.mode === 'live' && !session.me) {
      notify('Zaloguj się', 'Żeby zarezerwować promocję, zaloguj się albo załóż konto — zajmie to minutę.');
      return router.push('/konto');
    }
    setSaving(true);
    try {
      const r = await bookPromotion({ promoId: promo.id, roomId: slot?.roomId ?? null, therapistId: slot?.therapistId ?? null, start: slot?.start ?? null, eveningDate: evening?.date ?? null });
      await Promise.all([refreshBookings(), reloadSauna(), reloadAvailability()].map((x) => x.catch(() => {})));
      notify('Zarezerwowano', `${promo.title}\n${slot && day ? `${dayLabel(day)}, ${slot.time} · ${therapist?.name ?? ''} · ${room?.name ?? ''}\n` : ''}${evening ? `Wieczór w saunie: ${dayLabel(dayOf(evening.date))}, ${timeRange(evening.start!, evening.end!)}\n` : ''}Cena: ${formatPrice(Number(r.price))}, płatność na miejscu.`);
      router.replace('/');
    } catch (e) {
      notify('Nie udało się zarezerwować', (e as Error).message);
      // ktoś mógł zająć termin albo właściciel zmienić promocję — pokaż aktualny stan
      reloadPromotions();
      if (withMassage) fetchAvailability(DAYS_SHOWN + 1).then(setAvail).catch(() => {});
      if (need) fetchEvenings(need).then(setAllEvenings).catch(() => {});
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
          {period || promo.left != null ? <Text style={st.muted}>{[period, promo.left != null ? `zostało ${promo.left}` : null].filter(Boolean).join(' · ')}</Text> : null}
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
              {!avail ? <Text style={st.muted}>{availError ? 'Nie udało się wczytać terminów. Sprawdź internet i otwórz promocję jeszcze raz.' : 'Wczytuję terminy…'}</Text> : anyDay ? (
                <Card>
                  <MonthCalendar first={isoDate(DAYS[0].date)} last={isoDate(DAYS[DAYS.length - 1].date)} enabled={(iso) => !!byDay.get(iso)?.length}
                    selected={dayKey ? [dayKey] : []} onPress={(iso) => { setDayKey(iso); setTime(null); }} colors={CAL} />
                </Card>
              ) : <Text style={st.muted}>Teraz nie ma wolnych terminów masażu w tej promocji. Zajrzyj wkrótce albo wybierz inną osobę.</Text>}
              <SectionTitle>3. Godzina</SectionTitle>
              {slots.length ? (
                <View style={st.wrap}>{slots.map((s) => <Chip key={s.time} label={s.time} selected={s.time === time} onPress={() => setTime(s.time)} />)}</View>
              ) : <Text style={st.muted}>{dayKey ? 'Brak wolnych terminów tego dnia — wybierz inny dzień.' : 'Najpierw wybierz dzień w kalendarzu.'}</Text>}
            </>
          )
        ) : null}

        {needEvening ? (
          <>
            <SectionTitle>{withMassage ? '4. Wieczór w saunie' : '1. Wieczór w saunie'}</SectionTitle>
            {evenings.length ? (
              <Card>
                <MonthCalendar first={isoDate(DAYS[0].date)} last={isoDate(DAYS[DAYS.length - 1].date)} enabled={(iso) => evenings.some((e) => e.date === iso)}
                  selected={evening ? [evening.date] : []} onPress={setEveningDate} colors={CAL} />
                <Text style={st.body}>{evening ? `${dayLabel(dayOf(evening.date))} · ${timeRange(evening.start!, evening.end!)}` : 'Wybierz wieczór w kalendarzu.'}</Text>
              </Card>
            ) : <Text style={st.muted}>{eveningsError ? 'Nie udało się wczytać wieczorów. Sprawdź internet i otwórz promocję jeszcze raz.' : allEvenings ? 'Teraz nie ma wolnych wieczorów w tej promocji. Zajrzyj wkrótce.' : 'Wczytuję wieczory…'}</Text>}
          </>
        ) : null}

        <CheckRow label={`Nie mam przeciwwskazań do ${withMassage && needEvening ? 'masażu i sauny' : withMassage ? 'masażu' : 'korzystania z sauny'}`} checked={healthOk} onToggle={() => setHealthOk(!healthOk)} />
        <TextLink label="Sprawdź listę przeciwwskazań" onPress={() => router.push('/wiedza')} />

        <Text style={st.muted}>Cena pakietu: {formatPrice(promo.price)}. Płatność na miejscu.</Text>
        <Button label={saving ? 'Rezerwuję…' : 'Rezerwuję'} onPress={saving ? undefined : confirm}
          style={!healthOk || (withMassage && !slot) || (needEvening && !evening) || saving ? { opacity: 0.5 } : undefined} />
      </ScrollView>
    </View>
  );
}
