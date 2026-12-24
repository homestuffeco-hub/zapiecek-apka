// Zastrzeżenie „nie jesteśmy lekarzami”: duża ramka (Konto) i krótka linia (rezerwacja, masaże, Blog, Forum). Teksty: disclaimer.ts.
// Na jednym ekranie jest tylko jedno z nich i tylko raz. Panelu właściciela i ekranów pracy masażysty to nie dotyczy.
import { Text, View } from 'react-native';
import { NOT_DOCTORS, NOT_DOCTORS_LINE, WARNING, warningText } from './disclaimer';
import { C } from './theme';
import { st } from './ui';

export function WarningBox() {
  return (
    <View style={[st.card, { borderWidth: 2, borderColor: C.danger, marginTop: 8 }]}>
      <Text accessibilityRole="header" style={{ color: C.danger, fontSize: 32, lineHeight: 40, fontWeight: '900', letterSpacing: 1 }}>{WARNING}</Text>
      <Text style={{ color: C.text, fontSize: 18, lineHeight: 25, fontWeight: '800' }}>{NOT_DOCTORS}</Text>
      <Text style={[st.body, { lineHeight: 22 }]}>{warningText()}</Text>
    </View>
  );
}

/** Na profilu masażysty kolory są jego, więc ekran je podaje; wszędzie indziej z palety klienta. */
export function NotDoctorsLine({ color = C.muted, bar = C.accent }: { color?: string; bar?: string }) {
  return (
    <View style={{ borderLeftWidth: 3, borderColor: bar, paddingLeft: 10 }}>
      <Text style={[st.muted, { color, lineHeight: 19 }]}>{NOT_DOCTORS_LINE}</Text>
    </View>
  );
}
