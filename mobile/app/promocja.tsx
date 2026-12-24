// Rezerwacja promocji (0044): masaż i/lub wieczór w saunie w jednej cenie pakietu. Cenę, daty i limit ustawia właściciel.
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useConfig } from '@/src/app-config';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { bookLabel, DEVICE_MISSING, usesDevice } from '@/src/booking-terms';
import { BookingTerms, DeviceCheck } from '@/src/booking-terms-ui';
import { fetchAvailability, reloadAvailability, useAvailability, withBreak } from '@/src/availability';
import { refreshed } from '@/src/backend';
import { notifyBooked } from '@/src/calendar-link';
import { formatPrice, offersVariant, roomsOf, therapistDoes, useCatalog, variantLabel } from '@/src/catalog';
import { useDays, useToday } from '@/src/clock';
import { cancelText, DAYS_FETCHED, daysShown, otherPart, pickedWho, tooLate } from '@/src/massage-rules';
import { MonthCalendar } from '@/src/month-calendar';
import { needAccount } from '@/src/need-account';
import { NotHere, useStartLoad } from '@/src/no-connection';
import { PhotoGallery } from '@/src/photo-gallery';
import { promoContents, promoPrice } from '@/src/promo-ui';
import { bookPromotion, eveningDaysNeeded, lowestText, massageDayAllowed, massageFits, periodText, promoEvents, reloadPromotions, usePromotions, type Promotion } from '@/src/promotions';
import { eventDuring, fetchEvenings, reloadEvents, reloadSauna, seatsNote, useSauna, type Evening } from '@/src/sauna';
import { getSessionState, refreshBookings, useSession } from '@/src/session';
import { dayLabel, dayOf, formatTime, freeSlots, isoDate, timeRange, type DayItem, type Therapist as SlotTherapist } from '@/src/slots';
import { failTitle, startsAt, sureBooking } from '@/src/sure-booking';
import { C } from '@/src/theme';
import { Button, Card, CheckRow, Chip, SectionTitle, TextLink, notify, st } from '@/src/ui';

const DAYS_SHOWN = DAYS_FETCHED - 1; // kalendarz: dwa miesiące w przód (baza oddaje najwyżej 62 dni naraz)
const CAL = { text: C.text, muted: C.muted, accent: C.accent, onAccent: C.onAccent, soft: C.soft };

export default function PromotionScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { list, loaded } = usePromotions();
  const start = useStartLoad();
  // w trakcie zapisu promocja zostaje na ekranie, choć ostatnia sztuka znika już z listy
  const [held, setHeld] = useState<Promotion | null>(null);
  const promo = held ?? list.find((p) => p.id === id) ?? null;
  const header = <Stack.Screen options={{ title: 'Promocja', headerStyle: { backgroundColor: C.bg }, headerTintColor: C.text }} />;
  if (!promo) {
    return (
      <View style={st.screen}>
        {header}
        <View style={st.content}>
          <NotHere loaded={loaded} gone="Ta promocja nie jest już dostępna." {...start} />
          <Button label="Wróć na Start" onPress={() => router.replace('/')} />
        </View>
      </View>
    );
  }
  return <PromotionBooking key={promo.id} promo={promo} onHold={setHeld} />;
}

function PromotionBooking({ promo, onHold }: { promo: Promotion; onHold: (p: Promotion | null) => void }) {
  const DAYS = useDays(DAYS_SHOWN);
  const cat = useCatalog();
  const [avail, setAvail] = useState<Awaited<ReturnType<typeof fetchAvailability>> | null>(null);
  const [availError, setAvailError] = useState(false);
  const { rules: current, loadedAt } = useAvailability();
  const rules = avail?.rules ?? current;
  // masaż: najdalej tyle dni naprzód, ile pozwala właściciel; wieczory i wydarzenia mają własne terminy
  const massageDays = DAYS.slice(0, daysShown(rules));
  const lastMassageDay = isoDate(massageDays[massageDays.length - 1].date);
  const { events } = useSauna();
  const session = useSession();
  const rooms = roomsOf(cat);
  const staff = cat.therapists.filter((t) => t.active);
  const withMassage = !!promo.serviceId;
  const service = cat.services.find((s) => s.id === promo.serviceId) ?? null;
  const variant = service ? (service.variants.find((v) => v.id === promo.variantId) ?? service.variants[0] ?? null) : null;
  const able = service ? staff.filter((t) => (!promo.therapistId || t.id === promo.therapistId) && therapistDoes(t, service.id) && (!variant || offersVariant(t, variant))) : [];
  const [picked, setPicked] = useState<string | null>(null);
  // promocja u jednej osoby = ta osoba; „Dowolna osoba” tylko, gdy właściciel ją dopuszcza; null = klient ma wybrać
  const who = promo.therapistId ?? pickedWho(picked, able.map((t) => t.id), rules.anyPerson);
  const [dayKey, setDayKey] = useState<string | null>(null);
  const [time, setTime] = useState<string | null>(null);
  const [eveningDate, setEveningDate] = useState<string | null>(null);
  const [healthOk, setHealthOk] = useState(false);
  const [deviceOk, setDeviceOk] = useState(false);
  const deviceAsk = !!service && usesDevice(service.name);
  const [saving, setSaving] = useState(false);
  // wariant ceny (0057): jeden — wybrany od razu, kilka — klient wybiera
  const [optionIdx, setOptionIdx] = useState<number | null>(promo.options.length === 1 ? 0 : null);
  const option = optionIdx == null ? null : promo.options[optionIdx] ?? null;
  const needOption = promo.options.length > 0;
  const people = option?.people ?? promo.eveningSeats;
  const price = option?.price ?? promo.price;
  const [eventId, setEventId] = useState<string | null>(null);
  const [eventsReady, setEventsReady] = useState(promo.eventMode === 'none');
  const needEvent = promo.eventMode !== 'none';
  useEffect(() => { if (needEvent) reloadEvents().catch(() => {}).finally(() => setEventsReady(true)); }, [needEvent]);

  const candidates: SlotTherapist[] = able.filter((t) => who === 'any' || t.id === who).map((t) => ({ id: t.id, name: t.name, external: t.external, hours: t.hours }))
    .map((t) => (avail ? withBreak(t, rules, variant?.id) : t));
  useEffect(() => {
    if (!withMassage) return;
    let on = true;
    fetchAvailability(DAYS_FETCHED).then((a) => { if (on) { setAvail(a); setAvailError(false); } }).catch(() => { if (on) setAvailError(true); });
    return () => { on = false; };
  }, [withMassage, DAYS]);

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
  const needEvening = promo.eveningMode !== 'none';
  const tied = withMassage && (needEvening || needEvent) && promo.massageTiming !== 'any'; // masaż zależy od wybranego wydarzenia/wieczoru
  const evenings = (allEvenings ?? []).filter((e) => e.status === 'open' && e.start && e.end && e.left >= people && !eventDuring(events, e) && (!tied || e.date <= lastMassageDay)
    && (promo.eveningMode === 'dates' ? promo.eveningDates.includes(e.date)
      : (!promo.validFrom || e.date >= promo.validFrom) && (!promo.validTo || e.date <= promo.validTo)));
  const evening = evenings.find((e) => e.date === eveningDate) ?? null;
  // oświadczenie zdrowotne wg ustawień właściciela (0071): masaż → tekst masażu, sam wieczór / wydarzenie → tekst sauny, oba → oba zdania
  const form = useConfig().bookingForm;
  const healthOn = withMassage ? form.massageHealthOn : form.eventHealthOn;
  const healthLabel = withMassage && (needEvening || needEvent) ? `${form.massageHealthText}. ${form.eventHealthText}` : withMassage ? form.massageHealthText : form.eventHealthText;
  // wydarzenia z promocji, na które starczy miejsc; masaż tego samego dnia da się umówić tylko w zakresie dni masażu
  const lastDay = isoDate(DAYS[DAYS.length - 1].date);
  const eventList = promoEvents(promo, events, people).filter((e) => !tied || isoDate(e.start) <= lastMassageDay);
  const event = eventList.find((e) => e.id === eventId) ?? null;
  const anchor = event?.start ?? evening?.start ?? null;

  // dni wyznaczone przez właściciela, w których jest choć jedna wolna godzina
  const slotsOn = (d: DayItem) => (service && variant && avail && massageDayAllowed(promo, isoDate(d.date))
    ? freeSlots({ day: d.date, serviceId: service.id, durationMin: variant.minutes, rooms, therapists: candidates, shifts: avail.shifts, busy: avail.busy, stepMin: rules.stepMin, leadMin: rules.leadMin, maxAheadDays: rules.maxAheadDays, therapistRules: rules.therapists }) : []);
  const byDay = useMemo(() => new Map(massageDays.map((d) => [isoDate(d.date), slotsOn(d)] as const)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [DAYS, service, variant, who, avail, cat, promo]);
  const massageDay = tied ? (anchor ? isoDate(anchor) : null) : dayKey;
  const day = massageDay ? dayOf(massageDay) : null;
  const slots = (massageDay ? byDay.get(massageDay) ?? [] : []).filter((s) => !tied || (!!anchor && !!variant && massageFits(promo.massageTiming, s.start, variant.minutes, anchor)));
  const anyDay = [...byDay.values()].some((x) => x.length);
  const slot = slots.find((s) => s.time === time) ?? null;
  const therapist = slot ? staff.find((t) => t.id === slot.therapistId) ?? null : null;
  const room = slot ? rooms.find((r) => r.id === slot.roomId) ?? null : null;
  const period = periodText(promo);
  // termin odwołania dotyczy masażu i wydarzenia (sam wieczór go nie ma); dopiero po wczytaniu zasad właściciela, nigdy z domyślnych
  const starts = [slot?.start, needEvent ? event?.start : null].filter((x): x is Date => !!x), first = starts.length ? new Date(Math.min(...starts.map(Number))) : null;
  const cancelRule = (withMassage || needEvent) && (session.mode === 'demo' || avail || loadedAt) ? cancelText(rules, first) : '';
  const cancelNote = cancelRule && withMassage && needEvent && !tooLate(rules, first) ? `${cancelRule} Liczy się wcześniejsza część pakietu.` : cancelRule;

  const ready = !(needOption && !option) && !(needEvent && !event) && !(needEvening && !evening) && !(withMassage && !slot);
  const confirm = async () => {
    if (needOption && !option) return notify('Wybierz wariant', 'Zaznacz, dla ilu osób ma być promocja.');
    if (needEvent && !event) return notify('Wybierz wydarzenie');
    if (withMassage && !who) return notify('Wybierz osobę', 'Zaznacz, kto ma zrobić masaż.');
    if (withMassage && !slot) return notify('Wybierz godzinę masażu');
    if (needEvening && !evening) return notify('Wybierz wieczór w saunie');
    if (healthOn && !healthOk) return notify('Potwierdź brak przeciwwskazań', 'Jeśli masz wątpliwości (serce, ciśnienie, ciąża), zapytaj lekarza albo zadzwoń do nas.');
    if (deviceAsk && !deviceOk) return notify(...DEVICE_MISSING);
    if (needAccount('Żeby zarezerwować promocję, zaloguj się albo załóż konto — zajmie to minutę.')) return;
    setSaving(true);
    onHold(promo); // po udanej rezerwacji zostaje do wyjścia na Start
    try {
      // po zerwanej sieci (sureBooking) bierzemy cenę z ekranu: rezerwację z inną baza by odrzuciła
      const booked = await sureBooking(() => bookPromotion({ promoId: promo.id, roomId: slot?.roomId ?? null, therapistId: slot?.therapistId ?? null, start: slot?.start ?? null,
        eveningDate: evening?.date ?? null, eventId: event?.id ?? null, option: needOption ? optionIdx : null, price }),
        (b) => b.promotion === promo.title && startsAt(b, (slot ?? event ?? evening)?.start),
        (b) => ({ bookingId: b.id, eveningBookingId: otherPart(b, getSessionState().bookings)?.id ?? null, price }));
      await Promise.all([refreshBookings(), refreshed(reloadSauna(), reloadEvents(), reloadAvailability())]);
      notifyBooked('Zarezerwowano', `${promo.title}\n${slot && day ? `${dayLabel(day)}, ${slot.time} · ${therapist?.name ?? ''} · ${room?.name ?? ''}\n` : ''}${evening ? `Wieczór w saunie: ${dayLabel(dayOf(evening.date))}, ${timeRange(evening.start!, evening.end!)}\n` : ''}${event ? `${event.title}: ${dayLabel(dayOf(isoDate(event.start)))}, ${timeRange(event.start, event.end)}\n` : ''}Cena: ${formatPrice(Number(booked.price))}, płatność na miejscu.`, [booked.bookingId, booked.eveningBookingId]);
      router.replace('/');
    } catch (e) {
      onHold(null);
      notify(failTitle(e), (e as Error).message);
      // ktoś mógł zająć termin albo właściciel zmienić promocję — pokaż aktualny stan
      reloadPromotions();
      if (needEvent) reloadEvents().catch(() => {});
      if (withMassage) fetchAvailability(DAYS_FETCHED).then(setAvail).catch(() => {});
      if (need) fetchEvenings(need).then(setAllEvenings).catch(() => {});
    } finally {
      setSaving(false);
    }
  };

  const choosePerson = able.length ? 'Najpierw wybierz, kto masuje.' : 'Teraz nikt nie robi tego masażu. Zajrzyj wkrótce.';
  let step = 0;
  const heading = (title: string) => <SectionTitle>{`${++step}. ${title}`}</SectionTitle>;
  const optionPart = (): ReactNode => promo.options.length > 1 ? (
    <View key="option" style={{ gap: 12 }}>
      {heading('Dla ilu osób')}
      <View style={st.wrap}>
        {promo.options.map((o, i) => <Chip key={o.label} label={`${o.label} · ${formatPrice(o.price)}`} selected={i === optionIdx} onPress={() => setOptionIdx(i)} />)}
      </View>
    </View>
  ) : null;
  const eventPart = (): ReactNode => needEvent ? (
    <View key="event" style={{ gap: 12 }}>
      {heading('Wydarzenie')}
      {eventList.length ? eventList.map((e) => {
        const on = e.id === event?.id;
        return (
          <Pressable key={e.id} accessibilityRole="radio" accessibilityState={{ checked: on }} aria-checked={on} accessibilityLabel={`${e.title}, ${dayLabel(dayOf(isoDate(e.start)))}`}
            onPress={() => { setEventId(e.id); if (tied) setTime(null); }} style={[st.card, on && { borderColor: C.accent, borderWidth: 2 }]}>
            <Text style={st.label}>{dayLabel(dayOf(isoDate(e.start)))} · {timeRange(e.start, e.end)}</Text>
            <Text style={st.h2}>{e.title}</Text>
            {seatsNote(e) ? <Text style={st.muted}>{seatsNote(e)}</Text> : null}
          </Pressable>
        );
      }) : <Text style={st.muted}>{eventsReady ? 'Teraz nie ma wydarzeń z wolnymi miejscami w tej promocji. Zajrzyj wkrótce.' : 'Wczytuję wydarzenia…'}</Text>}
    </View>
  ) : null;
  const eveningPart = (): ReactNode => needEvening ? (
    <View key="evening" style={{ gap: 12 }}>
      {heading('Wieczór w saunie')}
      {evenings.length ? (
        <Card>
          <MonthCalendar first={isoDate(DAYS[0].date)} last={lastDay} enabled={(iso) => evenings.some((e) => e.date === iso)}
            selected={evening ? [evening.date] : []} onPress={(iso) => { setEveningDate(iso); if (tied) setTime(null); }} colors={CAL} />
          <Text style={st.body}>{evening ? `${dayLabel(dayOf(evening.date))} · ${timeRange(evening.start!, evening.end!)}` : 'Wybierz wieczór w kalendarzu.'}</Text>
        </Card>
      ) : <Text style={st.muted}>{eveningsError ? 'Nie udało się wczytać wieczorów. Sprawdź internet i otwórz promocję jeszcze raz.' : allEvenings ? 'Teraz nie ma wolnych wieczorów w tej promocji. Zajrzyj wkrótce.' : 'Wczytuję wieczory…'}</Text>}
    </View>
  ) : null;
  const massagePart = (): ReactNode => !withMassage ? null : !service || !variant ? <Text key="massage" style={st.body}>Ten masaż jest chwilowo niedostępny. Zajrzyj wkrótce!</Text> : (
    <View key="massage" style={{ gap: 12 }}>
      {heading('Kto masuje')}
      <View style={st.wrap}>
        {promo.therapistId || !rules.anyPerson ? null : <Chip label="Dowolna osoba" selected={who === 'any'} onPress={() => { setPicked(null); setTime(null); setDayKey(null); }} />}
        {able.map((t) => <Chip key={t.id} label={t.name} selected={who === t.id} onPress={() => { setPicked(t.id); setTime(null); setDayKey(null); }} />)}
      </View>
      <Text style={st.muted}>{service.name} · {variantLabel(variant)}</Text>
      {!tied ? (
        <>
          {heading('Dzień masażu')}
          {!avail ? <Text style={st.muted}>{availError ? 'Nie udało się wczytać terminów. Sprawdź internet i otwórz promocję jeszcze raz.' : 'Wczytuję terminy…'}</Text> : !who ? <Text style={st.muted}>{choosePerson}</Text> : anyDay ? (
            <Card>
              <MonthCalendar first={isoDate(DAYS[0].date)} last={lastMassageDay} enabled={(iso) => !!byDay.get(iso)?.length}
                selected={dayKey ? [dayKey] : []} onPress={(iso) => { setDayKey(iso); setTime(null); }} colors={CAL} />
            </Card>
          ) : <Text style={st.muted}>Teraz nie ma wolnych terminów masażu w tej promocji. Zajrzyj wkrótce albo wybierz inną osobę.</Text>}
        </>
      ) : null}
      {heading('Godzina masażu')}
      {tied && day ? <Text style={st.muted}>{dayLabel(day)}{promo.massageTiming === 'before' && anchor ? ` · masaż skończy się przed ${formatTime(anchor)}` : ''}</Text> : null}
      {slots.length ? (
        <View style={st.wrap}>{slots.map((s) => <Chip key={s.time} label={s.time} selected={s.time === time} onPress={() => setTime(s.time)} />)}</View>
      ) : <Text style={st.muted}>{!who ? choosePerson : tied ? (!anchor ? `Najpierw wybierz ${needEvent ? 'wydarzenie' : 'wieczór w saunie'}.`
        : !avail ? (availError ? 'Nie udało się wczytać terminów. Sprawdź internet i otwórz promocję jeszcze raz.' : 'Wczytuję terminy…') : 'Tego dnia nie ma pasującej wolnej godziny masażu — wybierz inny termin albo inną osobę.')
        : dayKey ? 'Brak wolnych terminów tego dnia — wybierz inny dzień.' : 'Najpierw wybierz dzień w kalendarzu.'}</Text>}
    </View>
  );
  // najpierw to, od czego zależy reszta: wariant (liczba miejsc), potem wydarzenie, gdy wyznacza dzień masażu
  const parts = tied || needEvent ? [optionPart, eventPart, eveningPart, massagePart] : [optionPart, massagePart, eveningPart];
  const sections = parts.map((f) => f());

  return (
    <View style={st.screen}>
      <Stack.Screen options={{ title: 'Promocja', headerStyle: { backgroundColor: C.bg }, headerTintColor: C.text }} />
      <ScrollView contentContainerStyle={st.content}>
        <Card style={{ backgroundColor: C.promo, borderColor: C.promo }}>
          <PhotoGallery photos={promo.photos} />
          <Text style={st.h1}>{promo.title}</Text>
          <Text style={[st.body, { fontWeight: '700' }]}>{promoContents(promo)}</Text>
          {promo.body ? <Text style={st.muted}>{promo.body}</Text> : null}
          <Text style={[st.h2, { color: C.text }]}>{promoPrice(promo)}</Text>
          {lowestText(promo) ? <Text style={st.muted}>{lowestText(promo)}</Text> : null}
          {period || promo.left != null ? <Text style={st.muted}>{[period, promo.left != null ? `zostało ${promo.left}` : null].filter(Boolean).join(' · ')}</Text> : null}
        </Card>

        {sections}

        {healthOn ? (
          <>
            <CheckRow label={healthLabel} checked={healthOk} onToggle={() => setHealthOk(!healthOk)} />
            <TextLink label="Sprawdź listę przeciwwskazań" onPress={() => router.push('/wiedza')} />
          </>
        ) : null}

        {deviceAsk ? <DeviceCheck checked={deviceOk} onToggle={() => setDeviceOk(!deviceOk)} /> : null}

        <Text style={st.muted}>{needOption && !option ? 'Wybierz wariant, żeby zobaczyć cenę.' : `Cena pakietu: ${formatPrice(price)}. Płatność na miejscu.`}</Text>
        {cancelNote ? <Text style={st.muted}>{cancelNote}</Text> : null}
        <BookingTerms />
        <Button label={saving ? 'Rezerwuję…' : bookLabel({ price: needOption && !option ? undefined : price })} onPress={saving ? undefined : confirm}
          style={(healthOn && !healthOk) || (deviceAsk && !deviceOk) || !ready || saving ? { opacity: 0.5 } : undefined} />
      </ScrollView>
    </View>
  );
}
