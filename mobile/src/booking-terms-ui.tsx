// Zdania i potwierdzenie zasad tuż przed przyciskiem rezerwacji: masaż, wydarzenie, promocja; karta „tylko przez telefon” zamiast przycisku. Teksty i reguły: booking-terms.ts.
import { router } from 'expo-router';
import { Text, View } from 'react-native';
import { useConfig } from './app-config';
import { BY_PHONE, BY_PHONE_NO_NUMBER, BY_PHONE_WHY, FIXED_DATE, NO_PRICE_YET, RULES_LINK } from './booking-terms';
import { CallUs } from './call-us';
import { TERMS_URL } from './config';
import { NotDoctorsLine } from './disclaimer-ui';
import { CheckRow, DocLink, st, TextLink } from './ui';

/** Zawsze tuż przed przyciskiem rezerwacji, także gdy właściciel wyłączy potwierdzenie zasad, dlatego zastrzeżenie jest tutaj, a nie w SafetyCheck. */
export function BookingTerms({ noPrice }: { noPrice?: boolean }) {
  return (
    <View>
      <View style={{ marginBottom: 10 }}><NotDoctorsLine /></View>
      {noPrice ? <Text style={[st.muted, { marginBottom: 6 }]}>{NO_PRICE_YET}</Text> : null}
      <Text style={st.muted}>{FIXED_DATE}</Text>
      <DocLink label="Regulamin" url={TERMS_URL} />
    </View>
  );
}

/** Potwierdzenie zasad (treść od właściciela) i link do artykułów, o ile Blog jest włączony. Zostaje w telefonie, nie idzie do bazy. */
export function SafetyCheck({ label, checked, onToggle }: { label: string; checked: boolean; onToggle: () => void }) {
  const { features } = useConfig();
  return (
    <View>
      <CheckRow label={label} checked={checked} onToggle={onToggle} />
      {features.blog ? <TextLink label={RULES_LINK} onPress={() => router.push('/wiedza')} /> : null}
    </View>
  );
}

export function PhoneOnly() {
  return (
    <View style={st.card}>
      <Text style={st.h2}>{BY_PHONE}</Text>
      <Text style={st.muted}>{BY_PHONE_WHY}</Text>
      <CallUs otherwise={BY_PHONE_NO_NUMBER} />
      <NotDoctorsLine />
    </View>
  );
}
