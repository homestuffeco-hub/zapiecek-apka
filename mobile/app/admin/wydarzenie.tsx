import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Linking, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { A, as, Btn, Card, Field, Label, ModeBadge, OwnerGate, Pill, Row, Stepper, BottomBar, ToggleRow } from '@/src/admin-ui';
import type { ApiError } from '@/src/backend';
import { cancelledOutcome, cancelQuestion, movedOutcome, moveQuestion, osob, type EventContact, type EventOutcome } from '@/src/event-people';
import { eventTypes } from '@/src/event-types';
import { moneyFromText } from '@/src/number-text';
import { PhotoEditor } from '@/src/photo-editor';
import { cleanUnusedPhotos } from '@/src/photos';
import { GuestsCard } from '@/src/guests';
import { eventStatusLabel, getSaunaState, hoursText, isRentalConflict, reloadOwnerEvents, saunaAdmin, useSauna, type EventDraft, type SaunaEvent } from '@/src/sauna';
import { dayLabel, dayOf, formatTime, isoDate, nextDays, timeRange } from '@/src/slots';
import { confirmAsk, notify } from '@/src/ui';

type Form = { typeId: string; title: string; description: string; day: string; startMin: number; durationMin: number; capacity: number; price: string; photos: string[]; hideSeats: boolean };
type TypeDefaults = { minutes: number; price: number | null; text: string; photos: string[] };
// domyślne wartości rodzaju: czas (zaokrąglony do pół godziny), cena, opis i zdjęcia. To, co właściciel wpisał sam, zostaje;
// to, co podpowiedział poprzedni rodzaj (prev), zmienia się na podpowiedzi nowego.
const durationOf = (d: TypeDefaults) => Math.min(Math.max(Math.round(d.minutes / 30) * 30, 30), 12 * 60);
const priceOf = (d?: TypeDefaults) => (d?.price == null ? '' : String(d.price));
const withDefaults = (f: Form, typeId: string, d: TypeDefaults, prev?: TypeDefaults): Form => ({
  ...f, typeId, durationMin: durationOf(d),
  price: !f.price.trim() || f.price === priceOf(prev) ? priceOf(d) : f.price,
  description: !f.description.trim() || f.description === prev?.text ? d.text : f.description,
  photos: !f.photos.length || f.photos.join() === prev?.photos.join() ? d.photos : f.photos,
});
const toHHMM = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const fmtDur = (m: number) => (m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`);
const DAY_CHOICES = 120;

function fromEvent(e: SaunaEvent): Form {
  return {
    typeId: e.typeId, title: e.title, description: e.description, day: isoDate(e.start),
    startMin: e.start.getHours() * 60 + e.start.getMinutes(), durationMin: Math.round((+e.end - +e.start) / 60_000),
    capacity: e.capacity, price: e.price == null ? '' : String(e.price), photos: e.photos, hideSeats: e.hideSeats,
  };
}
function blank(typeId: string): Form {
  const t = new Date();
  const sat = new Date(t.getFullYear(), t.getMonth(), t.getDate() + (((6 - t.getDay() + 7) % 7) || 7)); // najbliższa sobota
  return { typeId, title: '', description: '', day: isoDate(sat), startMin: 19 * 60, durationMin: 240, capacity: 20, price: '', photos: [], hideSeats: true };
}
function toDraft(f: Form, id: string | null): EventDraft | string {
  const title = f.title.trim();
  if (!f.typeId) return 'Wybierz rodzaj wydarzenia.';
  if (!title) return 'Wpisz nazwę wydarzenia.';
  if (title.length > 80) return 'Nazwa może mieć najwyżej 80 znaków.';
  const price = moneyFromText(f.price);
  if (price != null && (!Number.isFinite(price) || price < 0)) return 'Wpisz cenę w złotych, np. 120 (puste = do ustalenia, 0 = bezpłatne).';
  const d = dayOf(f.day).date;
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, f.startMin);
  return { id, typeId: f.typeId, title, description: f.description.trim(), start, end: new Date(+start + f.durationMin * 60_000), capacity: f.capacity, price, photos: f.photos, hideSeats: f.hideSeats };
}

export default function AdminEventEditScreen() {
  return <OwnerGate title="Wydarzenie"><AdminEventEdit /></OwnerGate>;
}

// inne wydarzenie (np. świeża kopia po „Powiel”) = formularz od nowa
function AdminEventEdit() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <EventForm key={id ?? 'new'} id={id} />;
}

function CallList({ toCall, note }: { toCall: EventContact[]; note?: string }) {
  return (
    <Card>
      <Text accessibilityRole="header" style={as.h2}>Do obdzwonienia</Text>
      {note ? <Text style={as.hint}>{note}</Text> : null}
      {toCall.map((g, i) => (
        <View key={i} style={{ gap: 6, borderTopWidth: i ? 1 : 0, borderColor: A.line, paddingTop: i ? 10 : 0 }}>
          <Text style={[as.body, { fontWeight: '700' }]}>{g.name} · {osob(g.seats)}</Text>
          {g.phone ? <Btn kind="secondary" label={`Zadzwoń: ${g.phone}`} onPress={() => Linking.openURL(`tel:${g.phone!.replace(/\s/g, '')}`)} />
            : <Text style={as.hint}>Bez numeru telefonu</Text>}
        </View>
      ))}
    </Card>
  );
}

// Odwołane wydarzenie, którego termin jeszcze nie minął: do kogo zadzwonić, widać tu zawsze, także po zamknięciu aplikacji
// i po odwołaniu, na które nie doszła odpowiedź. Baza pamięta, kogo odwołano razem z wydarzeniem (0088).
function CancelledCalls({ id }: { id: string }) {
  const [toCall, setToCall] = useState<EventContact[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    let gone = false;
    saunaAdmin.eventContacts(id).then((p) => { if (!gone) { setError(null); setToCall(p?.toCall ?? []); } }, (e) => { if (!gone) setError((e as Error).message); });
    return () => { gone = true; };
  }, [id, turn]);
  if (toCall?.length) return <CallList toCall={toCall} note="Powiadomienie w telefonie do tych osób nie dotrze albo przyjdzie za późno." />;
  return error ? (
    <Card>
      <Text style={[as.body, { color: A.danger }]}>Nie udało się wczytać, do kogo zadzwonić. {error}</Text>
      <Btn kind="secondary" label="Spróbuj ponownie" onPress={() => setTurn((n) => n + 1)} />
    </Card>
  ) : null;
}

// Zostaje na ekranie, dopóki właściciel nie dotknie „Gotowe”: zdąży zadzwonić do każdego z listy.
function Outcome({ header, o }: { header: React.ReactNode; o: EventOutcome }) {
  return (
    <View style={as.screen}>
      {header}
      <ScrollView contentContainerStyle={as.content}>
        <Card>
          <Text accessibilityRole="header" style={as.h1}>{o.title}</Text>
          {o.lines.map((l) => <Text key={l} style={as.body}>{l}</Text>)}
        </Card>
        {o.toCall.length ? <CallList toCall={o.toCall} /> : null}
      </ScrollView>
      <BottomBar><Btn label="Gotowe" onPress={() => router.back()} style={{ flex: 1 }} /></BottomBar>
    </View>
  );
}

const sameTerm = (a: { start: Date; end: Date }, b: { start: Date; end: Date }) => +a.start === +b.start && +a.end === +b.end;

function EventForm({ id }: { id?: string }) {
  const { ownerEvents, types, sauna } = useSauna();
  const isNew = !id || id === 'new';
  const existing = isNew ? null : ownerEvents.find((e) => e.id === id) ?? null;
  useEffect(() => { if (!isNew && !getSaunaState().ownerEvents.some((e) => e.id === id)) reloadOwnerEvents().catch(() => {}); }, [id, isNew]);
  const [form, setForm] = useState<Form | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [outcome, setOutcome] = useState<EventOutcome | null>(null); // po zmianie terminu i odwołaniu: kto dostał wiadomość, do kogo zadzwonić
  const [removing, setRemoving] = useState(false);
  const removeLock = useRef(false); // dwa szybkie dotknięcia: drugie przychodzi, zanim przycisk zgaśnie
  const [unsure, setUnsure] = useState<'Odwołaj' | 'Usuń' | null>(null); // sieć padła w trakcie odwołania: nie wiemy, czy baza zapisała
  const lost = useRef<{ draft: EventDraft; then: EventOutcome | null } | null>(null); // zapis, na który nie doszła odpowiedź
  const [defaults, setDefaults] = useState<Record<string, TypeDefaults>>({});
  useEffect(() => {
    if (!isNew) return;
    eventTypes.list().then((l) => setDefaults(Object.fromEntries(l.map((t) => [t.id, { minutes: t.minutes, price: t.price, text: t.description || t.short, photos: t.photos }])))).catch(() => {});
  }, [isNew, types]);
  useEffect(() => {
    if (form) return;
    if (existing) setForm(fromEvent(existing));
    else if (isNew && types.length) setForm(blank(types[0].id));
  }, [existing, isNew, types, form]);
  // nowe wydarzenie, jeszcze nic nie wpisane: podpowiedzi z pierwszego rodzaju (czas, cena, opis)
  const formReady = !!form;
  useEffect(() => {
    if (!isNew || !form || form.title || form.description || form.price) return;
    const dflt = defaults[form.typeId];
    if (dflt) setForm(withDefaults(form, form.typeId, dflt));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaults, formReady]);

  const title = isNew ? 'Nowe wydarzenie' : 'Wydarzenie';
  const header = <Stack.Screen options={{ title, headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />;
  if (outcome) return <Outcome header={header} o={outcome} />;
  if (!form) {
    return <View style={[as.screen, as.content]}>{header}<Text style={as.hint}>{isNew && !types.length ? 'Wczytuję rodzaje wydarzeń…' : 'Wczytuję…'}</Text></View>;
  }

  const set = (patch: Partial<Form>) => setForm((cur) => (cur ? { ...cur, ...patch } : cur));
  // nowe wydarzenie: rodzaj podpowiada domyślny czas, cenę i opis (0045); to, co już wpisałeś, zostaje
  const pickType = (typeId: string) => {
    const dflt = defaults[typeId];
    if (isNew && dflt) setForm(withDefaults(form, typeId, dflt, defaults[form.typeId]));
    else set({ typeId });
  };
  const editable = !existing || (existing.status !== 'cancelled' && existing.status !== 'past');
  const draft = toDraft(form, existing?.id ?? null);
  const startDate = typeof draft === 'string' ? null : draft.start;
  const endDate = typeof draft === 'string' ? null : draft.end;
  const nextDay = startDate && endDate && endDate.getDate() !== startDate.getDate();
  const sameDayEvening = sauna?.evenings.find((e) => e.date === form.day && e.status !== 'closed' && e.start && e.end);
  const days = nextDays(DAY_CHOICES).map((d) => isoDate(d.date));
  if (!days.includes(form.day)) days.unshift(form.day);

  // sauna wynajęta w tych godzinach: o wydarzeniu decyduje właściciel (0056)
  const askOverRental = (e: unknown, yes: () => void) => confirmAsk('Sauna jest wtedy wynajęta',
    `${(e as Error).message}\n\nDodać wydarzenie mimo to? Klienci będą mogli kupić bilety, a wynajem zostanie. Osobie, która wynajęła saunę, powiedz o tym sam.`, 'Dodaj mimo to', yes);
  const save = async () => {
    if (!isNew && !existing) return notify('Nie ma już tego wydarzenia', 'Wróć do listy wydarzeń.');
    if (uploading) return notify('Zdjęcie jeszcze się wysyła', 'Zapisz za chwilę.');
    if (typeof draft === 'string') return notify('Popraw, zanim zapiszesz', draft);
    if (!existing && +draft.start <= Date.now()) return notify('Popraw, zanim zapiszesz', 'Wydarzenie musi być w przyszłości.');
    let now = existing; // wydarzenie, które jest w bazie
    const before = lost.current;
    if (before) { // poprzedni zapis mógł dojść: nowe wydarzenie nie może powstać drugi raz, a lista do obdzwonienia nie może zginąć
      setSaving(true);
      try { await reloadOwnerEvents(); } catch (e) { return notify('Nie udało się zapisać', (e as Error).message); } finally { setSaving(false); }
      now = getSaunaState().ownerEvents.find((e) => (existing ? e.id === existing.id : e.title === before.draft.title && sameTerm(e, before.draft))) ?? null;
      if (existing && !now) return notify('Nie ma już tego wydarzenia', 'Wróć do listy wydarzeń.');
    }
    if (!now || sameTerm(now, draft)) return store({ ...draft, id: now?.id ?? null }, before && sameTerm(before.draft, draft) ? before.then : null);
    // nowy termin: najpierw kto jest zapisany, potem pytanie, dopiero potem zapis (0088)
    setSaving(true);
    try {
      const people = await saunaAdmin.eventContacts(now.id);
      const move = { taken: now.taken, start: draft.start, sameDay: isoDate(now.start) === isoDate(draft.start) };
      const ask = moveQuestion(people, move), then = movedOutcome(people, move), next = { ...draft, id: now.id };
      if (ask) confirmAsk('Zmienić termin?', ask, 'Zmień termin', () => store(next, then));
      else await store(next);
    } catch (e) {
      notify('Nie udało się zapisać', (e as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const store = async (draft: EventDraft, then: EventOutcome | null = null, allowRental = false) => {
    setSaving(true);
    try {
      await saunaAdmin.saveEvent(draft, allowRental); // razem ze zdjęciami (0049)
      lost.current = null;
      cleanUnusedPhotos();
      if (then) { setOutcome(then); return; }
      if (existing) { router.back(); return; }
      const when = `${dayLabel(dayOf(isoDate(draft.start)))} o ${formatTime(draft.start)}`;
      confirmAsk('Powiadomić klientów?', 'Przygotuję wiadomość o nowym wydarzeniu do osób, które chcą wiedzieć o wydarzeniach. Przed wysłaniem zobaczysz ją i poprawisz.',
        'Przygotuj wiadomość', () => router.replace({ pathname: '/admin/push-nowa', params: {
          template: 'event', title: `Nowe wydarzenie: ${draft.title}`.slice(0, 62) + ' 🔥',
          body: `${when}. ${draft.hideSeats ? 'Liczba miejsc jest ograniczona' : `Miejsc jest ${draft.capacity}`} — zarezerwuj bilet w aplikacji, zanim znikną. Do zobaczenia!` } }),
        () => router.back());
    } catch (e) {
      if (isRentalConflict(e)) askOverRental(e, () => store(draft, then, true));
      else if ((e as ApiError).code === 'network') {
        lost.current = { draft, then };
        notify('Brak połączenia', 'Nie wiemy, czy wydarzenie się zapisało. Dotknij „Zapisz” jeszcze raz. Sprawdzimy to i nic nie zapisze się podwójnie.');
      } else notify('Nie udało się zapisać', (e as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const duplicate = async (allowRental = false) => {
    if (!existing) return;
    try {
      const copy = await saunaAdmin.duplicateEvent(existing.id, 7, allowRental);
      notify('Powielono na kolejny tydzień', `${existing.title} — ten sam dzień tygodnia i godzina. Poprawisz w kopii, co trzeba.`);
      router.replace({ pathname: '/admin/wydarzenie', params: { id: copy } });
    } catch (e) {
      if (isRentalConflict(e)) askOverRental(e, () => duplicate(true));
      else notify('Nie udało się powielić', (e as Error).message);
    }
  };
  const unlockRemove = () => { removeLock.current = false; setRemoving(false); };
  const removed = () => { notify('Usunięto'); router.back(); };
  const gone = (eventId: string) => reloadOwnerEvents().then(() => !getSaunaState().ownerEvents.some((x) => x.id === eventId), () => false);
  const removeNow = async (eventId: string, label: 'Odwołaj' | 'Usuń') => {
    try {
      const r = await saunaAdmin.removeEvent(eventId);
      cleanUnusedPhotos();
      if (!r.deleted) return setOutcome(cancelledOutcome(r));
      removed();
    } catch (e) {
      if ((e as ApiError).code === 'network') {
        setUnsure(label);
        return notify('Brak połączenia', label === 'Usuń' ? 'Nie wiemy, czy wydarzenie zostało usunięte. Dotknij „Usuń” jeszcze raz.'
          : 'Nie wiemy, czy wydarzenie zostało odwołane. Dotknij „Odwołaj” jeszcze raz, zobaczysz też, do kogo zadzwonić.');
      }
      // ponowienie po usunięciu, o którym nie doszła odpowiedź: wydarzenia już nie ma
      if (unsure && await gone(eventId)) return removed();
      notify('Nie udało się', (e as Error).message);
    } finally {
      unlockRemove();
    }
  };
  const remove = async () => {
    if (!existing || removeLock.current) return;
    removeLock.current = true; setRemoving(true);
    const { id: eventId, title, taken } = existing;
    if (unsure === 'Odwołaj') return removeNow(eventId, unsure); // zgoda już była; baza odda tę samą listę osób i nikogo nie powiadomi drugi raz
    let people;
    try { people = await saunaAdmin.eventContacts(eventId); } catch (e) {
      const done = !!unsure && (e as ApiError).code !== 'network' && await gone(eventId);
      unlockRemove();
      return done ? removed() : notify('Nie udało się', (e as Error).message);
    }
    const sold = taken > 0 || !!people?.guests, label = sold ? 'Odwołaj' : 'Usuń';
    if (unsure && !sold) return removeNow(eventId, label); // zgoda na usunięcie była, ale tylko dopóki nikt się nie zapisał
    confirmAsk(sold ? 'Odwołać wydarzenie?' : 'Usunąć wydarzenie?', sold ? cancelQuestion(title, people, taken) : `„${title}” zniknie z aplikacji.`,
      label, () => removeNow(eventId, label), unlockRemove);
  };

  return (
    <View style={as.screen}>
      {header}
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        {existing ? (
          <Text style={[as.hint, { color: existing.status === 'cancelled' ? A.danger : A.ok }]}>
            {eventStatusLabel(existing)} · sprzedane {existing.taken} z {existing.capacity}{existing.waiting ? ` · czeka ${existing.waiting}` : ''}
          </Text>
        ) : null}
        {existing?.withRental && editable ? <Text style={[as.hint, { color: A.accent, fontWeight: '700' }]}>W tym czasie sauna jest też wynajęta.</Text> : null}
        {!editable ? <Text style={as.hint}>To wydarzenie jest {existing?.status === 'cancelled' ? 'odwołane' : 'zakończone'}. Termin, limit i rodzaj zostają, ale nazwę, opis, cenę i zdjęcia nadal poprawisz. Możesz je też powielić.</Text> : null}

        <Card>
          <Label>Rodzaj</Label>
          <View style={as.wrap}>
            {existing && !types.some((t) => t.id === form.typeId) ? <Pill label={existing.type} selected /> : null}
            {types.map((t) => <Pill key={t.id} label={t.name} selected={form.typeId === t.id} onPress={() => editable && pickType(t.id)} />)}
          </View>
          <Btn kind="link" label="+ Nowy rodzaj / zarządzaj rodzajami" style={{ alignSelf: 'flex-start' }} onPress={() => router.push('/admin/rodzaje-wydarzen')} />
          <Field label="Nazwa" max={80} value={form.title} onChangeText={(t) => set({ title: t })} placeholder="np. Noc saunowa: ceremonie zapachowe" autoFocus={isNew} />
          <Field label="Opis" hint="Program, co zabrać, czy jest kolacja…" value={form.description} multiline max={2000}
            onChangeText={(t) => set({ description: t })} />
        </Card>

        <PhotoEditor photos={form.photos} onChange={(p) => set({ photos: p })} folder="wydarzenia" label="Zdjęcia wydarzenia" onBusy={setUploading} />

        <Card>
          <Label hint={startDate && endDate ? `${dayLabel(dayOf(form.day))} · ${timeRange(startDate, endDate)}${nextDay ? ' (koniec następnego dnia)' : ''}` : undefined}>Termin</Label>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 6 }}>
            {days.map((iso) => {
              const d = dayOf(iso);
              const on = iso === form.day;
              return (
                <Pressable key={iso} accessibilityRole="button" accessibilityLabel={dayLabel(d)} disabled={!editable} onPress={() => set({ day: iso })}
                  style={{ minWidth: 54, minHeight: 60, paddingVertical: 8, paddingHorizontal: 6, borderRadius: 12, alignItems: 'center', justifyContent: 'center', borderWidth: 1,
                    borderColor: on ? A.accent : A.line, backgroundColor: on ? A.accent : A.card }}>
                  <Text style={{ fontSize: 11, color: on ? '#fff' : A.muted }}>{d.dow}</Text>
                  <Text style={{ fontSize: 17, fontWeight: '800', color: on ? '#fff' : A.text }}>{d.num}</Text>
                  <Text style={{ fontSize: 10, color: on ? '#fff' : A.muted }}>{d.mon}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
          <Row right={<Stepper label="Początek" value={form.startMin} step={30} min={6 * 60} max={23 * 60 + 30} format={toHHMM} onChange={(m) => editable && set({ startMin: m })} />}>
            <Label>Początek</Label>
          </Row>
          <Row right={<Stepper label="Czas trwania" value={form.durationMin} step={30} min={30} max={12 * 60} format={fmtDur} onChange={(m) => editable && set({ durationMin: m })} />}>
            <Label hint={endDate ? `koniec o ${formatTime(endDate)}` : undefined}>Czas trwania</Label>
          </Row>
          {sameDayEvening ? (
            <Text style={as.hint}>Tego dnia sauna pracuje w godzinach {hoursText(sameDayEvening)}. Zmienisz to w Panel → Godziny pracy sauny.</Text>
          ) : null}
        </Card>

        <Card>
          <Row right={<Stepper label="Liczba miejsc" value={form.capacity} step={1} min={Math.max(1, existing?.taken ?? 1)} max={500} format={(v) => String(v)} onChange={(v) => editable && set({ capacity: v })} />}>
            <Label hint={existing?.taken ? `Sprzedane: ${existing.taken} — mniej się nie da` : undefined}>Liczba miejsc</Label>
          </Row>
          <View style={as.wrap}>
            {[10, 20, 30, 50].filter((n) => n >= (existing?.taken ?? 0)).map((n) => (
              <Pill key={n} label={`${n} miejsc`} selected={form.capacity === n} onPress={() => editable && set({ capacity: n })} />
            ))}
          </View>
          <ToggleRow label="Pokazuj klientom liczbę wolnych miejsc" value={!form.hideSeats} onChange={(v) => editable && set({ hideSeats: !v })}
            hint={form.hideSeats ? 'Wyłączone: klient widzi „Są wolne miejsca”, a pod koniec „Ostatnie miejsca”' : 'Włączone: klient widzi np. „Zostało 20 z 25 biletów”'} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ flex: 1 }}><Label hint="Za osobę · puste = do ustalenia, 0 = bezpłatne">Cena biletu</Label></View>
            <TextInput value={form.price} onChangeText={(t) => set({ price: t.replace(/[^\d.,]/g, '') })} keyboardType="decimal-pad"
              placeholder="np. 120" placeholderTextColor="#A99A8C" accessibilityLabel="Cena biletu" style={[as.input, { width: 110, textAlign: 'right' }]} />
            <Text style={as.body}>zł</Text>
          </View>
        </Card>

        {existing?.status === 'cancelled' && +existing.start > Date.now() ? <CancelledCalls id={existing.id} /> : null}
        {existing ? (
          <GuestsCard sessionId={existing.id} day={null} left={existing.left} label={existing.title} start={existing.start} end={existing.end}
            canAdd={existing.status !== 'cancelled' && existing.status !== 'past' && existing.status !== 'private'}
            version={`${existing.taken}-${existing.waiting}`} />
        ) : null}

        {existing ? (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Btn label="Powiel za tydzień" kind="secondary" onPress={() => duplicate()} style={{ flex: 1 }} />
            {editable || unsure ? <Btn label={existing.taken ? 'Odwołaj' : unsure ?? 'Usuń'} kind="danger" onPress={remove} disabled={removing} style={{ flex: 1 }} /> : null}
          </View>
        ) : null}
      </ScrollView>
      <BottomBar>
        <Btn label="Anuluj" kind="secondary" onPress={() => router.back()} style={{ flex: 1 }} />
        <Btn label={saving ? 'Zapisuję…' : uploading ? 'Wysyłam zdjęcie…' : 'Zapisz'} onPress={() => save()} disabled={saving || uploading || removing} style={{ flex: 2 }} />
      </BottomBar>
    </View>
  );
}
