// „Zadzwoń” jednym dotknięciem tam, gdzie aplikacja odsyła do telefonu. Numer zmienia właściciel: Panel → Teksty w aplikacji.
import { Linking, Text } from 'react-native';
import { textOf, useConfig } from './app-config';
import { notify, st, TextLink } from './ui';

/** Adres dla telefonu; null = w ustawieniu nie ma numeru (właściciel wpisał np. „brak”). */
export function telUrl(phone: string): string | null {
  const n = phone.replace(/[^+0-9]/g, '').replace(/^00/, '+');
  if (n.replace('+', '').length < 9) return null;
  return `tel:${/^\d{9}$/.test(n) ? `+48${n}` : n}`;
}

/** `otherwise` = zdanie zamiast linku, gdy nie ma numeru. */
export function CallUs({ label = 'Zadzwoń:', otherwise }: { label?: string; otherwise?: string }) {
  const phone = textOf(useConfig(), 'kontakt.telefon'), url = telUrl(phone);
  if (!url) return otherwise ? <Text style={st.muted}>{otherwise}</Text> : null;
  return <TextLink label={`${label} ${phone}`} onPress={() => { Linking.openURL(url).catch(() => notify('Nie udało się zadzwonić', `Nasz numer: ${phone}`)); }} />;
}
