import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { cancelBooking } from '@/src/availability';
import { deleteMyAccount, signIn, signOut, signUp } from '@/src/backend';
import { unregisterPush } from '@/src/notifications';
import { CONSENT_KEYS, CONSENT_LABELS, DEFAULT_CONSENTS, pushSummary, useMySettings, type ConsentKey } from '@/src/settings';
import { formatPrice } from '@/src/catalog';
import { plural } from '@/src/plural';
import { reloadEvents, reloadSauna } from '@/src/sauna';
import { cancelDeadline, notOver, refreshBookings, retry, useSession, type MyBooking } from '@/src/session';
import { formatDateTime, formatTime } from '@/src/slots';
import { C } from '@/src/theme';
import { AppSwitch, Button, Card, confirmAsk, notify, st } from '@/src/ui';
import { clearMyVouchers, useVouchers } from '@/src/vouchers';
import { clearMyPasses, entriesText, usePasses } from '@/src/passes';

// Przełączniki promocji: osobne, domyślnie włączone (decyzja właściciela 29.11.2026); zalogowany — zapis w bazie z datą.
const input = { minHeight: 48, borderWidth: 1, borderColor: C.line, borderRadius: 12, paddingHorizontal: 12, color: C.text, backgroundColor: C.surface, fontSize: 16 } as const;
const roleLabel = (role?: string, therapist?: string | null) =>
  role === 'admin' ? 'Właściciel' : therapist ? 'Masażysta' : 'Klient';

function AuthForm() {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [consents, setConsents] = useState<Record<ConsentKey, boolean>>({ ...DEFAULT_CONSENTS });

  const submit = async () => {
    if (!email.includes('@')) return notify('Wpisz adres e-mail');
    if (!password) return notify('Wpisz hasło');
    setBusy(true);
    try {
      if (mode === 'login') {
        await signIn(email, password);
      } else {
        const r = await signUp(email, password, name, consents);
        if (r.needsConfirmation) setSentTo(email.trim());
      }
    } catch (e) {
      notify(mode === 'login' ? 'Nie udało się zalogować' : 'Nie udało się założyć konta', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (sentTo) {
    return (
      <Card>
        <Text style={st.label}>Sprawdź skrzynkę</Text>
        <Text style={st.body}>Wysłaliśmy wiadomość na {sentTo}. Kliknij w niej link „Confirm your mail”.</Text>
        <Text style={st.muted}>Po kliknięciu przeglądarka może pokazać stronę z błędem — to normalne, konto jest już potwierdzone. Wróć tutaj i zaloguj się.</Text>
        <Button label="Mam potwierdzone — zaloguj" onPress={() => { setSentTo(null); setMode('login'); }} />
      </Card>
    );
  }

  return (
    <Card>
      <Text style={st.label}>{mode === 'login' ? 'Zaloguj się' : 'Załóż konto'}</Text>
      {mode === 'register' ? (
        <TextInput value={name} onChangeText={setName} placeholder="Imię i nazwisko" placeholderTextColor="#8A7B6E"
          autoComplete="name" style={input} accessibilityLabel="Imię i nazwisko" />
      ) : null}
      <TextInput value={email} onChangeText={setEmail} placeholder="E-mail" placeholderTextColor="#8A7B6E" autoCapitalize="none"
        keyboardType="email-address" autoComplete="email" style={input} accessibilityLabel="E-mail" />
      <TextInput value={password} onChangeText={setPassword} placeholder={mode === 'register' ? 'Hasło (min. 8 znaków)' : 'Hasło'}
        placeholderTextColor="#8A7B6E" secureTextEntry autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
        style={input} accessibilityLabel="Hasło" onSubmitEditing={submit} />
      {mode === 'register' ? (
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
      <Button label={busy ? 'Chwileczkę…' : mode === 'login' ? 'Zaloguj' : 'Załóż konto'} onPress={busy ? undefined : submit} />
      <Button variant="ghost" label={mode === 'login' ? 'Nie masz konta? Załóż je' : 'Masz konto? Zaloguj się'}
        onPress={() => setMode(mode === 'login' ? 'register' : 'login')} />
    </Card>
  );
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
          : total == null ? 'Płatność na miejscu' : `${formatPrice(total)} · płatność na miejscu`}{b.status === 'pending' ? ' · czeka na potwierdzenie' : ''}</Text>
        {canCancel ? <Button label="Odwołaj" variant="ghost" onPress={cancel} />
          : <Text style={st.muted}>{over ? 'Zakończona' : 'Odwołanie: zadzwoń'}</Text>}
      </View>
    </View>
  );
}

export default function AccountScreen() {
  const s = useSession();
  const settings = useMySettings();
  const live = s.mode === 'live';
  const canSchedule = s.isOwner || !!s.me?.therapistId;
  const { mine } = useVouchers();
  const myVouchers = mine.filter((v) => v.state === 'active' || v.state === 'pending');
  const pendingVouchers = mine.filter((v) => v.state === 'pending').length;
  const myPasses = usePasses().mine.filter((p) => p.state === 'active' || p.state === 'pending');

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

        {canSchedule ? <Button label="Plan dnia" variant="ghost" onPress={() => router.push('/plan')} /> : null}
        {canSchedule ? <Button label={s.isOwner ? 'Grafik masażystów' : 'Mój grafik'} variant="ghost" onPress={() => router.push('/grafik')} /> : null}
        {s.isOwner ? <Button label="Panel właściciela" variant="ghost" onPress={() => router.push('/panel')} /> : null}
        {live && s.me ? <Button label="Wyloguj" variant="ghost" onPress={async () => { await unregisterPush(); clearMyVouchers(); clearMyPasses(); await signOut(); }} /> : null}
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
