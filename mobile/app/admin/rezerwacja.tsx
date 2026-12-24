// Zmiana istniejącej rezerwacji przez właściciela (0041, 0042) i recepcję (0094: bez własnej ceny, nieobecności i powodu odwołania): masaż — termin, masażysta, gabinet;
// wieczór — liczba osób i przeniesienie na inny dzień; wydarzenie — liczba osób; każda — imię i notatka.
// Klient dostaje powiadomienie o zmianie terminu albo liczby osób.
// Masaż można tu też odwołać, tak jak masażysta w wizyta.tsx: cancelVisit, powiadomienie i powód dla klienta (uwaga 32).
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { A, as, Btn, Card, Field, Label, DeskGate, ModeBadge, Pill, Row, Stepper, ToggleRow } from '@/src/admin-ui';
import { roomsOf, useCatalog, serviceLabel } from '@/src/catalog';
import { useAvailability } from '@/src/availability';
import { askCancel } from '@/src/cancel-ask';
import { useDays } from '@/src/clock';
import { noShowLine } from '@/src/client-flags';
import { markNoShow } from '@/src/client-flags-api';
import { HistoryLink } from '@/src/history-ui';
import { breakFor, missingBreak } from '@/src/massage-rules';
import { moneyFromText } from '@/src/number-text';
import { editBooking, editMassage, moveEveningBooking } from '@/src/owner';
import { hasHidden, HEALTH_HINT } from '@/src/remarks';
import { ClientRemarks } from '@/src/remarks-ui';
import { saunaAdmin } from '@/src/sauna';
import { useSession } from '@/src/session';
import { dayLabel, dayOf, formatDateTime, isoDate } from '@/src/slots';
import { confirmAsk, notify } from '@/src/ui';
import { cancelVisit } from '@/src/visits';
import { packageDone } from '@/src/vouchers';

export default function EditBookingScreen() {
  return <DeskGate title="Zmień rezerwację"><EditBooking /></DeskGate>;
}

type P = { bookingId?: string; kind?: string; name?: string; note?: string; clientRemarks?: string; apart?: string; seats?: string; start?: string; therapistId?: string; what?: string; service?: string; price?: string; walkIn?: string }; // walkIn '1' = klient bez konta (z planu dnia)

function EditBooking() {
  const p = useLocalSearchParams<P>();
  const owner = useSession().isOwner;
  const cat = useCatalog();
  const DAYS = useDays(21);
  const massage = p.kind === 'massage';
  const evening = p.kind === 'evening';
  const startDate = p.start ? new Date(p.start) : null;
  const [name, setName] = useState(p.name ?? '');
  const [note, setNote] = useState(p.note ?? '');
  const [seats, setSeats] = useState(Number(p.seats ?? 1) || 1);
  const [day, setDay] = useState(startDate ? isoDate(startDate) : isoDate(new Date()));
  const [time, setTime] = useState(startDate ? `${String(startDate.getHours()).padStart(2, '0')}:${String(startDate.getMinutes()).padStart(2, '0')}` : '12:00');
  const [therapist, setTherapist] = useState<string | null>(p.therapistId ?? null);
  const [room, setRoom] = useState<string | null>(null);
  const [moveDay, setMoveDay] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // odwołanie masażu (jak u masażysty): powiadomienie domyślnie włączone, powód opcjonalny
  const hasAccount = p.walkIn !== '1';
  const [tell, setTell] = useState(true);
  const [reason, setReason] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [marking, setMarking] = useState(false); // zapis nieobecności
  // masaż i cena (0043): domyślnie bieżący masaż (po nazwie z planu dnia), czas wybierasz sam
  const services = cat.services.filter((s) => s.visible !== false && !s.archived && s.variants.length);
  const [svc, setSvc] = useState<string | null>(services.find((s) => s.name === p.service)?.id ?? null);
  const [variant, setVariant] = useState<string | null>(null);
  const [price, setPrice] = useState(p.price ?? '');
  const rooms = roomsOf(cat);
  const therapists = cat.therapists.filter((t) => t.active);
  const { busy: taken, rules } = useAvailability();
  const ownRow = startDate ? taken.find((b) => b.roomId && b.therapistId === p.therapistId && +b.start === +startDate) : undefined;
  const days = massage && !DAYS.some((d) => isoDate(d.date) === day) ? [...DAYS, dayOf(day)] : DAYS;

  const save = () => {
    if (!p.bookingId) return;
    const edit: Parameters<typeof editBooking>[1] = {};
    if (name.trim() !== (p.name ?? '').trim()) edit.forName = name.trim();
    if (note.trim() !== (p.note ?? '').trim()) { edit.note = note.trim(); edit.apart = p.apart === '1'; }
    let when: Date | null = null;
    if (massage) {
      const m = /^(\d{1,2})[:.](\d{2})$/.exec(time.trim());
      if (!m || +m[1] > 23 || +m[2] > 59) return notify('Godzina', 'Wpisz godzinę w formie 14:30.');
      const d0 = dayOf(day).date;
      when = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate(), +m[1], +m[2]);
      if (!startDate || +when !== +startDate) edit.start = when;
      if (therapist && therapist !== p.therapistId) edit.providerId = therapist;
      if (room) edit.resourceId = room;
    } else if (seats !== Number(p.seats ?? 1)) edit.seats = seats;
    if (!Object.keys(edit).length) return notify('Nic nie zmieniono');
    // przerwa obowiązuje klientów, właściciel dostaje tylko uwagę (dla najbliższych 15 dni, tyle zna aplikacja)
    const to = edit.providerId ?? p.therapistId;
    const gap = when && to && ownRow && (edit.start || edit.providerId)
      ? missingBreak(taken, to, when, new Date(+when + (+ownRow.end - +ownRow.start)), to === p.therapistId ? ownRow.breakMin ?? 0 : breakFor(rules, to, null), to === p.therapistId ? startDate : null) : null;
    const lines = [
      edit.start ? `Nowy termin: ${formatDateTime(when!)}` : null,
      edit.providerId ? `Masażysta: ${therapists.find((t) => t.id === edit.providerId)?.name ?? ''}` : null,
      edit.resourceId ? `Gabinet: ${rooms.find((r) => r.id === edit.resourceId)?.name ?? ''}` : null,
      edit.seats ? `Liczba osób: ${edit.seats}` : null,
      edit.forName !== undefined ? `Imię: ${edit.forName || '—'}` : null,
      edit.note !== undefined ? 'Notatka zmieniona' : null,
      gap ? 'Uwaga: między masażami zabraknie pełnej przerwy.' : null,
    ].filter(Boolean).join('\n');
    confirmAsk('Zapisać zmiany?', `${lines}${p.what ? `\n\n${p.what}` : ''}\n\nKlient dostanie powiadomienie o zmianie terminu lub liczby osób.`, 'Zapisz', async () => {
      setBusy(true);
      try { await editBooking(p.bookingId!, edit); notify('Zapisano'); router.back(); }
      catch (e) { notify('Nie udało się zapisać', (e as Error).message); }
      finally { setBusy(false); }
    });
  };

  const saveMassage = () => {
    if (!p.bookingId) return;
    const cur = services.find((s) => s.id === svc);
    const v = cur?.variants.find((x) => x.id === variant);
    const priceNum = owner ? moneyFromText(price) ?? undefined : undefined;
    const priceChanged = priceNum !== undefined && String(priceNum) !== String(Number((p.price ?? '').replace(',', '.')));
    if (priceNum !== undefined && (!Number.isFinite(priceNum) || priceNum < 0 || priceNum > 10000)) return notify('Cena', 'Wpisz kwotę od 0 do 10 000 zł.');
    if (!v && !priceChanged) return notify('Nic nie zmieniono', owner ? 'Wybierz masaż i czas albo wpisz nową cenę.' : 'Wybierz masaż i czas.');
    const edit: Parameters<typeof editMassage>[1] = {};
    if (v && cur) { edit.serviceId = cur.id; edit.variantId = v.id; }
    if (priceChanged) edit.price = priceNum;
    const lines = [v && cur ? `Masaż: ${cur.name}, ${v.minutes} min` : null,
      priceChanged ? `Cena: ${priceNum} zł` : v ? 'Cena: wg cennika (u masażysty — jego cena; rezerwacja z promocji zostaje w cenie promocji)' : null,
      v && startDate && p.therapistId && missingBreak(taken, p.therapistId, startDate, new Date(+startDate + v.minutes * 60_000), breakFor(rules, p.therapistId, v.id), startDate)
        ? 'Uwaga: między masażami zabraknie pełnej przerwy.' : null].filter(Boolean).join('\n');
    confirmAsk('Zmienić masaż?', `${lines}\n\nCzas trwania i bufor sprzątania przesuną się, baza sprawdzi, czy masażysta i gabinet są wolni.`, 'Zapisz', async () => {
      setBusy(true);
      try { await editMassage(p.bookingId!, edit); notify('Zapisano'); router.back(); }
      catch (e) { notify('Nie udało się zapisać', (e as Error).message); }
      finally { setBusy(false); }
    });
  };

  const move = () => {
    if (!p.bookingId || !moveDay) return;
    confirmAsk('Przenieść na inny wieczór?', `${dayLabel(dayOf(moveDay))}. Klient dostanie powiadomienie.`, 'Przenieś', async () => {
      setBusy(true);
      try { await moveEveningBooking(p.bookingId!, moveDay); notify('Przeniesiono'); router.back(); }
      catch (e) { notify('Nie udało się przenieść', (e as Error).message); }
      finally { setBusy(false); }
    });
  };

  const cancel = async () => {
    if (!p.bookingId) return;
    // pakiet z promocji albo z bonu: gdy odwołujemy my, druga część zostaje do decyzji klienta (0095), więc zawsze pytamy, kto odwołuje
    let pack: Awaited<ReturnType<typeof saunaAdmin.packageInfo>>;
    try { pack = await saunaAdmin.packageInfo(p.bookingId); } catch (e) { return notify('Nie udało się', (e as Error).message); } // bez tego nie wiemy, czy druga część ma zostać
    const info = !hasAccount ? 'Ten klient nie ma konta, więc zadzwoń do niego.' : tell || !owner ? 'Klient od razu dostanie wiadomość.' : 'Klient NIE dostanie wiadomości.';
    askCancel({ bookingId: p.bookingId, title: 'Odwołać wizytę?', message: `${p.what ? `${p.what}\n\n` : ''}Termin będzie znowu wolny. ${info}`, yes: 'Odwołaj wizytę',
      rules, hasAccount, pack, owner }, async (byClient) => {
      setBusy(true); setCancelling(true);
      try {
        const keepOther = !!pack && !byClient; // recepcja odwołuje bez dopisku, klient zawsze dostaje wiadomość (0094, 0096)
        if (owner) await cancelVisit(p.bookingId!, { clientNote: tell ? reason : '', notify: tell }, byClient, keepOther);
        else await saunaAdmin.cancelGuest(p.bookingId!, byClient, keepOther);
        notify('Wizyta odwołana', pack ? packageDone(byClient, owner) : undefined); router.back();
      }
      catch (e) { notify('Nie udało się odwołać', (e as Error).message); }
      finally { setBusy(false); setCancelling(false); }
    });
  };

  // No-show (0078): only after the visit has started. Screens open this one only for active, unsettled bookings;
  // the database checks status, time and settlement again and shows its own message.
  const started = !!startDate && +startDate <= Date.now();
  const noShow = () => {
    if (!p.bookingId) return;
    // the mark is taken back on the client's card, which a guest without an account does not have
    const info = hasAccount ? 'Karnet, bon ani dukaty nie wracają same. Żeby je oddać, cofnij nieobecność w karcie klienta i odwołaj rezerwację.'
      : 'Ten klient nie ma konta, więc nieobecności nie cofniesz w aplikacji.';
    confirmAsk('Zaznaczyć nieobecność?', `Rezerwacja zniknie z listy. ${info}`, 'Zaznacz nieobecność', async () => {
      setBusy(true); setMarking(true);
      try {
        const r = await markNoShow(p.bookingId!, true);
        notify('Zapisano', `Nieobecność zaznaczona.${r.blocked ? ` Klient ma ${noShowLine(r.noShows)} i zablokowane rezerwacje online.` : ''}`);
        router.back();
      } catch (e) { notify('Nie udało się', (e as Error).message); }
      finally { setBusy(false); setMarking(false); }
    });
  };

  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: 'Zmień rezerwację', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Text style={as.h1}>Zmień rezerwację</Text>
        {p.what ? <Text style={as.hint}>{p.what}</Text> : null}

        {massage ? (
          <Card>
            <Label hint="Czas trwania zostaje taki sam. Baza sprawdzi, czy masażysta pracuje i czy gabinet jest wolny.">Termin</Label>
            <View style={as.wrap}>{days.map((d) => <Pill key={isoDate(d.date)} label={dayLabel(d)} selected={day === isoDate(d.date)} onPress={() => setDay(isoDate(d.date))} />)}</View>
            <Field label="Godzina" value={time} onChangeText={setTime} placeholder="np. 14:30" keyboardType="numbers-and-punctuation" max={5} />
            <Label hint="Bez wyboru zostaje bez zmian">Masażysta</Label>
            <View style={as.wrap}>{therapists.map((t) => <Pill key={t.id} label={t.name} selected={therapist === t.id} onPress={() => setTherapist(t.id)} />)}</View>
            <Label hint="Bez wyboru zostaje bez zmian">Gabinet</Label>
            <View style={as.wrap}>{rooms.map((r) => <Pill key={r.id} label={r.name} selected={room === r.id} onPress={() => setRoom(room === r.id ? null : r.id)} />)}</View>
          </Card>
        ) : (
          <Card>
            <Row right={<Stepper label="Liczba osób" value={seats} step={1} min={1} max={200} format={(v) => String(v)} onChange={setSeats} />}>
              <Label hint="Baza sprawdzi, czy są wolne miejsca">Liczba osób</Label>
            </Row>
          </Card>
        )}

        <Card>
          <Field label="Imię i nazwisko" value={name} onChangeText={setName} max={80} placeholder="np. Anna Kowalska" />
          {p.bookingId ? <ClientRemarks bookingId={p.bookingId} note={p.clientRemarks ?? ''} canDelete={owner} /> : null}
          {!owner && hasHidden(p.note) ? (
            <>
              <Label hint="Jest w niej ukryty telefon albo e-mail, więc poprawia ją właściciel.">Notatka</Label>
              <Text style={as.body}>{p.note}</Text>
            </>
          ) : <Field label="Notatka (np. telefon)" hint={HEALTH_HINT} value={note} onChangeText={setNote} max={500} multiline />}
        </Card>
        <Btn label={busy ? 'Zapisuję…' : 'Zapisz zmiany'} onPress={busy ? undefined : save} disabled={busy} />

        {massage ? (
          <Card>
            <Label hint={owner ? 'Zmiana rodzaju, czasu i ceny zarezerwowanego masażu. Bez wyboru czasu zostaje jak jest.' : 'Cena idzie za cennikiem. Inną cenę ustala właściciel.'}>{owner ? 'Masaż i cena' : 'Inny masaż'}</Label>
            <View style={as.wrap}>{services.map((s) => <Pill key={s.id} label={serviceLabel(s)} selected={svc === s.id} onPress={() => { setSvc(s.id); setVariant(null); }} />)}</View>
            {svc ? (
              <View style={as.wrap}>
                {(services.find((s) => s.id === svc)?.variants ?? []).map((v) => (
                  <Pill key={v.id} label={`${v.minutes} min${v.price != null ? ` · ${v.price} zł` : ''}`} selected={variant === v.id} onPress={() => setVariant(v.id)} />
                ))}
              </View>
            ) : null}
            {owner ? <Field label="Cena tej wizyty (zł)" hint="Po zmianie masażu cena idzie za cennikiem — wpisz własną kwotę, żeby ją nadpisać" value={price}
              onChangeText={setPrice} keyboardType="decimal-pad" max={8} /> : null}
            <Btn label={busy ? 'Zapisuję…' : owner ? 'Zapisz masaż i cenę' : 'Zapisz masaż'} kind="secondary" onPress={busy ? undefined : saveMassage} disabled={busy} />
          </Card>
        ) : null}

        {started && owner ? (
          <Card>
            <Label hint={hasAccount ? 'Nieobecność zapisze się w karcie klienta. Klient nie dostanie wiadomości.' : 'Ten klient nie ma konta, więc nieobecność zapisze się tylko przy tej rezerwacji.'}>Klient się nie pojawił?</Label>
            <Btn label={marking ? 'Zapisuję…' : 'Nieobecność'} kind="secondary" onPress={busy ? undefined : noShow} disabled={busy}
              accessibilityLabel={marking ? 'Zapisuję nieobecność' : 'Zaznacz nieobecność klienta'} />
          </Card>
        ) : null}

        {massage ? (
          <Card>
            <Label hint="Termin od razu będzie znowu wolny">Odwołanie wizyty</Label>
            {hasAccount ? !owner ? <Text style={as.hint}>Klient od razu dostanie wiadomość o odwołaniu.</Text> : (
              <>
                <ToggleRow label="Powiadom klienta" hint="Wiadomość w aplikacji o odwołaniu" value={tell} onChange={setTell} />
                {tell ? <Field label="Powód dla klienta (do 300 znaków, opcjonalnie)" hint="Klient zobaczy ten tekst w wiadomości o odwołaniu" value={reason}
                  onChangeText={setReason} multiline max={300} placeholder="np. choroba masażysty, zapraszamy w innym terminie" /> : null}
              </>
            ) : <Text style={as.hint}>Ten klient nie ma konta w aplikacji, więc o odwołaniu powiedz mu przez telefon.</Text>}
            <Btn label={cancelling ? 'Odwołuję…' : 'Odwołaj wizytę'} kind="danger" onPress={busy ? undefined : cancel} disabled={busy}
              accessibilityLabel={cancelling ? 'Odwołuję wizytę' : 'Odwołaj tę wizytę'} />
          </Card>
        ) : null}

        {evening ? (
          <Card>
            <Label hint="Rezerwacja przechodzi na wybrany wieczór, jeśli są tam wolne miejsca">Przenieś na inny wieczór</Label>
            <View style={as.wrap}>{DAYS.map((d) => <Pill key={isoDate(d.date)} label={dayLabel(d)} selected={moveDay === isoDate(d.date)} onPress={() => setMoveDay(isoDate(d.date))} />)}</View>
            <Btn label="Przenieś" kind="secondary" onPress={busy || !moveDay ? undefined : move} disabled={busy || !moveDay} />
          </Card>
        ) : null}
        <HistoryLink kind="booking" id={p.bookingId} />
      </ScrollView>
    </View>
  );
}
