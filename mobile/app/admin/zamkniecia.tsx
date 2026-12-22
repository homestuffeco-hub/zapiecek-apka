// Panel → Zamknięcia i święta (0073): przerwa całego obiektu, gabinetów masażu albo sauny z komunikatem dla klientów.
// Klient widzi komunikat na Starcie, w Wydarzeniach i przy wyborze dnia masażu; rezerwacje w tym czasie blokuje baza.
import { Stack } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { A, as, BottomBar, Btn, Card, Field, Label, ModeBadge, OwnerGate, Pill } from '@/src/admin-ui';
import { CLOSURE_SCOPES, closureDays, deleteClosure, describeClosure, isClosureConflict, loadClosuresAdmin, MESSAGE_MAX, NOTE_MAX, saveClosure, scopeLabel,
  type Closure, type ClosureInput, type ClosureScope } from '@/src/closures';
import { isoDate } from '@/src/slots';
import { fmtPlDate, parsePlDate } from '@/src/time-off';
import { confirmAsk, notify } from '@/src/ui';

export default function ClosuresScreen() {
  return <OwnerGate title="Zamknięcia i święta"><Closures /></OwnerGate>;
}

type Draft = { id?: string; scope: ClosureScope; from: string; to: string; message: string; note: string };
const blank = (): Draft => ({ scope: 'all', from: '', to: '', message: '', note: '' });
// dzień z bazy (RRRR-MM-DD) → pole „24.12.2026”
const plDay = (day: string) => { const [y, m, d] = day.split('-').map(Number); return fmtPlDate(new Date(y, m - 1, d)); };
const draftOf = (c: Closure): Draft => {
  const { first, last } = closureDays(c);
  return { id: c.id, scope: c.scope, from: plDay(first), to: plDay(last), message: c.message, note: c.note ?? '' };
};

function Closures() {
  const [list, setList] = useState<Closure[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [d, setD] = useState<Draft>(blank());
  const [busy, setBusy] = useState(false);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const formY = useRef(0);
  // numer ostatniego odczytu: starsza odpowiedź (albo po wyjściu z ekranu) nie nadpisze nowszej
  const seq = useRef(0);
  const load = useCallback(() => {
    const n = ++seq.current;
    setError(null);
    loadClosuresAdmin().then((l) => { if (n === seq.current) setList(l); }).catch((e) => { if (n === seq.current) setError((e as Error).message); });
  }, []);
  useEffect(() => { load(); return () => { seq.current++; }; }, [load]);
  const upd = (patch: Partial<Draft>) => setD((cur) => ({ ...cur, ...patch }));

  const send = async (input: ClosureInput) => {
    setBusy(true);
    let conflict: Error | null = null;
    try {
      await saveClosure(input);
      setD(blank());
      notify('Zapisano', input.id ? 'Klienci już widzą zmianę.' : 'Klienci zobaczą komunikat, a rezerwacje w tym czasie są zablokowane.');
      load();
    } catch (e) {
      if (isClosureConflict(e)) conflict = e as Error;
      else notify('Nie udało się zapisać', (e as Error).message);
    } finally {
      setBusy(false);
    }
    // baza odmówiła, bo w terminie są rezerwacje: pytamy i ponawiamy z potwierdzeniem (po zdjęciu „Zapisuję…”)
    if (conflict) confirmAsk('Zapisać mimo rezerwacji?', conflict.message, 'Zapisz mimo to', () => { send({ ...input, force: true }); });
  };
  const save = () => {
    const from = parsePlDate(d.from);
    if (!from) return notify('Sprawdź daty', 'Wpisz dzień początku, np. 24.12.2026.');
    const to = d.to.trim() ? parsePlDate(d.to) : from;
    if (!to) return notify('Sprawdź daty', 'Wpisz dzień końca, np. 26.12.2026 (albo zostaw puste = ten sam dzień).');
    send({ ...(d.id ? { id: d.id } : {}), scope: d.scope, firstDay: isoDate(from), lastDay: isoDate(to), message: d.message, note: d.note });
  };
  const edit = (c: Closure) => {
    setD(draftOf(c));
    // formularz jest pod listą — przewijamy do niego, żeby było widać, co się edytuje
    setTimeout(() => scroll.current?.scrollTo({ y: Math.max(0, formY.current - 12), animated: true }), 50);
  };
  // baza oddaje też zamknięcia z ostatnich 30 dni: minionych nie da się już edytować (baza odmawia „To zamknięcie już minęło.”), tylko usunąć
  const now = Date.now();
  const isPast = (c: Closure) => Date.parse(c.end) <= now;
  const remove = (c: Closure) => confirmAsk('Usunąć zamknięcie?', `${scopeLabel(c.scope)} · ${describeClosure(c)}. ${isPast(c) ? 'To zamknięcie już minęło — zniknie z listy.' : 'Klienci znowu będą mogli rezerwować ten termin.'}`, 'Zatwierdź usunięcie', async () => {
    setBusy(true);
    try {
      await deleteClosure(c.id);
      setD((cur) => (cur.id === c.id ? blank() : cur));
      notify('Usunięto');
      load();
    } catch (e) {
      notify('Nie udało się usunąć', (e as Error).message);
    } finally {
      setBusy(false);
    }
  });

  const scopeHint = CLOSURE_SCOPES.find((s) => s.id === d.scope)?.hint;
  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: 'Zamknięcia i święta', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView ref={scroll} contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Text style={as.h1} accessibilityRole="header">Zamknięcia i święta</Text>
        <Text style={as.hint}>Święta, remont, urlop — klienci zobaczą komunikat na stronie startowej i przy wyborze terminu, a rezerwacje w tym czasie będą zablokowane.</Text>

        {error ? (
          <Card>
            <Text style={[as.body, { color: A.danger }]}>{error}</Text>
            <Btn label="Spróbuj ponownie" kind="secondary" onPress={load} />
          </Card>
        ) : null}
        {!list && !error ? <Text style={as.hint}>Wczytuję…</Text> : null}
        {list && !list.length ? (
          <Card><Text style={as.body}>Nie masz zaplanowanych zamknięć. Dodaj np. święta albo remont — klienci zobaczą komunikat i nie zarezerwują tego terminu.</Text></Card>
        ) : null}
        {(list ?? []).map((c) => {
          const past = isPast(c);
          const muted = past ? { color: A.muted } : null;
          return (
            <Card key={c.id} style={d.id === c.id ? { borderColor: A.accent } : undefined}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <View style={[as.pill, !past && { backgroundColor: A.accentSoft, borderColor: A.accentSoft }]}><Text style={[as.pillText, muted]}>{scopeLabel(c.scope)}</Text></View>
                <Text style={[as.body, { fontWeight: '800' }, muted]}>{describeClosure(c)}</Text>
                {past ? <Text style={as.hint}>minęło</Text> : null}
              </View>
              <Text style={[as.body, muted]}>{c.message.trim() ? `„${c.message.trim()}”` : 'Bez własnego komunikatu — klienci zobaczą zwykłą informację o zamknięciu.'}</Text>
              {c.note ? <Text style={as.hint}>Notatka: {c.note}</Text> : null}
              <View style={{ flexDirection: 'row', gap: 14 }}>
                {past ? null : <Btn kind="link" label="Edytuj" accessibilityLabel={`Edytuj zamknięcie ${describeClosure(c)}`} disabled={busy} onPress={() => edit(c)} />}
                <Btn kind="link" label="Usuń" accessibilityLabel={`Usuń zamknięcie ${describeClosure(c)}`} disabled={busy} onPress={() => remove(c)} />
              </View>
            </Card>
          );
        })}

        <View onLayout={(e) => { formY.current = e.nativeEvent.layout.y; }}>
          <Card>
            <Text style={as.h2}>{d.id ? 'Edycja zamknięcia' : 'Nowe zamknięcie'}</Text>
            <Label hint={scopeHint}>Czego dotyczy</Label>
            <View style={as.wrap}>
              {CLOSURE_SCOPES.map((s) => <Pill key={s.id} label={s.label} selected={s.id === d.scope} onPress={() => upd({ scope: s.id })} />)}
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Field label="Od (dzień)" value={d.from} placeholder="24.12.2026" placeholderTextColor={A.muted} keyboardType="numbers-and-punctuation" onChangeText={(v) => upd({ from: v })} />
              </View>
              <View style={{ flex: 1 }}>
                <Field label="Do (dzień, włącznie)" hint="Puste = jeden dzień" value={d.to} placeholder="26.12.2026" placeholderTextColor={A.muted} keyboardType="numbers-and-punctuation" onChangeText={(v) => upd({ to: v })} />
              </View>
            </View>
            <Field label="Komunikat dla klientów" hint="Zostaw puste, a klienci zobaczą zwykłą informację o zamknięciu." value={d.message} max={MESSAGE_MAX} multiline
              placeholder="np. Wesołych Świąt! Wracamy 27 grudnia." placeholderTextColor={A.muted} onChangeText={(v) => upd({ message: v })} />
            <Field label="Notatka dla Ciebie" hint="Widzisz ją tylko Ty" value={d.note} max={NOTE_MAX} placeholder="np. remont pieca" placeholderTextColor={A.muted} onChangeText={(v) => upd({ note: v })} />
          </Card>
        </View>
      </ScrollView>
      <BottomBar>
        {d.id ? <Btn label="Anuluj edycję" kind="secondary" style={{ flex: 1 }} disabled={busy} onPress={() => setD(blank())} /> : null}
        <Btn label={busy ? 'Zapisuję…' : 'Zapisz'} style={{ flex: 2 }} disabled={busy} onPress={busy ? undefined : save} />
      </BottomBar>
    </View>
  );
}
