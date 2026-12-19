// Pola czasu bez szablonów: dowolna liczba minut i dowolna godzina, wpisywane z klawiatury.
import { useEffect, useState } from 'react';
import { Text, TextInput, View, type StyleProp, type TextStyle } from 'react-native';
import { parseHM } from './slots';

export const fmtMinutes = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`);

/** Minuty. Puste pole = 0 (formularz sam powie, że czas jest za krótki). Obok pokazuje to samo w godzinach: 180 → „3 h”. */
export function MinutesInput({ value, onChange, label, inputStyle, textStyle }: {
  value: number; onChange: (minutes: number) => void; label: string; inputStyle: StyleProp<TextStyle>; textStyle: StyleProp<TextStyle>;
}) {
  const [text, setText] = useState(value ? String(value) : '');
  useEffect(() => { if ((Number(text) || 0) !== value) setText(value ? String(value) : ''); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <TextInput value={text} keyboardType="number-pad" maxLength={3} accessibilityLabel={`${label}, minuty`} selectTextOnFocus
        onChangeText={(t) => { const clean = t.replace(/\D/g, ''); setText(clean); onChange(Number(clean) || 0); }} style={[inputStyle, { width: 72, textAlign: 'center' }]} />
      <Text style={textStyle}>min{value >= 60 ? ` (${fmtMinutes(value)})` : ''}</Text>
    </View>
  );
}

/** Godzina HH:MM, np. 9:15. Zapis zmienia się dopiero przy poprawnej godzinie; niepoprawna wraca do poprzedniej po wyjściu z pola. */
export function TimeInput({ value, onChange, label, inputStyle }: { value: string; onChange: (hm: string) => void; label: string; inputStyle: StyleProp<TextStyle> }) {
  const [text, setText] = useState(value);
  useEffect(() => { if (parseHM(text) !== value) setText(value); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <TextInput value={text} keyboardType="numbers-and-punctuation" maxLength={5} accessibilityLabel={`${label}, godzina`} placeholder="np. 9:15" placeholderTextColor="#8A7B6E" selectTextOnFocus
      onChangeText={(t) => { setText(t); const hm = parseHM(t); if (hm) onChange(hm); }} onBlur={() => setText(value)} style={[inputStyle, { width: 92, textAlign: 'center' }]} />
  );
}
