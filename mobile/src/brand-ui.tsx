// Logo i zdjęcie marki w aplikacji. Domyślnie baner z logo mandali (grafiki/zrodla/baner-logo-mandala.py →
// assets/images/logo-banner.png, 900 × 337, 21.12.2026). Właściciel może wgrać własne logo i zdjęcie na Start, wybrać tło
// ramki albo wyłączyć jedno i drugie (Panel → Marka i logo, migracja 0071).
import { useState } from 'react';
import { Image, View } from 'react-native';
import { useConfig, type LogoBg } from './app-config';
import { mediaUrl } from './media';
import { BRAND, C } from './theme';

const RATIO = 900 / 337;
const PAD = 18;
// tło ramki: krem z logo mandali (nie zależy od palety), ciemny brąz marki albo powierzchnia bieżącej palety
export const logoBoxColor = (bg: LogoBg) => (bg === 'dark' ? BRAND.dark : bg === 'app' ? C.surface : BRAND.cream);
const bgOf = logoBoxColor;

export function BrandBanner({ compact = false }: { compact?: boolean }) {
  const { brand } = useConfig();
  const max = compact ? 260 : 330;
  const [inner, setInner] = useState(0);
  if (!brand.logoOn) return null;
  // szerokość liczona z miejsca na ekranie — samo aspectRatio na webie dawało kwadratową ramkę
  const w = inner ? Math.min(inner, max) : 0;
  const custom = mediaUrl(brand.logoPath);
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={`${brand.name} — ${brand.tagline}`}
      onLayout={(e) => setInner(Math.floor(e.nativeEvent.layout.width - 2 * PAD))}
      style={{ backgroundColor: bgOf(brand.logoBg), borderRadius: 18, borderWidth: 1, borderColor: C.line, paddingVertical: compact ? 10 : 14, paddingHorizontal: PAD, alignItems: 'center' }}>
      {w ? <Image source={custom ? { uri: custom } : require('../assets/images/logo-banner.png')} resizeMode="contain" style={{ width: w, height: Math.round(w / RATIO) }} />
        : <View style={{ height: Math.round(max / RATIO) }} />}
    </View>
  );
}

/** Zdjęcie właściciela pod logo na Start (16:9): tylko gdy włączone i wgrane. */
export function BrandHero() {
  const { brand } = useConfig();
  const uri = brand.heroOn ? mediaUrl(brand.heroPath) : null;
  if (!uri) return null;
  return <Image accessible accessibilityRole="image" accessibilityLabel={`Zdjęcie: ${brand.name}`} source={{ uri }} resizeMode="cover" style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: 18 }} />;
}
