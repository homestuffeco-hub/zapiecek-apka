import Constants from 'expo-constants';
import { router, useFocusEffect } from 'expo-router';
import { deleteWarnings } from '@/src/account-delete';
import { textOf, useConfig } from '@/src/app-config';
import { CallUs } from '@/src/call-us';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { cancelBooking, reloadAvailability, useAvailability } from '@/src/availability';
import { changePassword, deleteMyAccount, refreshed, signOut, sureWrite, type ApiError } from '@/src/backend';
import { forgetLogin } from '@/src/login-memory';
import { versionLabel } from '@/src/app-updates';
import { CrashReportsCard } from '@/src/crash-card';
import { LoginScreen, NamePrompt } from '@/src/login-ui';
import { unregisterPush } from '@/src/notifications';
import { pushSummary, useMySettings } from '@/src/settings';
import { addToCalendar, CALENDAR_NOTE, rentalTerm, visitTerm, type Term } from '@/src/calendar-link';
import { formatPrice } from '@/src/catalog';
import { cancelUntil, canCancelNow, otherPart } from '@/src/massage-rules';
import { plural } from '@/src/plural';
import { reloadEvents, reloadSauna } from '@/src/sauna';
import { notOver, refreshAfterCancel, refreshBookings, retry, useSession, type MyBooking } from '@/src/session';
import { failTitle, freshVisit } from '@/src/sure-booking';
import { deleteRemarks, loadMyRemarks, pastRemarks, type MyRemark } from '@/src/remarks';
import { useAppearance } from '@/src/appearance';
import { choiceName } from '@/src/theme-ui';
import { formatDateTime, formatTime } from '@/src/slots';
import { reloadPromotions, usePromotions } from '@/src/promotions';
import { cancelMyRental, canRemove, canWithdraw, hideMyRental, loadMyRentals, rentalLabel, upcomingRentals, useRental, type MyRental } from '@/src/rental';
import { C } from '@/src/theme';
import { Button, Card, confirmAsk, LegalLinks, notify, PasswordInput, st } from '@/src/ui';
import { useHold } from '@/src/use-hold';
import { clearMyVouchers, money, useVouchers, VOUCHER_PACKAGE } from '@/src/vouchers';
import { askPayWithVoucher, bestVoucher, bookingNeed, unpayVoucher } from '@/src/voucher-pay';
import { clearMyPasses, entriesText, usePasses } from '@/src/passes';
import { askPayWithDukaty, askUnpayDukaty, dukatyFor } from '@/src/dukaty-pay';
import { clearWallet, dukaty, useWallet, visitsLeft, zl } from '@/src/loyalty';

// Przełączniki promocji: osobne, domyślnie włączone (decyzja właściciela 29.11.2026); zalogowany — zapis w bazie z datą.
const input = { minHeight: 48, borderWidth: 1, borderColor: C.line, borderRadius: 12, paddingHorizontal: 12, color: C.text, backgroundColor: C.surface, fontSize: 16 } as const;
const roleLabel = (role: string, therapist: string | null, desk: boolean) =>
  role === 'admin' ? 'Właściciel' : [desk ? 'Recepcja / Menedżer' : null, therapist ? 'Masażysta' : null].filter(Boolean).join(' · ') || 'Klient';

// Ustaw / zmień hasło (także konto z Google/Facebooka albo z kodu e-mail może dodać hasło).
function PasswordChange() {
  const [open, setOpen] = useState(false);
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  if (!open) return <Button label="Ustaw / zmień hasło" variant="ghost" onPress={() => setOpen(true)} />;
  return (
    <Card>
      <Text style={st.label}>Nowe hasło</Text>
      <PasswordInput value={pw} onChangeText={setPw} placeholder="Nowe hasło (min. 8 znaków)"
        autoComplete="new-password" style={input} accessibilityLabel="Nowe hasło" />
      <Button label={busy ? 'Chwileczkę…' : 'Zapisz hasło'} onPress={busy ? undefined : async () => {
        setBusy(true);
        try { await changePassword(pw); setPw(''); setOpen(false); notify('Hasło zapisane'); }
        catch (e) { notify('Nie udało się zmienić hasła', (e as Error).message); }
        finally { setBusy(false); }
      }} />
      <Button label="Anuluj" variant="ghost" onPress={() => { setPw(''); setOpen(false); }} />
    </Card>
  );
}

// „Opłacone bonem nr 1003 (170 zł)” albo z dopłatą na miejscu.
function voucherText(v: NonNullable<MyBooking['voucher']>, total: number | null) {
  if (v.kind === 'service' || v.amount == null) return `Opłacone bonem nr ${v.number}`;
  const rest = total == null ? 0 : Math.max(0, total - v.amount);
  return `Bon nr ${v.number}: ${money(v.amount)}${rest > 0 ? ` · dopłata na miejscu ${formatPrice(rest)}` : ' · opłacone'}`;
}

// Uwagi, które klient wpisał dla masażysty (0095): może je usunąć także po wizycie; 30 dni po niej znikają same.
function Remarks({ r, onGone }: { r: MyRemark; onGone: (id: string) => void }) {
  const { busy, hold, free } = useHold();
  const remove = hold(() => confirmAsk('Usunąć uwagi?', 'Masażysta też ich już nie zobaczy. Jeśli to coś ważnego dla masażu, powiedz o tym na miejscu.', 'Usuń uwagi', async () => {
    try { await deleteRemarks(r.bookingId); onGone(r.bookingId); } catch (e) { notify('Nie udało się usunąć', (e as Error).message); }
    free();
  }, free));
  return (
    <View style={{ gap: 2 }}>
      <Text style={st.muted}>Twoje uwagi: {r.note}</Text>
      <Button label="Usuń uwagi" variant="ghost" disabled={busy} onPress={remove} />
    </View>
  );
}

const AddToCalendar = ({ term }: { term: Term | null }) => (term
  ? <Button label="📅 Dodaj do kalendarza" variant="ghost" style={{ marginVertical: 6 }} onPress={() => addToCalendar(term)} /> : null); // odstęp od „Odwołaj”, żeby nie trafić w nie palcem

function BookingRow({ b, other, remark, onRemarkGone }: { b: MyBooking; other: MyBooking | null; remark?: MyRemark; onRemarkGone: (id: string) => void }) {
  const start = b.start ? new Date(b.start) : null;
  const end = b.end ? new Date(b.end) : null;
  const massage = b.kind === 'masaz';
  const title = b.service ?? (massage ? 'Masaż' : 'Wieczór w saunie');
  const seats = b.seats ?? 1;
  // bez bonu, dukatów i karnetu „do zapłaty” z bazy to dokładna cena (promocja dla grupy bywa niepodzielna co do grosza)
  const exact = !b.pass && !b.voucher && !b.dukaty && !b.settled && b.due != null ? b.due : null;
  const total = exact ?? (b.price == null ? null : massage ? b.price : b.price * seats);
  const included = !!b.package && !b.packageMain; // wieczór w pakiecie: cena jest przy masażu
  // Odwołać w aplikacji można do terminu z zasad (masaż i wydarzenie), nie po rozpoczęciu i nie po rozliczeniu — potem baza i tak odmówi.
  const now = new Date();
  const { rules } = useAvailability(); // zasady przychodzą z bazy później niż wizyty, więc wiersz musi się wtedy odświeżyć
  const canCancel = canCancelNow(b, rules, now, other);
  // Zapłacić bonem albo dukatami można dalej, aż do rozpoczęcia: okno dotyczy tylko odwołania.
  const payUntil = cancelUntil(b, { ...rules, cancelEnforce: false });
  const canPay = !payUntil || payUntil > now;
  const over = !notOver(b, now);
  const { mine } = useVouchers();
  const wallet = useWallet();
  const voucher = b.pass || b.voucher || b.settled || included ? null : bestVoucher(bookingNeed(b), mine);
  const dk = canPay ? dukatyFor(b, wallet) : null;
  // nowa baza (0021) podaje „do zapłaty” po bonie i dukatach
  const payLine = b.settled ? 'Rozliczona — dziękujemy za wizytę!'
    : b.pass ? null
    : b.due !== undefined && (b.voucher || b.dukaty)
      ? [b.voucher ? `bon nr ${b.voucher.number}${b.voucher.amount != null ? `: ${money(b.voucher.amount)}` : ''}` : null,
        b.dukaty ? `${dukaty(b.dukaty.points)}: ${zl(b.dukaty.value)}` : null,
        b.due == null ? null : b.due > 0 ? `do zapłaty na miejscu ${formatPrice(b.due)}` : 'opłacone'].filter(Boolean).join(' · ')
    : null;
  // a massage + sauna voucher (0084): giving up the payment also cancels the sauna evening of that day
  const withEvening = !!b.package && !b.promotion;
  const { busy, hold, free } = useHold();
  const unpay = hold(() => confirmAsk('Zrezygnować z płatności bonem?', `Bon wróci na Twoje konto, a za wizytę zapłacisz na miejscu.${withEvening ? ' Wejście na saunę tego dnia też odwołamy.' : ''}`, 'Tak, oddaj bon', async () => {
    try {
      await unpayVoucher(b.id);
      if (withEvening) reloadSauna().catch(() => {}); // the seats are free again
      notify('Bon wrócił na konto', withEvening ? 'Wieczór w saunie jest odwołany.' : undefined);
    } catch (e) {
      notify(failTitle(e, 'Nie udało się'), (e as Error).message);
      if ((e as ApiError).code !== 'unsure') await refreshBookings();
    }
    free();
  }, free));
  const cancel = hold(() => confirmAsk(massage ? 'Odwołać wizytę?' : 'Odwołać rezerwację?', `${title}${start ? `, ${formatDateTime(start)}` : ''}${b.package ? `\n\n${b.promotion ? `To część promocji „${b.promotion}”` : VOUCHER_PACKAGE}. Odwołamy cały pakiet: masaż i wieczór w saunie.` : ''}`, 'Odwołaj', async () => {
    try {
      await sureWrite<unknown>(() => cancelBooking(b.id), async () => {
        if (await freshVisit(b.id)) return null;
        await refreshed(reloadAvailability());
        return true;
      }, 'Nie wiemy, czy odwołanie się zapisało. Sprawdź w Koncie, gdy wróci internet.');
      await Promise.all([refreshAfterCancel(b), refreshed(massage && !b.package ? null : reloadSauna(), massage ? null : reloadEvents())]);
      notify('Odwołano', b.package ? 'Cały pakiet jest odwołany.' : massage ? 'Termin jest znowu wolny.' : 'Miejsca wróciły do puli.');
    } catch (e) {
      // odmowa, bo wizyta jest już odwołana (na drugim telefonie albo przez nas): z listy znika, więc „nie udało się” byłoby mylące
      const gone = (e as ApiError).code !== 'unsure' && await freshVisit(b.id).then((x) => !x, () => false);
      if (gone) notify('Ta rezerwacja jest już odwołana'); else notify(failTitle(e, 'Nie udało się odwołać'), (e as Error).message);
    }
    free();
  }, free));
  return (
    <View style={{ gap: 2, borderTopWidth: 1, borderColor: C.line, paddingTop: 10 }}>
      <Text style={st.label}>{massage ? 'Masaż' : b.kind === 'sauna' ? 'Sauna' : 'Wydarzenie'}</Text>
      <Text style={[st.body, { fontWeight: '700' }]}>{title}{b.minutes ? ` · ${b.minutes} min` : ''}{!massage ? ` · ${seats} ${plural(seats, 'osoba', 'osoby', 'osób')}` : ''}</Text>
      <Text style={st.muted}>{start ? formatDateTime(start) : ''}{!massage && end ? `–${formatTime(end)}` : ''}{b.therapist ? ` · ${b.therapist}` : ''}{b.room ? ` · ${b.room}` : ''}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={[st.muted, { flex: 1 }]}>{b.pass
          ? `Opłacone karnetem nr ${b.pass.number}${!massage && b.pass.entries > 1 ? ` (${entriesText(b.pass.entries)})` : ''}`
          : payLine ?? (b.voucher ? voucherText(b.voucher, total)
          : included ? (b.promotion ? `W cenie promocji „${b.promotion}”` : VOUCHER_PACKAGE)
          : total == null ? 'Cena do ustalenia · płatność na miejscu' : `${formatPrice(total)} · płatność na miejscu`)}{b.status === 'pending' ? ' · czeka na potwierdzenie' : ''}</Text>
        {canCancel ? <Button label="Odwołaj" variant="ghost" disabled={busy} onPress={cancel} />
          : over ? <Text style={st.muted}>Zakończona</Text> : null}
      </View>
      {canCancel || over || b.settled ? null
        : <View><Text style={st.muted}>{other?.settled ? 'Część tego pakietu jest już rozliczona.' : 'Termin bezpłatnego odwołania minął.'} Zadzwoń do nas.</Text><CallUs /></View>}
      <AddToCalendar term={visitTerm(b, now)} />
      {canPay && !b.pass && !b.voucher && voucher ? (
        <Button label={`🎁 Zapłać bonem (${voucher.kind === 'amount' ? money(voucher.balance) : 'na tę usługę'})`} variant="ghost" disabled={busy}
          onPress={hold(() => askPayWithVoucher(b.id, voucher, free))} />
      ) : null}
      {dk ? (
        <Button label={`💰 Zapłać dukatami (masz ${dukaty(dk.balance)})`} variant="ghost" disabled={busy} onPress={hold(() => askPayWithDukaty(b, free))} />
      ) : null}
      {canCancel && b.dukaty && !b.settled ? (
        <Button label="Nie płać dukatami — wracają do portfela" variant="ghost" disabled={busy} onPress={hold(() => askUnpayDukaty(b, free))} />
      ) : null}
      {canCancel && b.voucher && !b.settled ? (
        <Button label="Nie płać bonem — bon wraca" variant="ghost" disabled={busy} onPress={unpay} />
      ) : null}
      {b.partLeft && !over && !b.settled ? <Text style={st.muted}>Drugą część pakietu odwołaliśmy. Tę możesz zostawić i zapłacić mniej niż za cały pakiet albo odwołać bez kosztów, także w ostatniej chwili.</Text> : null}
      {busy ? <Text style={st.muted}>Chwileczkę…</Text> : null}
      {remark ? <Remarks r={remark} onGone={onRemarkGone} /> : null}
      {over ? <Button label="⭐ Oceń wizytę" variant="ghost" onPress={() => router.push({ pathname: '/opinia', params: { b: b.id } })} /> : null}
    </View>
  );
}

// Wynajem sauny na wyłączność wśród wizyt (uwaga Pawła nr 24): stan prośby, a przed potwierdzeniem także wycofanie.
// Odwołane i odrzucone klient może usunąć ze swojej listy (uwaga nr 39).
function RentalRow({ r }: { r: MyRental }) {
  const price = r.price ?? r.quote;
  const { busy, hold, free } = useHold();
  const withdraw = hold(() => confirmAsk('Wycofać prośbę?', 'Termin nie będzie na Ciebie czekał.', 'Wycofaj', async () => {
    try { await cancelMyRental(r.id); notify('Prośba wycofana'); } catch (e) { notify(failTitle(e, 'Nie udało się wycofać'), (e as Error).message); }
    free();
  }, free));
  const remove = hold(() => confirmAsk('Usunąć z listy?', 'Ten termin zniknie z Twoich wizyt.', 'Usuń', async () => {
    try { await hideMyRental(r.id); } catch (e) { notify('Nie udało się usunąć', (e as Error).message); }
    free();
  }, free));
  return (
    <View style={{ gap: 2, borderTopWidth: 1, borderColor: C.line, paddingTop: 10 }}>
      <Text style={st.label}>Wynajem na wyłączność</Text>
      <Text style={[st.body, { fontWeight: '700' }]}>{r.items.map((i) => i.name).join(' + ') || 'Sauna'}{r.people ? ` · ${r.people} ${plural(r.people, 'osoba', 'osoby', 'osób')}` : ''}</Text>
      <Text style={st.muted}>{r.start ? formatDateTime(r.start) : ''}{r.end ? `–${formatTime(r.end)}` : ''}{price == null ? '' : ` · ${formatPrice(price)}, płatność na miejscu`}</Text>
      <Text style={[st.body, { fontWeight: '700', color: r.status === 'accepted' ? C.accent : r.status === 'rejected' || r.status === 'cancelled' ? C.danger : C.text }]}>{r.status === 'accepted' ? '✓ ' : ''}{rentalLabel(r)}</Text>
      <AddToCalendar term={rentalTerm(r)} />
      {canWithdraw(r) ? <Button label="Wycofaj prośbę" variant="ghost" disabled={busy} onPress={withdraw} />
        : canRemove(r) ? <Button label="Usuń" variant="ghost" disabled={busy} onPress={remove} />
        : r.status === 'accepted' ? <CallUs label="Odwołanie: zadzwoń" otherwise="Odwołanie: zadzwoń" /> : null}
    </View>
  );
}

export default function AccountScreen() {
  const s = useSession();
  const loggedIn = !!s.me;
  const { mine: myRentals, mineLoaded: rentalsLoaded } = useRental();
  const rentals = upcomingRentals(myRentals, new Date());
  const promotions = usePromotions().list;
  const [rentalsError, setRentalsError] = useState(false);
  const loadRentals = useCallback(() => loadMyRentals(loggedIn).then(() => setRentalsError(false), () => setRentalsError(true)), [loggedIn]);
  useFocusEffect(useCallback(() => { loadRentals(); reloadPromotions().catch(() => {}); }, [loadRentals]));
  // uwagi do wizyt; bez nich lista wizyt działa dalej, a przycisk „Usuń uwagi” pojawi się przy następnym wejściu
  const myId = s.me?.id;
  const [loaded, setLoaded] = useState<{ me?: string; list: MyRemark[] }>({ list: [] });
  const remarks = myId && loaded.me === myId ? loaded.list : []; // nigdy uwagi osoby, która była zalogowana wcześniej
  const remarkGone = (id: string) => setLoaded((cur) => ({ ...cur, list: cur.list.filter((r) => r.bookingId !== id) }));
  useFocusEffect(useCallback(() => {
    let alive = true;
    if (myId) loadMyRemarks().then((list) => { if (alive) setLoaded({ me: myId, list }); }, () => {});
    return () => { alive = false; };
  }, [myId]));
  const oldRemarks = pastRemarks(remarks, s.bookings);
  const ap = useAppearance();
  const settings = useMySettings();
  const live = s.mode === 'live';
  // nagłówek od właściciela i tylko włączone części (0071): wyłączone dukaty, karnety albo bony znikają z Konta
  const cfg = useConfig();
  const f = cfg.features;
  const T = (key: string) => textOf(cfg, key);
  const canSchedule = s.isOwner || !!s.me?.therapistId || !!s.desk;
  const panelName = s.isOwner ? 'Panel właściciela' : s.desk ? 'Panel recepcji' : 'Panel masażysty';
  const logOut = async () => { await unregisterPush(); clearMyVouchers(); clearMyPasses(); clearWallet(); await signOut(); };
  const { mine, mineLoaded: vouchersLoaded } = useVouchers();
  const myVouchers = mine.filter((v) => v.state === 'active' || v.state === 'pending');
  const pendingVouchers = mine.filter((v) => v.state === 'pending').length;
  const { mine: allPasses, mineLoaded: passesLoaded } = usePasses();
  const myPasses = allPasses.filter((p) => p.state === 'active' || p.state === 'pending');
  const wallet = useWallet();
  // wizyta przed nami, której zapłata (bon, karnet) już nie wróci, bo minął termin odwołania; te same warunki co delete_my_account
  const { rules } = useAvailability();
  const prepaid = (late: boolean) => {
    const now = new Date();
    return s.bookings.filter((b) => {
      const until = cancelUntil(b, rules, otherPart(b, s.bookings));
      return (b.voucher || b.pass) && !b.settled && !!b.start && new Date(b.start) > now && (rules.cancelEnforce && !!until && until <= now) === late;
    });
  };
  const lostPay = () => prepaid(true).length > 0;

  // wyłączony program dukatów: klient ich nigdy nie widział, więc nie straszymy
  const points = wallet ? [wallet, ...wallet.therapists].reduce((n, w) => n + (w.rules.enabled ? w.balance : 0), 0) : 0;
  const warnings = () => deleteWarnings({ passes: allPasses, vouchers: mine, returning: prepaid(false), dukaty: points, rentals: myRentals,
    loaded: vouchersLoaded && passesLoaded && !!wallet && rentalsLoaded && !rentalsError, now: new Date() })
    .map((w) => `• ${w}\n`).join('');

  return (
    <SafeAreaView style={st.screen} edges={['top']}>
      <ScrollView contentContainerStyle={st.content} keyboardShouldPersistTaps="handled">
        <Text style={st.h1}>{T('konto.title')}</Text>

        {live && !s.ready && !s.me ? <Card><Text style={st.muted}>Wczytuję konto…</Text></Card> : null}
        {live && s.ready && s.error ? (
          <Card style={{ borderColor: C.danger }}>
            <Text style={st.label}>Brak połączenia</Text>
            <Text style={st.body}>{s.error}</Text>
            <Button label="Spróbuj ponownie" variant="ghost" onPress={() => retry()} />
          </Card>
        ) : null}
        {live && s.ready && !s.me && !s.signedIn ? <LoginScreen /> : null}
        {live && s.ready && !s.me && !s.signedIn ? (
          <Text style={st.muted}>Właściciel i masażyści logują się tak samo jak klienci — po zalogowaniu na dole ekranu pojawi się zakładka „Panel”.</Text>
        ) : null}

        {live && s.me && !s.me.fullName ? <NamePrompt /> : null}
        {live && s.me ? (
          <Card>
            <Text style={st.label}>{roleLabel(s.me.role, s.me.therapistId, !!s.desk)}</Text>
            <Text style={st.h2}>{s.me.fullName || s.me.email || s.me.phone}</Text>
            {s.me.fullName && (s.me.email || s.me.phone) ? <Text style={st.muted}>{s.me.email ?? s.me.phone}</Text> : null}
            {s.me.role === 'admin' ? <Text style={st.muted}>Masz dostęp do panelu właściciela.</Text> : null}
            <Button label="Wyloguj" variant="ghost" onPress={logOut} />
          </Card>
        ) : null}

        {!live ? (
          <Card>
            <Text style={st.label}>{s.mode === 'preview' ? 'Podgląd na żywo' : 'Dane przykładowe'}</Text>
            <Text style={st.body}>{s.mode === 'preview'
              ? 'Panel i grafik działają na prawdziwej bazie przez Twoje połączenie z Supabase. Logowanie i rezerwacje klientów działają w aplikacji na telefonie.'
              : 'Bez połączenia z bazą — wszystko, co zmienisz, zostaje tylko na tym urządzeniu.'}</Text>
          </Card>
        ) : null}

        {canSchedule ? (
          <Pressable accessibilityRole="button" accessibilityLabel={`Otwórz: ${panelName}`} onPress={() => router.push('/panel')}>
            <Card style={{ backgroundColor: C.accent, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[st.h2, { color: C.onAccent }]}>{panelName}</Text>
                <Text style={{ color: C.onAccent }}>{s.isOwner ? 'Plan dnia, grafik, oferta, sauna, wydarzenia, bony, dukaty' : s.desk ? 'Plan dnia, klienci, bony, karnety, wynajem' : 'Mój plan dnia i mój grafik'}</Text>
              </View>
              <Text style={{ color: C.onAccent, fontWeight: '800', fontSize: 18 }}>›</Text>
            </Card>
          </Pressable>
        ) : null}

        {live && s.me ? (
          <Card>
            <Text style={st.label}>Moje wizyty</Text>
            {s.bookings.map((b) => <BookingRow key={b.id} b={b} other={otherPart(b, s.bookings)} remark={remarks.find((r) => r.bookingId === b.id)} onRemarkGone={remarkGone} />)}
            {rentals.map((r) => <RentalRow key={r.id} r={r} />)}
            {s.bookings.some((b) => visitTerm(b)) || rentals.some((r) => rentalTerm(r)) ? <Text style={st.muted}>{CALENDAR_NOTE}</Text> : null}
            {rentalsError ? (
              <>
                <Text style={st.muted}>Nie udało się wczytać Twoich wynajmów.</Text>
                <Button label="Spróbuj ponownie" variant="ghost" onPress={loadRentals} />
              </>
            ) : !s.error && !s.bookings.length && !rentals.length ? <Text style={st.muted}>Nie masz zaplanowanych wizyt.</Text> : null}
            {/* uwaga Pawła nr 24: wynajem obok masażu i wydarzeń; przyciski zostają także, gdy są już wizyty */}
            <View style={st.row}>
              <Button label="Masaż" style={{ flex: 1 }} onPress={() => router.push('/masaz')} />
              <Button label="Wydarzenia" style={{ flex: 1 }} onPress={() => router.push('/wydarzenia')} />
            </View>
            <Button label="Wynajem na wyłączność" onPress={() => router.push('/wynajem')} />
            {promotions.slice(0, 3).map((p) => <Button key={p.id} label={`Promocja: ${p.title}`} variant="ghost" onPress={() => router.push({ pathname: '/promocja', params: { id: p.id } })} />)}
          </Card>
        ) : null}

        {live && s.me && oldRemarks.length ? (
          <Card>
            <Text style={st.label}>Uwagi do minionych wizyt</Text>
            <Text style={st.muted}>Znikną same 30 dni po wizycie. Możesz je też usunąć teraz.</Text>
            {oldRemarks.map((r) => (
              <View key={r.bookingId} style={{ gap: 2, borderTopWidth: 1, borderColor: C.line, paddingTop: 10 }}>
                {r.start ? <Text style={[st.body, { fontWeight: '700' }]}>{formatDateTime(r.start)}</Text> : null}
                <Remarks r={r} onGone={remarkGone} />
              </View>
            ))}
          </Card>
        ) : null}

        {f.dukaty && (!live || s.me) && wallet?.rules.enabled ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Mój portfel — dukaty i karta wizyt" onPress={() => router.push('/portfel')}>
            <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={st.label}>Mój portfel</Text>
                <Text style={st.body}>{dukaty(wallet.balance)} = {zl(wallet.value)}</Text>
                {wallet.rules.stampsEnabled ? <Text style={st.muted}>Karta wizyt {wallet.card.count}/{wallet.card.size} · jeszcze {visitsLeft(wallet.card)} do nagrody</Text> : null}
              </View>
              <Text style={{ color: C.accent, fontWeight: '700' }}>💰</Text>
            </Card>
          </Pressable>
        ) : null}
        {f.karnety && (!live || s.me) ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Moje karnety" onPress={() => router.push('/karnety')}>
            <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={st.label}>Moje karnety</Text>
                <Text style={st.body}>{myPasses.length ? myPasses.map((p) => p.state === 'pending' ? `${p.title} — do opłacenia` : `${p.title}: ${entriesText(p.left)}`).join('\n') : 'Kilka wejść taniej — zobacz karnety'}</Text>
              </View>
              <Text style={{ color: C.accent, fontWeight: '700' }}>🎟️</Text>
            </Card>
          </Pressable>
        ) : null}
        {f.bony && (!live || s.me) ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Moje bony" onPress={() => router.push('/bony')}>
            <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={st.label}>Moje bony</Text>
                <Text style={st.body}>{myVouchers.length ? `${myVouchers.length} ${plural(myVouchers.length, 'bon', 'bony', 'bonów')}${pendingVouchers ? ` · ${pendingVouchers} do opłacenia` : ''}` : 'Kup bon na prezent albo dodaj otrzymany'}</Text>
              </View>
              <Text style={{ color: C.accent, fontWeight: '700' }}>🎁</Text>
            </Card>
          </Pressable>
        ) : null}

        {!live || s.me ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Ustawienia powiadomień" onPress={() => router.push('/powiadomienia')}>
            <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={st.label}>Powiadomienia</Text>
                <Text style={st.body}>{pushSummary(settings)}</Text>
                <Text style={st.muted}>Ustaw, jak często i o czym chcesz wiedzieć</Text>
              </View>
              <Text style={{ color: C.accent, fontWeight: '700' }}>Zmień</Text>
            </Card>
          </Pressable>
        ) : null}
        {live && s.me ? <Button label="Moje wiadomości" variant="ghost" onPress={() => router.push('/wiadomosci')} /> : null}

        <Pressable accessibilityRole="button" accessibilityLabel="Wygląd — kolory aplikacji" onPress={() => router.push('/wyglad')}>
          <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={st.label}>Wygląd</Text>
              <Text style={st.body}>{ap.mine ? `Twoje kolory: ${choiceName(ap.mine)}` : 'Kolory jak w Zapiecku'}</Text>
              <Text style={st.muted}>Wybierz kolory aplikacji na tym telefonie</Text>
            </View>
            <Text style={{ color: C.accent, fontWeight: '700' }}>🎨</Text>
          </Card>
        </Pressable>

        <CrashReportsCard />

        {live && s.me ? <PasswordChange /> : null}
        {live && s.me ? <Button label="Wyloguj" variant="ghost" onPress={logOut} /> : null}
        {live && s.me ? (
          <Button label="Usuń konto" variant="ghost"
            onPress={() => confirmAsk('Usunąć konto?',
              `${warnings() ? `Zanim usuniesz konto:\n${warnings()}\n` : ''}Usuniemy Twoje konto i dane. Zaplanowane wizyty zostaną odwołane. ${lostPay() ? 'Bon albo wejście z karnetu za wizytę, której termin odwołania już minął, nie wróci. ' : ''}Tej operacji nie da się cofnąć.`, 'Usuń konto', async () => {
                try {
                  await deleteMyAccount(forgetLogin);
                  notify('Konto usunięte', 'Dziękujemy za wspólny czas. Nowe konto możesz założyć w każdej chwili.');
                } catch (e) {
                  notify('Nie udało się usunąć konta', (e as Error).message);
                }
              })} />
        ) : null}
        <View style={{ alignItems: 'center' }}><CallUs label="Zadzwoń do nas:" /><LegalLinks /></View>
        <Text style={[st.muted, { textAlign: 'center', fontSize: 12 }]}>{versionLabel(Constants.expoConfig?.version)}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}
