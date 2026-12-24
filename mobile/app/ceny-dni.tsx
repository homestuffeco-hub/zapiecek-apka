// "Ceny wg dnia" (0077): price rules such as weekend +20 zł, Mondays -10 %, holidays or evening hours.
// A therapist edits their own rules; the owner edits Zapiecek's or anybody's (?id= or the choice at the top).
// Matching and counting: src/price-rules.ts, reading and saving: src/price-rules-api.ts.
import { Stack, useFocusEffect, useLocalSearchParams, usePreventRemove } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { A, as, BottomBar, Btn, Card, Field, Label, ModeBadge, NumberField, Pill, ToggleRow } from '@/src/admin-ui';
import { isBookable, offersVariant, priceFor, therapistDoes, useCatalog, variantLabel, type Catalog, type Service, type Therapist, type Variant } from '@/src/catalog';
import { parseDate, plDate } from '@/src/settlement';
import { applyRule, describeRule, plZl, RULE_NAME_MAX, ruleProblem, warsawDay, WEEKDAYS, type PriceRule, type PriceRuleInput, type PriceRuleKind } from '@/src/price-rules';
import { deletePriceRule, loadPriceRules, names, savePriceRule, type PriceRulesView, type RuleScope } from '@/src/price-rules-api';
import { accountMissing, retry, useSession } from '@/src/session';
import { confirmAsk, notify } from '@/src/ui';

const ZAPIECEK = 'zapiecek';

export default function DayPricesScreen() {
  const s = useSession();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const problem = !s.ready ? 'Wczytuję…' : accountMissing(s) ? 'Brak połączenia. Nie udało się wczytać Twojego konta.' : !s.isOwner && !s.me?.therapistId ? 'Ceny wg dnia ustawiają masażyści i właściciel. Zaloguj się swoim kontem.' : null;
  if (problem) {
    return (
      <View style={[as.screen, as.content]}>
        <ScreenHeader title="Ceny wg dnia" />
        <Card><Text style={as.body}>{problem}</Text>{s.ready && s.error ? <Btn label="Spróbuj ponownie" onPress={() => { retry(); }} /> : null}</Card>
      </View>
    );
  }
  // the id is part of the key: a new ?id= on an already open screen must switch the person, or the rule would be saved for the previous one
  return <DayPrices key={s.isOwner ? `owner:${id ?? ''}` : 'therapist'} owner={s.isOwner} id={id} myId={s.me?.therapistId ?? null} />;
}

function ScreenHeader({ title }: { title: string }) {
  return <Stack.Screen options={{ title, headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />;
}

function DayPrices({ owner, id, myId }: { owner: boolean; id?: string; myId: string | null }) {
  const cat = useCatalog();
  const staff = cat.therapists.filter((t) => t.active || t.id === id);
  const [picked, setPicked] = useState<string>(owner ? id || ZAPIECEK : myId ?? '');
  const forZapiecek = owner && picked === ZAPIECEK;
  const scope = useMemo<RuleScope>(() => (forZapiecek ? ZAPIECEK : owner ? { id: picked } : {}), [forZapiecek, owner, picked]);
  const t = forZapiecek ? null : cat.therapists.find((x) => x.id === picked) ?? null;
  const [view, setView] = useState<PriceRulesView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [removing, setRemoving] = useState(false);

  // only the newest read counts: a slow answer for the previous person must not replace the current one
  const request = useRef(0);
  const load = useCallback(() => {
    const mine = ++request.current;
    setError(null);
    loadPriceRules(scope)
      .then((v) => { if (mine === request.current) setView(v); })
      .catch((e) => { if (mine === request.current) setError((e as Error).message); });
  }, [scope]);
  useFocusEffect(useCallback(() => { load(); return () => { request.current++; }; }, [load]));

  const pick = (next: string) => { if (removing || next === picked) return; setPicked(next); setView(null); setError(null); };
  const setRules = (rules: PriceRule[]) => { request.current++; setView((cur) => (cur ? { ...cur, rules } : cur)); };
  const remove = (r: PriceRule) => confirmAsk('Usunąć regułę?', `${r.name} (${describeRule(r)}). Umówione wizyty zachowają swoją cenę.`, 'Usuń regułę', async () => {
    setRemoving(true);
    try { setRules(await deletePriceRule(scope, r.id)); }
    catch (e) { notify('Nie udało się usunąć', (e as Error).message); } finally { setRemoving(false); }
  });

  const title = owner && !forZapiecek && t ? `Ceny wg dnia: ${t.name}` : 'Ceny wg dnia';
  if (draft) {
    return (
      <Editor start={draft} scope={scope} therapist={t} cat={cat} whose={owner ? (forZapiecek ? 'Zapiecek' : t?.name ?? '') : null}
        onClose={() => setDraft(null)} onSaved={(rules) => { setRules(rules); setDraft(null); }} />
    );
  }

  const canEdit = owner || view?.canEdit === true;
  const today = warsawDay(new Date());
  const zapiecekNow = (view?.zapiecek ?? []).filter((r) => !r.endsOn || r.endsOn >= today);
  return (
    <View style={as.screen}>
      <ScreenHeader title={title} />
      <ScrollView contentContainerStyle={as.content}>
        <ModeBadge />
        <Text accessibilityRole="header" style={as.h1}>{title}</Text>
        <Text style={as.body}>Reguła zmienia cenę masażu w wybrane dni, okresy albo godziny, np. weekend +20 zł. Bez reguł obowiązuje zwykła cena.</Text>
        {owner ? (
          <View style={as.wrap}>
            <Pill label="Zapiecek" selected={forZapiecek} onPress={() => pick(ZAPIECEK)} />
            {staff.map((x) => <Pill key={x.id} label={x.name} selected={x.id === picked} onPress={() => pick(x.id)} />)}
          </View>
        ) : null}
        <Text style={as.hint}>{forZapiecek ? 'Te reguły działają u wszystkich masażystów. Jeśli ktoś ma na ten sam termin własną regułę, liczy się jego.'
          : owner ? 'Reguły tej osoby mają pierwszeństwo przed regułami Zapiecka.' : 'Twoje reguły mają pierwszeństwo przed regułami Zapiecka.'}</Text>

        {error ? <Card><Text style={[as.body, { color: A.danger }]}>Nie udało się wczytać reguł. {error}</Text><Btn label="Spróbuj ponownie" kind="secondary" onPress={load} /></Card> : null}
        {!view && !error ? <Text style={as.hint}>Wczytuję…</Text> : null}
        {view ? (
          <>
            {!canEdit ? <Card><Text style={as.body}>Samodzielna zmiana oferty jest teraz wyłączona — napisz do właściciela Zapiecka.</Text></Card> : null}
            {!view.rules.length ? <Card><Text style={as.body}>{canEdit ? 'Nie ma jeszcze reguł. Dodaj pierwszą, np. „Weekend +20 zł”.' : 'Nie ma jeszcze reguł.'}</Text></Card> : null}
            {view.rules.map((r) => (
              <RuleCard key={r.id} rule={r} today={today}>
                {canEdit ? (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16 }}>
                    <Btn kind="link" label="Edytuj" accessibilityLabel={`Edytuj regułę ${r.name}`} disabled={removing} onPress={() => setDraft(toDraft(r))} />
                    <Btn kind="link" label="Usuń" accessibilityLabel={`Usuń regułę ${r.name}`} disabled={removing} onPress={() => remove(r)} />
                  </View>
                ) : null}
              </RuleCard>
            ))}
            {view.rules.length > 1 ? <Text style={as.hint}>Reguły się nie sumują. Gdy pasuje kilka, działa ta dla jednego czasu, potem dla jednego masażu, a na końcu ogólna. Reguła z datami wygrywa z regułą bez dat.</Text> : null}
            {canEdit ? <Btn label="Dodaj regułę" disabled={removing} onPress={() => setDraft(emptyDraft())} /> : null}
            {!forZapiecek && zapiecekNow.length ? (
              <>
                <Text accessibilityRole="header" style={[as.h2, { marginTop: 8 }]}>{owner ? 'Reguły Zapiecka (obowiązują, gdy ta osoba nie ma własnej)' : 'Reguły Zapiecka (obowiązują, gdy nie masz własnej)'}</Text>
                {zapiecekNow.map((r) => <RuleCard key={r.id} rule={r} today={today} />)}
              </>
            ) : null}
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

function RuleCard({ rule, today, children }: { rule: PriceRule; today: string; children?: React.ReactNode }) {
  const what = names(rule);
  // a massage hidden from the price list has no name here
  const scopeText = rule.serviceId || rule.variantId ? [what.service ?? 'masaż spoza obecnej oferty', what.variant].filter(Boolean).join(', ') : 'wszystkie masaże';
  const badge = !rule.active ? 'Wyłączona' : rule.endsOn && rule.endsOn < today ? 'Zakończona' : null;
  return (
    <Card style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
        <Text style={[as.body, { flex: 1, fontWeight: '700' }]}>{rule.name}</Text>
        {badge ? <View style={{ backgroundColor: A.line, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 3 }}><Text style={{ color: A.text, fontSize: 12, fontWeight: '700' }}>{badge}</Text></View> : null}
      </View>
      <Text style={as.body}>{describeRule(rule)}</Text>
      <Text style={as.hint}>{scopeText}</Text>
      {children}
    </Card>
  );
}

// ---------- editor ----------
// Dates and hours stay as typed text, so a half-typed or wrong value is reported instead of silently dropped.
type Draft = {
  id?: string; name: string; one: boolean; serviceId: string | null; variantId: string | null; cheaper: boolean; kind: PriceRuleKind; size: number;
  weekdays: number[]; period: boolean; from: string; to: string; hours: boolean; hourFrom: string; hourTo: string; active: boolean;
};
const emptyDraft = (): Draft => ({ name: '', one: false, serviceId: null, variantId: null, cheaper: false, kind: 'amount', size: 20, weekdays: [],
  period: false, from: '', to: '', hours: false, hourFrom: '', hourTo: '', active: true });
const toDraft = (r: PriceRule): Draft => ({ id: r.id, name: r.name, one: !!r.serviceId, serviceId: r.serviceId, variantId: r.variantId, cheaper: r.value < 0, kind: r.kind,
  size: Math.abs(r.value), weekdays: r.weekdays, period: !!(r.startsOn || r.endsOn), from: plDate(r.startsOn), to: plDate(r.endsOn),
  hours: !!(r.hourFrom || r.hourTo), hourFrom: r.hourFrom ?? '', hourTo: r.hourTo ?? '', active: r.active });

// "9", "9:00" and "9.00" -> "09:00"; anything else goes on unchanged and ruleProblem names the mistake
const toHm = (text: string) => { const m = /^(\d{1,2})(?:[:.](\d{2}))?$/.exec(text.trim()); return m ? `${m[1].padStart(2, '0')}:${m[2] ?? '00'}` : text.trim() || null; };
const toDay = (text: string) => parseDate(text) ?? (text.trim() || null);
const signed = (d: Draft) => (d.cheaper ? -1 : 1) * (Math.round(d.size * 100) / 100);
const toRule = (d: Draft): PriceRuleInput => ({
  ...(d.id ? { id: d.id } : {}), name: d.name.trim(), kind: d.kind, value: signed(d), serviceId: d.one ? d.serviceId : null, variantId: d.one ? d.variantId : null, weekdays: d.weekdays,
  startsOn: d.period ? toDay(d.from) : null, endsOn: d.period ? toDay(d.to) : null, hourFrom: d.hours ? toHm(d.hourFrom) : null, hourTo: d.hours ? toHm(d.hourTo) : null, active: d.active,
});
function draftProblem(d: Draft): string | null {
  if (d.one && !d.serviceId) return 'Wybierz masaż albo zaznacz „Wszystkie masaże”.';
  if (d.period && !d.from.trim() && !d.to.trim()) return 'Wpisz datę albo wyłącz „Tylko w okresie”.';
  if (d.hours && !d.hourFrom.trim() && !d.hourTo.trim()) return 'Wpisz godziny albo wyłącz „Tylko w godzinach”.';
  return ruleProblem(toRule(d));
}

/** Does this person do the massage? An inactive person has no "does" list to go by, so everything stays available. */
const does = (t: Therapist | null, s: Service) => !t?.active || (therapistDoes(t, s.id) && s.variants.some((v) => offersVariant(t, v)));

/** The massage shown in the example: the chosen one, otherwise the relaxing massage 60 min, otherwise the first one with a price. */
function sampleOf(d: Draft, services: Service[], variantsOf: (s: Service) => Variant[], t: Therapist | null): { service: Service; variant: Variant; base: number } | null {
  const all = services.filter((s) => (d.one ? s.id === d.serviceId : does(t, s)))
    .flatMap((service) => variantsOf(service).filter((v) => (d.one && d.variantId ? v.id === d.variantId : !t || offersVariant(t, v))).map((variant) => ({ service, variant, base: priceFor(t, variant) })))
    .filter((x): x is { service: Service; variant: Variant; base: number } => x.base != null);
  return (d.one ? null : all.find((x) => /relaks/i.test(x.service.name) && x.variant.minutes === 60)) ?? all[0] ?? null;
}

function Editor({ start, scope, therapist, cat, whose, onClose, onSaved }: {
  start: Draft; scope: RuleScope; therapist: Therapist | null; cat: Catalog; whose: string | null; onClose: () => void; onSaved: (rules: PriceRule[]) => void;
}) {
  const [d, setD] = useState(start);
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const up = (patch: Partial<Draft>) => setD((cur) => ({ ...cur, ...patch }));
  const dirty = JSON.stringify(d) !== JSON.stringify(start);
  const close = () => {
    if (busy) return;
    if (dirty) confirmAsk('Porzucić zmiany?', 'Reguła zostanie taka, jak przed zmianami.', 'Porzuć zmiany', onClose);
    else onClose();
  };
  // the system back button and the arrow in the header go back to the list, not out of the screen
  usePreventRemove(true, close);

  const providerId = scope === ZAPIECEK ? null : scope.id ?? therapist?.id ?? null;
  // for a therapist only what they do; the massage and length already saved in this rule always stay on the list
  const services = cat.services.filter((s) => ((isBookable(s) && does(therapist, s)) || (s.id === start.serviceId && !s.archived)) && (!s.providerId || s.providerId === providerId));
  const variantsOf = (s: Service) => s.variants.filter((v) => (!v.providerId || v.providerId === providerId) && (!therapist || offersVariant(therapist, v) || v.id === start.variantId));
  const service = services.find((s) => s.id === d.serviceId) ?? null;
  const problem = draftProblem(d);
  const sample = sampleOf(d, services, variantsOf, therapist);
  const firstDay = WEEKDAYS.find((w) => d.weekdays.includes(w.id));
  const sameDays = (days: number[]) => d.weekdays.length === days.length && days.every((x) => d.weekdays.includes(x));
  const setDays = (days: number[]) => up({ weekdays: sameDays(days) ? [] : days });
  const toggleDay = (day: number) => setD((cur) => ({ ...cur, weekdays: cur.weekdays.includes(day) ? cur.weekdays.filter((x) => x !== day) : [...cur.weekdays, day].sort((a, b) => a - b) }));

  const save = async () => {
    setTried(true);
    if (problem) return notify('Sprawdź regułę', problem);
    setBusy(true);
    try {
      const { rules } = await savePriceRule(scope, toRule(d));
      notify('Zapisano', 'Nowa cena dotyczy nowych rezerwacji. Umówione wizyty zostają bez zmian.');
      onSaved(rules);
    } catch (e) {
      notify('Nie udało się zapisać', (e as Error).message);
      setBusy(false);
    }
  };

  const title = d.id ? 'Zmień regułę' : 'Nowa reguła';
  return (
    <View style={as.screen}>
      <ScreenHeader title={title} />
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <Text accessibilityRole="header" style={as.h1}>{title}{whose ? `: ${whose}` : ''}</Text>
        <Card>
          <Field label="Nazwa" max={RULE_NAME_MAX} value={d.name} placeholder="np. Weekend" onChangeText={(name) => up({ name })} />
          <Label>Których masaży dotyczy</Label>
          <View style={as.wrap}>
            <Pill label="Wszystkie masaże" selected={!d.one} onPress={() => up({ one: false })} />
            <Pill label="Jeden masaż" selected={d.one} onPress={() => up({ one: true })} />
          </View>
          {d.one ? (
            <>
              <Label>Wybierz masaż</Label>
              <View style={as.wrap}>{services.map((s) => <Pill key={s.id} label={s.name} selected={s.id === d.serviceId} onPress={() => { if (s.id !== d.serviceId) up({ serviceId: s.id, variantId: null }); }} />)}</View>
              {!services.length ? <Text style={as.hint}>Nie ma jeszcze masaży w ofercie.</Text> : null}
              {d.serviceId && !service ? <Text style={as.hint}>Ta reguła dotyczy masażu spoza obecnej oferty. Możesz ją tak zostawić albo wybrać inny masaż.</Text> : null}
              {service ? (
                <>
                  <Label hint="Możesz zawęzić regułę do jednego czasu">Jeden czas</Label>
                  <View style={as.wrap}>
                    <Pill label="Każdy czas" selected={!d.variantId} onPress={() => up({ variantId: null })} />
                    {variantsOf(service).map((v) => <Pill key={v.id} label={variantLabel(v)} selected={v.id === d.variantId} onPress={() => up({ variantId: v.id })} />)}
                  </View>
                </>
              ) : null}
            </>
          ) : null}
        </Card>

        <Card>
          <Label>Jak zmienia cenę</Label>
          <View style={as.wrap}>
            <Pill label="Drożej" selected={!d.cheaper} onPress={() => up({ cheaper: false })} />
            <Pill label="Taniej" selected={d.cheaper} onPress={() => up({ cheaper: true })} />
          </View>
          <View style={as.wrap}>
            <Pill label="Kwota (zł)" selected={d.kind === 'amount'} onPress={() => up({ kind: 'amount' })} />
            <Pill label="Procent (%)" selected={d.kind === 'percent'} onPress={() => up({ kind: 'percent', size: Math.round(d.size) })} />
          </View>
          <NumberField label="O ile" hint={d.kind === 'percent' ? 'Nowa cena zaokrągla się do pełnych złotych' : undefined} value={d.size} integer={d.kind === 'percent'}
            suffix={d.kind === 'percent' ? '%' : 'zł'} onChange={(size) => up({ size })} />
        </Card>

        <Card>
          <Label hint="Nic nie zaznaczysz = każdy dzień">Dni tygodnia</Label>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>{WEEKDAYS.map((w) => <DayPill key={w.id} label={w.short} name={w.long} selected={d.weekdays.includes(w.id)} onPress={() => toggleDay(w.id)} />)}</View>
          <View style={as.wrap}>
            <Pill label="Weekend" selected={sameDays([6, 7])} onPress={() => setDays([6, 7])} />
            <Pill label="Dni robocze" selected={sameDays([1, 2, 3, 4, 5])} onPress={() => setDays([1, 2, 3, 4, 5])} />
          </View>
          <ToggleRow label="Tylko w okresie" hint="Np. święta albo wakacje" value={d.period} onChange={(period) => up({ period })} />
          {d.period ? (
            <>
              <Field label="Od (dzień)" hint="DD.MM.RRRR, puste = od zaraz" value={d.from} placeholder="24.12.2026" keyboardType="numbers-and-punctuation" onChangeText={(from) => up({ from })} />
              <Field label="Do (dzień, włącznie)" hint="DD.MM.RRRR, puste = bez końca" value={d.to} placeholder="26.12.2026" keyboardType="numbers-and-punctuation" onChangeText={(to) => up({ to })} />
            </>
          ) : null}
          <ToggleRow label="Tylko w godzinach" hint="Liczy się godzina rozpoczęcia masażu" value={d.hours} onChange={(hours) => up({ hours })} />
          {d.hours ? (
            <>
              <Field label="Od godziny" value={d.hourFrom} placeholder="18:00" maxLength={5} keyboardType="numbers-and-punctuation" onChangeText={(hourFrom) => up({ hourFrom })} />
              <Field label="Do godziny" hint="Masaż o tej godzinie ma już zwykłą cenę" value={d.hourTo} placeholder="22:00" maxLength={5} keyboardType="numbers-and-punctuation" onChangeText={(hourTo) => up({ hourTo })} />
            </>
          ) : null}
        </Card>

        <Card><ToggleRow label="Włączona" hint="Wyłączona reguła zostaje na liście, ale nie zmienia cen" value={d.active} onChange={(active) => up({ active })} /></Card>

        <Card style={{ backgroundColor: A.accentSoft }}>
          <Text style={as.label}>Tak zadziała</Text>
          {sample ? (
            <Text style={[as.body, { fontWeight: '700' }]}>
              Przykład: {sample.service.name}, {variantLabel(sample.variant)} {plZl(sample.base)} → {plZl(applyRule(sample.base, { kind: d.kind, value: signed(d) }))} ({firstDay?.long ?? 'każdy dzień'})
            </Text>
          ) : <Text style={as.body}>{d.one && !d.serviceId ? 'Wybierz masaż, a zobaczysz przykład ceny.' : 'Ten masaż nie ma jeszcze ceny. Reguła zadziała, gdy ją wpiszesz.'}</Text>}
          {!d.active ? <Text style={as.hint}>Reguła jest wyłączona, więc na razie ceny się nie zmienią.</Text> : null}
          {tried && problem ? <Text accessibilityLiveRegion="polite" style={{ color: A.danger, fontSize: 14, fontWeight: '700' }}>{problem}</Text> : null}
        </Card>
      </ScrollView>
      <BottomBar>
        <Btn label="Wróć" kind="secondary" disabled={busy} onPress={close} style={{ flex: 1 }} />
        <Btn label={busy ? 'Zapisuję…' : 'Zapisz'} disabled={busy} onPress={busy ? undefined : save} style={{ flex: 2 }} />
      </BottomBar>
    </View>
  );
}

// Like Pill, but the screen reader says the whole name of the day instead of "Pn". The seven share one row from 360 px up
// (no gap between touch areas, only between the drawn pills); with very large text they wrap.
function DayPill({ label, name, selected, onPress }: { label: string; name: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={name} accessibilityState={{ selected }} onPress={onPress} style={{ flexGrow: 1, minHeight: 48, minWidth: 42, paddingHorizontal: 2, justifyContent: 'center' }}>
      <View style={[as.pill, { alignItems: 'center', paddingHorizontal: 4 },selected && { backgroundColor: A.accent, borderColor: A.accent }]}>
        <Text style={[as.pillText, selected && { color: A.card }]}>{label}</Text>
      </View>
    </Pressable>
  );
}
