import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { A, as, Btn, Card, ModeBadge, NoConnection } from '@/src/admin-ui';
import { loadAgenda, setTaskDone, type Agenda, type AgendaMassage } from '@/src/owner';
import { plural } from '@/src/plural';
import { remarkLines } from '@/src/remarks';
import { eveningStatusLabel, hoursText } from '@/src/sauna';
import { useCatalog } from '@/src/catalog';
import { accountMissing, refreshRole, useSession } from '@/src/session';
import { useDays } from '@/src/clock';
import { dayLabel, dayOf, isoDate, nextDays, timeRange } from '@/src/slots';
import { notify } from '@/src/ui';
import { settleParams, settleSummary, zl } from '@/src/settlement';

// Plan dnia: wszystko w jednym miejscu. Właściciel — masaże, sauna, wydarzenia, wynajem, dyżury, zadania;
// masażysta — swoje masaże (z uwagami klientów) i swoje dyżury; recepcja (0094) — cały dzień bez zadań, utarg z przełącznikiem.
// do formularza: notatka obsługi do zmiany, uwagi klienta tylko do czytania; apart '1' = znamy podział
const noteParams = (m: AgendaMassage) => ({ note: (m.split ? m.split.staffNote : m.note) ?? '', clientRemarks: m.split?.clientNote ?? '', apart: m.split ? '1' : '0' });
const osob = (n: number) => `${n} ${plural(n, 'osoba', 'osoby', 'osób')}`;
const title = <Stack.Screen options={{ title: 'Plan dnia', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />;

export default function DayPlanScreen() {
  const s = useSession();
  if (!s.ready) return <View style={[as.screen, as.content]}>{title}<Text style={as.hint}>Wczytuję…</Text></View>;
  if (!s.isOwner && accountMissing(s)) return <View style={[as.screen, as.content]}>{title}<NoConnection /></View>;
  if (!s.isOwner && !s.me?.therapistId && !s.desk) {
    return (
      <View style={[as.screen, as.content]}>
        {title}
        <Card>
          <Text style={as.h2}>Plan dnia</Text>
          <Text style={as.body}>Plan dnia widzą właściciel, recepcja i masażyści. Zaloguj się swoim kontem.</Text>
          <Btn label="Przejdź do konta" onPress={() => router.push('/konto')} />
        </Card>
      </View>
    );
  }
  return <DayPlan />;
}

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <Text style={[as.h2, { marginTop: 6 }]}>{label}</Text>
      {children}
    </View>
  );
}

function DayPlan() {
  const session = useSession();
  const me = useCatalog().therapists.find((t) => t.id === session.me?.therapistId) ?? null;
  const selfVisits = !!me && me.selfManage !== false; // „Sam zarządza swoją ofertą” (0058, 0061)
  const canVisits = session.isOwner || !!session.desk || selfVisits;
  const asked = useLocalSearchParams<{ day?: string }>().day; // z karty klienta: dzień jego wizyty
  const [day, setDay] = useState(asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : isoDate(new Date()));
  const next = useDays(14);
  const DAYS = next.some((d) => isoDate(d.date) === day) ? next : [...next, dayOf(day)];
  const [agenda, setAgenda] = useState<Agenda | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  // powrót z „Rozlicz wizytę” — odśwież plan (pierwsze wejście ładuje useEffect niżej)
  const seen = useRef(false);
  useFocusEffect(useCallback(() => { refreshRole(); if (seen.current) setVersion((v) => v + 1); seen.current = true; }, []));
  useEffect(() => {
    let alive = true;
    setAgenda(null); setError(null);
    loadAgenda(day).then((a) => { if (alive) setAgenda(a); }).catch((e) => { if (alive) setError((e as Error).message); });
    return () => { alive = false; };
  }, [day, version]);

  const a = agenda;
  const own = (m: { therapistId: string }) => !session.isOwner && !!session.me?.therapistId && m.therapistId === session.me.therapistId;
  const ev = a?.sauna && a.sauna.status !== 'closed' ? a.sauna : null;
  const summary = a ? [
    `${a.massages.length} ${plural(a.massages.length, 'masaż', 'masaże', 'masaży')}`,
    a.owner && ev ? `sauna: ${ev.taken}/${ev.capacity}` : null,
    a.owner && a.events.length ? `${a.events.length} ${plural(a.events.length, 'wydarzenie', 'wydarzenia', 'wydarzeń')}` : null,
    a.owner && a.rentals.length ? 'wynajem obiektu' : null,
  ].filter(Boolean).join(' · ') : '';
  const empty = a && !a.massages.length && !a.shifts.length && !ev && !a.events.length && !a.rentals.length && !a.tasks.length;

  return (
    <View style={as.screen}>
      {title}
      <ScrollView contentContainerStyle={as.content}>
        <ModeBadge />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
          {DAYS.map((d, i) => {
            const iso = isoDate(d.date);
            const on = iso === day;
            return (
              <Pressable key={iso} accessibilityRole="button" accessibilityLabel={dayLabel(d)} onPress={() => setDay(iso)}
                style={{ paddingHorizontal: 12, minHeight: 38, borderRadius: 19, justifyContent: 'center', borderWidth: 1,
                  borderColor: on ? A.accent : A.line, backgroundColor: on ? A.accent : A.card }}>
                <Text style={{ color: on ? '#fff' : A.text, fontWeight: '700', fontSize: 13 }}>{i === 0 ? 'Dziś' : i === 1 ? 'Jutro' : `${d.dow} ${d.num}`}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
        <Text style={as.h1}>{dayLabel(dayOf(day))}</Text>
        {a ? <Text style={as.hint}>{summary}</Text> : null}
        {a?.revenue && a.revenue.count ? (
          <Pressable accessibilityRole={session.isOwner ? 'button' : undefined} disabled={!session.isOwner} onPress={() => router.push('/admin/raporty')}>
            <Text style={[as.body, { color: A.ok, fontWeight: '700' }]}>Utarg dnia: {zl(a.revenue.total)} · gotówka {zl(a.revenue.cash)} · karta/BLIK {zl(a.revenue.card)}</Text>
          </Pressable>
        ) : null}
        {canVisits ? <Btn label="+ Wpisz klienta" kind="secondary" onPress={() => router.push({ pathname: '/wizyta', params: { day } })} /> : null}
        {error ? <Text style={{ color: A.danger }}>{error}</Text> : null}
        {!a && !error ? <Text style={as.hint}>Wczytuję…</Text> : null}
        {empty ? <Card><Text style={as.body}>Spokojny dzień — nic nie zaplanowano.</Text></Card> : null}

        {a?.massages.length ? (
          <Section label="Masaże">
            {a.massages.map((m) => (
              <Card key={m.bookingId} style={{ gap: 6, borderLeftWidth: 5, borderLeftColor: m.color }}>
                <Text style={[as.body, { fontWeight: '800' }]}>{timeRange(m.start, m.end)} · {m.client}</Text>
                <Text style={as.hint}>{m.service ?? 'Masaż'}{m.minutes ? ` · ${m.minutes} min` : ''} · {m.therapist} · {m.room}{m.status === 'pending' ? ' · czeka na potwierdzenie' : ''}</Text>
                {remarkLines(m.note, m.split, m.walkIn).map((x) => (
                  <View key={x.label} style={{ backgroundColor: A.accentSoft, borderRadius: 10, padding: 8 }}>
                    <Text style={{ fontSize: 13, color: A.text }}><Text style={{ fontWeight: '800' }}>{x.label}: </Text>{x.text}</Text>
                  </View>
                ))}
                {m.settle ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, borderTopWidth: 1, borderColor: A.line, paddingTop: 6 }}>
                    <Text style={[as.body, { flex: 1, fontWeight: '700' }, m.settle.settled && { color: A.ok }]}>{settleSummary(m.settle, m.pass)}</Text>
                    <Btn kind={m.settle.settled ? 'link' : 'secondary'} label={m.settle.settled ? 'Zmień' : 'Rozlicz'}
                      onPress={() => router.push({ pathname: '/admin/rozlicz', params: settleParams({ bookingId: m.bookingId, name: m.client,
                        what: `${m.service ?? 'Masaż'}${m.minutes ? ` ${m.minutes} min` : ''} · ${timeRange(m.start, m.end)} · ${m.therapist}`, price: m.price, pass: m.pass, s: m.settle! }) })} />
                  </View>
                ) : null}
                {/* swoją wizytę masażysta zmienia po swojemu (także cenę), nawet gdy ma też rolę recepcji; po wizycie recepcja już jej nie zmieni (0096) */}
                {a.owner && !own(m) && !m.settle?.settled && (session.isOwner || +m.end > Date.now()) ? (
                  <Btn kind="link" label="Zmień termin / dane" style={{ alignSelf: 'flex-start' }}
                    onPress={() => router.push({ pathname: '/admin/rezerwacja', params: { bookingId: m.bookingId, kind: 'massage', name: m.client,
                      ...noteParams(m), start: m.start.toISOString(), therapistId: m.therapistId, service: m.service ?? '', price: m.price == null ? '' : String(m.price), walkIn: m.walkIn ? '1' : '0',
                      what: `${m.service ?? 'Masaż'}${m.minutes ? ` ${m.minutes} min` : ''} · ${timeRange(m.start, m.end)} · ${m.therapist} · ${m.room}` } })} />
                ) : null}
                {(own(m) ? selfVisits : !a.owner && canVisits) && !m.settle?.settled ? (
                  <Btn kind="link" label={m.locked === 'package' ? 'Popraw dane' : 'Zmień / odwołaj wizytę'} style={{ alignSelf: 'flex-start' }}
                    onPress={() => router.push({ pathname: '/wizyta', params: { bookingId: m.bookingId, name: m.client, phone: m.phone ?? '', ...noteParams(m), start: m.start.toISOString(),
                      therapistId: m.therapistId, service: m.service ?? '', minutes: m.minutes == null ? '' : String(m.minutes), price: m.price == null ? '' : String(m.price), walkIn: m.walkIn ? '1' : '0', locked: m.locked ?? '',
                      what: `${m.service ?? 'Masaż'}${m.minutes ? ` ${m.minutes} min` : ''} · ${dayLabel(dayOf(day))}, ${timeRange(m.start, m.end)} · ${m.room}` } })} />
                ) : null}
                {m.phone || m.email ? (
                  <View style={{ flexDirection: 'row', gap: 14, flexWrap: 'wrap' }}>
                    {m.phone ? <Btn kind="link" label={`Zadzwoń: ${m.phone}`} onPress={() => Linking.openURL(`tel:${m.phone!.replace(/\s/g, '')}`)} /> : null}
                    {m.email ? <Btn kind="link" label={m.email} onPress={() => Linking.openURL(`mailto:${m.email}`)} /> : null}
                  </View>
                ) : null}
              </Card>
            ))}
          </Section>
        ) : null}

        {a?.owner && ev ? (
          <Section label="Sauna">
            <Pressable accessibilityRole="button" accessibilityLabel={session.isOwner ? 'Sauna tego dnia: godziny i goście' : 'Sauna tego dnia: goście'} onPress={() => router.push(session.isOwner ? { pathname: '/admin/wieczor', params: { date: day } } : { pathname: '/admin/goscie', params: { date: day } })}>
              <Card style={{ gap: 4 }}>
                <Text style={[as.body, { fontWeight: '800' }]}>{hoursText(ev)} · {osob(ev.taken)} z {ev.capacity}</Text>
                <Text style={as.hint}>{eveningStatusLabel(ev)}{ev.waiting ? ` · czeka ${ev.waiting}` : ''} · {session.isOwner ? 'dotknij, żeby zmienić godziny' : 'dotknij, żeby zobaczyć gości'}</Text>
              </Card>
            </Pressable>
          </Section>
        ) : null}

        {a?.owner && a.events.length ? (
          <Section label="Wydarzenia">
            {a.events.map((e) => (
              <Pressable key={e.id} accessibilityRole="button" onPress={() => router.push({ pathname: session.isOwner ? '/admin/wydarzenie' : '/admin/goscie', params: { id: e.id } })}>
                <Card style={{ gap: 4 }}>
                  <Text style={[as.body, { fontWeight: '800' }]}>{timeRange(e.start, e.end)} · {e.title}</Text>
                  <Text style={as.hint}>{e.type} · sprzedane {e.taken} z {e.capacity}</Text>
                </Card>
              </Pressable>
            ))}
          </Section>
        ) : null}

        {a?.owner && a.rentals.length ? (
          <Section label="Wynajem całego obiektu">
            {a.rentals.map((r) => (
              <Card key={r.bookingId} style={{ gap: 4, borderLeftWidth: 5, borderLeftColor: A.accent }}>
                <Text style={[as.body, { fontWeight: '800' }]}>{timeRange(r.start, r.end)} · {r.name}</Text>
                {r.note ? <Text style={as.hint}>{r.note}</Text> : null}
              </Card>
            ))}
          </Section>
        ) : null}

        {a?.shifts.length ? (
          <Section label="Dyżury">
            {a.shifts.map((s, i) => (
              <Text key={`${s.therapistId}-${i}`} style={as.body}>{timeRange(s.start, s.end)} · {s.therapist}</Text>
            ))}
          </Section>
        ) : null}

        {a?.owner && a.tasks.length ? (
          <Section label="Zadania na ten dzień">
            {a.tasks.map((t) => (
              <Pressable key={t.id} accessibilityRole="checkbox" accessibilityState={{ checked: false }} accessibilityLabel={t.title}
                onPress={() => setTaskDone(t.id, true).then(() => setVersion((v) => v + 1)).catch((e) => notify('Nie udało się', (e as Error).message))}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 40 }}>
                <View style={{ width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: A.accent }} />
                <Text style={[as.body, { flex: 1 }, t.important && { fontWeight: '700' }]}>{t.important ? '❗ ' : ''}{t.title}
                  {t.dueDate && t.dueDate < day ? <Text style={{ color: A.danger, fontSize: 12 }}>  (zaległe)</Text> : null}</Text>
              </Pressable>
            ))}
          </Section>
        ) : null}
      </ScrollView>
    </View>
  );
}
