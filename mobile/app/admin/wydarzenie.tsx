import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { A, as, Btn, Card, Field, Label, ModeBadge, OwnerGate, Pill, Row, Stepper, BottomBar, ToggleRow } from '@/src/admin-ui';
import { eventTypes } from '@/src/event-types';
import { PhotoEditor } from '@/src/photo-editor';
import { cleanUnusedPhotos } from '@/src/photos';
import { GuestsCard } from '@/src/guests';
import { plural } from '@/src/plural';
import { eventStatusLabel, getSaunaState, isRentalConflict, reloadOwnerEvents, saunaAdmin, useSauna, type EventDraft, type SaunaEvent } from '@/src/sauna';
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
  const price = f.price.trim() === '' ? null : Number(f.price.replace(',', '.'));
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

function EventForm({ id }: { id?: string }) {
  const { ownerEvents, types, sauna } = useSauna();
  const isNew = !id || id === 'new';
  const existing = isNew ? null : ownerEvents.find((e) => e.id === id) ?? null;
  useEffect(() => { if (!isNew && !getSaunaState().ownerEvents.some((e) => e.id === id)) reloadOwnerEvents().catch(() => {}); }, [id, isNew]);
  const [form, setForm] = useState<Form | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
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
  const save = async (allowRental = false) => {
    if (uploading) return notify('Zdjęcie jeszcze się wysyła', 'Zapisz za chwilę.');
    if (typeof draft === 'string') return notify('Popraw, zanim zapiszesz', draft);
    if (!existing && +draft.start <= Date.now()) return notify('Popraw, zanim zapiszesz', 'Wydarzenie musi być w przyszłości.');
    setSaving(true);
    try {
      await saunaAdmin.saveEvent(draft, allowRental); // razem ze zdjęciami (0049)
      cleanUnusedPhotos();
      if (existing) { router.back(); return; }
      const when = `${dayLabel(dayOf(isoDate(draft.start)))} o ${formatTime(draft.start)}`;
      confirmAsk('Powiadomić klientów?', 'Przygotuję wiadomość o nowym wydarzeniu do osób, które chcą wiedzieć o wydarzeniach. Przed wysłaniem zobaczysz ją i poprawisz.',
        'Przygotuj wiadomość', () => router.replace({ pathname: '/admin/push-nowa', params: {
          template: 'event', title: `Nowe wydarzenie: ${draft.title}`.slice(0, 62) + ' 🔥',
          body: `${when}. ${draft.hideSeats ? 'Liczba miejsc jest ograniczona' : `Miejsc jest ${draft.capacity}`} — zarezerwuj bilet w aplikacji, zanim znikną. Do zobaczenia!` } }),
        () => router.back());
    } catch (e) {
      if (isRentalConflict(e)) askOverRental(e, () => save(true));
      else notify('Nie udało się zapisać', (e as Error).message);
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
  const remove = () => {
    if (!existing) return;
    const sold = existing.taken > 0;
    confirmAsk(sold ? 'Odwołać wydarzenie?' : 'Usunąć wydarzenie?',
      sold ? `Na „${existing.title}” są już zapisani goście (${existing.taken} os.). Ich rezerwacje zostaną anulowane — daj im znać.` : `„${existing.title}” zniknie z aplikacji.`,
      sold ? 'Odwołaj' : 'Usuń', async () => {
        try {
          const r = await saunaAdmin.removeEvent(existing.id);
          cleanUnusedPhotos();
          notify(r.deleted ? 'Usunięto' : 'Odwołano', r.deleted ? undefined
            : `Anulowano ${r.cancelledBookings} ${plural(r.cancelledBookings, 'rezerwację', 'rezerwacje', 'rezerwacji')}. Klienci widzą, że wydarzenie zostało odwołane.`);
          router.back();
        } catch (e) {
          notify('Nie udało się', (e as Error).message);
        }
      });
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
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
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
            <Text style={as.hint}>Tego dnia jest też zwykły wieczór w saunie ({timeRange(sameDayEvening.start!, sameDayEvening.end!)}). Jeśli wydarzenie go zastępuje, zamknij ten wieczór w Panel → Sauna.</Text>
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

        {existing ? (
          <GuestsCard sessionId={existing.id} day={null} left={existing.left} label={existing.title}
            canAdd={existing.status !== 'cancelled' && existing.status !== 'past' && existing.status !== 'private'}
            version={`${existing.taken}-${existing.waiting}`} />
        ) : null}

        {existing ? (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Btn label="Powiel za tydzień" kind="secondary" onPress={() => duplicate()} style={{ flex: 1 }} />
            {editable ? <Btn label={existing.taken ? 'Odwołaj' : 'Usuń'} kind="danger" onPress={remove} style={{ flex: 1 }} /> : null}
          </View>
        ) : null}
      </ScrollView>
      <BottomBar>
        <Btn label="Anuluj" kind="secondary" onPress={() => router.back()} style={{ flex: 1 }} />
        <Btn label={saving ? 'Zapisuję…' : uploading ? 'Wysyłam zdjęcie…' : 'Zapisz'} onPress={() => save()} disabled={saving || uploading} style={{ flex: 2 }} />
      </BottomBar>
    </View>
  );
}
