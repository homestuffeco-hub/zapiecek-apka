import { useState } from 'react';
import { Alert, Linking, Platform, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps, type ViewStyle } from 'react-native';
import { COOKIES_URL, PRIVACY_URL, RETURNS_URL, TERMS_URL } from './config';
import { C, R, S } from './theme';

export function Card({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  return <View style={[st.card, style]}>{children}</View>;
}

export function Button({ label, onPress, variant = 'primary', style, disabled }: {
  label: string; onPress?: () => void; variant?: 'primary' | 'ghost'; style?: ViewStyle; disabled?: boolean;
}) {
  const primary = variant === 'primary';
  return (
    <Pressable accessibilityRole="button" accessibilityState={disabled ? { disabled } : undefined} disabled={disabled} onPress={onPress}
      style={({ pressed }) => [st.btn, primary ? st.btnPrimary : st.btnGhost, pressed && { opacity: 0.8 }, style, disabled && { opacity: 0.5 }]}>
      <Text style={[st.btnText, { color: primary ? C.onAccent : C.text }]}>{label}</Text>
    </Pressable>
  );
}

export function Chip({ label, selected, onPress, disabled }: {
  label: string; selected?: boolean; onPress?: () => void; disabled?: boolean;
}) {
  // Wygląd 40 pt, ale pole dotyku 48 pt (minimum Google) — przezroczysty margines dookoła.
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected, disabled }} disabled={disabled} onPress={onPress}
      style={{ minHeight: 48, justifyContent: 'center' }}>
      <View style={[st.chip, selected && { backgroundColor: C.accent, borderColor: C.accent }]}>
        <Text style={[st.chipText, selected && { color: C.onAccent }, disabled && { color: C.disabled }]}>{label}</Text>
      </View>
    </Pressable>
  );
}

// Link tekstowy (np. „Przeczytaj zasady bezpieczeństwa”) z polem dotyku 48 pt.
export function TextLink({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="link" onPress={onPress} style={{ minHeight: 48, justifyContent: 'center', alignSelf: 'flex-start' }}>
      <Text style={{ color: C.accent, fontSize: 13 }}>{label}</Text>
    </Pressable>
  );
}

// Polityka prywatności (wymóg Google Play: link także w aplikacji).
export function DocLink({ label, url }: { label: string; url: string }) {
  return <TextLink label={label} onPress={() => { Linking.openURL(url).catch(() => notify('Nie udało się otworzyć strony', url)); }} />;
}
export const PrivacyLink = () => <DocLink label="Polityka prywatności" url={PRIVACY_URL} />;
// Wszystkie dokumenty ze strony, na dole Konta.
export function LegalLinks() {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: 18 }}>
      <DocLink label="Regulamin" url={TERMS_URL} />
      <PrivacyLink />
      <DocLink label="Reklamacje i zwroty" url={RETURNS_URL} />
      <DocLink label="Pliki cookies" url={COOKIES_URL} />
    </View>
  );
}

// Oko z prostych kształtów: aplikacja nie ma biblioteki ikon, a emoji nie bierze koloru z palety. Tło kreski = tło pola.
function EyeIcon({ crossed }: { crossed: boolean }) {
  return (
    <View style={{ width: 28, height: 28, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ position: 'absolute', width: 17, height: 17, borderWidth: 2, borderColor: C.muted, borderTopLeftRadius: 13, borderBottomRightRadius: 13,
        borderTopRightRadius: 2, borderBottomLeftRadius: 2, transform: [{ scaleY: 0.85 }, { rotate: '45deg' }] }} />
      <View style={{ position: 'absolute', width: 7, height: 7, borderRadius: 4, backgroundColor: C.muted }} />
      {crossed ? <View style={{ position: 'absolute', width: 28, height: 5, borderRadius: 3, borderWidth: 1.5, borderColor: C.surface, backgroundColor: C.muted,
        transform: [{ rotate: '-45deg' }] }} /> : null}
    </View>
  );
}

// Pole hasła: na początku kropki, oczko po prawej pokazuje i zakrywa wpisany tekst.
export function PasswordInput({ style, ...rest }: Omit<TextInputProps, 'secureTextEntry'>) {
  const [shown, setShown] = useState(false);
  return (
    <View style={{ justifyContent: 'center' }}>
      <TextInput placeholderTextColor={C.muted} autoCapitalize="none" autoCorrect={false} spellCheck={false} {...rest}
        secureTextEntry={!shown} style={[style, { paddingRight: 52 }]} />
      <Pressable accessibilityRole="button" accessibilityLabel={shown ? 'Ukryj hasło' : 'Pokaż hasło'} onPress={() => setShown((v) => !v)}
        style={({ pressed }) => [{ position: 'absolute', right: 0, width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.6 }]}>
        <EyeIcon crossed={shown} />
      </Pressable>
    </View>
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
  // 48 = najmniejszy cel dotyku według Google (Accessibility Scanner / raport przedpremierowy)
  btn: { minHeight: 48, minWidth: 48, borderRadius: 12, paddingHorizontal: S.lg, paddingVertical: 10, alignItems: 'center', justifyContent: 'center' },
  btnPrimary: { backgroundColor: C.accent },
  btnGhost: { borderWidth: 1, borderColor: C.line },
  btnText: { fontSize: 15, fontWeight: '700', textAlign: 'center' },
  chip: { minHeight: 40, paddingHorizontal: 14, borderRadius: 20, borderWidth: 1, borderColor: C.line, justifyContent: 'center' },
  chipText: { color: C.text, fontSize: 14, fontWeight: '600' },
  row: { flexDirection: 'row', gap: S.sm },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: S.sm },
});

// Komunikat działający i w telefonie (natywny Alert), i w wersji próbnej w przeglądarce
// (na web Alert z react-native nic nie wyświetla). `extra` = drugi przycisk obok „OK” z dopiskiem do treści;
// okno w przeglądarce ma tylko „OK”, więc tam go nie ma.
export function notify(title: string, message?: string, extra?: { label: string; note: string; onPress: () => void }) {
  if (Platform.OS === 'web') {
    window.alert(message ? `${title}\n\n${message}` : title);
  } else if (extra) {
    Alert.alert(title, [message, extra.note].filter(Boolean).join('\n\n'), [{ text: extra.label, onPress: extra.onPress }, { text: 'OK' }]);
  } else {
    Alert.alert(title, message);
  }
}

// Pytanie „Na pewno?” — działa w telefonie i w przeglądarce.
// Android pokazuje jedno okienko naraz: nowe zamyka poprzednie bez odpowiedzi. Liczymy to jak „Nie”, inaczej przycisk czekałby bez końca.
export function confirmAsk(title: string, message: string, yesLabel: string, onYes: () => void, onNo?: () => void) {
  if (Platform.OS === 'web') {
    if (window.confirm(`${title}\n\n${message}`)) onYes(); else onNo?.();
  } else {
    Alert.alert(title, message, [{ text: 'Nie', style: 'cancel', onPress: onNo }, { text: yesLabel, style: 'destructive', onPress: onYes }], { onDismiss: onNo });
  }
}

// Pytanie z dwiema odpowiedziami i „Wróć”. Okno w przeglądarce ma tylko dwa przyciski, więc tam pytamy o odpowiedzi po kolei.
export function chooseAsk(title: string, message: string, options: { label: string; onPress: () => void }[]) {
  if (Platform.OS === 'web') {
    options.find((o) => window.confirm(`${title}\n\n${message}\n\n${o.label}?`))?.onPress();
  } else {
    Alert.alert(title, message, [{ text: 'Wróć', style: 'cancel' }, ...options.map((o) => ({ text: o.label, onPress: o.onPress }))]);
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

// Pole „zaznacz” (np. potwierdzenie zasad).
export function CheckRow({ label, checked, onToggle }: { label: string; checked: boolean; onToggle: () => void }) {
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked }} aria-checked={checked} accessibilityLabel={label} onPress={onToggle}
      style={{ flexDirection: 'row', gap: 12, alignItems: 'center', minHeight: 48 }}>
      <View style={{ width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: C.accent, backgroundColor: checked ? C.accent : 'transparent' }} />
      <Text style={[st.body, { flex: 1 }]}>{label}</Text>
    </Pressable>
  );
}

// Przełącznik w kolorach marki. Własny (nie systemowy Switch): pole dotyku 48×48 — systemowy na Androidzie ma ok. 40×20
// i Google (Accessibility Scanner / raport przedpremierowy) zgłasza go jako za mały; czytnik ekranu słyszy „przełącznik, włączony”.
export function AppSwitch({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <Pressable accessibilityRole="switch" accessibilityState={{ checked: value }} aria-checked={value} accessibilityLabel={label} onPress={() => onChange(!value)}
      style={{ minWidth: 52, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: 44, height: 26, borderRadius: 13, padding: 3, backgroundColor: value ? C.accent : C.line, alignItems: value ? 'flex-end' : 'flex-start' }}>
        <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: C.text }} />
      </View>
    </Pressable>
  );
}
