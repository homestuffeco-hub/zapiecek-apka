import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { cancelBooking } from '@/src/availability';
import { authProviders, changePassword, cleanCode, deleteMyAccount, resetPasswordWithCode, sendEmailCode, sendPasswordReset, signIn, signInWithProvider, signOut, signUp, verifyEmailCode, type OAuthProvider } from '@/src/backend';
import { unregisterPush } from '@/src/notifications';
import { CONSENT_KEYS, CONSENT_LABELS, DEFAULT_CONSENTS, pushSummary, useMySettings, type ConsentKey } from '@/src/settings';
import { formatPrice } from '@/src/catalog';
import { plural } from '@/src/plural';
import { reloadEvents, reloadSauna } from '@/src/sauna';
import { cancelDeadline, notOver, refreshBookings, retry, useSession, type MyBooking } from '@/src/session';
import { useAppearance } from '@/src/appearance';
import { choiceName } from '@/src/theme-ui';
import { formatDateTime, formatTime } from '@/src/slots';
import { C } from '@/src/theme';
import { AppSwitch, Button, Card, confirmAsk, notify, st } from '@/src/ui';
import { clearMyVouchers, money, useVouchers } from '@/src/vouchers';
import { askPayWithVoucher, bestVoucher, bookingNeed, unpayVoucher } from '@/src/voucher-pay';
import { clearMyPasses, entriesText, usePasses } from '@/src/passes';
import { askPayWithDukaty, askUnpayDukaty, dukatyFor } from '@/src/dukaty-pay';
import { clearWallet, dukaty, useWallet, visitsLeft, zl } from '@/src/loyalty';

// Przełączniki promocji: osobne, domyślnie włączone (decyzja właściciela 29.11.2026); zalogowany — zapis w bazie z datą.
const input = { minHeight: 48, borderWidth: 1, borderColor: C.line, borderRadius: 12, paddingHorizontal: 12, color: C.text, backgroundColor: C.surface, fontSize: 16 } as const;
const roleLabel = (role?: string, therapist?: string | null) =>
  role === 'admin' ? 'Właściciel' : therapist ? 'Masażysta' : 'Klient';

type AuthStep = 'login' | 'register' | 'code' | 'reset';

// Duże przyciski „Kontynuuj z Google / Facebookiem” — tylko te, które są włączone w Supabase Auth.
function SocialButtons({ busy, setBusy }: { busy: boolean; setBusy: (b: boolean) => void }) {
  const [enabled, setEnabled] = useState<Partial<Record<OAuthProvider, boolean>>>({});
  useEffect(() => { authProviders().then(setEnabled).catch(() => {}); }, []);
  const go = async (p: OAuthProvider) => {
    setBusy(true);
    try {
      await signInWithProvider(p);
    } catch (e) {
      notify('Nie udało się zalogować', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const list = (['google', 'facebook'] as OAuthProvider[]).filter((p) => enabled[p]);
  if (!list.length) return null;
  return (
    <View style={{ gap: 8 }}>
      {list.map((p) => (
        <Pressable key={p} accessibilityRole="button" disabled={busy} onPress={() => go(p)}
          style={({ pressed }) => [social.btn, p === 'google' ? social.google : social.facebook, pressed && { opacity: 0.85 }]}>
          <Text style={[social.icon, { color: p === 'google' ? '#1F1F1F' : '#FFFFFF' }]}>{p === 'google' ? 'G' : 'f'}</Text>
          <Text style={[social.text, { color: p === 'google' ? '#1F1F1F' : '#FFFFFF' }]}>
            {p === 'google' ? 'Kontynuuj z Google' : 'Kontynuuj z Facebookiem'}
          </Text>
        </Pressable>
      ))}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginVertical: 4 }}>
        <View style={{ flex: 1, height: 1, backgroundColor: C.line }} />
        <Text style={st.muted}>albo e-mailem</Text>
        <View style={{ flex: 1, height: 1, backgroundColor: C.line }} />
      </View>
    </View>
  );
}

function AuthForm() {
  const [step, setStep] = useState<AuthStep>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [refCode, setRefCode] = useState('');
  const [busy, setBusy] = useState(false);
  // kod został wysłany: 'signup' (potwierdzenie nowego konta), 'email' (logowanie kodem), 'recovery' (nowe hasło)
  const [codeSent, setCodeSent] = useState<null | 'signup' | 'email' | 'recovery'>(null);
  const [consents, setConsents] = useState<Record<ConsentKey, boolean>>({ ...DEFAULT_CONSENTS });

  const go = (s: AuthStep) => { setStep(s); setCodeSent(null); setCode(''); setPassword(''); };
  const run = async (fn: () => Promise<unknown>, failTitle: string) => {
    setBusy(true);
    try { await fn(); } catch (e) { notify(failTitle, (e as Error).message); } finally { setBusy(false); }
  };

  const submit = () => {
    if (!email.includes('@')) return notify('Wpisz adres e-mail');
    if (step === 'login') {
      if (!password) return notify('Wpisz hasło');
      return run(() => signIn(email, password), 'Nie udało się zalogować');
    }
    if (step === 'register') {
      if (!password) return notify('Wpisz hasło');
      return run(async () => {
        const r = await signUp(email, password, name, consents, refCode);
        if (r.needsConfirmation) setCodeSent('signup');
      }, 'Nie udało się założyć konta');
    }
    if (step === 'code') {
      if (!codeSent) return run(async () => { await sendEmailCode(email); setCodeSent('email'); }, 'Nie udało się wysłać kodu');
      return run(() => verifyEmailCode(email, code, 'email'), 'Nie udało się zalogować');
    }
    // reset
    if (!codeSent) return run(async () => { await sendPasswordReset(email); setCodeSent('recovery'); }, 'Nie udało się wysłać kodu');
    return run(async () => {
      await resetPasswordWithCode(email, code, password);
      notify('Hasło zmienione', 'Jesteś zalogowany.');
    }, 'Nie udało się zmienić hasła');
  };

  const codeInput = (
    <TextInput value={code} onChangeText={(t) => setCode(cleanCode(t).slice(0, 10))} placeholder="Kod z e-maila"
      placeholderTextColor="#8A7B6E" keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode"
      style={[input, { fontSize: 22, letterSpacing: 6, textAlign: 'center' }]} accessibilityLabel="Kod z e-maila" />
  );

  // Nowe konto czeka na potwierdzenie: kod z e-maila albo link
  if (codeSent === 'signup') {
    return (
      <Card>
        <Text style={st.label}>Sprawdź skrzynkę</Text>
        <Text style={st.body}>Wysłaliśmy wiadomość na {email.trim()}. Wpisz kod z wiadomości albo kliknij w niej link.</Text>
        {codeInput}
        <Button label={busy ? 'Chwileczkę…' : 'Potwierdź konto'} onPress={busy ? undefined : () =>
          run(() => verifyEmailCode(email, code, 'signup'), 'Nie udało się potwierdzić')} />
        <Text style={st.muted}>Kliknąłeś link? Przeglądarka może pokazać stronę z błędem — konto i tak jest potwierdzone.</Text>
        <Button variant="ghost" label="Mam potwierdzone — zaloguj" onPress={() => go('login')} />
      </Card>
    );
  }

  const title = { login: 'Zaloguj się', register: 'Załóż konto', code: 'Zaloguj się kodem z e-maila', reset: 'Nie pamiętam hasła' }[step];
  const action = step === 'login' ? 'Zaloguj' : step === 'register' ? 'Załóż konto'
    : step === 'code' ? (codeSent ? 'Zaloguj' : 'Wyślij kod') : (codeSent ? 'Ustaw nowe hasło' : 'Wyślij kod');

  return (
    <Card>
      {step === 'login' || step === 'register' ? <SocialButtons busy={busy} setBusy={setBusy} /> : null}
      <Text style={st.label}>{title}</Text>
      {step === 'code' && !codeSent ? <Text style={st.muted}>Bez hasła: wyślemy kod na Twój e-mail. Nie masz konta? Założy się samo.</Text> : null}
      {step === 'reset' && !codeSent ? <Text style={st.muted}>Wyślemy kod na Twój e-mail, a potem ustawisz nowe hasło.</Text> : null}
      {step === 'register' ? (
        <TextInput value={name} onChangeText={setName} placeholder="Imię i nazwisko" placeholderTextColor="#8A7B6E"
          autoComplete="name" style={input} accessibilityLabel="Imię i nazwisko" />
      ) : null}
      <TextInput value={email} onChangeText={setEmail} placeholder="E-mail" placeholderTextColor="#8A7B6E" autoCapitalize="none"
        keyboardType="email-address" autoComplete="email" style={input} accessibilityLabel="E-mail" editable={!codeSent} />
      {codeSent ? (
        <>
          <Text style={st.muted}>Wpisz kod, który wysłaliśmy na {email.trim()}. Nie widzisz? Sprawdź folder Spam.</Text>
          {codeInput}
        </>
      ) : null}
      {step === 'login' || step === 'register' || (step === 'reset' && codeSent) ? (
        <TextInput value={password} onChangeText={setPassword}
          placeholder={step === 'login' ? 'Hasło' : step === 'reset' ? 'Nowe hasło (min. 8 znaków)' : 'Hasło (min. 8 znaków)'}
          placeholderTextColor="#8A7B6E" secureTextEntry autoComplete={step === 'login' ? 'current-password' : 'new-password'}
          style={input} accessibilityLabel={step === 'reset' ? 'Nowe hasło' : 'Hasło'} onSubmitEditing={submit} />
      ) : null}
      {step === 'register' ? (
        <TextInput value={refCode} onChangeText={(t) => setRefCode(t.replace(/[^0-9A-Za-z]/g, '').toUpperCase().slice(0, 12))}
          placeholder="Kod polecający od znajomego (jeśli masz)" placeholderTextColor="#8A7B6E" autoCapitalize="characters" autoCorrect={false}
          style={input} accessibilityLabel="Kod polecający od znajomego" />
      ) : null}
      {step === 'register' ? (
        <View style={{ gap: 2 }}>
          <Text style={st.muted}>Chcę dostawać informacje o promocjach i nowościach:</Text>
          {CONSENT_KEYS.map((k) => (
            <View key={k} style={{ flexDirection: 'row', alignItems: 'center', minHeight: 44 }}>
              <Text style={[st.body, { flex: 1 }]}>{CONSENT_LABELS[k]}</Text>
              <AppSwitch value={consents[k]} onChange={(v) => setConsents({ ...consents, [k]: v })} label={`Rejestracja: ${CONSENT_LABELS[k]}`} />
            </View>
          ))}
          <Text style={st.muted}>Możesz to zmienić w każdej chwili w Koncie.</Text>
        </View>
      ) : null}
      <Button label={busy ? 'Chwileczkę…' : action} onPress={busy ? undefined : submit} />
      {codeSent ? <Button variant="ghost" label="Wyślij kod jeszcze raz" onPress={busy ? undefined : () => { setCodeSent(null); setCode(''); }} /> : null}
      {step === 'login' ? (
        <>
          <Button variant="ghost" label="Zaloguj kodem z e-maila — bez hasła" onPress={() => go('code')} />
          <Button variant="ghost" label="Nie pamiętam hasła" onPress={() => go('reset')} />
          <Button variant="ghost" label="Nie masz konta? Załóż je" onPress={() => go('register')} />
        </>
      ) : (
        <Button variant="ghost" label={step === 'register' ? 'Masz konto? Zaloguj się' : 'Wróć do logowania'} onPress={() => go('login')} />
      )}
    </Card>
  );
}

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

const social = StyleSheet.create({
  btn: { minHeight: 52, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 16 },
  google: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#DADCE0' },
  facebook: { backgroundColor: '#1877F2' },
  icon: { fontSize: 20, fontWeight: '800', width: 22, textAlign: 'center' },
  text: { fontSize: 16, fontWeight: '700' },
});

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
  const total = b.price == null ? null : massage ? b.price : b.price * seats;
  // Odwołać w aplikacji można do rozpoczęcia (wieczór w saunie: do zamknięcia zapisów) — potem baza i tak odmówi.
  const now = new Date();
  const deadline = cancelDeadline(b);
  const canCancel = !deadline || deadline > now;
  const over = !notOver(b, now);
  const { mine } = useVouchers();
  const wallet = useWallet();
  const voucher = b.pass || b.voucher || b.settled ? null : bestVoucher(bookingNeed(b), mine);
  const dk = canCancel ? dukatyFor(b, wallet) : null;
  // nowa baza (0021) podaje „do zapłaty” po bonie i dukatach
  const payLine = b.settled ? 'Rozliczona — dziękujemy za wizytę!'
    : b.pass ? null
    : b.due !== undefined && (b.voucher || b.dukaty)
      ? [b.voucher ? `bon nr ${b.voucher.number}${b.voucher.amount != null ? `: ${money(b.voucher.amount)}` : ''}` : null,
        b.dukaty ? `${dukaty(b.dukaty.points)}: ${zl(b.dukaty.value)}` : null,
        b.due == null ? null : b.due > 0 ? `do zapłaty na miejscu ${formatPrice(b.due)}` : 'opłacone'].filter(Boolean).join(' · ')
    : null;
  const cancel = () => confirmAsk(massage ? 'Odwołać wizytę?' : 'Odwołać rezerwację?', `${title}${start ? `, ${formatDateTime(start)}` : ''}`, 'Odwołaj', async () => {
    try {
      await cancelBooking(b.id);
      await Promise.all([refreshBookings(), massage ? null : reloadSauna(), massage ? null : reloadEvents()]);
      notify('Odwołano', massage ? 'Termin jest znowu wolny.' : 'Miejsca wróciły do puli.');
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
        <Button label="Nie płać bonem — bon wraca" variant="ghost" onPress={() => confirmAsk('Zrezygnować z płatności bonem?', 'Bon wróci na Twoje konto, a za wizytę zapłacisz na miejscu.', 'Tak, oddaj bon', async () => {
          try { await unpayVoucher(b.id); notify('Bon wrócił na konto'); } catch (e) { notify('Nie udało się', (e as Error).message); }
        })} />
      ) : null}
      {over ? <Button label="⭐ Oceń wizytę" variant="ghost" onPress={() => router.push({ pathname: '/opinia', params: { b: b.id } })} /> : null}
    </View>
  );
}

export default function AccountScreen() {
  const s = useSession();
  const ap = useAppearance();
  const settings = useMySettings();
  const live = s.mode === 'live';
  const canSchedule = s.isOwner || !!s.me?.therapistId;
  const { mine } = useVouchers();
  const myVouchers = mine.filter((v) => v.state === 'active' || v.state === 'pending');
  const pendingVouchers = mine.filter((v) => v.state === 'pending').length;
  const myPasses = usePasses().mine.filter((p) => p.state === 'active' || p.state === 'pending');
  const wallet = useWallet();

  return (
    <SafeAreaView style={st.screen} edges={['top']}>
      <ScrollView contentContainerStyle={st.content} keyboardShouldPersistTaps="handled">
        <Text style={st.h1}>Konto</Text>

        {live && !s.ready && !s.me ? <Card><Text style={st.muted}>Wczytuję konto…</Text></Card> : null}
        {live && s.ready && !s.me && s.error ? (
          <Card style={{ borderColor: C.danger }}>
            <Text style={st.label}>Brak połączenia</Text>
            <Text style={st.body}>{s.error}</Text>
            <Button label="Spróbuj ponownie" variant="ghost" onPress={() => retry()} />
          </Card>
        ) : null}
        {live && s.ready && !s.me ? (
          <Card style={{ borderColor: C.accent, borderWidth: 1 }}>
            <Text style={st.label}>Logowanie dla obsługi</Text>
            <Text style={st.body}>Właściciel i masażyści logują się tym samym formularzem poniżej. Po zalogowaniu na dole ekranu pojawi się zakładka „Panel”.</Text>
          </Card>
        ) : null}
        {live && s.ready && !s.me ? <AuthForm /> : null}

        {live && s.me ? (
          <Card>
            <Text style={st.label}>{roleLabel(s.me.role, s.me.therapistId)}</Text>
            <Text style={st.h2}>{s.me.fullName || s.me.email}</Text>
            {s.me.fullName ? <Text style={st.muted}>{s.me.email}</Text> : null}
            {s.me.role === 'admin' ? <Text style={st.muted}>Masz dostęp do panelu właściciela.</Text> : null}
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
            {s.bookings.length ? s.bookings.map((b) => <BookingRow key={b.id} b={b} />) : (
              <>
                <Text style={st.muted}>Nie masz zaplanowanych wizyt.</Text>
                <View style={st.row}>
                  <Button label="Masaż" style={{ flex: 1 }} onPress={() => router.push('/masaz')} />
                  <Button label="Wieczór w saunie" style={{ flex: 1 }} onPress={() => router.push('/sauna')} />
                </View>
              </>
            )}
          </Card>
        ) : null}

        {(!live || s.me) && wallet?.rules.enabled ? (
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
        {!live || s.me ? (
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
        {!live || s.me ? (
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
        {live && s.me ? <Button label="Wyloguj" variant="ghost" onPress={async () => { await unregisterPush(); clearMyVouchers(); clearMyPasses(); clearWallet(); await signOut(); }} /> : null}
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
      </ScrollView>
    </SafeAreaView>
  );
}
