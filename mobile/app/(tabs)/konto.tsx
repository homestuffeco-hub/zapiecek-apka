import Constants from 'expo-constants';
import { router, useFocusEffect } from 'expo-router';
import { textOf, useConfig } from '@/src/app-config';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { cancelBooking, useAvailability } from '@/src/availability';
import { changePassword, deleteMyAccount, signOut } from '@/src/backend';
import { versionLabel } from '@/src/app-updates';
import { LoginScreen, NamePrompt } from '@/src/login-ui';
import { unregisterPush } from '@/src/notifications';
import { pushSummary, useMySettings } from '@/src/settings';
import { formatPrice } from '@/src/catalog';
import { cancelUntil } from '@/src/massage-rules';
import { plural } from '@/src/plural';
import { reloadEvents, reloadSauna } from '@/src/sauna';
import { notOver, refreshBookings, retry, useSession, type MyBooking } from '@/src/session';
import { useAppearance } from '@/src/appearance';
import { choiceName } from '@/src/theme-ui';
import { formatDateTime, formatTime } from '@/src/slots';
import { reloadPromotions, usePromotions } from '@/src/promotions';
import { cancelMyRental, canRemove, canWithdraw, hideMyRental, loadMyRentals, rentalLabel, upcomingRentals, useRental, type MyRental } from '@/src/rental';
import { C } from '@/src/theme';
import { Button, Card, confirmAsk, notify, PrivacyLink, st } from '@/src/ui';
import { clearMyVouchers, money, useVouchers, VOUCHER_PACKAGE } from '@/src/vouchers';
import { askPayWithVoucher, bestVoucher, bookingNeed, unpayVoucher } from '@/src/voucher-pay';
import { clearMyPasses, entriesText, usePasses } from '@/src/passes';
import { askPayWithDukaty, askUnpayDukaty, dukatyFor } from '@/src/dukaty-pay';
import { clearWallet, dukaty, useWallet, visitsLeft, zl } from '@/src/loyalty';

// Przełączniki promocji: osobne, domyślnie włączone (decyzja właściciela 29.11.2026); zalogowany — zapis w bazie z datą.
const input = { minHeight: 48, borderWidth: 1, borderColor: C.line, borderRadius: 12, paddingHorizontal: 12, color: C.text, backgroundColor: C.surface, fontSize: 16 } as const;
const roleLabel = (role?: string, therapist?: string | null) =>
  role === 'admin' ? 'Właściciel' : therapist ? 'Masażysta' : 'Klient';

// Ustaw / zmień hasło (także konto z Google/Facebooka albo z kodu e-mail może dodać hasło).
function PasswordChange() {
  const [open, setOpen] = useState(false);
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  if (!open) return <Button label="Ustaw / zmień hasło" variant="ghost" onPress={() => setOpen(true)} />;
  return (
    <Card>
      <Text style={st.label}>Nowe hasło</Text>
      <TextInput value={pw} onChangeText={setPw} placeholder="Nowe hasło (min. 8 znaków)" placeholderTextColor="#8A7B6E"
        secureTextEntry autoComplete="new-password" style={input} accessibilityLabel="Nowe hasło" />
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

function BookingRow({ b }: { b: MyBooking }) {
  const start = b.start ? new Date(b.start) : null;
  const end = b.end ? new Date(b.end) : null;
  const massage = b.kind === 'masaz';
  const title = b.service ?? (massage ? 'Masaż' : 'Wieczór w saunie');
  const seats = b.seats ?? 1;
  // bez bonu, dukatów i karnetu „do zapłaty” z bazy to dokładna cena (promocja dla grupy bywa niepodzielna co do grosza)
  const exact = !b.pass && !b.voucher && !b.dukaty && !b.settled && b.due != null ? b.due : null;
  const total = exact ?? (b.price == null ? null : massage ? b.price : b.price * seats);
  const included = !!b.package && !b.packageMain; // wieczór w pakiecie: cena jest przy masażu
  // Odwołać w aplikacji można do rozpoczęcia (wieczór w saunie: do zamknięcia zapisów) — potem baza i tak odmówi.
  const now = new Date();
  const deadline = cancelUntil(b, useAvailability().rules); // zasady przychodzą z bazy później niż wizyty, więc wiersz musi się wtedy odświeżyć
  const canCancel = !deadline || deadline > now;
  const over = !notOver(b, now);
  const { mine } = useVouchers();
  const wallet = useWallet();
  const voucher = b.pass || b.voucher || b.settled || included ? null : bestVoucher(bookingNeed(b), mine);
  const dk = canCancel ? dukatyFor(b, wallet) : null;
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
  const unpay = () => confirmAsk('Zrezygnować z płatności bonem?', `Bon wróci na Twoje konto, a za wizytę zapłacisz na miejscu.${withEvening ? ' Wejście na saunę tego dnia też odwołamy.' : ''}`, 'Tak, oddaj bon', async () => {
    try {
      await unpayVoucher(b.id);
      if (withEvening) reloadSauna().catch(() => {}); // the seats are free again
      notify('Bon wrócił na konto', withEvening ? 'Wieczór w saunie jest odwołany.' : undefined);
    } catch (e) {
      notify('Nie udało się', (e as Error).message);
    }
  });
  const cancel = () => confirmAsk(massage ? 'Odwołać wizytę?' : 'Odwołać rezerwację?', `${title}${start ? `, ${formatDateTime(start)}` : ''}${b.package ? `\n\n${b.promotion ? `To część promocji „${b.promotion}”` : VOUCHER_PACKAGE}. Odwołamy cały pakiet: masaż i wieczór w saunie.` : ''}`, 'Odwołaj', async () => {
    try {
      await cancelBooking(b.id);
      await Promise.all([refreshBookings(), massage && !b.package ? null : reloadSauna(), massage ? null : reloadEvents()]);
      notify('Odwołano', b.package ? 'Cały pakiet jest odwołany.' : massage ? 'Termin jest znowu wolny.' : 'Miejsca wróciły do puli.');
    } catch (e) {
      notify('Nie udało się odwołać', (e as Error).message);
    }
  });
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
          : total == null ? 'Płatność na miejscu' : `${formatPrice(total)} · płatność na miejscu`)}{b.status === 'pending' ? ' · czeka na potwierdzenie' : ''}</Text>
        {canCancel ? <Button label="Odwołaj" variant="ghost" onPress={cancel} />
          : <Text style={st.muted}>{over ? 'Zakończona' : 'Odwołanie: zadzwoń'}</Text>}
      </View>
      {canCancel && !b.pass && !b.voucher && voucher ? (
        <Button label={`🎁 Zapłać bonem (${voucher.kind === 'amount' ? money(voucher.balance) : 'na tę usługę'})`} variant="ghost"
          onPress={() => askPayWithVoucher(b.id, voucher)} />
      ) : null}
      {dk ? (
        <Button label={`💰 Zapłać dukatami (masz ${dukaty(wallet!.balance)})`} variant="ghost" onPress={() => askPayWithDukaty(b)} />
      ) : null}
      {canCancel && b.dukaty && !b.settled ? (
        <Button label="Nie płać dukatami — wracają do portfela" variant="ghost" onPress={() => askUnpayDukaty(b)} />
      ) : null}
      {canCancel && b.voucher && !b.settled ? (
        <Button label="Nie płać bonem — bon wraca" variant="ghost" onPress={unpay} />
      ) : null}
      {over ? <Button label="⭐ Oceń wizytę" variant="ghost" onPress={() => router.push({ pathname: '/opinia', params: { b: b.id } })} /> : null}
    </View>
  );
}

// Wynajem sauny na wyłączność wśród wizyt (uwaga Pawła nr 24): stan prośby, a przed potwierdzeniem także wycofanie.
// Odwołane i odrzucone klient może usunąć ze swojej listy (uwaga nr 39).
function RentalRow({ r }: { r: MyRental }) {
  const price = r.price ?? r.quote;
  const withdraw = () => confirmAsk('Wycofać prośbę?', 'Termin nie będzie na Ciebie czekał.', 'Wycofaj', async () => {
    try { await cancelMyRental(r.id); notify('Prośba wycofana'); } catch (e) { notify('Nie udało się wycofać', (e as Error).message); }
  });
  const remove = () => confirmAsk('Usunąć z listy?', 'Ten termin zniknie z Twoich wizyt.', 'Usuń', async () => {
    try { await hideMyRental(r.id); } catch (e) { notify('Nie udało się usunąć', (e as Error).message); }
  });
  return (
    <View style={{ gap: 2, borderTopWidth: 1, borderColor: C.line, paddingTop: 10 }}>
      <Text style={st.label}>Wynajem na wyłączność</Text>
      <Text style={[st.body, { fontWeight: '700' }]}>{r.items.map((i) => i.name).join(' + ') || 'Sauna'}{r.people ? ` · ${r.people} ${plural(r.people, 'osoba', 'osoby', 'osób')}` : ''}</Text>
      <Text style={st.muted}>{r.start ? formatDateTime(r.start) : ''}{r.end ? `–${formatTime(r.end)}` : ''}{price == null ? '' : ` · ${formatPrice(price)}, płatność na miejscu`}</Text>
      <Text style={[st.body, { fontWeight: '700', color: r.status === 'accepted' ? C.accent : r.status === 'rejected' || r.status === 'cancelled' ? C.danger : C.text }]}>{r.status === 'accepted' ? '✓ ' : ''}{rentalLabel(r)}</Text>
      {canWithdraw(r) ? <Button label="Wycofaj prośbę" variant="ghost" onPress={withdraw} />
        : canRemove(r) ? <Button label="Usuń" variant="ghost" onPress={remove} />
        : r.status === 'accepted' ? <Text style={st.muted}>Odwołanie: zadzwoń</Text> : null}
    </View>
  );
}

export default function AccountScreen() {
  const s = useSession();
  const loggedIn = !!s.me;
  const rentals = upcomingRentals(useRental().mine, new Date());
  const promotions = usePromotions().list;
  const [rentalsError, setRentalsError] = useState(false);
  const loadRentals = useCallback(() => loadMyRentals(loggedIn).then(() => setRentalsError(false), () => setRentalsError(true)), [loggedIn]);
  useFocusEffect(useCallback(() => { loadRentals(); reloadPromotions().catch(() => {}); }, [loadRentals]));
  const ap = useAppearance();
  const settings = useMySettings();
  const live = s.mode === 'live';
  // nagłówek od właściciela i tylko włączone części (0071): wyłączone dukaty, karnety albo bony znikają z Konta
  const cfg = useConfig();
  const f = cfg.features;
  const T = (key: string) => textOf(cfg, key);
  const canSchedule = s.isOwner || !!s.me?.therapistId;
  const logOut = async () => { await unregisterPush(); clearMyVouchers(); clearMyPasses(); clearWallet(); await signOut(); };
  const { mine } = useVouchers();
  const myVouchers = mine.filter((v) => v.state === 'active' || v.state === 'pending');
  const pendingVouchers = mine.filter((v) => v.state === 'pending').length;
  const myPasses = usePasses().mine.filter((p) => p.state === 'active' || p.state === 'pending');
  const wallet = useWallet();

  return (
    <SafeAreaView style={st.screen} edges={['top']}>
      <ScrollView contentContainerStyle={st.content} keyboardShouldPersistTaps="handled">
        <Text style={st.h1}>{T('konto.title')}</Text>

        {live && !s.ready && !s.me ? <Card><Text style={st.muted}>Wczytuję konto…</Text></Card> : null}
        {live && s.ready && !s.me && s.error ? (
          <Card style={{ borderColor: C.danger }}>
            <Text style={st.label}>Brak połączenia</Text>
            <Text style={st.body}>{s.error}</Text>
            <Button label="Spróbuj ponownie" variant="ghost" onPress={() => retry()} />
          </Card>
        ) : null}
        {live && s.ready && !s.me ? <LoginScreen /> : null}
        {live && s.ready && !s.me ? (
          <Text style={st.muted}>Właściciel i masażyści logują się tak samo jak klienci — po zalogowaniu na dole ekranu pojawi się zakładka „Panel”.</Text>
        ) : null}

        {live && s.me && !s.me.fullName ? <NamePrompt /> : null}
        {live && s.me ? (
          <Card>
            <Text style={st.label}>{roleLabel(s.me.role, s.me.therapistId)}</Text>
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
          <Pressable accessibilityRole="button" accessibilityLabel={s.isOwner ? 'Otwórz panel właściciela' : 'Otwórz panel masażysty'} onPress={() => router.push('/panel')}>
            <Card style={{ backgroundColor: C.accent, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[st.h2, { color: C.onAccent }]}>{s.isOwner ? 'Panel właściciela' : 'Panel masażysty'}</Text>
                <Text style={{ color: C.onAccent }}>{s.isOwner ? 'Plan dnia, grafik, oferta, sauna, wydarzenia, bony, dukaty' : 'Mój plan dnia i mój grafik'}</Text>
              </View>
              <Text style={{ color: C.onAccent, fontWeight: '800', fontSize: 18 }}>›</Text>
            </Card>
          </Pressable>
        ) : null}

        {live && s.me ? (
          <Card>
            <Text style={st.label}>Moje wizyty</Text>
            {s.bookings.map((b) => <BookingRow key={b.id} b={b} />)}
            {rentals.map((r) => <RentalRow key={r.id} r={r} />)}
            {rentalsError ? (
              <>
                <Text style={st.muted}>Nie udało się wczytać Twoich wynajmów.</Text>
                <Button label="Spróbuj ponownie" variant="ghost" onPress={loadRentals} />
              </>
            ) : !s.bookings.length && !rentals.length ? <Text style={st.muted}>Nie masz zaplanowanych wizyt.</Text> : null}
            {/* uwaga Pawła nr 24: wynajem obok masażu i wydarzeń; przyciski zostają także, gdy są już wizyty */}
            <View style={st.row}>
              <Button label="Masaż" style={{ flex: 1 }} onPress={() => router.push('/masaz')} />
              <Button label="Wydarzenia" style={{ flex: 1 }} onPress={() => router.push('/wydarzenia')} />
            </View>
            <Button label="Wynajem na wyłączność" onPress={() => router.push('/wynajem')} />
            {promotions.slice(0, 3).map((p) => <Button key={p.id} label={`Promocja: ${p.title}`} variant="ghost" onPress={() => router.push({ pathname: '/promocja', params: { id: p.id } })} />)}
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

        {live && s.me ? <PasswordChange /> : null}
        {live && s.me ? <Button label="Wyloguj" variant="ghost" onPress={logOut} /> : null}
        {live && s.me ? (
          <Button label="Usuń konto" variant="ghost"
            onPress={() => confirmAsk('Usunąć konto?',
              'Usuniemy Twoje konto i dane. Zaplanowane wizyty zostaną odwołane. Tej operacji nie da się cofnąć.', 'Usuń konto', async () => {
                try {
                  await deleteMyAccount();
                  notify('Konto usunięte', 'Dziękujemy za wspólny czas. Nowe konto możesz założyć w każdej chwili.');
                } catch (e) {
                  notify('Nie udało się usunąć konta', (e as Error).message);
                }
              })} />
        ) : null}
        <View style={{ alignItems: 'center' }}><PrivacyLink /></View>
        <Text style={[st.muted, { textAlign: 'center', fontSize: 12 }]}>{versionLabel(Constants.expoConfig?.version)}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}
