// Jedno logowanie dla wszystkich (0030): klienci, masażyści i właściciel wchodzą tak samo —
// Facebook, Google, numer telefonu (kod SMS-em) albo e-mail z hasłem. Bez maili potwierdzających.
// Uprawnienia (Panel) przypisuje baza po zalogowaniu.
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import {
  authProviders, cleanCode, getMode, resetPasswordWithCode, sendPasswordReset, sendPhoneCode, setMyName, signIn, signInWithProvider,
  signUp, verifyPhoneCode, type LoginMethod,
} from './backend';
import { confirmMethod, METHOD_LABEL, readMemory, setPendingMethod, type LoginMemory } from './login-memory';
import { retry } from './session';
import { CONSENT_KEYS, CONSENT_LABELS, DEFAULT_CONSENTS, type ConsentKey } from './settings';
import { C } from './theme';
import { AppSwitch, Button, Card, notify, PrivacyLink, st } from './ui';
import { BrandBanner } from './brand-ui';

const input = { minHeight: 48, borderWidth: 1, borderColor: C.line, borderRadius: 12, paddingHorizontal: 12, color: C.text, backgroundColor: C.surface, fontSize: 16 } as const;
// Telefon na końcu (decyzja 11.12.2026): każdy SMS idzie z telefonu Zapiecka — niech ludzie wybierają najpierw inne drogi.
const ORDER: LoginMethod[] = ['facebook', 'google', 'email', 'phone'];
// Kolory marek (stałe — tak wyglądają przyciski logowania w każdej aplikacji).
const BRAND: Record<LoginMethod, { bg: string; fg: string; border?: string; icon: string; label: string }> = {
  facebook: { bg: '#1877F2', fg: '#FFFFFF', icon: 'f', label: 'Kontynuuj z Facebookiem' },
  google: { bg: '#FFFFFF', fg: '#1F1F1F', border: '#DADCE0', icon: 'G', label: 'Kontynuuj z Google' },
  phone: { bg: 'transparent', fg: C.text, border: C.line, icon: '✆', label: 'Kontynuuj numerem telefonu' },
  email: { bg: 'transparent', fg: C.text, border: C.line, icon: '@', label: 'Kontynuuj e-mailem' },
};

export function LoginScreen() {
  const [enabled, setEnabled] = useState<Partial<Record<string, boolean>> | null>(null);
  const [memory, setMemory] = useState<LoginMemory | null>(null);
  const [open, setOpen] = useState<null | 'phone' | 'email'>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    authProviders().then(setEnabled).catch(() => setEnabled({}));
    readMemory().then(setMemory).catch(() => {});
  }, []);
  // Bez odpowiedzi z Supabase (brak sieci) pokazujemy wszystkie drogi — i tak nic nie zadziała, dopóki nie wróci internet.
  const known = !!enabled && Object.keys(enabled).length > 0;
  const shown = ORDER.filter((m) => !known || getMode() !== 'live'
    || (m === 'email' ? enabled!.email !== false : m === 'phone' ? !!enabled!.phone : !!enabled![m]));

  const choose = async (m: LoginMethod) => {
    if (!(await confirmMethod(m))) return;
    if (m === 'phone' || m === 'email') { setOpen(open === m ? null : m); return; }
    setOpen(null);
    setBusy(true);
    try {
      setPendingMethod(m);
      await signInWithProvider(m);
    } catch (e) {
      notify('Nie udało się zalogować', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <BrandBanner compact />
      <Text style={st.h2}>Zaloguj się albo załóż konto</Text>
      <Text style={st.muted}>Klienci, masażyści i właściciel logują się tak samo. Wybierz jedną drogę i używaj zawsze tej samej.</Text>
      {memory ? (
        <Text style={[st.muted, { color: C.accent, fontWeight: '700' }]}>
          Ostatnio na tym telefonie: {METHOD_LABEL[memory.method]}{memory.name ? ` · ${memory.name}` : ''}
        </Text>
      ) : null}
      {shown.map((m) => {
        const b = BRAND[m];
        const last = memory?.method === m;
        return (
          <View key={m} style={{ gap: 6 }}>
            <Pressable accessibilityRole="button" accessibilityLabel={last ? `${b.label} (ostatnio używane)` : b.label} disabled={busy} onPress={() => choose(m)}
              style={({ pressed }) => [styles.btn, { backgroundColor: b.bg, borderColor: last ? C.accent : b.border ?? b.bg, borderWidth: last ? 3 : b.border ? 1 : 0 },
                pressed && { opacity: 0.85 }]}>
              <Text style={[styles.icon, { color: b.fg }]}>{b.icon}</Text>
              <Text style={[styles.text, { color: b.fg }]}>{b.label}</Text>
            </Pressable>
            {open === m && m === 'phone' ? <PhoneForm /> : null}
            {open === m && m === 'email' ? <EmailForm /> : null}
          </View>
        );
      })}
      <Text style={st.muted}>{loginHint(shown)}</Text>
      <Text style={st.muted}>Telefon zapamięta logowanie, dopóki się nie wylogujesz (Konto → Wyloguj).</Text>
      <Text style={st.muted}>Zanim założysz konto, zobacz, jakie dane zbieramy i po co:</Text>
      <PrivacyLink />
    </Card>
  );
}

// Telefon: numer → kod SMS-em → w środku. Konto zakłada się samo.
function PhoneForm() {
  const [phone, setPhone] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, fail: string) => {
    setBusy(true);
    try { await fn(); } catch (e) { notify(fail, (e as Error).message); } finally { setBusy(false); }
  };
  return (
    <View style={styles.panel}>
      {!sentTo ? (
        <>
          <Text style={st.muted}>Wpisz swój numer — wyślemy SMS z kodem.</Text>
          <TextInput value={phone} onChangeText={setPhone} placeholder="Numer telefonu, np. 600 100 200" placeholderTextColor={C.muted}
            keyboardType="phone-pad" autoComplete="tel" style={input} accessibilityLabel="Numer telefonu" />
          <Button label={busy ? 'Wysyłam…' : 'Wyślij kod SMS-em'} onPress={busy ? undefined : () =>
            run(async () => { setSentTo(await sendPhoneCode(phone)); }, 'Nie udało się wysłać kodu')} />
        </>
      ) : (
        <>
          <Text style={st.muted}>Wpisz kod z SMS-a wysłanego na {sentTo}. SMS przychodzi zwykle w ciągu kilkunastu sekund.</Text>
          <TextInput value={code} onChangeText={(t) => setCode(cleanCode(t).slice(0, 8))} placeholder="Kod z SMS-a" placeholderTextColor={C.muted}
            keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode"
            style={[input, { fontSize: 22, letterSpacing: 6, textAlign: 'center' }]} accessibilityLabel="Kod z SMS-a" />
          <Button label={busy ? 'Chwileczkę…' : 'Zaloguj'} onPress={busy ? undefined : () =>
            run(async () => { setPendingMethod('phone'); await verifyPhoneCode(sentTo, code); }, 'Nie udało się zalogować')} />
          <Button variant="ghost" label="Zmień numer / wyślij jeszcze raz" onPress={() => { setSentTo(null); setCode(''); }} />
        </>
      )}
    </View>
  );
}

// E-mail z hasłem: „Mam konto” / „Nowe konto” (od razu w środku, bez maila) / „Nie pamiętam hasła” (kod na e-mail).
function EmailForm() {
  const [tab, setTab] = useState<'login' | 'register' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [refCode, setRefCode] = useState('');
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [consents, setConsents] = useState<Record<ConsentKey, boolean>>({ ...DEFAULT_CONSENTS });
  const run = async (fn: () => Promise<unknown>, fail: string) => {
    setBusy(true);
    try { await fn(); } catch (e) { notify(fail, (e as Error).message); } finally { setBusy(false); }
  };
  const go = (t: typeof tab) => { setTab(t); setPassword(''); setCode(''); setCodeSent(false); };
  const submit = () => {
    if (!email.includes('@')) return notify('Wpisz adres e-mail');
    if (tab === 'login') {
      if (!password) return notify('Wpisz hasło');
      return run(async () => { setPendingMethod('email'); await signIn(email, password); }, 'Nie udało się zalogować');
    }
    if (tab === 'register') {
      if (name.trim().length < 2) return notify('Wpisz imię');
      if (password.length < 8) return notify('Hasło: co najmniej 8 znaków');
      return run(async () => {
        setPendingMethod('email');
        const r = await signUp(email, password, name, consents, refCode);
        if (r.needsConfirmation) notify('Konto założone', 'Zaloguj się adresem i hasłem, które właśnie wpisałeś.');
      }, 'Nie udało się założyć konta');
    }
    if (!codeSent) return run(async () => { await sendPasswordReset(email); setCodeSent(true); }, 'Nie udało się wysłać kodu');
    return run(async () => {
      setPendingMethod('email');
      await resetPasswordWithCode(email, code, password);
      notify('Hasło zmienione', 'Jesteś zalogowany.');
    }, 'Nie udało się zmienić hasła');
  };

  return (
    <View style={styles.panel}>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {(['login', 'register'] as const).map((t) => (
          <Pressable key={t} accessibilityRole="tab" accessibilityState={{ selected: tab === t }} onPress={() => go(t)}
            style={[styles.tab, tab === t && { backgroundColor: C.accent, borderColor: C.accent }]}>
            <Text style={{ color: tab === t ? C.onAccent : C.text, fontWeight: '700' }}>{t === 'login' ? 'Mam konto' : 'Nowe konto'}</Text>
          </Pressable>
        ))}
      </View>
      {tab === 'reset' ? <Text style={st.label}>Nie pamiętam hasła</Text> : null}
      {tab === 'register' ? (
        <TextInput value={name} onChangeText={setName} placeholder="Imię i nazwisko" placeholderTextColor={C.muted}
          autoComplete="name" style={input} accessibilityLabel="Imię i nazwisko" />
      ) : null}
      <TextInput value={email} onChangeText={setEmail} placeholder="E-mail" placeholderTextColor={C.muted} autoCapitalize="none"
        keyboardType="email-address" autoComplete="email" style={input} accessibilityLabel="E-mail" editable={!codeSent} />
      {tab === 'reset' && codeSent ? (
        <>
          <Text style={st.muted}>Wpisz kod z wiadomości wysłanej na {email.trim()} (sprawdź też Spam) i nowe hasło.</Text>
          <TextInput value={code} onChangeText={(t) => setCode(cleanCode(t).slice(0, 10))} placeholder="Kod z e-maila" placeholderTextColor={C.muted}
            keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode"
            style={[input, { fontSize: 22, letterSpacing: 6, textAlign: 'center' }]} accessibilityLabel="Kod z e-maila" />
        </>
      ) : null}
      {tab !== 'reset' || codeSent ? (
        <TextInput value={password} onChangeText={setPassword} placeholder={tab === 'login' ? 'Hasło' : 'Hasło (min. 8 znaków)'}
          placeholderTextColor={C.muted} secureTextEntry autoComplete={tab === 'login' ? 'current-password' : 'new-password'}
          style={input} accessibilityLabel={tab === 'reset' ? 'Nowe hasło' : 'Hasło'} onSubmitEditing={submit} />
      ) : <Text style={st.muted}>Wyślemy kod na Twój e-mail, a potem ustawisz nowe hasło.</Text>}
      {tab === 'register' ? (
        <>
          <TextInput value={refCode} onChangeText={(t) => setRefCode(t.replace(/[^0-9A-Za-z]/g, '').toUpperCase().slice(0, 12))}
            placeholder="Kod polecający od znajomego (jeśli masz)" placeholderTextColor={C.muted} autoCapitalize="characters" autoCorrect={false}
            style={input} accessibilityLabel="Kod polecający od znajomego" />
          <Text style={st.muted}>Chcę dostawać informacje o promocjach i nowościach:</Text>
          {CONSENT_KEYS.map((k) => (
            <View key={k} style={{ flexDirection: 'row', alignItems: 'center', minHeight: 44 }}>
              <Text style={[st.body, { flex: 1 }]}>{CONSENT_LABELS[k]}</Text>
              <AppSwitch value={consents[k]} onChange={(v) => setConsents({ ...consents, [k]: v })} label={`Rejestracja: ${CONSENT_LABELS[k]}`} />
            </View>
          ))}
          <Text style={st.muted}>Możesz to zmienić w każdej chwili w Koncie.</Text>
        </>
      ) : null}
      <Button label={busy ? 'Chwileczkę…' : tab === 'login' ? 'Zaloguj' : tab === 'register' ? 'Załóż konto i wejdź' : codeSent ? 'Ustaw nowe hasło' : 'Wyślij kod'}
        onPress={busy ? undefined : submit} />
      {tab === 'login' ? <Button variant="ghost" label="Nie pamiętam hasła" onPress={() => go('reset')} /> : null}
      {tab === 'reset' ? <Button variant="ghost" label="Wróć do logowania" onPress={() => go('login')} /> : null}
    </View>
  );
}

// Konto bez imienia (np. założone numerem telefonu): jedno pole, żeby masażysta i Zapiecek wiedzieli, jak się zwracać.
export function NamePrompt() {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Card style={{ borderColor: C.accent }}>
      <Text style={st.label}>Jak masz na imię?</Text>
      <TextInput value={name} onChangeText={setName} placeholder="Imię i nazwisko" placeholderTextColor={C.muted} autoComplete="name"
        style={input} accessibilityLabel="Twoje imię i nazwisko" />
      <Button label={busy ? 'Zapisuję…' : 'Zapisz'} onPress={busy ? undefined : async () => {
        setBusy(true);
        try { await setMyName(name); await retry(); } catch (e) { notify('Nie udało się zapisać', (e as Error).message); } finally { setBusy(false); }
      }} />
    </Card>
  );
}


const styles = StyleSheet.create({
  btn: { minHeight: 52, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 16 },
  icon: { fontSize: 20, fontWeight: '800', width: 22, textAlign: 'center' },
  text: { fontSize: 16, fontWeight: '700' },
  panel: { gap: 8, padding: 10, borderRadius: 12, borderWidth: 1, borderColor: C.line },
  tab: { flex: 1, minHeight: 44, borderRadius: 10, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' },
});

// Podpowiedź pod przyciskami — tylko o drogach, które teraz widać (część może być czasowo ukryta, migracja 0036).
export function loginHint(shown: readonly string[]): string {
  const social = (['facebook', 'google'] as const).filter((m) => shown.includes(m)).map((m) => (m === 'facebook' ? 'Facebooka' : 'Google'));
  if (!shown.includes('email')) return '';
  const head = social.length ? `Nie masz ${social.join(' ani ')}? Wejdź e-mailem z hasłem` : 'Wejdź e-mailem z hasłem';
  return shown.includes('phone') ? `${head}, a jeśli i to nie — numerem telefonu (kod SMS-em).` : `${head}.`;
}
