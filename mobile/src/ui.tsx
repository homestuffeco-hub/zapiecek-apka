import { Alert, Platform, Pressable, StyleSheet, Switch, Text, View, type ViewStyle } from 'react-native';
import { C, R, S } from './theme';

export function Card({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  return <View style={[st.card, style]}>{children}</View>;
}

export function Button({ label, onPress, variant = 'primary', style }: {
  label: string; onPress?: () => void; variant?: 'primary' | 'ghost'; style?: ViewStyle;
}) {
  const primary = variant === 'primary';
  return (
    <Pressable accessibilityRole="button" onPress={onPress}
      style={({ pressed }) => [st.btn, primary ? st.btnPrimary : st.btnGhost, pressed && { opacity: 0.8 }, style]}>
      <Text style={[st.btnText, { color: primary ? C.onAccent : C.text }]}>{label}</Text>
    </Pressable>
  );
}

export function Chip({ label, selected, onPress, disabled }: {
  label: string; selected?: boolean; onPress?: () => void; disabled?: boolean;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected, disabled }} disabled={disabled} onPress={onPress}
      style={[st.chip, selected && { backgroundColor: C.accent, borderColor: C.accent }]}>
      <Text style={[st.chipText, selected && { color: C.onAccent }, disabled && { color: '#6E6259' }]}>{label}</Text>
    </Pressable>
  );
}

export function SectionTitle({ children }: { children: React.ReactNode }) {
  return <Text style={st.section}>{children}</Text>;
}

export const st = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  // dół: zapas na systemowy pasek telefonu (ekrany bez dolnych zakładek sięgają do samego dołu ekranu)
  content: { padding: S.xl, gap: S.md, paddingBottom: 72 },
  card: { backgroundColor: C.surface, borderRadius: R.lg, padding: S.lg, gap: S.sm, borderWidth: 1, borderColor: C.line },
  h1: { color: C.text, fontSize: 24, fontWeight: '800' },
  h2: { color: C.text, fontSize: 18, fontWeight: '700' },
  body: { color: C.text, fontSize: 15 },
  muted: { color: C.muted, fontSize: 13 },
  label: { color: C.accent, fontSize: 12, fontWeight: '700', letterSpacing: 0.6, textTransform: 'uppercase' },
  section: { color: C.muted, fontSize: 13, fontWeight: '700', marginTop: S.xs },
  btn: { minHeight: 44, borderRadius: 12, paddingHorizontal: S.lg, alignItems: 'center', justifyContent: 'center' },
  btnPrimary: { backgroundColor: C.accent },
  btnGhost: { borderWidth: 1, borderColor: C.line },
  btnText: { fontSize: 15, fontWeight: '700' },
  chip: { minHeight: 40, paddingHorizontal: 14, borderRadius: 20, borderWidth: 1, borderColor: C.line, justifyContent: 'center' },
  chipText: { color: C.text, fontSize: 14, fontWeight: '600' },
  row: { flexDirection: 'row', gap: S.sm },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: S.sm },
});

// Komunikat działający i w telefonie (natywny Alert), i w wersji próbnej w przeglądarce
// (na web Alert z react-native nic nie wyświetla).
export function notify(title: string, message?: string) {
  if (Platform.OS === 'web') {
    window.alert(message ? `${title}\n\n${message}` : title);
  } else {
    Alert.alert(title, message);
  }
}

// Pytanie „Na pewno?” — działa w telefonie i w przeglądarce.
export function confirmAsk(title: string, message: string, yesLabel: string, onYes: () => void, onNo?: () => void) {
  if (Platform.OS === 'web') {
    if (window.confirm(`${title}\n\n${message}`)) onYes(); else onNo?.();
  } else {
    Alert.alert(title, message, [{ text: 'Nie', style: 'cancel', onPress: onNo }, { text: yesLabel, style: 'destructive', onPress: onYes }]);
  }
}

// Licznik osób / biletów (− 2 +).
export function Counter({ label, value, min, max, onChange }: {
  label: string; value: number; min: number; max: number; onChange: (v: number) => void;
}) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <Text style={{ color: C.text, fontWeight: '700' }}>{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <Button label="−" variant="ghost" onPress={() => onChange(Math.max(min, value - 1))} style={value <= min ? { opacity: 0.4 } : undefined} />
        <Text accessibilityLabel={`${label}: ${value}`} style={{ color: C.text, fontSize: 18, fontWeight: '800', minWidth: 28, textAlign: 'center' }}>{value}</Text>
        <Button label="+" variant="ghost" onPress={() => onChange(Math.min(max, value + 1))} style={value >= max ? { opacity: 0.4 } : undefined} />
      </View>
    </View>
  );
}

// Pole „zaznacz” (np. brak przeciwwskazań).
export function CheckRow({ label, checked, onToggle }: { label: string; checked: boolean; onToggle: () => void }) {
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked }} accessibilityLabel={label} onPress={onToggle}
      style={{ flexDirection: 'row', gap: 12, alignItems: 'center', minHeight: 44 }}>
      <View style={{ width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: C.accent, backgroundColor: checked ? C.accent : 'transparent' }} />
      <Text style={[st.body, { flex: 1 }]}>{label}</Text>
    </Pressable>
  );
}

// Przełącznik w kolorach marki (na web React Native potrzebuje osobnych kolorów „włączonego” kciuka).
export function AppSwitch({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label: string }) {
  const web = { activeThumbColor: C.text, activeTrackColor: C.accent } as object;
  return <Switch value={value} onValueChange={onChange} trackColor={{ true: C.accent, false: C.line }} thumbColor={C.text} accessibilityLabel={label} {...web} />;
}
