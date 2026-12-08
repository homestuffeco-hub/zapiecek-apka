// Wybór kolorów: podgląd palet (mały ekran w kolorach palety) i własny kolor przewodni.
// Używane przez właściciela (app/admin/wyglad.tsx — dla wszystkich) i klienta (app/wyglad.tsx — tylko jego telefon).
import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { customPalette, isHex, PALETTES, paletteFor, sameChoice, tokens, type Palette, type ThemeChoice } from './theme';

// gotowe kolory przewodnie do „Własnego koloru” (od ciepłych do chłodnych)
export const SWATCHES = ['#C97B84', '#E08A6E', '#B5653B', '#D9A05B', '#C9A43A', '#8C9A4B', '#6E9A7A', '#3F8C8C', '#5B8DBE', '#3B5BA5', '#8A74C4', '#8E4A7A'];

export function PalettePreview({ p, selected, onPress, frame }: { p: Palette; selected: boolean; onPress: () => void; frame: string }) {
  const k = tokens(p);
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ selected }} accessibilityLabel={`${p.name} — ${p.hint}`} onPress={onPress}
      style={{ width: '48%', borderRadius: 16, borderWidth: selected ? 3 : 1, borderColor: selected ? frame : '#00000022', overflow: 'hidden' }}>
      <View style={{ backgroundColor: k.bg, padding: 10, gap: 6 }}>
        <View style={{ backgroundColor: k.surface, borderRadius: 10, padding: 8, gap: 4, borderWidth: 1, borderColor: k.line }}>
          <Text style={{ color: k.accent, fontSize: 9, fontWeight: '800', letterSpacing: 0.6 }}>MASAŻ</Text>
          <Text style={{ color: k.text, fontSize: 12, fontWeight: '800' }}>Wieczór w saunie</Text>
          <Text style={{ color: k.muted, fontSize: 10 }}>dziś 17:00 · 8 miejsc</Text>
          <View style={{ backgroundColor: k.accent, borderRadius: 8, paddingVertical: 5, alignItems: 'center' }}>
            <Text style={{ color: k.onAccent, fontSize: 10, fontWeight: '800' }}>Zarezerwuj</Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: 4 }}>
          {[k.accent, k.promo, k.muted].map((c, i) => <View key={i} style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: c }} />)}
        </View>
      </View>
      <View style={{ backgroundColor: '#FFFFFF', padding: 8, gap: 1 }}>
        <Text style={{ color: '#1C1714', fontWeight: '800', fontSize: 13 }}>{selected ? '✓ ' : ''}{p.name}</Text>
        <Text style={{ color: '#6B5A4C', fontSize: 11 }}>{p.hint}</Text>
      </View>
    </Pressable>
  );
}

// Siatka palet + własny kolor. `value` null = „jak w Zapiecku” (tylko u klienta, gdy allowDefault).
export function ThemePicker({ value, onChange, frame, textColor, mutedColor, allowDefault, ownerChoice }: {
  value: ThemeChoice | null; onChange: (c: ThemeChoice | null) => void; frame: string; textColor: string; mutedColor: string;
  allowDefault?: boolean; ownerChoice?: ThemeChoice | null;
}) {
  const [accent, setAccent] = useState(value?.palette === 'custom' && value.accent ? value.accent : '#C97B84');
  const [dark, setDark] = useState(value?.palette === 'custom' ? value.dark !== false : true);
  const [hexText, setHexText] = useState(accent);
  const isCustom = value?.palette === 'custom';
  const pickCustom = (a: string, d: boolean) => { setAccent(a); setDark(d); setHexText(a); onChange({ palette: 'custom', accent: a, dark: d }); };
  const custom = customPalette(accent, dark);
  return (
    <View style={{ gap: 12 }}>
      {allowDefault ? (
        <Pressable accessibilityRole="radio" accessibilityState={{ selected: value == null }} onPress={() => onChange(null)}
          style={{ borderRadius: 14, borderWidth: value == null ? 3 : 1, borderColor: value == null ? frame : '#00000022', padding: 12, gap: 2 }}>
          <Text style={{ color: textColor, fontWeight: '800' }}>{value == null ? '✓ ' : ''}Jak w Zapiecku</Text>
          <Text style={{ color: mutedColor, fontSize: 12 }}>Kolory wybrane przez Zapiecek: {paletteFor(ownerChoice).name}</Text>
        </Pressable>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between' }}>
        {PALETTES.map((p) => (
          <PalettePreview key={p.id} p={p} frame={frame} selected={!!value && value.palette === p.id} onPress={() => onChange({ palette: p.id })} />
        ))}
        <PalettePreview p={custom} frame={frame} selected={isCustom} onPress={() => pickCustom(accent, dark)} />
      </View>

      <View style={{ gap: 8 }}>
        <Text style={{ color: textColor, fontWeight: '800' }}>Własny kolor</Text>
        <Text style={{ color: mutedColor, fontSize: 12 }}>Dotknij koloru albo wpisz kod (np. z palety marki). Jeśli byłby nieczytelny, aplikacja sama go lekko przyciemni lub rozjaśni.</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {SWATCHES.map((s) => (
            <Pressable key={s} accessibilityRole="button" accessibilityLabel={`Kolor ${s}`} onPress={() => pickCustom(s, dark)}
              style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: s, borderWidth: isCustom && accent === s ? 3 : 0, borderColor: frame }} />
          ))}
        </View>
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
          <TextInput value={hexText} onChangeText={(t) => { setHexText(t); const v = t.trim().toUpperCase(); if (isHex(v)) pickCustom(v, dark); }}
            autoCapitalize="characters" maxLength={7} accessibilityLabel="Kod koloru"
            style={{ flex: 1, borderWidth: 1, borderColor: '#00000033', borderRadius: 10, padding: 10, color: textColor, fontSize: 16 }} />
          {[['Ciemny', true], ['Jasny', false]].map(([label, d]) => (
            <Pressable key={String(label)} accessibilityRole="button" accessibilityState={{ selected: dark === d }} onPress={() => pickCustom(accent, d as boolean)}
              style={{ paddingHorizontal: 12, paddingVertical: 10, borderRadius: 10, borderWidth: dark === d ? 2 : 1, borderColor: dark === d ? frame : '#00000033' }}>
              <Text style={{ color: textColor, fontWeight: '700' }}>{label as string}</Text>
            </Pressable>
          ))}
        </View>
      </View>
    </View>
  );
}

export const choiceName = (c: ThemeChoice | null | undefined) => paletteFor(c).name;
export const isSame = sameChoice;
