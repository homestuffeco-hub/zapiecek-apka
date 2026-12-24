import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useConfig } from '@/src/app-config';
import { bookMassage, useAvailability, withBreak } from '@/src/availability';
import { refreshed } from '@/src/backend';
import { missingAnswer, noteWithAnswers, questionsFor, type Answers } from '@/src/booking-form';
import { bookLabel, phoneOnly, RULES_LINK, RULES_MISSING } from '@/src/booking-terms';
import { BookingTerms, PhoneOnly } from '@/src/booking-terms-ui';
import { notifyBooked } from '@/src/calendar-link';
import { CallUs } from '@/src/call-us';
import { formatPrice, hasRulesFor, isBookable, isCatalogLoaded, offersVariant, priceForAt, priceText, roomsOf, serviceText, therapistDoes, useCatalog, variantLabel, type Service } from '@/src/catalog';
import { ServiceCard } from '@/src/components';
import { closureOn, useClosures } from '@/src/closures';
import { ClosureBanner } from '@/src/closure-ui';
import { cancelText, daysShown, NOTE_MAX, noteLength, noteProblem, startFrom, whoFor } from '@/src/massage-rules';
import { needAccount } from '@/src/need-account';
import { setMyBookingNote } from '@/src/owner';
import { PassToggle, useBestPass } from '@/src/pass-ui';
import { PhotoGallery } from '@/src/photo-gallery';
import { pickRule, plZl } from '@/src/price-rules';
import { offerVoucherAfterBooking } from '@/src/voucher-pay';
import { earlyPassOk } from '@/src/early-use';
import { atTherapist, leftText, loadMyPasses, passFits, usePasses } from '@/src/passes';
import { dayLabel, freeSlots, isoDate, worksOn, type DayItem, type Therapist as SlotTherapist } from '@/src/slots';
import { refreshBookings, refreshIfStale, retry, useSession } from '@/src/session';
import { failTitle, startsAt, sureBooking } from '@/src/sure-booking';
import { languageName, languagesOf, speaks } from '@/src/therapist-extras';
import { useDays } from '@/src/clock';
import { C } from '@/src/theme';
import { Button, CheckRow, Chip, SectionTitle, TextLink, notify, st } from '@/src/ui';

// An hour to pick, with the price when it depends on the day or hour (0077). Looks like Chip; a bit narrower with a price,
// so that three fit in a row, and with its own label for the screen reader.
function HourChip({ time, price, selected, onPress }: { time: string; price: number | null; selected: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected }} accessibilityLabel={price == null ? `Godzina ${time}` : `Godzina ${time}, cena ${plZl(price)}`} onPress={onPress}
      style={{ minHeight: 48, justifyContent: 'center' }}>
      <View style={[st.chip, price != null && { paddingHorizontal: 10 }, selected && { backgroundColor: C.accent, borderColor: C.accent }]}>
        <Text style={[st.chipText, selected && { color: C.onAccent }]}>{price == null ? time : `${time} · ${plZl(price)}`}</Text>
      </View>
    </Pressable>
  );
}

// Visit booked, notes not saved: the card stays on the screen until they are sent (the question about a voucher replaces the alert on Android).
type Unsent = { bookingId: string; note: string; visit: string };
function UnsentNote({ x, onSent }: { x: Unsent; onSent: () => void }) {
  const [sending, setSending] = useState(false);
  const send = async () => {
    setSending(true);
    try {
      await setMyBookingNote(x.bookingId, x.note);
      notify('Uwagi wysłane', 'Masażysta zobaczy je przy Twojej wizycie.');
      onSent();
    } catch (e) {
      setSending(false);
      notify('Uwagi nadal nie dotarły', `${(e as Error).message}\n\nWizyta jest zarezerwowana. Spróbuj jeszcze raz albo zadzwoń do nas.`);
    }
  };
  return (
    <View style={[st.card, { borderColor: C.danger }]}>
      <Text style={st.h2}>Masażysta nie dostał Twoich uwag</Text>
      <Text style={st.body}>Wizyta jest zarezerwowana: {x.visit}. Nie dotarły tylko uwagi. Wyślij je ponownie albo zadzwoń do nas.</Text>
      <CallUs />
      <Button label={sending ? 'Wysyłam…' : 'Wyślij uwagi ponownie'} onPress={sending ? undefined : send} />
    </View>
  );
}

const header = <Stack.Screen options={{ title: 'Masaż', headerStyle: { backgroundColor: C.bg }, headerTintColor: C.text }} />;

export default function MassageScreen() {
  useCatalog(); // isCatalogLoaded changes together with the catalog
  const { loadedAt } = useAvailability();
  const s = useSession();
  // wejście na ekran: świeże wolne terminy (dane starsze niż minuta pobieramy ponownie)
  useFocusEffect(useCallback(() => { refreshIfStale(); }, []));
  // z profilu masażysty: /masaz?t=<masażysta>&s=<masaż>; z linku na Instagramie samo ?t=
  const link = useLocalSearchParams<{ t?: string; s?: string }>();
  const [retrying, setRetrying] = useState(false);
  // formularz powstaje dopiero z gotową ofertą, bo na starcie wybiera osobę i masaż z linku
  if (isCatalogLoaded() && (s.mode === 'demo' || loadedAt)) return <MassageForm key={`${link.t ?? ''}|${link.s ?? ''}`} link={link} />;
  const waiting = !s.ready || retrying;
  return (
    <View style={st.screen}>
      {header}
      <View style={st.content}>
        <Text style={st.body}>{waiting ? 'Wczytuję…' : `Nie udało się wczytać masaży. ${s.error ?? ''}`.trim()}</Text>
        {waiting ? null : <Button label="Spróbuj ponownie" onPress={() => { setRetrying(true); retry().finally(() => setRetrying(false)); }} />}
      </View>
    </View>
  );
}

function MassageForm({ link }: { link: { t?: string; s?: string } }) {
  const cat = useCatalog();
  const { busy, shifts, rules } = useAvailability();
  const DAYS = useDays(daysShown(rules)); // „Najdalej naprzód” z zasad właściciela
  // zamknięcia i święta (0073): dzień objęty zamknięciem gabinetów albo całego obiektu jest „nieczynny” — bez godzin, z komunikatem
  const closures = useClosures();
  const closedDay = (d: DayItem) => closureOn(closures, isoDate(d.date), 'massage');
  const session = useSession();
  const rooms = roomsOf(cat);
  const [saving, setSaving] = useState(false);
  const staff = cat.therapists.filter((t) => t.active);
  const services = cat.services.filter((s) => isBookable(s) && (!s.providerId || staff.some((t) => t.id === s.providerId)));
  const categories = [...cat.categories].sort((a, b) => a.sort - b.sort).filter((c) => services.some((s) => s.categoryId === c.id));

  const start = startFrom(link, services, staff, (t, s) => therapistDoes(t, s.id) && s.variants.some((v) => offersVariant(t, v)));
  const [catId, setCatId] = useState<string>('all');
  const [serviceId, setServiceId] = useState(start.service?.id);
  const [variantId, setVariantId] = useState<string | undefined>(start.service?.variants[0]?.id);
  // osoba wskazana przez klienta (null = żadna); kto naprawdę masuje, liczy niżej `who`
  const [picked, setPicked] = useState<string | null>(start.person);
  // language filter (0074): null = any; the row shows only when somebody on staff listed languages
  const [lang, setLang] = useState<string | null>(null);
  const langs = languagesOf(staff);
  const langOn = lang && langs.includes(lang) ? lang : null; // a code nobody speaks any more (profile changed meanwhile) filters nothing
  // null = sam wybierz pierwszy dzień z wolnymi godzinami (wcześniej zawsze „jutro”, nawet gdy jutro nikt nie pracuje)
  const [dayKey, setDayKey] = useState<string | null>(null);
  const [time, setTime] = useState<string | null>(null);
  const [healthOk, setHealthOk] = useState(false);
  const [note, setNote] = useState('');
  // formularz od właściciela (0071): potwierdzenie zasad włączone albo nie, własna treść, dodatkowe pytania (odpowiedzi idą do uwag)
  const form = useConfig().bookingForm;
  const questions = questionsFor(form, 'masaz');
  const [answers, setAnswers] = useState<Answers>({});
  const fullNote = noteWithAnswers(note, questions, answers); // dokładnie ten tekst idzie do bazy, więc jego długość liczymy
  const tooLong = noteProblem(fullNote);
  const [unsent, setUnsent] = useState<Unsent[]>([]);
  const passes = usePasses();
  const [payPass, setPayPass] = useState(true);

  const service = services.find((s) => s.id === serviceId) ?? services[0];
  // czasy, które robi ktoś z wybranych osób (w tym czasy dodane przez masażystę, 0058); 0074: only people speaking the chosen language
  const doers = service ? staff.filter((t) => therapistDoes(t, service.id) && speaks(t, langOn)) : [];
  // wskazana osoba zawęża czasy do swoich; bez wskazania widać wszystkie, a wybrany czas decyduje, kto może masować
  const chosen = picked && doers.some((t) => t.id === picked) ? picked : null;
  const times = service ? service.variants.filter((v) => doers.some((t) => (!chosen || t.id === chosen) && offersVariant(t, v))) : [];
  const variant = times.find((v) => v.id === variantId) ?? times[0] ?? service?.variants[0];
  // kto robi ten masaż w wybranym czasie (masażysta może nie robić np. 90 min — cennik 0025)
  const able = doers.filter((t) => !variant || offersVariant(t, variant));
  // „Dowolna osoba” właściciel może wyłączyć (0072): wtedy bez wskazania pierwsza osoba, która robi ten masaż; null = nikt
  const who = whoFor(chosen, able.map((t) => t.id), rules.anyPerson);
  const person = who && who !== 'any' ? staff.find((t) => t.id === who) ?? null : null;
  const pricedBy = who === 'any' ? able : able.filter((t) => t.id === who);
  const candidates: SlotTherapist[] = able.filter((t) => who === 'any' || t.id === who)
    .map((t) => withBreak({ id: t.id, name: t.name, external: t.external, hours: t.hours }, rules, variant?.id));
  const slotsOn = (d: DayItem) =>
    (service && variant ? freeSlots({ day: d.date, serviceId: service.id, durationMin: variant.minutes, rooms, therapists: candidates, shifts, busy, stepMin: rules.stepMin, leadMin: rules.leadMin, maxAheadDays: rules.maxAheadDays, therapistRules: rules.therapists }) : []);
  // pierwszy dzień z wolnymi godzinami (dziś też) — liczony dla wybranego masażu i osoby
  const autoDay = useMemo(() => DAYS.find((d) => !closedDay(d) && slotsOn(d).length > 0) ?? DAYS[0],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [DAYS, service, variant, who, langOn, shifts, busy, rules, cat, closures]);
  // wybrany dzień mógł wypaść z listy po północy — wtedy znowu pierwszy wolny
  const day = (dayKey ? DAYS.find((d) => d.key === dayKey) : null) ?? autoDay;
  // dzień zamknięty: zamiast godzin komunikat właściciela
  const dayClosure = closedDay(day);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const slots = useMemo(() => (dayClosure ? [] : slotsOn(day)), [day, dayClosure, service, variant, who, langOn, shifts, busy, rules, cat]);
  const slot = slots.find((s) => s.time === time) ?? null;
  const room = slot ? rooms.find((r) => r.id === slot.roomId)! : null;
  const therapist = slot ? staff.find((t) => t.id === slot.therapistId)! : null;
  // price rules (0077): hours carry a price only on a day when some rule really applies; „Dowolna osoba” = the price of the person free at that hour
  const priced = !!service && !!variant && pricedBy.some((t) => hasRulesFor(service, cat.priceRules, t.id))
    && slots.some((s) => pickRule(cat.priceRules, { providerId: s.therapistId, serviceId: service.id, variantId: variant.id }, s.start) !== null);
  // the lengths show the usual price; when a rule falls within the days on the list, a note says that the price may differ
  const firstDay = isoDate(DAYS[0].date), lastDay = isoDate(DAYS[DAYS.length - 1].date);
  const rulesNow = cat.priceRules.filter((r) => (!r.startsOn || r.startsOn <= lastDay) && (!r.endsOn || r.endsOn >= firstDay));
  const priceVaries = !!service && doers.some((t) => (!person || t.id === person.id) && hasRulesFor(service, rulesNow, t.id));
  // karnet u masażysty (0027) liczy się tylko u tej osoby: wybrana godzina → jej masażysta, inaczej wybrana osoba
  const passTherapist = slot?.therapistId ?? person?.id ?? null;
  const pass = useBestPass(service && variant ? { serviceId: service.id, variantId: variant.id, entries: 1, day: isoDate(day.date), therapistId: passTherapist } : null);
  // klient ma karnet u konkretnej osoby, a wybrał „Dowolna osoba” → podpowiedź
  const passElsewhere = !pass && service && variant ? passes.mine.find((p) => p.therapistId && p.therapistId !== passTherapist && able.some((t) => t.id === p.therapistId)
    && passFits(p, { serviceId: service.id, variantId: variant.id, entries: 1, day: isoDate(day.date), therapistId: p.therapistId })) ?? null : null;

  if (!service || !variant) {
    return (
      <View style={st.screen}>
        {header}
        <View style={st.content}><Text style={st.body}>Brak masaży w ofercie. Zajrzyj wkrótce!</Text></View>
      </View>
    );
  }

  const byPhone = phoneOnly(service, staff.filter((t) => therapistDoes(t, service.id))); // zabieg z prądem umawia obsługa, nie aplikacja
  const usePass = payPass && pass ? pass : null;
  const slotPrice = slot ? priceForAt(therapist, service, variant, slot.start, cat.priceRules) : undefined;
  const noPrice = !usePass && slotPrice === null;

  // masażysta może mieć własny opis wspólnego masażu (0058)
  const about = serviceText(service, person);

  // inny masaż albo osoba → znowu pierwszy dzień z wolnymi godzinami
  const pickService = (s: Service) => { setServiceId(s.id); setVariantId(s.variants[0]?.id); setTime(null); setDayKey(null);
    if (picked && !staff.some((t) => t.id === picked && therapistDoes(t, s.id))) setPicked(null); };
  // other language → day and hour from scratch; a chosen person who does not speak it gives way (to „Dowolna osoba” or to the first one who does)
  const pickLang = (code: string | null) => { setLang(code); setTime(null); setDayKey(null);
    if (picked && !staff.some((t) => t.id === picked && speaks(t, code))) setPicked(null); };
  const shown = services.filter((s) => catId === 'all' || s.categoryId === catId);

  const confirm = async () => {
    if (!slot) return notify('Wybierz godzinę');
    if (form.massageHealthOn && !healthOk) return notify(...RULES_MISSING);
    const missing = missingAnswer(questions, answers);
    if (missing) return notify(missing);
    if (tooLong) return notify('Uwagi są za długie', tooLong);
    if (needAccount('Żeby zarezerwować masaż, zaloguj się albo załóż konto — zajmie to minutę.')) return;
    setSaving(true);
    try {
      if (usePass && !await earlyPassOk(usePass, isoDate(day.date))) return;
      const bookingId = await sureBooking(() => bookMassage({ serviceId: service.id, variantId: variant.id, roomId: slot.roomId, therapistId: slot.therapistId,
        start: slot.start, durationMin: variant.minutes, passId: usePass?.id ?? null }),
        (b) => b.kind === 'masaz' && startsAt(b, slot.start) && (!b.therapistId || b.therapistId === slot.therapistId), (b) => b.id);
      if (usePass) await refreshed(loadMyPasses(true));
      const noteSaved = !fullNote || await setMyBookingNote(bookingId, fullNote).then(() => true, () => false);
      if (!noteSaved) setUnsent((cur) => [...cur, { bookingId, note: fullNote, visit: `${dayLabel(day)}, ${slot.time}, ${therapist!.name}` }]);
      await refreshBookings();
      setTime(null);
      setNote('');
      setAnswers({});
      notifyBooked(noteSaved ? 'Zarezerwowano' : 'Zarezerwowano, ale bez uwag', `${noteSaved ? '' : 'Masażysta nie dostał Twoich uwag. Wyślij je ponownie przyciskiem na dole ekranu albo zadzwoń do nas.\n\n'}${service.name} · ${variantLabel(variant)}\n${dayLabel(day)}, ${slot.time}\n${therapist!.name} · ${room!.name}\n\n${usePass
        ? `Opłacone karnetem — na karnecie ${leftText(usePass.left - 1)}. ` : ''}${+slot.start - Date.now() > 24 * 3_600_000 ? 'Przypomnienie wyślemy dzień wcześniej.' : 'Do zobaczenia!'}`, [bookingId]);
      if (!usePass) await offerVoucherAfterBooking(bookingId, { serviceId: service.id, variantId: variant.id, seats: 1, day: isoDate(day.date), therapistId: slot.therapistId });
    } catch (e) {
      notify(failTitle(e), (e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={st.screen}>
      {header}
      <ScrollView contentContainerStyle={st.content} keyboardShouldPersistTaps="handled">
        <SectionTitle>1. Wybierz masaż</SectionTitle>
        <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          <Chip label="Wszystkie" selected={catId === 'all'} onPress={() => setCatId('all')} />
          {categories.map((c) => <Chip key={c.id} label={c.name} selected={catId === c.id} onPress={() => setCatId(c.id)} />)}
        </ScrollView>
        {shown.map((s) => <ServiceCard key={s.id} s={s} therapists={staff} selected={s.id === service.id} onPress={() => pickService(s)} />)}

        <View style={[st.card, { gap: 6 }]}>
          <PhotoGallery photos={service.photos ?? []} />
          <Text style={st.h2}>{service.name}</Text>
          {service.providerId ? <Text style={[st.muted, { color: C.accent, fontWeight: '700' }]}>Tylko u: {staff.find((t) => t.id === service.providerId)?.name}</Text> : null}
          {about.description ? <Text style={st.muted}>{about.description}</Text> : null}
          {times.length > 1 ? (
            <View style={st.wrap}>
              {times.map((v) => (
                <Chip key={v.id} label={`${variantLabel(v)} · ${priceText(doers.filter((t) => !chosen || t.id === chosen), v)}${v.providerId && !chosen ? ` · u: ${doers.find((t) => t.id === v.providerId)?.name ?? ''}` : ''}`} selected={v.id === variant.id}
                  onPress={() => { setVariantId(v.id); setTime(null); }} />
              ))}
            </View>
          ) : <Text style={st.body}>{variantLabel(variant)} · {priceText(pricedBy, variant)}</Text>}
          {priceVaries ? <Text style={st.muted}>To zwykła cena. W niektóre dni lub godziny może być inna — zobaczysz ją przy wyborze godziny.</Text> : null}
        </View>

        {byPhone ? <PhoneOnly /> : (
          <>
            {langs.length ? (
              <>
                {/* nominative names ('polski', 'angielski') read right under this title; 'Mówi po…' would need 'po polsku' and fits no 'Dowolny język' chip */}
                <SectionTitle>Język masażysty</SectionTitle>
                <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                  <Chip label="Dowolny język" selected={langOn === null} onPress={() => pickLang(null)} />
                  {langs.map((code) => <Chip key={code} label={languageName(code)} selected={langOn === code} onPress={() => pickLang(code)} />)}
                </ScrollView>
                {langOn && !doers.length ? <Text style={st.muted}>Nikt, kto robi ten masaż, nie mówi w tym języku — wybierz inny język albo masaż.</Text> : null}
              </>
            ) : null}
            <SectionTitle>2. Kto masuje</SectionTitle>
            <View style={st.wrap}>
              {rules.anyPerson ? <Chip label="Dowolna osoba" selected={who === 'any'} onPress={() => { setPicked(null); setTime(null); setDayKey(null); }} /> : null}
              {able.map((t) => <Chip key={t.id} label={t.name} selected={who === t.id} onPress={() => { setPicked(t.id); setTime(null); setDayKey(null); }} />)}
            </View>
            {!able.length && !(langOn && !doers.length) ? <Text style={st.muted}>Teraz nikt nie robi tego masażu — wybierz inny.</Text> : null}
            {person ? <TextLink label={`Poznaj: ${person.name} — profil ›`} onPress={() => router.push({ pathname: '/masazysta', params: { id: person.id } })} /> : null}

            <SectionTitle>3. Dzień</SectionTitle>
            <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {DAYS.map((d) => {
                const on = d.key === day.key;
                const closure = closedDay(d);
                // a closed day stays tappable: the tap shows the owner's message under "4. Godzina" instead of the hours
                // (otherwise the reason for "nieczynne" is never visible here); only a day when nobody works is disabled
                const noWork = !closure && !candidates.some((t) => worksOn(t, d.date, shifts));
                return (
                  <Pressable key={d.key} accessibilityRole="button" accessibilityLabel={`${dayLabel(d)}${closure ? ', nieczynne' : noWork ? ', brak terminów' : ''}`}
                    accessibilityHint={closure ? 'Pokazuje komunikat o zamknięciu' : undefined}
                    accessibilityState={{ selected: on, disabled: noWork }} disabled={noWork} onPress={() => { setDayKey(d.key); setTime(null); }}
                    style={{ minWidth: 58, minHeight: 64, paddingVertical: 8, paddingHorizontal: 6, borderRadius: 12, alignItems: 'center', justifyContent: 'center',
                      backgroundColor: on ? C.accent : C.surface, opacity: on ? 1 : noWork ? 0.35 : closure ? 0.6 : 1 }}>
                    <Text style={{ fontSize: 11, color: on ? C.onAccent : C.muted }}>{d.dow}</Text>
                    <Text style={{ fontSize: 18, fontWeight: '800', color: on ? C.onAccent : C.text }}>{d.num}</Text>
                    <Text style={{ fontSize: 10, color: on ? C.onAccent : C.muted }}>{closure ? 'nieczynne' : noWork ? 'brak' : d.mon}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            <SectionTitle>4. Godzina</SectionTitle>
            {dayClosure ? <ClosureBanner closure={dayClosure} /> : slots.length ? (
              <View style={st.wrap}>
                {slots.map((s) => <HourChip key={s.time} time={s.time} price={priced ? priceForAt(staff.find((t) => t.id === s.therapistId), service, variant, s.start, cat.priceRules) : null}
                  selected={s.time === time} onPress={() => setTime(s.time)} />)}
              </View>
            ) : (
              <View style={st.card}>
                <Text style={st.body}>{person ? 'Ta osoba nie ma wolnych terminów tego dnia.' : 'Brak wolnych terminów tego dnia.'}</Text>
                <Text style={st.muted}>Wybierz inny dzień albo zadzwoń do nas.</Text>
                <CallUs />
              </View>
            )}

            <SectionTitle>5. Przed masażem</SectionTitle>
            {form.massageHealthOn ? (
              <>
                <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: healthOk }} aria-checked={healthOk} accessibilityLabel={form.massageHealthText} onPress={() => setHealthOk(!healthOk)}
                  style={{ flexDirection: 'row', gap: 12, alignItems: 'center', minHeight: 48 }}>
                  <View style={{ width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: C.accent, backgroundColor: healthOk ? C.accent : 'transparent' }} />
                  <Text style={[st.body, { flex: 1 }]}>{form.massageHealthText}</Text>
                </Pressable>
                <TextLink label={RULES_LINK} onPress={() => router.push('/wiedza')} />
              </>
            ) : null}
            <TextInput value={note} onChangeText={setNote} multiline placeholder="Uwagi dla masażysty (np. cisza, mocniejszy nacisk) — opcjonalnie"
              placeholderTextColor="#8A7B6E"
              style={{ minHeight: 70, borderWidth: 1, borderColor: C.line, borderRadius: 12, padding: 12, color: C.text, backgroundColor: C.surface, textAlignVertical: 'top' }} />
            <Text style={st.muted}>Nie wpisuj tu informacji o zdrowiu. Jeśli coś może mieć znaczenie przy masażu, powiedz o tym masażyście na miejscu, zanim zacznie.</Text>
            <Text style={st.muted}>Uwagi widzi masażysta i obsługa. Usuniesz je w Koncie, a 30 dni po wizycie znikną same.</Text>
            {/* własne pytania właściciela: tekstowe albo do zaznaczenia; wymagane oznaczone gwiazdką */}
            {questions.map((q) => q.kind === 'yesno' ? (
              <CheckRow key={q.id} label={`${q.label}${q.required ? ' *' : ''}`} checked={answers[q.id] === true} onToggle={() => setAnswers((cur) => ({ ...cur, [q.id]: cur[q.id] !== true }))} />
            ) : (
              <View key={q.id} style={{ gap: 4 }}>
                <Text style={st.label}>{q.label}{q.required ? ' *' : ''}</Text>
                <TextInput value={typeof answers[q.id] === 'string' ? (answers[q.id] as string) : ''} onChangeText={(v) => setAnswers((cur) => ({ ...cur, [q.id]: v }))}
                  accessibilityLabel={q.label} placeholder={q.required ? 'Odpowiedź (wymagana)' : 'Odpowiedź — opcjonalnie'} placeholderTextColor="#8A7B6E"
                  style={{ minHeight: 48, borderWidth: 1, borderColor: C.line, borderRadius: 12, padding: 12, color: C.text, backgroundColor: C.surface }} />
              </View>
            ))}
            {fullNote ? (
              <Text style={[st.muted, tooLong !== null && { color: C.danger, fontWeight: '700' }]}>
                {questions.length ? 'Uwagi razem z odpowiedziami' : 'Uwagi'}: {noteLength(fullNote)}/{NOTE_MAX} znaków. {tooLong}
              </Text>
            ) : null}

            <PassToggle pass={pass} on={payPass} onChange={setPayPass} entries={1} start={slot?.start} />
            {passElsewhere ? (
              <TextLink label={`Masz karnet ${atTherapist(passElsewhere)} — wybierz tę osobę, żeby nim zapłacić ›`}
                onPress={() => { setPicked(passElsewhere.therapistId!); setTime(null); setDayKey(null); }} />
            ) : null}
            {slot ? (
              <View style={[st.card, { gap: 4 }]}>
                <Text style={st.label}>Podsumowanie</Text>
                <Text style={st.h2}>{service.name}</Text>
                <Text style={st.body}>{dayLabel(day)} · {slot.time} · {variantLabel(variant)}</Text>
                <Text style={st.muted}>{therapist!.name} · {room!.name} · {usePass ? 'karnet' : formatPrice(slotPrice ?? null)}</Text>
              </View>
            ) : null}
          </>
        )}

        {unsent.map((x) => <UnsentNote key={x.bookingId} x={x} onSent={() => setUnsent((cur) => cur.filter((y) => y.bookingId !== x.bookingId))} />)}
        {byPhone ? null : (
          <>
            <Text style={st.muted}>{usePass ? 'Płacisz karnetem.' : 'Płatność na miejscu.'} {noPrice ? '' : cancelText(rules, slot?.start)}</Text>
            <BookingTerms noPrice={noPrice} />
            <Button label={saving ? 'Rezerwuję…' : bookLabel({ price: slotPrice, pass: !!usePass })} onPress={saving ? undefined : confirm} style={!slot || (form.massageHealthOn && !healthOk) || tooLong || saving ? { opacity: 0.5 } : undefined} />
          </>
        )}
      </ScrollView>
    </View>
  );
}
