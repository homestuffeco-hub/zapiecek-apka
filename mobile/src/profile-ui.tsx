// „Mały kraj” masażysty (migracja 0024): nagłówek profilu (zdjęcie w tle, zdjęcie, imię, krótki opis) i awatar.
// Kolor masażysty to jego wyróżnik — napisy w tym kolorze są automatycznie poprawiane do czytelnego odcienia.
import { Image, Text, View } from 'react-native';
import type { ProfileBg, Therapist } from './catalog';
import { mediaUrl } from './media';
import { C, customPalette, isHex, mix, onColor, readable, tokens } from './theme';

// Tło profilu (0058): jak w aplikacji, jasne, ciemne albo w kolorze masażysty — napisy zawsze czytelne.
export type ProfileColors = { dark: boolean; bg: string; surface: string; line: string; text: string; muted: string; accent: string };
export function profileColors(t: Pick<Therapist, 'color'> & { profileBg?: ProfileBg }): ProfileColors {
  const color = isHex(t.color) ? t.color : C.accent;
  if (t.profileBg === 'light' || t.profileBg === 'dark') return tokens(customPalette(color, t.profileBg === 'dark'));
  if (t.profileBg === 'color') {
    const bg = mix(color, '#000000', 0.68), surface = mix(color, '#000000', 0.56);
    return { dark: true, bg, surface, line: mix(surface, '#FFFFFF', 0.16), text: readable('#FFFFFF', [bg, surface], true), muted: readable(mix(color, '#FFFFFF', 0.72), [bg, surface], true), accent: readable(color, [bg, surface], true) };
  }
  return { dark: C.dark, bg: C.bg, surface: C.surface, line: C.line, text: C.text, muted: C.muted, accent: readable(color, [C.bg, C.surface], C.dark) };
}

export function Avatar({ t, size = 56 }: { t: Pick<Therapist, 'name' | 'color' | 'photo'>; size?: number }) {
  const url = mediaUrl(t.photo);
  const bg = isHex(t.color) ? t.color : C.accent;
  if (url) return <Image source={{ uri: url }} accessibilityIgnoresInvertColors style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg }} />;
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: onColor(bg), fontSize: size * 0.42, fontWeight: '800' }}>{(t.name || '?').trim().charAt(0).toUpperCase()}</Text>
    </View>
  );
}

export function ProfileHero({ t, textColor = C.text, mutedColor = C.muted, ringColor = C.bg }: {
  t: Pick<Therapist, 'name' | 'color' | 'photo' | 'cover' | 'bio'>; textColor?: string; mutedColor?: string; ringColor?: string;
}) {
  const cover = mediaUrl(t.cover);
  const bg = isHex(t.color) ? t.color : C.accent;
  return (
    <View style={{ gap: 10 }}>
      <View style={{ height: 150, borderRadius: 18, overflow: 'hidden', backgroundColor: bg }}>
        {cover ? <Image source={{ uri: cover }} accessibilityIgnoresInvertColors resizeMode="cover" style={{ width: '100%', height: '100%' }} /> : null}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 12, marginTop: -48, paddingHorizontal: 14 }}>
        <View style={{ borderWidth: 4, borderColor: ringColor, borderRadius: 52 }}><Avatar t={t} size={96} /></View>
      </View>
      <View style={{ gap: 4 }}>
        <Text style={{ color: textColor, fontSize: 26, fontWeight: '800' }}>{t.name}</Text>
        {t.bio ? <Text style={{ color: mutedColor, fontSize: 15 }}>{t.bio}</Text> : null}
      </View>
    </View>
  );
}
