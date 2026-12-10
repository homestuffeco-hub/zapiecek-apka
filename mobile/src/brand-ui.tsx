// Logo Zapiecka w aplikacji (robocze, 10.12.2026 — brand/logo-robocze/logo-poziome.html → assets/images/logo-banner.png).
// Prawdziwe logo: podmienić plik logo-banner.png (proporcje 900 × 337 albo zmienić RATIO).
import { useState } from 'react';
import { Image, View } from 'react-native';
import { BRAND } from './theme';

const RATIO = 900 / 337;
const PAD = 18;

export function BrandBanner({ compact = false }: { compact?: boolean }) {
  const max = compact ? 260 : 330;
  const [inner, setInner] = useState(0);
  // szerokość liczona z miejsca na ekranie — samo aspectRatio na webie dawało kwadratową ramkę
  const w = inner ? Math.min(inner, max) : 0;
  return (
    <View accessible accessibilityRole="image" accessibilityLabel="Sauna Zapiecek — Para z Serca"
      onLayout={(e) => setInner(Math.floor(e.nativeEvent.layout.width - 2 * PAD))}
      style={{ backgroundColor: BRAND.dark, borderRadius: 18, paddingVertical: compact ? 10 : 14, paddingHorizontal: PAD, alignItems: 'center' }}>
      {w ? <Image source={require('../assets/images/logo-banner.png')} resizeMode="contain" style={{ width: w, height: Math.round(w / RATIO) }} />
        : <View style={{ height: Math.round(max / RATIO) }} />}
    </View>
  );
}
