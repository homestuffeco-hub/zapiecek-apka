// Wspólne kawałki ekranów kalendarza Google (właściciel i masażysta).
import { Linking, Text, View } from 'react-native';
import { A, as, Btn, Card } from './admin-ui';
import { SHARE_STEPS, shareRobotEmail, statusText, type CalTarget } from './calendar';
import { formatDateTime } from './slots';
import { notify } from './ui';

export function StatusLine({ target }: { target: CalTarget | null }) {
  const s = statusText(target);
  const color = s.tone === 'ok' ? A.ok : s.tone === 'bad' ? A.danger : A.muted;
  const icon = s.tone === 'ok' ? '✅' : s.tone === 'bad' ? '⚠️' : s.tone === 'wait' ? '⏳' : '○';
  return (
    <View style={{ gap: 2 }}>
      <Text style={{ color, fontWeight: '700' }} accessibilityLabel={`Stan: ${s.text}`}>{icon} {s.text}</Text>
      {target?.status === 'ok' && target.lastOkAt ? (
        <Text style={as.hint}>Ostatnio połączony: {formatDateTime(new Date(target.lastOkAt))}</Text>
      ) : null}
    </View>
  );
}

/** Adres robota Google + jak udostępnić kalendarz. */
export function RobotCard({ email }: { email: string | null }) {
  if (!email) {
    return (
      <Card>
        <Text style={as.h2}>Robot Google jeszcze nie jest podłączony</Text>
        <Text style={as.hint}>
          Jednorazowe ustawienie po stronie Google robi osoba budująca aplikację. Gdy będzie gotowe, pojawi się tu adres,
          któremu udostępnisz kalendarz.
        </Text>
      </Card>
    );
  }
  return (
    <Card>
      <Text style={as.h2}>Adres robota</Text>
      <Text style={as.hint}>Temu adresowi udostępniasz swój kalendarz. To konto techniczne aplikacji — nie jest niczyją skrzynką.</Text>
      <Text selectable style={[as.body, { fontWeight: '700' }]}>{email}</Text>
      <Btn label="Udostępnij / skopiuj adres" kind="secondary" onPress={() => { shareRobotEmail(email).catch(() => notify('Nie udało się otworzyć udostępniania')); }} />
      <Text style={[as.label, { marginTop: 6 }]}>Jak udostępnić kalendarz (raz, ok. 1 minuty)</Text>
      {SHARE_STEPS.map((s, i) => <Text key={i} style={as.body}>{i + 1}. {s}</Text>)}
      <Btn label="Otwórz Kalendarz Google" kind="link" onPress={() => { Linking.openURL('https://calendar.google.com/calendar/r/settings').catch(() => {}); }} />
    </Card>
  );
}
