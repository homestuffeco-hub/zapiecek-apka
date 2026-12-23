import { router, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { LoadFailed } from '@/src/no-connection';
import { pushPermission, registerForPush, type PushPermission } from '@/src/notifications';
import { loadMySettings } from '@/src/settings';
import { accountMissing, retry, useSession } from '@/src/session';
import {
  CONSENT_LABELS, FREQUENCIES, PUSH_TOPICS, setConsent, setPushTopic, setWeeklyCap, useMySettings, type ConsentKey,
} from '@/src/settings';
import { C } from '@/src/theme';
import { AppSwitch, Button, Card, Chip, notify, st } from '@/src/ui';

// Powiadomienia: klient (albo właściciel na telefonie klienta) wybiera, jak często i o czym chce wiedzieć.
export default function NotificationsScreen() {
  const s = useSession();
  const settings = useMySettings();
  const header = <Stack.Screen options={{ title: 'Powiadomienia', headerStyle: { backgroundColor: C.bg }, headerTintColor: C.text }} />;
  const fail = (e: unknown) => notify('Nie udało się zapisać', (e as Error).message);
  const on = settings.consents.marketing_push;
  const [perm, setPerm] = useState<PushPermission>('unavailable');
  useEffect(() => { pushPermission().then(setPerm).catch(() => {}); }, []);
  const enablePhone = async () => {
    try {
      const token = await registerForPush(true);
      setPerm(await pushPermission());
      if (token) { await loadMySettings(true); notify('Gotowe 🙂', 'Ten telefon będzie dostawał powiadomienia.'); }
      else notify('Powiadomienia wyłączone w telefonie', 'Włącz je w Ustawieniach telefonu → Zapiecek → Powiadomienia.');
    } catch (e) {
      notify('Nie udało się', (e as Error).message);
    }
  };

  if (accountMissing(s)) return <View style={[st.screen, st.content]}>{header}<LoadFailed why={s.error} again={retry} /></View>;
  if (s.mode === 'live' && !s.me) {
    return (
      <View style={st.screen}>
        {header}
        <View style={st.content}>
          <Card>
            <Text style={st.h2}>Zaloguj się</Text>
            <Text style={st.body}>Ustawienia powiadomień zapisujemy na Twoim koncie, żeby działały na każdym telefonie.</Text>
            <Button label="Przejdź do konta" onPress={() => router.push('/konto')} />
          </Card>
        </View>
      </View>
    );
  }

  return (
    <View style={st.screen}>
      {header}
      <ScrollView contentContainerStyle={st.content}>
        <Text style={st.muted}>Piszemy jak do znajomych: o wydarzeniach, wolnych miejscach i o tym, że czasem trzeba odsapnąć. Ty decydujesz, ile i o czym.</Text>

        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[st.body, { fontWeight: '700' }]}>Wiadomości od Zapiecka</Text>
              <Text style={st.muted}>{on ? 'Włączone' : 'Wyłączone — dostaniesz tylko przypomnienia o swoich wizytach'}</Text>
            </View>
            <AppSwitch value={on} label="Wiadomości od Zapiecka" onChange={(v) => { setConsent('marketing_push', v).catch(fail); }} />
          </View>
        </Card>

        {perm !== 'unavailable' && perm !== 'granted' ? (
          <Card style={{ borderColor: C.accent }}>
            <Text style={st.body}>Ten telefon nie ma jeszcze zgody na powiadomienia od Zapiecka.</Text>
            <Button label="Włącz powiadomienia na tym telefonie" onPress={enablePhone} />
          </Card>
        ) : null}

        {on ? (
          <>
            <Text style={st.section}>Jak często?</Text>
            <View style={st.wrap}>
              {FREQUENCIES.map((f) => (
                <Chip key={f.label} label={f.label} selected={settings.weeklyCap === f.cap} onPress={() => { setWeeklyCap(f.cap).catch(fail); }} />
              ))}
            </View>

            <Text style={st.section}>O czym chcesz wiedzieć?</Text>
            <Card style={{ gap: 0 }}>
              {PUSH_TOPICS.map((t, i) => (
                <View key={t.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56, borderTopWidth: i ? 1 : 0, borderColor: C.line }}>
                  <View style={{ flex: 1, gap: 1, paddingVertical: 6 }}>
                    <Text style={st.body}>{t.label}</Text>
                    <Text style={st.muted}>{t.hint}</Text>
                  </View>
                  <AppSwitch value={settings.topics[t.key]} label={t.label.replace(/^\S+\s/, '')} onChange={(v) => { setPushTopic(t.key, v).catch(fail); }} />
                </View>
              ))}
            </Card>
          </>
        ) : null}

        <Card style={{ gap: 4 }}>
          <Text style={st.label}>Zawsze dostaniesz</Text>
          <Text style={st.body}>· przypomnienie dzień przed wizytą (i 2 godziny przed masażem)</Text>
          <Text style={st.body}>· wiadomość, gdy zwolni się miejsce, na które czekasz</Text>
          <Text style={st.muted}>Nie piszemy w nocy: wiadomości wysyłamy między 9:00 a 21:00.</Text>
        </Card>

        <Text style={st.section}>Inne kanały</Text>
        <Card style={{ gap: 0 }}>
          {(['marketing_sms', 'marketing_email'] as ConsentKey[]).map((k, i) => (
            <View key={k} style={{ flexDirection: 'row', alignItems: 'center', minHeight: 48, borderTopWidth: i ? 1 : 0, borderColor: C.line }}>
              <Text style={[st.body, { flex: 1 }]}>{CONSENT_LABELS[k]}</Text>
              <AppSwitch value={settings.consents[k]} label={CONSENT_LABELS[k]} onChange={(v) => { setConsent(k, v).catch(fail); }} />
            </View>
          ))}
        </Card>
        {s.mode === 'live' && settings.stored && !settings.devices ? (
          <Text style={st.muted}>Powiadomienia na telefon zaczną przychodzić po zainstalowaniu aplikacji Zapiecek i zgodzie na powiadomienia. Do tego czasu wiadomości znajdziesz w skrzynce w aplikacji.</Text>
        ) : null}
      </ScrollView>
    </View>
  );
}
