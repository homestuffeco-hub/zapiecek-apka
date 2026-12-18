import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Linking, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { A, as, Btn, Card, Field, Label, ModeBadge, OwnerGate, Pill, Row, Stepper } from '@/src/admin-ui';
import { formatPrice } from '@/src/catalog';
import { acceptInquiry, cancelRental, INQUIRY_STATUS, reloadInquiries, updateInquiry, useOwner, type Inquiry, type InquiryStatus } from '@/src/owner';
import { useDays } from '@/src/clock';
import { dayLabel, dayOf, formatDateTime, formatTime, isoDate, nextDays, timeRange } from '@/src/slots';
import { confirmAsk, notify } from '@/src/ui';

const toHHMM = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const fmtDur = (m: number) => (m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`);
const statusColor = (q: Inquiry) =>
  q.status === 'new' ? A.danger : q.status === 'accepted' ? A.ok : q.status === 'offer_sent' ? A.accent : A.muted;

export default function AdminInquiryScreen() {
  return <OwnerGate title="Zapytanie"><AdminInquiry /></OwnerGate>;
}

function AdminInquiry() {
  const days180 = useDays(180);
  const DAYS = useMemo(() => days180.map((d) => isoDate(d.date)), [days180]);
  const { id } = useLocalSearchParams<{ id: string }>();
  const { inquiries, inquiriesLoaded } = useOwner();
  const q = inquiries.find((x) => x.id === id) ?? null;
  useEffect(() => { if (!inquiriesLoaded) reloadInquiries().catch(() => {}); }, [inquiriesLoaded]);
  const [note, setNote] = useState<string | null>(null);
  const [price, setPrice] = useState<string | null>(null);
  const [day, setDay] = useState(DAYS[1]);
  const [startMin, setStartMin] = useState(18 * 60);
  const [duration, setDuration] = useState(5 * 60);
  const [clientNote, setClientNote] = useState(''); // wiadomość do klienta przy odmowie albo odwołaniu (0059)
  const [busy, setBusy] = useState(false);
  // sauna na wyłączność: termin z prośby klienta od razu w polach „Przyjmij i zablokuj”
  useEffect(() => {
    if (!q?.start || !q.end || q.status === 'accepted') return;
    setDay(isoDate(q.start)); setStartMin(q.start.getHours() * 60 + q.start.getMinutes());
    setDuration(Math.max(60, Math.round((+q.end - +q.start) / 60_000)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q?.id]);
  const header = <Stack.Screen options={{ title: q?.kind === 'sauna' ? 'Sauna na wyłączność' : 'Zapytanie o wynajem', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />;
  if (!q) return <View style={[as.screen, as.content]}>{header}<Text style={as.hint}>{inquiriesLoaded ? 'Nie ma takiego zapytania.' : 'Wczytuję…'}</Text></View>;

  const noteText = note ?? q.ownerNote ?? '';
  const basePrice = q.price ?? (q.kind === 'sauna' ? q.quote : null);
  const priceText = price ?? (basePrice == null ? '' : String(basePrice));
  const dirty = (note != null && note !== (q.ownerNote ?? '')) || (price != null && price !== (basePrice == null ? '' : String(basePrice)));
  const sauna = q.kind === 'sauna';
  const what = sauna ? 'Strefa saun będzie w tym czasie zajęta (gabinety masażu zostają wolne).' : 'Sauna i gabinety będą w tym czasie niedostępne dla klientów.';
  const accepted = q.status === 'accepted';
  const d0 = dayOf(day).date;
  const start = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate(), 0, startMin);
  const end = new Date(+start + duration * 60_000);
  const nextDay = end.getDate() !== start.getDate();

  const run = async (fn: () => Promise<void>, ok?: [string, string?]) => {
    setBusy(true);
    try { await fn(); if (ok) notify(ok[0], ok[1]); } catch (e) { notify('Nie udało się', (e as Error).message); } finally { setBusy(false); }
  };
  const ahead = sauna && (!q.end || +q.end > Date.now()); // o minionym wynajmie baza już nie pisze
  const told = ahead && q.hasAccount;
  const tells = !ahead ? '' : told ? '\nKlient od razu dostanie o tym wiadomość.' : '\nTa osoba nie ma konta w aplikacji, więc zadzwoń do niej.';
  const reject = () => confirmAsk('Odrzucić prośbę?', `Termin zostaje wolny.${tells}`, 'Odrzuć', () => run(async () => {
    await updateInquiry(q.id, { status: 'rejected', ...(told && clientNote.trim() ? { clientNote: clientNote.trim() } : {}) }); setClientNote('');
  }, ['Prośba odrzucona', told ? 'Klient dostał wiadomość.' : undefined]));
  const setStatus = (status: InquiryStatus) => {
    if (status === 'rejected' && sauna && (q.status === 'new' || q.status === 'offer_sent')) return reject();
    return run(() => updateInquiry(q.id, { status }));
  };
  const clientNoteField = (label: string) => (told
    ? <Field label={label} hint="Opcjonalnie. Klient dostanie to razem z informacją o terminie." value={clientNote} onChangeText={setClientNote} multiline max={300} />
    : ahead ? <Text style={as.hint}>Ta osoba nie ma konta w aplikacji i nie dostanie wiadomości. Zadzwoń do niej.</Text> : null);
  const saveNote = () => run(async () => { await updateInquiry(q.id, { ownerNote: noteText, price: priceText }); setNote(null); setPrice(null); }, ['Zapisano']);
  const parsedPrice = priceText.trim() === '' ? null : Number(priceText.replace(',', '.'));
  const accept = () => {
    if (parsedPrice != null && (!Number.isFinite(parsedPrice) || parsedPrice < 0)) return notify('Popraw cenę', 'Wpisz kwotę w złotych, np. 2500.');
    confirmAsk('Zablokować termin?', `${dayLabel(dayOf(day))}, ${timeRange(start, end)}${nextDay ? ' (do następnego dnia)' : ''}.\n${what}${sauna && q.phone ? '\nKlient z kontem dostanie powiadomienie.' : ''}`,
      'Zablokuj', () => run(() => acceptInquiry(q.id, start, end, parsedPrice), ['Termin zablokowany', 'Wynajem jest w planie dnia. Wieczór w saunie w tym czasie klienci widzą jako wynajęty.']));
  };
  const cancel = () => confirmAsk('Odwołać wynajem?', 'Termin wróci do puli — klienci znowu będą mogli rezerwować saunę i masaże.' + tells, 'Odwołaj',
    () => run(async () => { await cancelRental(q.id, told ? clientNote : ''); setClientNote(''); }, ['Wynajem odwołany', told ? 'Klient dostał wiadomość.' : undefined]));

  return (
    <View style={as.screen}>
      {header}
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Text style={[as.hint, { color: statusColor(q), fontWeight: '800' }]}>{INQUIRY_STATUS[q.status]}</Text>
        <Text style={as.h1}>{q.company ?? q.name}</Text>
        <Card>
          {q.company ? <Text style={as.body}>{q.name}</Text> : null}
          {q.phone ? <Btn kind="link" label={`Zadzwoń: ${q.phone}`} onPress={() => Linking.openURL(`tel:${q.phone!.replace(/\s/g, '')}`)} style={{ alignSelf: 'flex-start' }} /> : null}
          {q.email ? <Btn kind="link" label={`Napisz: ${q.email}`} onPress={() => Linking.openURL(`mailto:${q.email}?subject=${encodeURIComponent('Wynajem Sauny Zapiecek')}`)} style={{ alignSelf: 'flex-start' }} /> : null}
          <Text style={as.hint}>{[q.people ? `${q.people} osób` : null, q.when ? `termin: ${q.when}` : null].filter(Boolean).join(' · ') || 'Bez liczby osób i terminu'}</Text>
          {sauna && q.packages.length ? (
            <View style={{ gap: 2 }}>
              {q.packages.map((i) => <Text key={i.name} style={as.body}>• {i.name} · {i.hours} h · {formatPrice(i.price)}</Text>)}
              {q.whisks ? <Text style={as.hint}>Witki: {q.whisks} szt.</Text> : null}
              {q.quote != null ? <Text style={[as.body, { fontWeight: '800' }]}>Wg cennika: {formatPrice(q.quote)}</Text> : null}
            </View>
          ) : null}
          {q.message ? <Text style={as.body}>„{q.message}”</Text> : null}
          <Text style={as.hint}>Wysłane {formatDateTime(new Date(q.createdAt))}</Text>
        </Card>

        {!accepted ? (
          <Card>
            <Label>Status</Label>
            <View style={as.wrap}>
              {(['new', 'offer_sent', 'rejected'] as InquiryStatus[]).map((s) => (
                <Pill key={s} label={s === 'new' ? 'Nowe' : s === 'offer_sent' ? 'Oferta wysłana' : 'Odrzucone'} selected={q.status === s} onPress={() => setStatus(s)} />
              ))}
            </View>
            {q.status === 'new' || q.status === 'offer_sent' ? clientNoteField('Wiadomość do klienta przy odmowie') : null}
          </Card>
        ) : null}

        <Card>
          <Field label="Notatka" hint="Tylko dla Ciebie: ustalenia, menu, zaliczka…" value={noteText} onChangeText={setNote} multiline max={2000} />
          <Row right={
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <TextInput value={priceText} onChangeText={(t) => setPrice(t.replace(/[^\d.,]/g, ''))} keyboardType="decimal-pad" placeholder="np. 2500"
                placeholderTextColor="#A99A8C" accessibilityLabel="Cena oferty" style={[as.input, { width: 110, textAlign: 'right' }]} />
              <Text style={as.body}>zł</Text>
            </View>}>
            <Label hint="Kwota za cały wynajem">Cena oferty</Label>
          </Row>
          {dirty ? <Btn label={busy ? 'Zapisuję…' : 'Zapisz notatkę i cenę'} onPress={saveNote} disabled={busy} /> : null}
        </Card>

        {accepted && q.start && q.end ? (
          <Card style={{ borderColor: A.ok }}>
            <Label>Zablokowany termin</Label>
            <Text style={[as.body, { fontWeight: '800' }]}>{dayLabel(dayOf(isoDate(q.start)))} · {timeRange(q.start, q.end)}</Text>
            <Text style={as.hint}>{q.price != null ? `Cena: ${formatPrice(q.price)} · ` : ''}{sauna ? 'w tym czasie strefa saun jest zajęta' : 'w tym czasie sauna i gabinety są niedostępne dla klientów'}</Text>
            {clientNoteField('Wiadomość do klienta przy odwołaniu')}
            <Btn label="Odwołaj wynajem" kind="danger" onPress={cancel} disabled={busy} />
          </Card>
        ) : null}

        {!accepted && q.status !== 'rejected' ? (
          <Card>
            <Label hint={sauna ? 'Termin z prośby klienta — zmień, jeśli umówiliście inny' : 'Gdy klient potwierdzi — zablokuj cały obiekt na ten czas'}>Przyjmij i zablokuj termin</Label>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {DAYS.map((iso) => {
                const d = dayOf(iso);
                const on = iso === day;
                return (
                  <Pressable key={iso} accessibilityRole="button" accessibilityLabel={`Wynajem ${dayLabel(d)}`} onPress={() => setDay(iso)}
                    style={{ width: 54, height: 60, borderRadius: 12, alignItems: 'center', justifyContent: 'center', borderWidth: 1,
                      borderColor: on ? A.accent : A.line, backgroundColor: on ? A.accent : A.card }}>
                    <Text style={{ fontSize: 11, color: on ? '#fff' : A.muted }}>{d.dow}</Text>
                    <Text style={{ fontSize: 17, fontWeight: '800', color: on ? '#fff' : A.text }}>{d.num}</Text>
                    <Text style={{ fontSize: 10, color: on ? '#fff' : A.muted }}>{d.mon}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
            <Row right={<Stepper label="Początek wynajmu" value={startMin} step={30} min={8 * 60} max={23 * 60 + 30} format={toHHMM} onChange={setStartMin} />}>
              <Label>Od</Label>
            </Row>
            <Row right={<Stepper label="Czas wynajmu" value={duration} step={30} min={60} max={24 * 60} format={fmtDur} onChange={setDuration} />}>
              <Label hint={`do ${formatTime(end)}${nextDay ? ' następnego dnia' : ''}`}>Jak długo</Label>
            </Row>
            <Btn label={busy ? 'Chwileczkę…' : `Zablokuj: ${dayLabel(dayOf(day))}, ${timeRange(start, end)}`} onPress={accept} disabled={busy} />
          </Card>
        ) : null}

        <Btn label="Wróć do listy" kind="secondary" onPress={() => router.back()} />
      </ScrollView>
    </View>
  );
}
