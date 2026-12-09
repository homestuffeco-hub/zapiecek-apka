// Program lojalnościowy (Panel): utarg, dukaty w obiegu, kampanie sezonowe, zasady programu (wszystkie liczby ustawia właściciel),
// portfel wybranego klienta (korekta dukatów i pieczątek).
import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { A, as, Btn, Card, Field, Label, ModeBadge, OwnerGate, Pill, Row, Stepper, ToggleRow } from '@/src/admin-ui';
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
  const load = useCallback(() => { const [f, t] = rangeDates(range); loadRevenue(f, t).then((r) => { setRev(r); setError(null); }).catch((e) => setError((e as Error).message)); }, [range]);
  useEffect(() => { load(); }, [load]);
  const seen = useRef(false);
  useFocusEffect(useCallback(() => { if (seen.current) load(); seen.current = true; }, [load]));
  return (
    <Card>
      <Text style={as.h2}>Utarg</Text>
      <View style={as.wrap}>{(Object.keys(RANGE_LABEL) as Range[]).map((r) => <Pill key={r} label={RANGE_LABEL[r]} selected={range === r} onPress={() => setRange(r)} />)}</View>
      {error ? <Text style={{ color: A.danger }}>{error}</Text> : null}
      {rev ? (
        <>
          <Text style={{ fontSize: 28, fontWeight: '800', color: A.text }}>{zl(rev.total)}</Text>
          <Text style={as.hint}>{rev.count} {plural(rev.count, 'rozliczona wizyta', 'rozliczone wizyty', 'rozliczonych wizyt')} (kwoty zapłacone na miejscu)</Text>
          <Text style={as.body}>{METHODS.filter((m) => rev.byMethod[m] > 0).map((m) => `${METHOD_LABEL[m]} ${zl(rev.byMethod[m])}`).join(' · ') || '—'}</Text>
          <Text style={as.hint}>Masaże {zl(rev.byKind.masaz)} · sauna {zl(rev.byKind.sauna)} · wydarzenia {zl(rev.byKind.wydarzenie)}</Text>
          {rev.therapists?.length ? <Text style={as.hint}>Masażyści: {rev.therapists.map((t) => `${t.name} ${zl(t.total)} (${t.count})`).join(' · ')}</Text> : null}
          <Text style={as.hint}>Sprzedane bony {zl(rev.vouchersSold)} · karnety {zl(rev.passesSold)} · rabat z dukatów {zl(rev.dukatyRedeemed)}</Text>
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
      <Row right={<Stepper label="Dukaty za 1 zł" value={f.earnPerZloty} step={0.5} min={0.5} max={5} format={(v) => String(v).replace('.', ',')} onChange={(v) => up({ earnPerZloty: v })} compact />}>
        <Label hint="Ile dukatów za każdą zapłaconą złotówkę">Za 1 zł</Label>
      </Row>
      <Row right={<Stepper label="Wartość 100 dukatów" value={f.valuePer100} step={1} min={1} max={50} format={(v) => `${v} zł`} onChange={(v) => up({ valuePer100: v })} compact />}>
        <Label hint={`Czyli ${f.valuePer100}% wartości wydanej kwoty wraca do klienta`}>100 dukatów =</Label>
      </Row>
      <Row right={<Stepper label="Najmniej do wymiany" value={f.minRedeem} step={50} min={50} max={2000} format={pts} onChange={(v) => up({ minRedeem: v })} compact />}>
        <Label hint="Mniejszej liczby nie da się wydać naraz">Wymiana od</Label>
      </Row>
      <Row right={<Stepper label="Część ceny" value={f.maxRedeemPercent} step={10} min={10} max={100} format={(v) => `${v}%`} onChange={(v) => up({ maxRedeemPercent: v })} compact />}>
        <Label hint="Ile ceny wizyty klient może zapłacić dukatami">Najwyżej</Label>
      </Row>
      <Row right={<Stepper label="Ważność" value={f.validMonths} step={3} min={3} max={36} format={(v) => `${v} mies.`} onChange={(v) => up({ validMonths: v })} compact />}>
        <Label hint="Potem dukaty przepadają (przypomnienie 30 dni wcześniej)">Ważność</Label>
      </Row>

      <ToggleRow label="Karta wizyt" hint="Pieczątka za każdą opłaconą wizytę, komplet = bon nagroda w Moich bonach." value={f.stampsEnabled} onChange={(v) => up({ stampsEnabled: v })} />
      {f.stampsEnabled ? (
        <>
          <Row right={<Stepper label="Wizyt na karcie" value={f.stampsVisits} step={1} min={2} max={20} format={String} onChange={(v) => up({ stampsVisits: v })} compact />}>
            <Label hint={`${f.stampsVisits - 1} opłaconych wizyt, ${f.stampsVisits}. gratis (kampania może to zmienić na sezon)`}>Wizyt na karcie</Label>
          </Row>
          <Text style={as.label}>Co się liczy</Text>
          <View style={as.wrap}>{(Object.keys(KIND_LABEL) as VisitKind[]).map((k) => <Pill key={k} label={KIND_LABEL[k]} selected={f.stampKinds.includes(k)} onPress={() => toggleKind(k)} />)}</View>
          <Field label="Nazwa nagrody" value={f.rewardTitle} onChangeText={(t) => up({ rewardTitle: t })} max={60} />
          <Row right={<Stepper label="Wartość nagrody" value={f.rewardValue} step={10} min={10} max={1000} format={(v) => `${v} zł`} onChange={(v) => up({ rewardValue: v })} compact />}>
            <Label hint="Bon na kwotę — opłaca wizytę do tej wartości">Wartość nagrody</Label>
          </Row>
          <Row right={<Stepper label="Ważność nagrody" value={f.rewardValidMonths} step={1} min={1} max={12} format={(v) => `${v} mies.`} onChange={(v) => up({ rewardValidMonths: v })} compact />}>
            <Label>Nagroda ważna</Label>
          </Row>
        </>
      ) : null}

      <Text style={[as.label, { marginTop: 4 }]}>Prezenty w dukatach</Text>
      <ToggleRow label="Na powitanie" hint="Nowe konto w aplikacji" value={f.welcomeEnabled} onChange={(v) => up({ welcomeEnabled: v })} />
      {f.welcomeEnabled ? <Row right={<Stepper label="Powitanie" value={f.welcomePoints} step={10} min={0} max={500} format={pts} onChange={(v) => up({ welcomePoints: v })} compact />}><Label hint={`= ${zl(f.welcomePoints * f.valuePer100 / 100)}`}>Dukaty na start</Label></Row> : null}
      <ToggleRow label="Urodziny" hint="W dniu urodzin, z życzeniami (klient podaje datę w portfelu)" value={f.birthdayEnabled} onChange={(v) => up({ birthdayEnabled: v })} />
      {f.birthdayEnabled ? <Row right={<Stepper label="Urodziny" value={f.birthdayPoints} step={10} min={0} max={1000} format={pts} onChange={(v) => up({ birthdayPoints: v })} compact />}><Label hint={`= ${zl(f.birthdayPoints * f.valuePer100 / 100)}`}>Dukaty na urodziny</Label></Row> : null}
      <ToggleRow label="Polecenia" hint="Po pierwszej opłaconej wizycie poleconej osoby (najwyżej 10 nagród miesięcznie na osobę)" value={f.referralEnabled} onChange={(v) => up({ referralEnabled: v })} />
      {f.referralEnabled ? (
        <>
          <Row right={<Stepper label="Dla polecającego" value={f.referralPoints} step={10} min={0} max={1000} format={pts} onChange={(v) => up({ referralPoints: v })} compact />}><Label hint={`= ${zl(f.referralPoints * f.valuePer100 / 100)}`}>Dla polecającego</Label></Row>
          <Row right={<Stepper label="Dla nowego klienta" value={f.referralFriendPoints} step={10} min={0} max={1000} format={pts} onChange={(v) => up({ referralFriendPoints: v })} compact />}><Label hint={`= ${zl(f.referralFriendPoints * f.valuePer100 / 100)}`}>Dla nowego klienta</Label></Row>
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
