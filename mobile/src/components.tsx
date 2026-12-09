import { Pressable, Text, View } from 'react-native';
import { badgeLabel, formatPrice, minPrice, type Service, type Therapist } from './catalog';
import { C } from './theme';
import { st } from './ui';

export function BadgePill({ text }: { text?: string }) {
  if (!text) return null;
  return (
    <View style={{ alignSelf: 'flex-start', backgroundColor: C.accent, borderRadius: 8, paddingHorizontal: 7, paddingVertical: 2 }}>
      <Text style={{ color: C.onAccent, fontSize: 11, fontWeight: '800' }}>{text.toUpperCase()}</Text>
    </View>
  );
}

// Karta masażu — ta sama w aplikacji klienta i w podglądzie w Panelu.
export function ServiceCard({ s, selected, onPress, therapists }: { s: Service; selected?: boolean; onPress?: () => void; therapists?: Therapist[] }) {
  const durations = s.variants.map((v) => v.minutes).join(' / ');
  const from = minPrice(s, therapists);
  const allSame = s.variants.length <= 1 && (!therapists || from === s.variants[0]?.price);
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={onPress}
      style={[st.card, { flexDirection: 'row', alignItems: 'center', gap: 12 }, selected && { borderColor: C.accent, borderWidth: 2 }]}>
      <View style={{ flex: 1, gap: 3 }}>
        <BadgePill text={badgeLabel(s.badge)} />
        <Text style={{ color: C.text, fontSize: 15, fontWeight: '700' }}>{s.name || 'Nazwa masażu'}</Text>
        <Text style={st.muted}>{durations} min{s.short ? ` · ${s.short}` : ''}</Text>
      </View>
      <Text style={{ color: C.text, fontWeight: '700' }}>{!allSame && from != null ? 'od ' : ''}{formatPrice(from)}</Text>
    </Pressable>
  );
}

