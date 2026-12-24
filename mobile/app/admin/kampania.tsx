// Kampania sezonowa: od–do, mnożnik dukatów (opcjonalnie tylko w wybrane dni i godziny), krótsza karta wizyt.
// Gotowe szablony: martwy sezon, happy hours w tygodniu, weekend. Po zapisie — propozycja powiadomienia do klientów.
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { A, as, BottomBar, Btn, Card, Field, Label, ModeBadge, OwnerGate, Pill, Row, Stepper, ToggleRow } from '@/src/admin-ui';
import {
  addDays, campaignError, campaignText, deleteCampaign, isoToday, loadAdminLoyalty, mult, parseDate, plDate, saveCampaign, WEEKDAYS, type Campaign,
} from '@/src/loyalty';
import { confirmAsk, notify } from '@/src/ui';

export default function CampaignScreen() {
  return <OwnerGate title="Kampania"><CampaignForm /></OwnerGate>;
}

const today = isoToday();
const endOfMonth = (iso: string, plus = 0) => { const [y, m] = iso.split('-').map(Number); return isoToday(new Date(y, m + plus, 0)); };
const empty = (): Campaign => ({ id: null, title: '', description: null, startsOn: today, endsOn: addDays(today, 30), multiplier: 2, weekdays: null,
  hourFrom: null, hourTo: null, stampsVisits: null, active: true });
const TEMPLATES: { key: string; label: string; make: () => Campaign }[] = [
  { key: 'dead', label: 'Martwy sezon', make: () => ({ ...empty(), title: 'Lato w Zapiecku', description: 'Latem nagradzamy podwójnie: więcej dukatów i krótsza karta wizyt.',
    startsOn: today, endsOn: endOfMonth(today, 2), multiplier: 2, stampsVisits: 5 }) },
  { key: 'week', label: 'Happy hours w tygodniu', make: () => ({ ...empty(), title: 'Spokojne popołudnia', description: 'Masaż albo sauna od poniedziałku do czwartku przed 16:00 — podwójne dukaty.',
    multiplier: 2, weekdays: [1, 2, 3, 4], hourFrom: 10, hourTo: 16 }) },
  { key: 'weekend', label: 'Weekend ×1,5', make: () => ({ ...empty(), title: 'Weekend z dukatami', description: 'W weekend za każdą złotówkę półtora dukata.',
    multiplier: 1.5, weekdays: [5, 6, 7], endsOn: endOfMonth(today) }) },
  { key: 'card', label: 'Krótsza karta', make: () => ({ ...empty(), title: 'Wizyta gratis po 5 opłaconych', description: 'Do końca miesiąca karta wizyt jest krótsza.',
    multiplier: 1, stampsVisits: 5, endsOn: endOfMonth(today) }) },
];

function DateField({ label, value, onChange }: { label: string; value: string; onChange: (iso: string) => void }) {
  const [text, setText] = useState(plDate(value));
  useEffect(() => setText(plDate(value)), [value]);
  return (
    <Field label={label} hint="DD.MM.RRRR" value={text} keyboardType="numbers-and-punctuation"
      onChangeText={(t) => { setText(t); const iso = parseDate(t); if (iso) onChange(iso); }} />
  );
}

function CampaignForm() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const [c, setC] = useState<Campaign>(empty());
  const [loaded, setLoaded] = useState(!id);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!id) return;
    loadAdminLoyalty().then((d) => { const x = d.campaigns.find((k) => k.id === id); if (x) setC(x); setLoaded(true); }).catch((e) => notify('Nie udało się wczytać', (e as Error).message));
  }, [id]);
  const up = (p: Partial<Campaign>) => setC((x) => ({ ...x, ...p }));
  const toggleDay = (d: number) => {
    const cur = c.weekdays ?? [];
    const next = cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d].sort();
    up({ weekdays: next.length && next.length < 7 ? next : null });
  };
  const err = campaignError(c);

  const save = async () => {
    if (err) return notify('Sprawdź kampanię', err);
    setBusy(true);
    try {
      await saveCampaign(c);
      const isNew = !c.id;
      if (isNew && c.active && c.endsOn >= today) {
        confirmAsk('Kampania zapisana ✓', 'Powiadomić klientów? Przygotuję gotową wiadomość — przeczytasz i wyślesz.', 'Przygotuj powiadomienie', () => {
          router.replace({ pathname: '/admin/push-nowa', params: {
            title: `🔥 ${c.title}`,
            body: `${c.description ? `${c.description} ` : ''}${campaignText(c)}. Dukaty zbierasz w aplikacji Zapiecek — zarezerwuj termin!`.slice(0, 240),
            route: '/portfel',
          } });
        }, () => router.back());
      } else {
        notify('Zapisano');
        router.back();
      }
    } catch (e) {
      notify('Nie udało się zapisać', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const remove = () => confirmAsk('Usunąć kampanię?', `${c.title}. Dukaty już przyznane zostają u klientów.`, 'Usuń', async () => {
    try { await deleteCampaign(c.id!); router.back(); } catch (e) { notify('Nie udało się', (e as Error).message); }
  });

  if (!loaded) return <View style={[as.screen, as.content]}><Stack.Screen options={{ title: 'Kampania', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} /><Text style={as.hint}>Wczytuję…</Text></View>;
  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: c.id ? 'Kampania' : 'Nowa kampania', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        {!c.id ? (
          <Card>
            <Label hint="Dotknij, a formularz wypełni się sam — potem zmień, co chcesz">Gotowe pomysły</Label>
            <View style={as.wrap}>{TEMPLATES.map((t) => <Pill key={t.key} label={t.label} onPress={() => setC(t.make())} />)}</View>
          </Card>
        ) : null}
        <Card>
          <Field label="Nazwa (widzą ją klienci)" value={c.title} onChangeText={(t) => up({ title: t })} max={60} placeholder="np. Lato w Zapiecku" />
          <Field label="Opis" hint="Opcjonalnie — jedno, dwa zdania" value={c.description ?? ''} onChangeText={(t) => up({ description: t })} max={300} multiline />
          <DateField label="Od" value={c.startsOn} onChange={(v) => up({ startsOn: v })} />
          <View style={as.wrap}>
            <Pill label="Od dziś" selected={c.startsOn === today} onPress={() => up({ startsOn: today })} />
            <Pill label="Od jutra" selected={c.startsOn === addDays(today, 1)} onPress={() => up({ startsOn: addDays(today, 1) })} />
          </View>
          <DateField label="Do (włącznie)" value={c.endsOn} onChange={(v) => up({ endsOn: v })} />
          <View style={as.wrap}>
            {[7, 14, 30, 90].map((n) => <Pill key={n} label={n === 90 ? '3 miesiące' : `${n} dni`} selected={c.endsOn === addDays(c.startsOn, n - 1)} onPress={() => up({ endsOn: addDays(c.startsOn, n - 1) })} />)}
            <Pill label="Do końca miesiąca" selected={c.endsOn === endOfMonth(c.startsOn)} onPress={() => up({ endsOn: endOfMonth(c.startsOn) })} />
          </View>
        </Card>
        <Card>
          <Label hint="Za każdą złotówkę wizyty w czasie kampanii">Mnożnik dukatów</Label>
          <View style={as.wrap}>{[1, 1.5, 2, 3].map((m) => <Pill key={m} label={m === 1 ? 'bez zmian' : mult(m)} selected={c.multiplier === m} onPress={() => up({ multiplier: m })} />)}</View>
          {c.multiplier > 1 ? (
            <>
              <Label hint="Nic nie zaznaczysz = codziennie">Tylko w dni</Label>
              <View style={as.wrap}>{WEEKDAYS.map((d, i) => <Pill key={d} label={d} selected={!!c.weekdays?.includes(i + 1)} onPress={() => toggleDay(i + 1)} />)}</View>
              <ToggleRow label="Tylko w godzinach" hint="Np. spokojne popołudnia 10–16 (liczy się godzina rozpoczęcia wizyty)" value={c.hourFrom != null}
                onChange={(v) => up(v ? { hourFrom: 10, hourTo: 16 } : { hourFrom: null, hourTo: null })} />
              {c.hourFrom != null && c.hourTo != null ? (
                <>
                  <Row right={<Stepper label="Od godziny" value={c.hourFrom} step={1} min={0} max={c.hourTo - 1} format={(v) => `${v}:00`} onChange={(v) => up({ hourFrom: v })} compact />}><Label>Od</Label></Row>
                  <Row right={<Stepper label="Do godziny" value={c.hourTo} step={1} min={c.hourFrom + 1} max={24} format={(v) => `${v}:00`} onChange={(v) => up({ hourTo: v })} compact />}><Label>Do</Label></Row>
                </>
              ) : null}
            </>
          ) : null}
        </Card>
        <Card>
          <ToggleRow label="Krótsza karta wizyt" hint="Np. 5 zamiast 7 — kto w tym czasie ma komplet, od razu dostaje nagrodę" value={c.stampsVisits != null}
            onChange={(v) => up({ stampsVisits: v ? 5 : null })} />
          {c.stampsVisits != null ? (
            <Row right={<Stepper label="Wizyt na karcie" value={c.stampsVisits} step={1} min={2} max={20} format={String} onChange={(v) => up({ stampsVisits: v })} compact />}>
              <Label hint={`Opłacone wizyty: ${c.stampsVisits}, następna gratis`}>Wizyt na karcie</Label>
            </Row>
          ) : null}
          <ToggleRow label="Kampania włączona" value={c.active} onChange={(v) => up({ active: v })} />
        </Card>
        <Card style={{ backgroundColor: A.accentSoft }}>
          <Text style={as.label}>Klienci zobaczą</Text>
          <Text style={[as.body, { fontWeight: '700' }]}>🔥 {c.title || 'Nazwa kampanii'}</Text>
          <Text style={as.hint}>{c.description ? `${c.description} · ` : ''}{campaignText(c)}</Text>
          {err ? <Text style={{ color: A.danger, fontSize: 13 }}>{err}</Text> : null}
        </Card>
        {c.id ? <Btn label="Usuń kampanię" kind="danger" onPress={remove} /> : null}
      </ScrollView>
      <BottomBar>
        <Btn label="Anuluj" kind="secondary" style={{ flex: 1 }} onPress={() => router.back()} />
        <Btn label={busy ? 'Zapisuję…' : 'Zapisz'} style={{ flex: 1 }} onPress={busy ? undefined : save} disabled={busy} />
      </BottomBar>
    </View>
  );
}
