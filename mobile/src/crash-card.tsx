// Konto → „Raporty o awariach”. W aplikacji bez modułu zgłaszania (1.1.0, strona, podgląd) karty nie ma.
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { readCrashConsent, setCrashConsent } from './crash-consent';
import { crashReportsAvailable } from './crash-reports';
import { AppSwitch, Card, notify, st } from './ui';

export function CrashReportsCard() {
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    let gone = false;
    readCrashConsent().then((v) => { if (!gone) setOn(v); });
    return () => { gone = true; };
  }, []);
  if (!crashReportsAvailable() || on === null) return null;
  const change = async (next: boolean) => {
    setOn(next);
    try { await setCrashConsent(next); } catch { setOn(!next); notify('Nie udało się zapisać', 'Spróbuj jeszcze raz.'); }
  };
  return (
    <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={st.label}>Raporty o awariach</Text>
        <Text style={st.body}>{on ? 'Włączone, dziękujemy' : 'Wyłączone'}</Text>
        <Text style={st.muted}>Gdy aplikacja się wywróci, wyśle opis błędu, model telefonu i wersję. Bez Twojego imienia, telefonu i rezerwacji.</Text>
      </View>
      <AppSwitch value={on} label="Raporty o awariach" onChange={change} />
    </Card>
  );
}
