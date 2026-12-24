// Panel → Raporty (0079): takings, days, clients, therapists' occupancy, promotions, vouchers and passes, rentals in a chosen range.
import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Keyboard, Pressable, ScrollView, Text, View } from 'react-native';
import { A, as, Btn, Card, DeskGate, Field, ModeBadge, Pill } from '@/src/admin-ui';
import { METHOD_LABEL, METHODS } from '@/src/settlement';
import { plural } from '@/src/plural';
import {
  barWidth, dayRows, fmtHours, money, parsePlDate, plDate, plDay, rangeFor, rangeProblem, todayWarsaw,
  type DateRange, type OccupancyRow, type RangeKind, type Report,
} from '@/src/reports';
import { loadReport } from '@/src/reports-api';
import { useSession } from '@/src/session';
import { notify } from '@/src/ui';

export default function AdminReportsScreen() {
  return <DeskGate title="Raporty" need="reports"><AdminReports /></DeskGate>;
}

const RANGES: { kind: RangeKind; label: string }[] = [
  { kind: 'today', label: 'Dziś' },
  { kind: 'week', label: 'Ten tydzień' },
  { kind: 'month', label: 'Ten miesiąc' },
  { kind: 'prevMonth', label: 'Poprzedni miesiąc' },
  { kind: 'custom', label: 'Własny' },
];
const KINDS = [
  { key: 'masaz', label: 'Masaże' }, { key: 'sauna', label: 'Sauna' }, { key: 'wydarzenie', label: 'Wydarzenia' }, { key: 'inne', label: 'Inne' },
] as const;
const big = { fontSize: 28, fontWeight: '800', color: A.text } as const;
const bold = { fontWeight: '700' } as const;

function Bar({ percent, color }: { percent: number; color?: string | null }) {
  return (
    <View style={{ height: 8, borderRadius: 4, backgroundColor: A.accentSoft, overflow: 'hidden' }}>
      <View style={{ height: 8, borderRadius: 4, width: `${percent}%`, backgroundColor: color || A.accent }} />
    </View>
  );
}

/** Label on the left (wraps), amount on the right, optional bar below. */
function Line({ label, value, percent, color }: { label: string; value: string; percent?: number; color?: string | null }) {
  return (
    <View style={{ gap: 4 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
        <Text style={[as.body, { flex: 1 }]}>{label}</Text>
        <Text style={[as.body, bold]}>{value}</Text>
      </View>
      {percent == null ? null : <Bar percent={percent} color={color} />}
    </View>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <Card>
      <View style={{ gap: 2 }}>
        <Text style={as.h2} accessibilityRole="header">{title}</Text>
        {hint ? <Text style={as.hint}>{hint}</Text> : null}
      </View>
      {children}
    </Card>
  );
}

function RevenueSection({ r }: { r: Report }) {
  const rev = r.revenue;
  const kinds = KINDS.filter((k) => rev.byKind[k.key] > 0), methods = METHODS.filter((m) => rev.byMethod[m] > 0);
  const max = Math.max(0, ...rev.therapists.map((t) => t.total));
  return (
    <Section title="Utarg na miejscu" hint="wg daty rozliczenia">
      <View>
        <Text style={big}>{money(rev.total)}</Text>
        <Text style={as.hint}>{rev.count} {plural(rev.count, 'rozliczona wizyta', 'rozliczone wizyty', 'rozliczonych wizyt')}</Text>
      </View>
      {kinds.length ? (
        <View style={{ gap: 6 }}>
          <Text style={as.label}>Za co</Text>
          {kinds.map((k) => <Line key={k.key} label={k.label} value={money(rev.byKind[k.key])} />)}
        </View>
      ) : null}
      {methods.length ? (
        <View style={{ gap: 6 }}>
          <Text style={as.label}>Sposób płatności</Text>
          {methods.map((m) => <Line key={m} label={METHOD_LABEL[m]} value={money(rev.byMethod[m])} />)}
        </View>
      ) : null}
      {rev.therapists.length ? (
        <View style={{ gap: 8 }}>
          <Text style={as.label}>Masażyści</Text>
          {rev.therapists.map((t) => <Line key={t.id} label={t.name} value={money(t.total)} percent={barWidth(t.total, max)} color={t.color} />)}
        </View>
      ) : null}
      {rev.unsettled > 0 ? <Unsettled n={rev.unsettled} range={r} /> : null}
    </Section>
  );
}

/** Plan dnia starts today and has no way back, so only the report for today leads there. The owner sees older visits on the client's card,
 *  the reception opens the day of a visit from „Znajdź klienta”. */
function Unsettled({ n, range }: { n: number; range: DateRange }) {
  const { isOwner } = useSession(), today = todayWarsaw(new Date());
  const style = { color: A.danger, fontWeight: '700' } as const;
  if (range.from === today && range.to === today) {
    return (
      <Pressable accessibilityRole="button" onPress={() => router.push('/plan')} style={{ minHeight: 48, justifyContent: 'center' }}>
        <Text style={style}>Nierozliczone wizyty: {n}. Otwórz Plan dnia i dotknij „Rozlicz” ›</Text>
      </Pressable>
    );
  }
  return (
    <View style={{ gap: 2 }}>
      <Text style={style}>Nierozliczone wizyty: {n}.</Text>
      <Text style={as.body}>
        Plan dnia zaczyna się od dziś. Wcześniejsze wizyty klientów z kontem zobaczysz w Panelu: {isOwner ? 'Klienci → karta klienta → Rezerwacje.' : 'Znajdź klienta. Dotknij wizyty, żeby otworzyć jej dzień.'}
      </Text>
    </View>
  );
}

function DaysSection({ r }: { r: Report }) {
  const { rows, top } = dayRows(r, todayWarsaw(new Date()));
  const max = Math.max(0, ...rows.map((d) => d.total));
  return (
    <Section title="Utarg po dniach" hint={top ? 'Zakres dłuższy niż miesiąc — 10 najlepszych dni' : undefined}>
      {r.days.length
        ? rows.map((d) => <Line key={d.day} label={top ? plDate(d.day) : plDay(d.day)} value={money(d.total)} percent={barWidth(d.total, max)} />)
        : <Text style={as.body}>Brak rozliczonych wizyt w tym okresie.</Text>}
    </Section>
  );
}

function OccupancyItem({ o }: { o: OccupancyRow }) {
  return (
    <View style={{ gap: 4 }}>
      <Text style={[as.body, bold]}>{o.name}</Text>
      {o.workMin > 0 ? (
        <>
          <Text style={as.body}>Praca {fmtHours(o.workMin)} · zajęte {fmtHours(o.bookedMin)}{o.pct == null ? '' : ` (${o.pct} %)`} · puste {fmtHours(o.emptyMin)}</Text>
          <Bar percent={barWidth(o.pct ?? 0, 100)} color={o.color} />
        </>
      ) : <Text style={as.body}>Bez godzin pracy w tym okresie</Text>}
      {o.outsideMin > 0 ? <Text style={as.hint}>poza grafikiem: {fmtHours(o.outsideMin)}</Text> : null}
    </View>
  );
}

function ReportCards({ r }: { r: Report }) {
  const { clients: c, vouchers: v, passes: p, rentals, byTherapists: t } = r;
  const theirs = [t.vouchers > 0 ? `bony ${money(t.vouchers)}` : '', t.passes > 0 ? `karnety ${money(t.passes)}` : ''].filter(Boolean).join(' · ');
  return (
    <>
      <RevenueSection r={r} />
      <DaysSection r={r} />
      <Section title="Klienci" hint="Liczymy klientów z rozliczonymi wizytami w zakresie. Nowy = pierwsza rozliczona wizyta w tym okresie.">
        <Text style={as.body}>Nowi: {c.new} · Powracający: {c.returning} · Rezerwacje bez konta: {c.unknown}</Text>
      </Section>
      <Section title="Obłożenie masażystów" hint="Puste godziny obejmują przerwy między masażami. Liczone do teraz.">
        {r.occupancy.length
          ? r.occupancy.map((o) => <OccupancyItem key={o.id} o={o} />)
          : (
            <Text style={as.body}>
              {/* the database counts only up to now: later today or in the future there may still be work */}
              {r.to >= todayWarsaw(new Date()) ? 'Do tej pory nie było godzin pracy ani masaży.' : 'Brak godzin pracy i masaży w tym okresie.'}
            </Text>
          )}
      </Section>
      <Section title="Promocje">
        {r.promotions.length
          ? r.promotions.map((x) => (
            <Text key={x.id} style={as.body}>
              <Text style={bold}>{x.title}</Text>{x.archived ? ' (w archiwum)' : ''} · {x.bookings} {plural(x.bookings, 'rezerwacja', 'rezerwacje', 'rezerwacji')} · {money(x.revenue)}
            </Text>
          ))
          : <Text style={as.body}>Żadna promocja nie miała rezerwacji w tym okresie.</Text>}
      </Section>
      <Section title="Bony i karnety" hint="wg daty zapłaty i użycia">
        <Text style={as.body}>Bony sprzedane: {v.sold} ({money(v.soldValue)}) · wykorzystane: {v.redeemed} ({money(v.redeemedValue)})</Text>
        <Text style={as.body}>Karnety sprzedane: {p.sold} ({money(p.soldValue)}) · wejścia: {p.used} (≈ {money(p.usedValue)})</Text>
        {theirs ? <Text style={as.hint}>W tym sprzedaż masażystów: {theirs}</Text> : null}
        {t.sauna > 0 ? <Text style={as.hint}>W tym za saunę z bonów masażystów: {money(t.sauna)}</Text> : null}
      </Section>
      <Section title="Wynajmy na wyłączność" hint="wg terminu wynajmu">
        <Text style={as.body}>{rentals.count} {plural(rentals.count, 'wynajem', 'wynajmy', 'wynajmów')} · {money(rentals.total)}</Text>
      </Section>
    </>
  );
}

function AdminReports() {
  const [picked, setPicked] = useState<RangeKind>('today'); // the highlighted pill; 'custom' only opens the date fields
  // what the report shows; `dates` null = work the days out at loading, so "Dziś" is right also after midnight
  const [query, setQuery] = useState<{ kind: RangeKind; dates: DateRange | null }>({ kind: 'today', dates: null });
  const [range, setRange] = useState<DateRange>(() => rangeFor('today', todayWarsaw(new Date())));
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [fromText, setFromText] = useState('');
  const [toText, setToText] = useState('');
  const seq = useRef(0); // only the newest answer may be shown

  const load = useCallback(async () => {
    const n = ++seq.current;
    const dates = query.dates ?? rangeFor(query.kind, todayWarsaw(new Date()));
    setRange(dates);
    // a refresh keeps the numbers on screen, another range never shows the old ones
    setReport((cur) => (cur && cur.from === dates.from && cur.to === dates.to ? cur : null));
    setError('');
    setLoading(true);
    try {
      const r = await loadReport(dates.from, dates.to);
      if (n === seq.current) setReport(r);
    } catch (e) {
      if (n === seq.current) setError((e as Error).message);
    } finally {
      if (n === seq.current) setLoading(false);
    }
  }, [query]);
  // on entering, coming back and after every change of the range; leaving drops the answer on its way
  useFocusEffect(useCallback(() => {
    load();
    return () => { seq.current++; };
  }, [load]));

  const pick = (kind: RangeKind) => {
    setPicked(kind);
    if (kind !== 'custom') return setQuery({ kind, dates: null });
    if (picked !== 'custom') { setFromText(plDate(range.from)); setToText(plDate(range.to)); }
  };
  const showCustom = () => {
    const from = parsePlDate(fromText), to = parsePlDate(toText);
    if (!from || !to) return notify('Sprawdź daty', 'Wpisz je jako DD.MM.RRRR, np. 1.12.2026.');
    const problem = rangeProblem(from, to);
    if (problem) return notify('Sprawdź daty', problem);
    Keyboard.dismiss();
    setQuery({ kind: 'custom', dates: { from, to } });
  };

  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: 'Raporty', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <View style={as.wrap}>
          {RANGES.map((x) => <Pill key={x.kind} label={x.label} selected={picked === x.kind} onPress={() => pick(x.kind)} />)}
        </View>
        {picked === 'custom' ? (
          <Card>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Field label="Od" hint="DD.MM.RRRR" value={fromText} onChangeText={setFromText} keyboardType="numbers-and-punctuation" maxLength={10} />
              </View>
              <View style={{ flex: 1 }}>
                <Field label="Do" hint="DD.MM.RRRR" value={toText} onChangeText={setToText} keyboardType="numbers-and-punctuation" maxLength={10}
                  returnKeyType="done" onSubmitEditing={showCustom} />
              </View>
            </View>
            <Btn label="Pokaż" onPress={showCustom} />
          </Card>
        ) : null}
        <Text style={as.body}>Zakres: {plDate(range.from)} – {plDate(range.to)}</Text>

        {error ? (
          <Card>
            <Text style={[as.body, { color: A.danger }]}>{error}</Text>
            <Btn label="Spróbuj ponownie" kind="secondary" onPress={load} />
          </Card>
        ) : loading && !report ? <Text style={as.hint}>Wczytuję…</Text> : null}
        {report ? <ReportCards r={report} /> : null}
      </ScrollView>
    </View>
  );
}
