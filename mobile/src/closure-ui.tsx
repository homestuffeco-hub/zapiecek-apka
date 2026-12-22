// Komunikat o zamknięciu dla klienta (Start, Wydarzenia, Wynajem, Masaż): daty w tytule, pod spodem słowa właściciela.
// Kolory tylko z tokenów `C` (tło `soft` ma sprawdzony kontrast z tekstem w każdej palecie).
import { Text, View, type ViewStyle } from 'react-native';
import { closureBannerTitle, closureText, type Closure } from '@/src/closures';
import { C } from '@/src/theme';

export function ClosureBanner({ closure, style }: { closure: Closure; style?: ViewStyle }) {
  return (
    <View accessibilityRole="summary" style={[{ backgroundColor: C.soft, borderRadius: 16, borderWidth: 1, borderColor: C.line, padding: 14, gap: 4 }, style]}>
      <Text style={{ color: C.text, fontSize: 15, fontWeight: '800' }}>{closureBannerTitle(closure)}</Text>
      <Text style={{ color: C.text, fontSize: 14, lineHeight: 20 }}>{closureText(closure)}</Text>
    </View>
  );
}
