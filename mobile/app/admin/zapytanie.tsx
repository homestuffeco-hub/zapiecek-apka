import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Linking, ScrollView, Text, TextInput, View } from 'react-native';
import { A, as, Btn, Card, DeskGate, Field, Label, ModeBadge, Pill, Row } from '@/src/admin-ui';
import { formatPrice } from '@/src/catalog';
import { HistoryLink } from '@/src/history-ui';
import { moneyFromText } from '@/src/number-text';
import { acceptInquiry, canHideInquiry, cancelRental, editRental, hideInquiry, INQUIRY_STATUS, reloadInquiries, updateInquiry, useOwner, type Inquiry, type InquiryStatus, type RentalEdit } from '@/src/owner';
import { RentalEditForm, TermPicker, termDates, termOf, type Term } from '@/src/rental-edit';
import { loadRentalMessages, type RentalMessageKey, type RentalMessages } from '@/src/rental-messages';
import { useSession } from '@/src/session';
import { dayLabel, dayOf, formatDateTime, isoDate, timeRange } from '@/src/slots';
import { confirmAsk, notify } from '@/src/ui';

const statusColor = (q: Inquiry) =>
  q.status === 'new' ? A.danger : q.status === 'accepted' ? A.ok : q.status === 'offer_sent' ? A.accent : A.muted;

export default function AdminInquiryScreen() {
  return <DeskGate title="Zapytanie"><AdminInquiry /></DeskGate>;
}

function AdminInquiry() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const owner = useSession().isOwner; // recepcja (0094) odpowiada i blokuje termin; cena, notatka i usuwanie u właściciela
  const { inquiries, inquiriesLoaded } = useOwner();
  const q = inquiries.find((x) => x.id === id) ?? null;
  useEffect(() => { if (!inquiriesLoaded) reloadInquiries().catch(() => {}); }, [inquiriesLoaded]);
  const [note, setNote] = useState<string | null>(null);
  const [price, setPrice] = useState<string | null>(null);
  const [term, setTerm] = useState<Term>(() => ({ day: isoDate(new Date(Date.now() + 86_400_000)), startMin: 18 * 60, duration: 5 * 60 }));
  const [clientNote, setClientNote] = useState(''); // dopisek do wiadomości o tym wynajmie (0059)
  const [tell, setTell] = useState<boolean | null>(null); // null = jak w ustawieniach wiadomości (0060)
  const [messages, setMessages] = useState<RentalMessages | null>(null);
  const [editing, setEditing] = useState(false);
  useFocusEffect(useCallback(() => { loadRentalMessages().then((r) => setMessages(r.messages)).catch(() => {}); }, []));
  const [busy, setBusy] = useState(false);
  // sauna na wyłączność: termin z prośby klienta od razu w polach „Przyjmij i zablokuj”
  useEffect(() => {
    if (!q?.start || !q.end || q.status === 'accepted') return;
    setTerm(termOf(q.start, q.end));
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
  const { start, end } = termDates(term);
  const nextDay = end.getDate() !== start.getDate();

  const run = async (fn: () => Promise<void>, ok?: [string, string?]) => {
    setBusy(true);
    try { await fn(); if (ok) notify(ok[0], ok[1]); } catch (e) { notify('Nie udało się', (e as Error).message); } finally { setBusy(false); }
  };
  const ahead = sauna && (!q.end || +q.end > Date.now()); // o minionym wynajmie baza już nie pisze
  const sends = (k: RentalMessageKey) => ahead && q.hasAccount && (tell ?? messages?.[k].on ?? true);
  const tells = (k: RentalMessageKey) => (!ahead ? '' : sends(k) ? '\nKlient od razu dostanie o tym wiadomość.'
    : q.hasAccount ? '\nKlient NIE dostanie wiadomości.' : '\nTa osoba nie ma konta w aplikacji, więc zadzwoń do niej.');
  const told = (k: RentalMessageKey) => (sends(k) ? 'Klient dostał wiadomość.' : undefined);
  const choice = ahead && q.hasAccount ? { clientNote, notify: tell } : {};
  const clearChoice = () => { setClientNote(''); setTell(null); };
  const reject = () => confirmAsk('Odrzucić prośbę?', `Termin zostaje wolny.${tells('rejected')}`, 'Odrzuć', () => run(async () => {
    await updateInquiry(q.id, { status: 'rejected' }, choice); clearChoice();
  }, ['Prośba odrzucona', told('rejected')]));
  const setStatus = (status: InquiryStatus) => {
    if (status === 'rejected' && sauna && (q.status === 'new' || q.status === 'offer_sent')) return reject();
    return run(() => updateInquiry(q.id, { status }));
  };
  // dopisek i wybór dotyczą następnej czynności: przyjęcia, odmowy, zmiany albo odwołania
  const messageCard = !ahead || q.status === 'rejected' || q.status === 'cancelled' ? null : (
    <Card>
      <Label hint={q.hasAccount ? 'Wyjdzie razem z tym, co teraz zrobisz z tym wynajmem' : undefined}>Wiadomość do klienta</Label>
      {q.hasAccount ? (
        <>
          <View style={as.wrap}>
            {([[null, 'Jak w ustawieniach'], [true, 'Wyślij'], [false, 'Nie wysyłaj']] as [boolean | null, string][]).map(([v, l]) => (
              <Pill key={l} label={l} selected={tell === v} onPress={() => setTell(v)} />
            ))}
          </View>
          {tell === false ? null : <Field label="Dopisek od Ciebie" hint="Opcjonalnie, np. powód albo inny termin" value={clientNote} onChangeText={setClientNote} multiline max={300} />}
          {owner ? <Btn kind="link" label="Zmień stałe teksty wiadomości ›" style={{ alignSelf: 'flex-start' }} onPress={() => router.push('/admin/wynajem-wiadomosci')} /> : null}
        </>
      ) : <Text style={as.hint}>Ta osoba nie ma konta w aplikacji i nie dostanie wiadomości. Zadzwoń do niej.</Text>}
    </Card>
  );
  const parsedPrice = moneyFromText(priceText);
  const badPrice = () => { // true = cena nie do przeczytania, już o tym powiedzieliśmy
    if (parsedPrice == null || parsedPrice >= 0) return false;
    notify('Popraw cenę', 'Wpisz kwotę w złotych, np. 2500 albo 2500,50.');
    return true;
  };
  const saveNote = () => {
    const newPrice = !accepted && price != null; // sama notatka nie rusza ceny
    if (newPrice && badPrice()) return;
    return run(async () => { await updateInquiry(q.id, { ownerNote: noteText, ...(newPrice ? { price: priceText } : {}) }); setNote(null); setPrice(null); }, ['Zapisano']);
  };
  const accept = () => {
    if (owner && badPrice()) return;
    confirmAsk('Zablokować termin?', `${dayLabel(dayOf(term.day))}, ${timeRange(start, end)}${nextDay ? ' (do następnego dnia)' : ''}.\n${what}${tells('accepted')}`,
      'Zablokuj', () => run(async () => { await acceptInquiry(q.id, start, end, owner ? parsedPrice : null, choice); clearChoice(); }, ['Termin zablokowany', ['Wynajem jest w planie dnia.', told('accepted')].filter(Boolean).join(' ')]));
  };
  const cancel = () => confirmAsk('Odwołać wynajem?', 'Termin wróci do puli — klienci znowu będą mogli rezerwować saunę i masaże.' + tells('cancelled'), 'Odwołaj',
    () => run(async () => { await cancelRental(q.id, choice); clearChoice(); setEditing(false); }, ['Wynajem odwołany', told('cancelled')]));
  const edit = (patch: RentalEdit) => {
    const visible = Object.keys(patch).some((k) => k !== 'name' && k !== 'phone'); // sam kontakt to sprawa Panelu
    confirmAsk('Zmienić wynajem?', `Nowe dane zobaczysz od razu w planie dnia.${visible ? tells('changed') : ''}`, 'Zmień',
      () => run(async () => { await editRental(q.id, patch, choice); clearChoice(); setEditing(false); }, ['Wynajem zmieniony', visible ? told('changed') : undefined]));
  };
  // po usunięciu zapytania nie ma już na liście, więc wracamy do listy
  const remove = () => confirmAsk('Usunąć zapytanie?', 'Zniknie z listy w Panelu. Nie da się tego cofnąć w aplikacji.', 'Usuń', async () => {
    setBusy(true);
    try { await hideInquiry(q.id); router.back(); } catch (e) { notify('Nie udało się usunąć', (e as Error).message); setBusy(false); }
  });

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
          <Text style={as.hint}>{q.byOwner ? 'Wpisane przez Zapiecek (rezerwacja telefoniczna)' : 'Wysłane'} {formatDateTime(new Date(q.createdAt))}</Text>
        </Card>

        {!accepted ? (
          <Card>
            <Label>Status</Label>
            <View style={as.wrap}>
              {(['new', 'offer_sent', 'rejected'] as InquiryStatus[]).map((s) => (
                <Pill key={s} label={s === 'new' ? 'Nowe' : s === 'offer_sent' ? 'Oferta wysłana' : 'Odrzucone'} selected={q.status === s} onPress={() => setStatus(s)} />
              ))}
            </View>
          </Card>
        ) : null}

        {messageCard}

        {owner ? <Card>
          <Field label="Notatka" hint="Tylko dla Ciebie: ustalenia, menu, zaliczka…" value={noteText} onChangeText={setNote} multiline max={2000} />
          {accepted ? null : <Row right={
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <TextInput value={priceText} onChangeText={(t) => setPrice(t.replace(/[^\d.,]/g, ''))} keyboardType="decimal-pad" placeholder="np. 2500"
                placeholderTextColor="#A99A8C" accessibilityLabel="Cena oferty" style={[as.input, { width: 110, textAlign: 'right' }]} />
              <Text style={as.body}>zł</Text>
            </View>}>
            <Label hint="Kwota za cały wynajem">Cena oferty</Label>
          </Row>}
          {dirty ? <Btn label={busy ? 'Zapisuję…' : accepted ? 'Zapisz notatkę' : 'Zapisz notatkę i cenę'} onPress={saveNote} disabled={busy} /> : null}
        </Card> : !accepted ? <Text style={as.hint}>{basePrice != null ? `Cena: ${formatPrice(basePrice)}. ` : ''}Cenę ustala właściciel.</Text> : null}

        {accepted && q.start && q.end ? (
          <Card style={{ borderColor: A.ok }}>
            <Label>Zablokowany termin</Label>
            <Text style={[as.body, { fontWeight: '800' }]}>{dayLabel(dayOf(isoDate(q.start)))} · {timeRange(q.start, q.end)}</Text>
            <Text style={as.hint}>{q.price != null ? `Cena: ${formatPrice(q.price)} · ` : ''}{sauna ? 'w tym czasie strefa saun jest zajęta' : 'w tym czasie sauna i gabinety są niedostępne dla klientów'}</Text>
            {editing ? <RentalEditForm q={q} owner={owner} busy={busy} onSave={edit} onClose={() => setEditing(false)} /> : (
              <>
                <Btn label="Zmień wynajem" kind="secondary" onPress={() => setEditing(true)} disabled={busy} />
                {owner || +q.end > Date.now() ? <Btn label="Odwołaj wynajem" kind="danger" onPress={cancel} disabled={busy} /> : null}
              </>
            )}
          </Card>
        ) : null}

        {!accepted && q.status !== 'rejected' && !owner && basePrice == null ? (
          <Card>
            <Label>Przyjmij i zablokuj termin</Label>
            <Text style={as.body}>Najpierw cena: wpisuje ją właściciel. Potem zablokujesz tu termin.</Text>
          </Card>
        ) : !accepted && q.status !== 'rejected' ? (
          <Card>
            <Label hint={sauna ? 'Termin z prośby klienta — zmień, jeśli umówiliście inny' : 'Gdy klient potwierdzi — zablokuj cały obiekt na ten czas'}>Przyjmij i zablokuj termin</Label>
            <TermPicker value={term} onChange={setTerm} />
            <Btn label={busy ? 'Chwileczkę…' : `Zablokuj: ${dayLabel(dayOf(term.day))}, ${timeRange(start, end)}`} onPress={accept} disabled={busy} />
          </Card>
        ) : null}

        {/* 0068: zamknięte i minione można usunąć z listy; aktywne najpierw odrzuć albo odwołaj */}
        {owner && canHideInquiry(q) ? <Btn label={busy ? 'Chwileczkę…' : 'Usuń zapytanie'} kind="danger" onPress={remove} disabled={busy} /> : null}
        <HistoryLink kind="rental" id={q.id} />
        <Btn label="Wróć do listy" kind="secondary" onPress={() => router.back()} />
      </ScrollView>
    </View>
  );
}
