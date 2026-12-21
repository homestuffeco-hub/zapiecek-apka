// Logo Zapiecka w aplikacji: od 21.12.2026 baner z logo mandali na kremowym tle (grafiki/zrodla/baner-logo-mandala.py
// → assets/images/logo-banner.png, 900 × 337). Inne logo: podmienić plik (te same proporcje albo zmienić RATIO) i BRAND.cream.
import { useState } from 'react';
import { Image, View } from 'react-native';
import { BRAND, C } from './theme';

const RATIO = 900 / 337;
const PAD = 18;

export function BrandBanner({ compact = false }: { compact?: boolean }) {
  const max = compact ? 260 : 330;
  const [inner, setInner] = useState(0);
  // szerokość liczona z miejsca na ekranie — samo aspectRatio na webie dawało kwadratową ramkę
  const w = inner ? Math.min(inner, max) : 0;
  // ramka w kolorze tła logo (nie palety); delikatna linia z palety oddziela ją od jasnych teł
  return (
    <View accessible accessibilityRole="image" accessibilityLabel="Sauna Zapiecek — Para z Serca"
      onLayout={(e) => setInner(Math.floor(e.nativeEvent.layout.width - 2 * PAD))}
      style={{ backgroundColor: BRAND.cream, borderRadius: 18, borderWidth: 1, borderColor: C.line, paddingVertical: compact ? 10 : 14, paddingHorizontal: PAD, alignItems: 'center' }}>
      {w ? <Image source={require('../assets/images/logo-banner.png')} resizeMode="contain" style={{ width: w, height: Math.round(w / RATIO) }} />
        : <View style={{ height: Math.round(max / RATIO) }} />}
    </View>
  );
}
