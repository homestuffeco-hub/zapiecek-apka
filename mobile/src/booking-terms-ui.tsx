// Zdania i pytanie zdrowotne tuż przed przyciskiem rezerwacji: masaż, wydarzenie, promocja. Teksty i reguły: booking-terms.ts.
import { Text, View } from 'react-native';
import { DEVICE_HEALTH, DEVICE_IMPLANT, FIXED_DATE, NO_PRICE_YET } from './booking-terms';
import { TERMS_URL } from './config';
import { CheckRow, DocLink, st } from './ui';

export function BookingTerms({ noPrice }: { noPrice?: boolean }) {
  return (
    <View>
      {noPrice ? <Text style={[st.muted, { marginBottom: 6 }]}>{NO_PRICE_YET}</Text> : null}
      <Text style={st.muted}>{FIXED_DATE}</Text>
      <DocLink label="Regulamin" url={TERMS_URL} />
    </View>
  );
}

export function DeviceCheck({ checked, onToggle }: { checked: boolean; onToggle: () => void }) {
  return (
    <View style={{ gap: 4 }}>
      <CheckRow label={DEVICE_HEALTH} checked={checked} onToggle={onToggle} />
      <Text style={st.muted}>{DEVICE_IMPLANT}</Text>
    </View>
  );
}
