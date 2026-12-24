// Zdania tuż przed przyciskiem rezerwacji: masaż, wydarzenie, promocja; karta „tylko przez telefon” zamiast przycisku. Teksty i reguły: booking-terms.ts.
import { Text, View } from 'react-native';
import { BY_PHONE, BY_PHONE_WHY, FIXED_DATE, NO_PRICE_YET } from './booking-terms';
import { CallUs } from './call-us';
import { TERMS_URL } from './config';
import { DocLink, st } from './ui';

export function BookingTerms({ noPrice }: { noPrice?: boolean }) {
  return (
    <View>
      {noPrice ? <Text style={[st.muted, { marginBottom: 6 }]}>{NO_PRICE_YET}</Text> : null}
      <Text style={st.muted}>{FIXED_DATE}</Text>
      <DocLink label="Regulamin" url={TERMS_URL} />
    </View>
  );
}

export function PhoneOnly() {
  return (
    <View style={st.card}>
      <Text style={st.h2}>{BY_PHONE}</Text>
      <Text style={st.muted}>{BY_PHONE_WHY}</Text>
      <CallUs />
    </View>
  );
}
