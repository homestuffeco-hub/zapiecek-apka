// Karnet na ekranie: kropki wejść, przełącznik „Zapłać karnetem” przy rezerwacji.
import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { useAvailability } from './availability';
import { lateText, returnText, tooLate } from './massage-rules';
import { atTherapist, entriesText, leftText, passFits, PASS_STATE, usePasses, type Pass, type PassState } from './passes';
import { C } from './theme';
import { AppSwitch, Card, st } from './ui';
import { plDate } from './vouchers';

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const PASS_COLOR: Record<PassState, string> = {
  pending: '#D9A05B', active: '#5FB58A', expired: '#E07A6B', used: '#9C8F84', cancelled: '#9C8F84',
};

// ●●●○○ — ile wejść zostało (do 20 kropek, potem liczba).
export function EntryDots({ left, total, color = C.accent, dim = C.line }: { left: number; total: number; color?: string; dim?: string }) {
  if (total > 20) return <Text style={{ color, fontWeight: '800' }}>{left} / {total}</Text>;
  return (
    <View accessibilityLabel={`${cap(leftText(left))} z ${total}`} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
      {Array.from({ length: total }, (_, i) => (
        <View key={i} style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: i < left ? color : 'transparent', borderWidth: 2, borderColor: i < left ? color : dim }} />
      ))}
    </View>
  );
}

// light: jasne tło panelu (kontrast ≥ 4,5:1)
const PASS_COLOR_LIGHT: Record<PassState, string> = { pending: '#8A5A1E', active: '#2E6B4E', expired: '#B3261E', used: '#6B5A4C', cancelled: '#6B5A4C' };
export function PassBadge({ state, light }: { state: PassState; light?: boolean }) {
  return <Text style={{ color: ((light ?? !C.dark) ? PASS_COLOR_LIGHT : PASS_COLOR)[state], fontSize: 12, fontWeight: '800' }}>{PASS_STATE[state]}</Text>;
}

// Karnet pasujący do rezerwacji (najwcześniej tracący ważność) — albo null.
// Karnet u masażysty pasuje tylko do wizyty u tej osoby (therapistId).
export function useBestPass(need: { serviceId: string | null | undefined; variantId?: string | null; entries: number; day: string | null; therapistId?: string | null } | null): Pass | null {
  const { mine } = usePasses();
  if (!need?.serviceId || !need.day) return null;
  const fit = mine.filter((p) => passFits(p, { serviceId: need.serviceId!, variantId: need.variantId, entries: need.entries, day: need.day!, therapistId: need.therapistId }));
  fit.sort((a, b) => (a.validUntil ?? '9999').localeCompare(b.validUntil ?? '9999'));
  return fit[0] ?? null;
}

// „Zapłać karnetem” — przy rezerwacji sauny, wydarzenia, masażu; `start` = wybrana godzina.
export function PassToggle({ pass, on, onChange, entries, start }: { pass: Pass | null; on: boolean; onChange: (v: boolean) => void; entries: number; start?: Date | null }) {
  const { rules } = useAvailability();
  if (!pass) return null;
  return (
    <Card style={{ borderColor: on ? C.accent : C.line }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Text style={{ fontSize: 22 }}>🎟️</Text>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[st.body, { fontWeight: '700' }]}>Zapłać karnetem</Text>
          <Text style={st.muted}>{pass.title}{pass.therapist ? ` (${atTherapist(pass)})` : ''} · {leftText(pass.left)}{pass.validUntil ? ` · ważny do ${plDate(pass.validUntil)}` : ''}</Text>
          {on ? <Text style={[st.muted, { color: C.accent }]}>Zejdzie {entriesText(entries)}. {tooLate(rules, start) ? lateText(rules, entries === 1 ? 'wejście przepada' : 'wejścia przepadają') : returnText(rules, 'wejścia wrócą', 'przepadają')}</Text> : null}
        </View>
        <AppSwitch value={on} onChange={onChange} label="Zapłać karnetem" />
      </View>
    </Card>
  );
}

// Karta karnetu klienta (lista „Moje karnety”).
export function PassRow({ p }: { p: Pass }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Mój karnet: ${p.title}`} onPress={() => router.push({ pathname: '/karnet', params: { id: p.id } })}
      style={({ pressed }) => [st.card, pressed && { borderColor: C.accent }]}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <PassBadge state={p.state} />
        <Text style={st.muted}>nr {p.number}</Text>
      </View>
      <Text style={st.h2}>{p.title}</Text>
      {p.therapist ? <Text style={[st.muted, { color: C.accent, fontWeight: '700' }]}>Do wykorzystania {atTherapist(p)}</Text> : null}
      {p.state === 'active' || p.state === 'expired' || p.state === 'used' ? <EntryDots left={p.left} total={p.entries} /> : null}
      <Text style={st.muted}>
        {p.state === 'pending' ? (p.payment ? 'Płatność w toku' : p.payChoice === 'online' ? 'Dokończ płatność' : p.payChoice === 'transfer' ? 'Czekamy na przelew' : 'Zapłać przy wizycie w Zapiecku')
          : p.state === 'active' ? `${cap(leftText(p.left))} · ważny do ${plDate(p.validUntil)}`
            : p.state === 'expired' ? `Był ważny do ${plDate(p.validUntil)}` : p.state === 'used' ? 'Wszystkie wejścia wykorzystane' : 'Anulowany'}
      </Text>
    </Pressable>
  );
}
