// Panel → Formularz rezerwacji (0071, edycja na maxa W8): potwierdzenie zasad z własną treścią (osobno masaż i sauna /
// wydarzenia) i własne pytania przy rezerwacji masażu lub biletu: tekstowe albo do zaznaczenia, wymagane albo nie.
// Odpowiedzi klient wpisuje przy rezerwacji, a właściciel i masażysta widzą je w uwagach wizyty (Plan dnia).
import { router, Stack } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { A, as, BottomBar, Btn, Card, Field, Label, ModeBadge, OwnerGate, Pill, ToggleRow } from '@/src/admin-ui';
import { saveConfig, useConfig } from '@/src/app-config';
import { asksHealth, BOOKING_FORM_DEFAULTS, cleanQuestions, MAX_QUESTIONS, newQuestion, NO_HEALTH, QUESTION_KINDS, QUESTION_WHERE, type BookingForm, type Question } from '@/src/booking-form';
import { notify } from '@/src/ui';

export default function BookingFormScreen() {
  return <OwnerGate title="Formularz rezerwacji"><BookingFormAdmin /></OwnerGate>;
}

function BookingFormAdmin() {
  const cfg = useConfig();
  const [form, setForm] = useState<BookingForm>(() => cfg.bookingForm);
  const [busy, setBusy] = useState(false);
  const dirty = useRef(false);
  useEffect(() => { if (!dirty.current) setForm(cfg.bookingForm); }, [cfg.bookingForm]);
  const edit = (p: Partial<BookingForm>) => { dirty.current = true; setForm((cur) => ({ ...cur, ...p })); };
  const editQ = (id: string, p: Partial<Question>) => edit({ questions: form.questions.map((q) => (q.id === id ? { ...q, ...p } : q)) });
  const moveQ = (i: number, step: -1 | 1) => {
    const j = i + step;
    if (j < 0 || j >= form.questions.length) return;
    const list = [...form.questions];
    [list[i], list[j]] = [list[j], list[i]];
    edit({ questions: list });
  };
  const changed = JSON.stringify(form) !== JSON.stringify(cfg.bookingForm);

  const save = async () => {
    const { questions, error } = cleanQuestions(form.questions);
    if (error) return notify('Popraw pytania', error);
    if (form.massageHealthText.trim().length > 300 || form.eventHealthText.trim().length > 300) return notify('Potwierdzenie: najwyżej 300 znaków');
    // wyłączone potwierdzenie ma schowane pole, więc jego starej treści nie blokujemy: zapisze się tekst domyślny
    if ((form.massageHealthOn && asksHealth(form.massageHealthText)) || (form.eventHealthOn && asksHealth(form.eventHealthText))) return notify('Zmień treść potwierdzenia', NO_HEALTH);
    const own = (v: string) => (asksHealth(v) ? null : v.trim() || null);
    setBusy(true);
    try {
      await saveConfig('bookingForm', {
        massageHealthOn: form.massageHealthOn, massageHealthText: own(form.massageHealthText),
        eventHealthOn: form.eventHealthOn, eventHealthText: own(form.eventHealthText),
        questions,
      });
      dirty.current = false;
      notify('Zapisano', 'Nowy formularz działa od następnej rezerwacji.');
    } catch (e) {
      notify('Nie udało się zapisać', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: 'Formularz rezerwacji', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Text style={as.hint}>To, o co aplikacja pyta klienta tuż przed rezerwacją. Puste pole potwierdzenia = tekst domyślny. O zdrowie nie pytaj tutaj, tylko na miejscu.</Text>

        <Card>
          <ToggleRow label="Potwierdzenie zasad przy masażu" hint="Klient zaznacza je przed rezerwacją masażu i promocji z masażem" value={form.massageHealthOn} onChange={(massageHealthOn) => edit({ massageHealthOn })} />
          {form.massageHealthOn ? (
            <Field label="Treść potwierdzenia" placeholder={BOOKING_FORM_DEFAULTS.massageHealthText} placeholderTextColor={A.muted} value={form.massageHealthText === BOOKING_FORM_DEFAULTS.massageHealthText ? '' : form.massageHealthText}
              max={300} multiline onChangeText={(v) => edit({ massageHealthText: v })} />
          ) : null}
        </Card>
        <Card>
          <ToggleRow label="Potwierdzenie zasad przy wydarzeniach i saunie" hint="Przed biletem na wydarzenie i promocją z wieczorem w saunie" value={form.eventHealthOn} onChange={(eventHealthOn) => edit({ eventHealthOn })} />
          {form.eventHealthOn ? (
            <Field label="Treść potwierdzenia" placeholder={BOOKING_FORM_DEFAULTS.eventHealthText} placeholderTextColor={A.muted} value={form.eventHealthText === BOOKING_FORM_DEFAULTS.eventHealthText ? '' : form.eventHealthText}
              max={300} multiline onChangeText={(v) => edit({ eventHealthText: v })} />
          ) : null}
        </Card>

        <Card>
          <Text style={as.h2}>Własne pytania</Text>
          <Text style={as.hint}>Np. „Jaki zapach olejku lubisz?”, „Wolę ciszę w trakcie masażu”, „Zgadzam się na mocniejszy nacisk”. Odpowiedzi zobaczysz w uwagach wizyty w Planie dnia. Najwyżej {MAX_QUESTIONS}.</Text>
          {!form.questions.length ? <Text style={as.hint}>Jeszcze nie ma pytań — klient widzi tylko potwierdzenie zasad i pole na uwagi.</Text> : null}
          {form.questions.map((q, i) => (
            <View key={q.id} style={{ gap: 8, borderTopWidth: i ? 1 : 0, borderTopColor: A.line, paddingTop: i ? 12 : 0 }}>
              <Field label={`Pytanie ${i + 1}`} value={q.label} max={120} placeholder="Treść pytania" placeholderTextColor={A.muted} onChangeText={(label) => editQ(q.id, { label })} />
              <Label hint={QUESTION_KINDS.find((k) => k.key === q.kind)?.hint}>Rodzaj odpowiedzi</Label>
              <View style={as.wrap}>{QUESTION_KINDS.map((k) => <Pill key={k.key} label={k.label} selected={q.kind === k.key} onPress={() => editQ(q.id, { kind: k.key })} />)}</View>
              <Label>Gdzie pytać</Label>
              <View style={as.wrap}>{QUESTION_WHERE.map((w) => <Pill key={w.key} label={w.label} selected={q.where === w.key} onPress={() => editQ(q.id, { where: w.key })} />)}</View>
              <ToggleRow label="Wymagane" hint={q.kind === 'yesno' ? 'Bez zaznaczenia klient nie zarezerwuje' : 'Bez odpowiedzi klient nie zarezerwuje'} value={q.required} onChange={(required) => editQ(q.id, { required })} />
              <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                <Btn kind="link" label="▲" accessibilityLabel={`Pytanie ${i + 1} wyżej`} disabled={i === 0} onPress={() => moveQ(i, -1)} />
                <Btn kind="link" label="▼" accessibilityLabel={`Pytanie ${i + 1} niżej`} disabled={i === form.questions.length - 1} onPress={() => moveQ(i, 1)} />
                <View style={{ flex: 1 }} />
                <Btn kind="link" label="Usuń pytanie" onPress={() => edit({ questions: form.questions.filter((x) => x.id !== q.id) })} />
              </View>
            </View>
          ))}
          {form.questions.length < MAX_QUESTIONS ? <Btn label="+ Dodaj pytanie" kind="secondary" onPress={() => edit({ questions: [...form.questions, newQuestion(Date.now())] })} /> : null}
        </Card>
      </ScrollView>
      <BottomBar>
        <Btn label="Wróć" kind="secondary" onPress={() => router.back()} style={{ flex: 1 }} />
        <Btn label={busy ? 'Zapisuję…' : changed ? 'Zapisz formularz' : 'Zapisane'} onPress={busy || !changed ? undefined : save} disabled={busy || !changed} style={{ flex: 2 }} />
      </BottomBar>
    </View>
  );
}
