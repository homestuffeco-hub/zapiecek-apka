// Sauna na wyłączność (0028): cennik z kartki właściciela, kalkulator ceny na żywo, prośba o termin, „Moje prośby”.
// Termin potwierdza właściciel (Panel → Zapytania o wynajem) — wtedy baza blokuje strefę saun.
import { router, useFocusEffect } from 'expo-router';
import { textOf, useConfig } from '@/src/app-config';
import { FeatureOff, useFeatureOn } from '@/src/config-ui';
import { useCallback, useMemo, useState } from 'react';
import { AppState, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CallUs } from '@/src/call-us';
import { useDays } from '@/src/clock';
import { closureOn, nearestClosure, useClosures, warsawDay } from '@/src/closures';
import { ClosureBanner } from '@/src/closure-ui';
import { plural } from '@/src/plural';
import { hoursText, useSauna } from '@/src/sauna';
import { dayOf, isoDate } from '@/src/slots';
import {
  activeRentals, cancelMyRental, DAY_REASON_LABEL, dayReason, dayReasonText, earliestRentalStart, freeTimes, itemLine, loadMyRentals, loadRental, packageSummary, quote,
  refreshRentalIfStale, rentalLabel, startOf, submitRental, useRental, type Quote,
} from '@/src/rental';
import { useSession } from '@/src/session';
import { failTitle } from '@/src/sure-booking';
import { C } from '@/src/theme';
import { Button, Card, Chip, confirmAsk, Counter, notify, SectionTitle, st, TextLink } from '@/src/ui';
import { useHold } from '@/src/use-hold';

const zl = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(2).replace('.', ',')} zł`;
const plDay = (d: Date) => d.toLocaleDateString('pl-PL', { weekday: 'short', day: 'numeric', month: 'long' });
// Dzień i godziny w czasie polskim, jak na liście godzin — także na telefonie w innej strefie.
const when = (start: Date, end: Date) => `${plDay(dayOf(warsawDay(start)).date)}, ${hoursText({ start, end })}`;

export default function PrivateSaunaScreen() {
  // wyłączone przez właściciela (Panel → Funkcje aplikacji): karta zamiast cennika, także z linku i powiadomienia
  const on = useFeatureOn('wynajem');
  const who = useSession().person; // ktoś się wylogował = pusty formularz, bez jego imienia i telefonu; po zalogowaniu gościa formularz zostaje
  return on ? <PrivateSaunaBody key={who} /> : <FeatureOff label="Sauna na wyłączność" />;
}

function PrivateSaunaBody() {
  const s = useSession();
  const cfg = useConfig();
  const T = (key: string) => textOf(cfg, key);
  const { settings, busy, mine, error } = useRental();
  const { events } = useSauna(); // do etykiety „wydarzenie” w kalendarzu (baza oddaje same godziny zajętości)
  // zamknięcia i święta (0073): sauna albo cały obiekt — komunikat pod opisem, dni „zamknięte” w kalendarzu bez godzin
  const closures = useClosures();
  const closing = nearestClosure(closures, 'sauna', new Date(), 14);
  const DAYS = useDays(60);
  const [keys, setKeys] = useState<string[]>([]);
  const [people, setPeople] = useState(4);
  const [whisks, setWhisks] = useState(0);
  const [dayKey, setDayKey] = useState<string | null>(null);
  const [time, setTime] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const loggedIn = !!s.me;
  const { hold, free } = useHold();

  useFocusEffect(useCallback(() => {
    loadRental().catch(() => {});
    loadMyRentals(loggedIn).catch(() => {});
    // telefon wraca z tła na tej zakładce (uwaga nr 45): cennik i zajęte terminy mogły się zmienić — po minucie pobieramy je ponownie
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') refreshRentalIfStale(60_000).catch(() => {}); });
    return () => sub.remove();
  }, [loggedIn]));

  const shown = settings?.packages ?? [];
  const maxPeople = Math.min(...shown.filter((p) => keys.includes(p.key) && p.maxPeople != null).map((p) => p.maxPeople as number), 30);
  let q: Quote | null = null;
  let qError: string | null = null;
  if (settings && keys.length) {
    try { q = quote(settings, keys, people, whisks); } catch (e) { qError = (e as Error).message; }
  }
  const hours = q?.hours ?? Math.max(3, ...shown.filter((p) => keys.includes(p.key)).map((p) => p.hours));
  const paidWhisks = shown.find((p) => keys.includes(p.key) && p.whisks === 'paid') ?? null;
  const whisksFree = q?.items.some((i) => i.key === paidWhisks?.key && i.whisksFree) ?? false;
  // uwaga nr 47: prośby na dany dzień do ustawionej godziny dnia poprzedniego, więc najwcześniej jutro albo pojutrze, od początku dnia
  const earliest = settings ? earliestRentalStart(settings) : 0;
  // godziny początku tego dnia: wg godzin dnia tygodnia (Panel → Sauna na wyłączność), bez dni zamkniętych, zajętych i takich, na które jest za późno;
  // godziny pracy sauny dla gości wynajmu nie ograniczają (uwaga nr 46), blokuje go tylko dzień zamknięty ręcznie — przychodzi z bazy jako zajęty
  const timesFor = useCallback((date: string) => (settings && !closureOn(closures, date, 'sauna') ? freeTimes(settings, hours, date, busy, earliest) : []),
    [settings, hours, busy, earliest, closures]);
  // dlaczego dnia nie da się wybrać (uwagi nr 44–45): „za późno”, „wydarzenie”, „zajęte”, „nieczynne”, „za krótko” zamiast samego „brak”
  const reasonFor = useCallback((date: string) => (settings ? dayReason(settings, hours, date, busy, earliest, events) : null), [settings, hours, busy, earliest, events]);
  const firstDay = useMemo(() => DAYS.find((d) => timesFor(isoDate(d.date)).length > 0) ?? DAYS[0], [DAYS, timesFor]);
  const day = (dayKey ? DAYS.find((d) => d.key === dayKey) : null) ?? firstDay;
  const dayIso = isoDate(day.date);
  const times = timesFor(dayIso);
  const dayClosure = closureOn(closures, dayIso, 'sauna');
  const dayWhy = settings && !times.length ? dayReasonText(settings, hours, dayIso, reasonFor(dayIso)) : null;
  const chosen = time && times.includes(time) ? time : null;
  const start = chosen ? startOf(isoDate(day.date), chosen) : null;
  const end = start ? new Date(+start + hours * 3_600_000) : null;
  const toggle = (k: string) => {
    const next = keys.includes(k) ? keys.filter((x) => x !== k) : [...keys, k];
    // np. mała sauna mieści 6 osób — liczba osób nie może zostać większa
    const cap = Math.min(30, ...shown.filter((p) => next.includes(p.key) && p.maxPeople != null).map((p) => p.maxPeople as number));
    if (people > cap) setPeople(cap);
    setKeys(next); setTime(null);
  };
  const contactName = name || s.me?.fullName || '';
  // Uwaga nr 36: w zakładce tylko prośby w toku; odmowy, wycofane, odwołane i minione — w Koncie.
  const active = activeRentals(mine, new Date());
  const hidden = mine.length - active.length;

  const send = async () => {
    if (!q) return notify('Wybierz, co chcesz wynająć', qError ?? 'Zaznacz saunę albo jacuzzi.');
    if (!chosen) return notify('Wybierz dzień i godzinę');
    if (contactName.trim().length < 2) return notify('Wpisz imię i nazwisko');
    if (!phone.trim()) return notify('Podaj numer telefonu', 'Zadzwonimy albo napiszemy, żeby potwierdzić termin.');
    setSending(true);
    try {
      const r = await submitRental({ packages: keys, people, whisks: whisksFree ? 0 : whisks, date: isoDate(day.date), time: chosen, name: contactName,
        phone, email: s.me?.email ?? '', message });
      notify('Prośba wysłana 🔥', `${when(start!, end!)} · ${zl(r.total)}\nPotwierdzimy termin telefonicznie albo w aplikacji — zobaczysz to w „Moich prośbach”.`);
      setKeys([]); setTime(null); setMessage('');
    } catch (e) {
      notify(failTitle(e, 'Nie udało się wysłać'), (e as Error).message);
    } finally {
      setSending(false);
    }
  };

  return (
    <SafeAreaView style={st.screen} edges={['top']}>
      <ScrollView contentContainerStyle={st.content} keyboardShouldPersistTaps="handled">
        <Text style={st.h1}>{T('wynajem.title')}</Text>
        {!settings ? (error ? (
          <Card>
            <Text style={st.body}>Nie udało się wczytać cennika. {error}</Text>
            <TextLink label="Spróbuj ponownie" onPress={() => loadRental().catch(() => {})} />
          </Card>
        ) : <Text style={st.muted}>Wczytuję cennik…</Text>) : !settings.enabled ? (
          <Card><Text style={st.body}>Wynajem sauny na wyłączność jest teraz niedostępny w aplikacji — zadzwoń do nas, chętnie pomożemy.</Text><CallUs /></Card>
        ) : (
          <>
            <Text style={st.muted}>{settings.intro}</Text>
            {closing ? <ClosureBanner closure={closing} /> : null}

            <SectionTitle>1. Co wynajmujesz</SectionTitle>
            {shown.map((p) => {
              const on = keys.includes(p.key);
              return (
                <Pressable key={p.key} accessibilityRole="checkbox" accessibilityState={{ checked: on }} aria-checked={on} accessibilityLabel={p.name}
                  onPress={() => toggle(p.key)} style={({ pressed }) => [st.card, (on || pressed) && { borderColor: C.accent }, on && { borderWidth: 2 }]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <View style={{ width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: C.accent, backgroundColor: on ? C.accent : 'transparent' }} />
                    <Text style={[st.h2, { flex: 1 }]}>{p.name}</Text>
                    <Text style={{ color: C.accent, fontSize: 18, fontWeight: '800' }}>{zl(p.price)}</Text>
                  </View>
                  {p.description ? <Text style={st.muted}>{p.description}</Text> : null}
                  <Text style={[st.muted, { color: C.text }]}>{packageSummary(p)}</Text>
                </Pressable>
              );
            })}

            <SectionTitle>2. Ile osób</SectionTitle>
            <Card>
              <Counter label="Osoby" value={people} min={1} max={maxPeople} onChange={(v) => { setPeople(v); setTime(null); }} />
              {paidWhisks && !whisksFree ? (
                <>
                  <Counter label="Witki" value={whisks} min={0} max={30} onChange={setWhisks} />
                  <Text style={st.muted}>{paidWhisks.name}: {paidWhisks.whiskSetCount} witki {zl(paidWhisks.whiskSetPrice)}, każda kolejna {zl(paidWhisks.whiskExtra)}
                    {paidWhisks.fullPeople ? ` · w komplecie (${paidWhisks.fullPeople} os.) witki bez limitu gratis` : ''}.</Text>
                </>
              ) : paidWhisks && whisksFree ? <Text style={[st.muted, { color: C.accent }]}>Komplet! Witki bez limitu gratis.</Text> : null}
            </Card>

            <SectionTitle>3. Dzień i godzina</SectionTitle>
            <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {DAYS.map((d) => {
                const on = d.key === day.key;
                const iso = isoDate(d.date);
                const none = timesFor(iso).length === 0;
                // dlaczego nie da się wybrać: zamknięcie (święta), a poza tym powód z dayReason; „brak” tylko, gdy powodu nie da się nazwać
                const why = none && !closureOn(closures, iso, 'sauna') ? reasonFor(iso) : null;
                const tag = closureOn(closures, iso, 'sauna') ? 'zamknięte' : why ? DAY_REASON_LABEL[why] : none ? 'brak' : null;
                return (
                  // dzień bez godzin da się dotknąć: pod kalendarzem pojawia się wtedy zdanie z powodem (prośby bez godziny i tak nie wyśle)
                  <Pressable key={d.key} accessibilityRole="button" accessibilityLabel={`Wynajem: ${plDay(d.date)}${tag ? `, ${tag}` : ''}`} accessibilityState={{ selected: on }}
                    onPress={() => { setDayKey(d.key); setTime(null); }}
                    style={{ minWidth: 58, minHeight: 64, paddingVertical: 8, paddingHorizontal: 6, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? C.accent : C.surface, opacity: none ? 0.35 : 1 }}>
                    <Text style={{ fontSize: 11, color: on ? C.onAccent : C.muted }}>{d.dow}</Text>
                    <Text style={{ fontSize: 18, fontWeight: '800', color: on ? C.onAccent : C.text }}>{d.num}</Text>
                    <Text style={{ fontSize: 10, color: on ? C.onAccent : C.muted }}>{tag ?? d.mon}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
            {dayClosure ? <ClosureBanner closure={dayClosure} /> : times.length ? (
              <View style={st.wrap}>{times.map((t) => <Chip key={t} label={t} selected={t === chosen} onPress={() => setTime(t)} />)}</View>
            ) : <Text style={st.muted}>{dayWhy ?? 'Tego dnia nie ma już wolnych godzin — wybierz inny dzień.'}</Text>}
            <Text style={st.muted}>Czas wynajmu: {hours} h. Widzisz tylko wolne godziny; prośby na dany dzień przyjmujemy do {settings.cutoffTime} dnia poprzedniego.</Text>

            <SectionTitle>4. Cena</SectionTitle>
            <Card style={q ? { borderColor: C.accent } : undefined}>
              {q ? (
                <>
                  {q.items.map((i) => <Text key={i.key} style={st.body}>{itemLine(i, settings)}</Text>)}
                  <Text style={{ color: C.accent, fontSize: 24, fontWeight: '800' }}>Razem: {zl(q.total)}</Text>
                  <Text style={st.muted}>{people} {plural(people, 'osoba', 'osoby', 'osób')} · {q.hours} h{start && end ? ` · ${when(start, end)}` : ''} · płatność na miejscu</Text>
                </>
              ) : <Text style={st.muted}>{qError ?? 'Zaznacz, co chcesz wynająć — cena policzy się sama.'}</Text>}
            </Card>

            <SectionTitle>5. Kontakt</SectionTitle>
            {[
              { label: 'Imię i nazwisko', value: contactName, set: setName, kb: 'default' as const },
              { label: 'Telefon', value: phone, set: setPhone, kb: 'phone-pad' as const },
              { label: 'Wiadomość (opcjonalnie)', value: message, set: setMessage, kb: 'default' as const, multi: true },
            ].map((f) => (
              <TextInput key={f.label} accessibilityLabel={f.label} placeholder={f.label} placeholderTextColor={C.muted} value={f.value} onChangeText={f.set}
                keyboardType={f.kb} multiline={f.multi} maxLength={f.multi ? 1000 : 80}
                style={{ minHeight: f.multi ? 80 : 48, borderRadius: 12, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, color: C.text,
                  paddingHorizontal: 12, paddingVertical: f.multi ? 10 : 0, fontSize: 15, textAlignVertical: f.multi ? 'top' : 'center' }} />
            ))}
            <Button label={sending ? 'Wysyłam…' : q ? `Wyślij prośbę o termin · ${zl(q.total)}` : 'Wyślij prośbę o termin'} onPress={sending ? undefined : send}
              style={!q || !chosen || sending ? { opacity: 0.5 } : undefined} />
            <Text style={st.muted}>To jeszcze nie rezerwacja — termin blokujemy dopiero po potwierdzeniu. Płacisz na miejscu.</Text>
          </>
        )}

        {active.length ? (
          <>
            <SectionTitle>Moje prośby</SectionTitle>
            {active.map((r) => (
              <Card key={r.id} style={r.status === 'accepted' ? { borderColor: C.accent } : undefined}>
                <Text style={[st.body, { fontWeight: '800', color: r.status === 'accepted' ? C.accent : C.text }]}>{rentalLabel(r)}</Text>
                <Text style={st.body}>{r.items.map((i) => i.name).join(' + ')}</Text>
                <Text style={st.muted}>{r.start && r.end ? when(r.start, r.end) : ''}{r.people ? ` · ${r.people} os.` : ''} · {zl(r.price ?? r.quote ?? 0)}</Text>
                {r.status === 'new' || r.status === 'offer_sent' ? (
                  <TextLink label="Wycofaj prośbę" onPress={hold(() => confirmAsk('Wycofać prośbę?', 'Termin nie będzie na Ciebie czekał.', 'Wycofaj',
                    () => cancelMyRental(r.id).catch((e) => notify(failTitle(e, 'Nie udało się'), (e as Error).message)).finally(free), free))} />
                ) : null}
              </Card>
            ))}
          </>
        ) : null}
        {hidden > 0 ? <TextLink label="Historia Twoich próśb: Konto → Moje wizyty ›" onPress={() => router.push('/konto')} /> : null}

        <Card>
          <Text style={st.h2}>Cały Zapiecek dla firmy lub dużej grupy?</Text>
          <Text style={st.muted}>Sauny, basen, domki i ognisko na cały wieczór — przygotujemy ofertę.</Text>
          <TextLink label="Zapytaj o wynajem całego obiektu ›" onPress={() => router.push('/zapytanie')} />
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}
