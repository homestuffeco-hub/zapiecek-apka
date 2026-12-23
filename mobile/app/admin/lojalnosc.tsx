// Program lojalnościowy (Panel): utarg, dukaty w obiegu, kampanie sezonowe, zasady programu (wszystkie liczby ustawia właściciel),
// portfel wybranego klienta (korekta dukatów i pieczątek).
import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { A, as, Btn, Card, Field, Label, ModeBadge, NumberField, OwnerGate, Pill, Row, Stepper, ToggleRow } from '@/src/admin-ui';
import {
  addDays, campaignText, DEFAULT_SETTINGS, dukaty, isoToday, KIND_LABEL, loadAdminLoyalty, loadRevenue, METHOD_LABEL, METHODS, saveLoyaltySettings, STATUS_LABEL, zl,
  type AdminLoyalty, type LoyaltySettings, type Revenue, type VisitKind,
} from '@/src/loyalty';
import { passAdmin, type ClientHit } from '@/src/passes';
import { plural } from '@/src/plural';
import { notify } from '@/src/ui';

export default function LoyaltyAdminScreen() {
  return <OwnerGate title="Program lojalnościowy"><LoyaltyAdmin /></OwnerGate>;
}

type Range = 'today' | 'week' | 'month';
const RANGE_LABEL: Record<Range, string> = { today: 'Dziś', week: '7 dni', month: 'Ten miesiąc' };
const rangeDates = (r: Range): [string, string] => {
  const t = isoToday();
  if (r === 'today') return [t, t];
  if (r === 'week') return [addDays(t, -6), t];
  return [`${t.slice(0, 8)}01`, t];
};

function RevenueCard() {
  const [range, setRange] = useState<Range>('today');
  const [rev, setRev] = useState<Revenue | null>(null);
  const [error, setError] = useState<string | null>(null);
  // liczy się tylko najnowszy odczyt: spóźniona kwota za dziś nie stanie pod „Ten miesiąc”
  const request = useRef(0);
  const load = useCallback(() => {
    const [f, t] = rangeDates(range), mine = ++request.current;
    loadRevenue(f, t).then((r) => { if (mine === request.current) { setRev(r); setError(null); } })
      .catch((e) => { if (mine === request.current) setError((e as Error).message); });
  }, [range]);
  const pick = (r: Range) => { if (r !== range) { setRange(r); setRev(null); setError(null); } };
  useEffect(() => { load(); }, [load]);
  const seen = useRef(false);
  useFocusEffect(useCallback(() => { if (seen.current) load(); seen.current = true; }, [load]));
  return (
    <Card>
      <Text style={as.h2}>Utarg</Text>
      <View style={as.wrap}>{(Object.keys(RANGE_LABEL) as Range[]).map((r) => <Pill key={r} label={RANGE_LABEL[r]} selected={range === r} onPress={() => pick(r)} />)}</View>
      {error ? <Text style={{ color: A.danger }}>{error}</Text> : null}
      {rev ? (
        <>
          <Text style={{ fontSize: 28, fontWeight: '800', color: A.text }}>{zl(rev.total)}</Text>
          <Text style={as.hint}>{rev.count} {plural(rev.count, 'rozliczona wizyta', 'rozliczone wizyty', 'rozliczonych wizyt')} (kwoty zapłacone na miejscu)</Text>
          <Text style={as.body}>{METHODS.filter((m) => rev.byMethod[m] > 0).map((m) => `${METHOD_LABEL[m]} ${zl(rev.byMethod[m])}`).join(' · ') || '—'}</Text>
          <Text style={as.hint}>Masaże {zl(rev.byKind.masaz)} · sauna {zl(rev.byKind.sauna)} · wydarzenia {zl(rev.byKind.wydarzenie)}</Text>
          {rev.therapists?.length ? <Text style={as.hint}>Masażyści: {rev.therapists.map((t) => `${t.name} ${zl(t.total)} (${t.count})`).join(' · ')}</Text> : null}
          <Text style={as.hint}>Sprzedane bony {zl(rev.vouchersSold)} · karnety {zl(rev.passesSold)} · rabat z dukatów {zl(rev.dukatyRedeemed)}</Text>
          {rev.vouchersSoldTherapists || rev.passesSoldTherapists ? <Text style={as.hint}>w tym sprzedaż masażystów: bony {zl(rev.vouchersSoldTherapists ?? 0)} · karnety {zl(rev.passesSoldTherapists ?? 0)}</Text> : null}
          {rev.vouchersSaunaFromTherapists ? <Text style={as.hint}>w tym za saunę z bonów masażystów: {zl(rev.vouchersSaunaFromTherapists)}</Text> : null}
          {rev.unsettled ? (
            <Pressable accessibilityRole="button" onPress={() => router.push('/plan')}>
              <Text style={{ color: A.danger, fontWeight: '700' }}>⚠️ {rev.unsettled} {plural(rev.unsettled, 'wizyta po terminie nierozliczona', 'wizyty po terminie nierozliczone', 'wizyt po terminie nierozliczonych')} — otwórz Plan dnia i dotknij „Rozlicz”</Text>
            </Pressable>
          ) : null}
        </>
      ) : !error ? <Text style={as.hint}>Wczytuję…</Text> : null}
    </Card>
  );
}

function ClientSearch() {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<ClientHit[]>([]);
  useEffect(() => {
    if (q.trim().length < 2) { setHits([]); return; }
    const t = setTimeout(() => passAdmin.findClients(q).then(setHits).catch(() => setHits([])), 300);
    return () => clearTimeout(t);
  }, [q]);
  return (
    <Card>
      <Text style={as.h2}>Portfel klienta</Text>
      <Text style={as.hint}>Saldo, karta wizyt, historia. Dodaj dukaty w prezencie albo popraw pomyłkę.</Text>
      <Field label="Szukaj klienta" value={q} onChangeText={setQ} placeholder="imię, e-mail albo telefon" autoCapitalize="none" />
      {hits.map((c) => (
        <Pressable key={c.id} accessibilityRole="button" onPress={() => router.push({ pathname: '/admin/klient', params: { id: c.id } })}
          style={{ minHeight: 48, justifyContent: 'center', borderTopWidth: 1, borderColor: A.line }}>
          <Text style={[as.body, { fontWeight: '700' }]}>{c.name}</Text>
          <Text style={as.hint}>{[c.email, c.phone].filter(Boolean).join(' · ')}</Text>
        </Pressable>
      ))}
      {q.trim().length >= 2 && !hits.length ? <Text style={as.hint}>Nikogo nie znaleziono.</Text> : null}
    </Card>
  );
}

function Settings({ initial, onSaved }: { initial: LoyaltySettings; onSaved: () => void }) {
  const [f, setF] = useState<LoyaltySettings>(initial);
  const [busy, setBusy] = useState(false);
  useEffect(() => setF(initial), [initial]);
  const up = (p: Partial<LoyaltySettings>) => setF((x) => ({ ...x, ...p }));
  const toggleKind = (k: VisitKind) => up({ stampKinds: f.stampKinds.includes(k) ? f.stampKinds.filter((x) => x !== k) : [...f.stampKinds, k] });
  const save = async () => {
    setBusy(true);
    try { await saveLoyaltySettings(f); notify('Zapisano', 'Nowe zasady działają od teraz.'); onSaved(); }
    catch (e) { notify('Nie udało się zapisać', (e as Error).message); }
    finally { setBusy(false); }
  };
  const pts = (v: number) => `${v}`;
  return (
    <Card>
      <Text style={as.h2}>Zasady programu</Text>
      <ToggleRow label="Program włączony" hint="Wyłączony: nikt nie zbiera ani nie wydaje dukatów (zebrane zostają)." value={f.enabled} onChange={(v) => up({ enabled: v })} />

      <Text style={[as.label, { marginTop: 4 }]}>Dukaty</Text>
      <NumberField label="Dukatów za 1 zł" fraction hint="Ile dukatów za każdą zapłaconą złotówkę (dowolna liczba, np. 1 albo 0,5)" value={f.earnPerZloty} onChange={(v) => up({ earnPerZloty: v })} />
      <NumberField label="100 dukatów =" suffix="zł" value={f.valuePer100} onChange={(v) => up({ valuePer100: v })}
        hint={`1 dukat = ${zl(f.valuePer100 / 100)}. Za każdą złotówkę klient dostaje z powrotem ${Math.round(f.earnPerZloty * f.valuePer100 * 10) / 10}% jej wartości. Żeby 1 dukat = 1 zł, wpisz 100.`} />
      <NumberField label="Wymiana od" suffix="dukatów" integer value={f.minRedeem} onChange={(v) => up({ minRedeem: v })} hint="Mniejszej liczby nie da się wydać naraz" />
      <Row right={<Stepper label="Część ceny" value={f.maxRedeemPercent} step={10} min={10} max={100} format={(v) => `${v}%`} onChange={(v) => up({ maxRedeemPercent: v })} compact />}>
        <Label hint="Ile ceny wizyty klient może zapłacić dukatami (najwyżej cała cena)">Najwyżej</Label>
      </Row>
      <NumberField label="Ważność" suffix="mies." integer value={f.validMonths} onChange={(v) => up({ validMonths: v })} hint="Potem dukaty przepadają (przypomnienie 30 dni wcześniej)" />

      <ToggleRow label="Karta wizyt" hint="Pieczątka za każdą opłaconą wizytę, komplet = bon nagroda w Moich bonach." value={f.stampsEnabled} onChange={(v) => up({ stampsEnabled: v })} />
      {f.stampsEnabled ? (
        <>
          <NumberField label="Wizyt na karcie" integer value={f.stampsVisits} onChange={(v) => up({ stampsVisits: v })}
            hint="Tyle opłaconych wizyt daje bon nagrodę, np. 7 opłaconych i 8. gratis (kampania może to zmienić na sezon)" />
          <Text style={as.label}>Co się liczy</Text>
          <View style={as.wrap}>{(Object.keys(KIND_LABEL) as VisitKind[]).map((k) => <Pill key={k} label={KIND_LABEL[k]} selected={f.stampKinds.includes(k)} onPress={() => toggleKind(k)} />)}</View>
          <Field label="Nazwa nagrody" value={f.rewardTitle} onChangeText={(t) => up({ rewardTitle: t })} max={60} />
          <NumberField label="Wartość nagrody" suffix="zł" value={f.rewardValue} onChange={(v) => up({ rewardValue: v })} hint="Bon na kwotę — opłaca wizytę do tej wartości" />
          <NumberField label="Nagroda ważna" suffix="mies." integer value={f.rewardValidMonths} onChange={(v) => up({ rewardValidMonths: v })} />
        </>
      ) : null}

      <Text style={[as.label, { marginTop: 4 }]}>Prezenty w dukatach</Text>
      <ToggleRow label="Na powitanie" hint="Nowe konto w aplikacji" value={f.welcomeEnabled} onChange={(v) => up({ welcomeEnabled: v })} />
      {f.welcomeEnabled ? <NumberField label="Dukaty na start" integer value={f.welcomePoints} onChange={(v) => up({ welcomePoints: v })} hint={`= ${zl(f.welcomePoints * f.valuePer100 / 100)}`} /> : null}
      <ToggleRow label="Urodziny" hint="W dniu urodzin, z życzeniami (klient podaje datę w portfelu)" value={f.birthdayEnabled} onChange={(v) => up({ birthdayEnabled: v })} />
      {f.birthdayEnabled ? <NumberField label="Dukaty na urodziny" integer value={f.birthdayPoints} onChange={(v) => up({ birthdayPoints: v })} hint={`= ${zl(f.birthdayPoints * f.valuePer100 / 100)}`} /> : null}
      <ToggleRow label="Polecenia" hint="Po pierwszej opłaconej wizycie poleconej osoby (najwyżej 10 nagród miesięcznie na osobę)" value={f.referralEnabled} onChange={(v) => up({ referralEnabled: v })} />
      {f.referralEnabled ? (
        <>
          <NumberField label="Dla polecającego" integer value={f.referralPoints} onChange={(v) => up({ referralPoints: v })} hint={`= ${zl(f.referralPoints * f.valuePer100 / 100)}`} />
          <NumberField label="Dla nowego klienta" integer value={f.referralFriendPoints} onChange={(v) => up({ referralFriendPoints: v })} hint={`= ${zl(f.referralFriendPoints * f.valuePer100 / 100)}`} />
        </>
      ) : null}
      <Btn label={busy ? 'Zapisuję…' : 'Zapisz zasady'} onPress={busy ? undefined : save} disabled={busy} />
      <Btn label="Przywróć zalecane" kind="link" onPress={() => setF({ ...DEFAULT_SETTINGS })} />
    </Card>
  );
}

function LoyaltyAdmin() {
  const [data, setData] = useState<AdminLoyalty | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => loadAdminLoyalty().then((d) => { setData(d); setError(null); }).catch((e) => setError((e as Error).message)), []);
  useEffect(() => { load(); }, [load]);
  const seen = useRef(false);
  useFocusEffect(useCallback(() => { if (seen.current) load(); seen.current = true; }, [load]));
  const st = data?.stats;
  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: 'Program lojalnościowy', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Text style={as.h1}>Dukaty i karta wizyt</Text>
        {error ? <Text style={{ color: A.danger }}>{error}</Text> : null}
        <RevenueCard />

        {data && st ? (
          <Card>
            <Text style={as.h2}>Dukaty w obiegu — Zapiecek</Text>
            <Text style={{ fontSize: 22, fontWeight: '800', color: A.text }}>{dukaty(st.outstanding)} = {zl(st.outstandingValue)}</Text>
            <Text style={as.hint}>Tyle rabatu klienci mogą jeszcze wykorzystać (najstarsze dukaty przepadają po {data.settings.validMonths} mies.).</Text>
            <Text style={as.body}>W tym miesiącu: {st.earnedMonth ? '+' : ''}{st.earnedMonth} zdobyte · {st.redeemedMonth ? '−' : ''}{st.redeemedMonth} wydane · {st.expiredMonth} przepadło</Text>
            <Text style={as.hint}>{st.members} {plural(st.members, 'osoba', 'osoby', 'osób')} w programie · {st.openCards} z pieczątkami · nagrody w miesiącu: {st.rewardsMonth}</Text>
            <Text style={as.hint}>Teraz: karta {data.cardSizeToday} wizyt{data.multiplierNow > 1 ? ` · dukaty ×${String(data.multiplierNow).replace('.', ',')}` : ''}</Text>
          </Card>
        ) : null}

        {data?.therapists.length ? (
          <Card>
            <Text style={as.h2}>Programy masażystów</Text>
            <Text style={as.hint}>Każdy masażysta ma osobny portfel dukatów i sam ustala zasady (Panel → „Moje dukaty”). Dukaty u masażysty płacą tylko za jego masaże.</Text>
            {data.therapists.map((t) => (
              <Pressable key={t.id} accessibilityRole="button" accessibilityLabel={`Program: ${t.name}`} onPress={() => router.push({ pathname: '/moje-dukaty', params: { id: t.id } })}
                style={{ borderTopWidth: 1, borderColor: A.line, paddingTop: 8, minHeight: 48, gap: 2 }}>
                <Text style={[as.body, { fontWeight: '700' }]}>{t.name} <Text style={{ color: t.enabled ? A.ok : A.muted, fontSize: 12 }}>· {t.enabled ? 'włączony' : 'wyłączony'}</Text></Text>
                <Text style={as.hint}>{t.enabled ? `${String(t.earnPerZloty).replace('.', ',')} dukata za 1 zł · 100 dukatów = ${zl(t.valuePer100)} · karta ${t.cardSize} wizyt · w obiegu ${dukaty(t.outstanding)}` : 'klienci nie zbierają dukatów za masaże tej osoby'}</Text>
              </Pressable>
            ))}
          </Card>
        ) : null}

        <Card>
          <Text style={as.h2}>Kampanie sezonowe</Text>
          <Text style={as.hint}>Martwy sezon? Daj więcej dukatów albo krótszą kartę. Zima pełna? Wróć do zwykłych zasad. Kampania sama się włącza i kończy.</Text>
          {data && !data.campaigns.length ? <Text style={as.hint}>Brak kampanii.</Text> : null}
          {data?.campaigns.map((c) => (
            <Pressable key={c.id} accessibilityRole="button" onPress={() => router.push({ pathname: '/admin/kampania', params: { id: c.id! } })}
              style={{ borderTopWidth: 1, borderColor: A.line, paddingTop: 8, gap: 2, minHeight: 48 }}>
              <Text style={[as.body, { fontWeight: '700' }]}>{c.title} <Text style={{ color: c.status === 'now' ? A.ok : A.muted, fontSize: 12 }}>· {STATUS_LABEL[c.status ?? 'off']}</Text></Text>
              <Text style={as.hint}>{campaignText(c)}</Text>
            </Pressable>
          ))}
          <Btn label="+ Nowa kampania" kind="secondary" onPress={() => router.push('/admin/kampania')} />
        </Card>

        <ClientSearch />
        {data ? <Settings initial={data.settings} onSaved={load} /> : null}
      </ScrollView>
    </View>
  );
}
