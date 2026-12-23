import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { sureWrite } from '@/src/backend';
import { submitInquiry, type InquiryForm } from '@/src/owner';
import { useSession } from '@/src/session';
import { failTitle } from '@/src/sure-booking';
import { C } from '@/src/theme';
import { Button, st, notify } from '@/src/ui';

// Zapytanie o wynajem całego obiektu (firma, urodziny, grupa) → baza (submit_venue_inquiry) → panel właściciela.
const fields: { key: keyof InquiryForm; label: string; placeholder: string; keyboard?: 'phone-pad' | 'email-address' | 'number-pad'; multiline?: boolean }[] = [
  { key: 'name', label: 'Imię i nazwisko', placeholder: 'np. Anna Kowalska' },
  { key: 'company', label: 'Firma (opcjonalnie)', placeholder: 'np. ACME sp. z o.o.' },
  { key: 'phone', label: 'Telefon', placeholder: 'np. 600 100 200', keyboard: 'phone-pad' },
  { key: 'email', label: 'E-mail', placeholder: 'np. anna@firma.pl', keyboard: 'email-address' },
  { key: 'people', label: 'Liczba osób', placeholder: 'np. 20', keyboard: 'number-pad' },
  { key: 'when', label: 'Preferowany termin', placeholder: 'np. sobota 13 grudnia, od 18:00' },
  { key: 'message', label: 'Czego potrzebujecie?', placeholder: 'np. sauna dla całej grupy, kolacja przy ognisku, masaże…', multiline: true },
];

export default function InquiryScreen() {
  const s = useSession();
  const [form, setForm] = useState<InquiryForm>(() => ({
    name: s.me?.fullName ?? '', company: '', phone: '', email: s.me?.email ?? '', people: '', when: '', message: '',
  }));
  const [sending, setSending] = useState(false);
  const send = async () => {
    if (form.name.trim().length < 2) return notify('Wpisz imię i nazwisko');
    if (!form.phone.trim() && !form.email.trim()) return notify('Podaj telefon albo e-mail', 'Inaczej nie będziemy mogli odpowiedzieć.');
    setSending(true);
    try {
      // tych zapytań klient nie ma na żadnej liście, więc po zerwanej sieci nie da się sprawdzić, czy doszło
      await sureWrite(() => submitInquiry(form), null, 'Nie wiemy, czy zapytanie do nas dotarło. Zadzwoń albo wyślij je jeszcze raz, gdy wróci internet.');
      notify('Dziękujemy!', 'Zapytanie dotarło do nas. Odezwiemy się z ofertą — zwykle tego samego albo następnego dnia.');
      router.back();
    } catch (e) {
      notify(failTitle(e, 'Nie udało się wysłać'), (e as Error).message);
    } finally {
      setSending(false);
    }
  };

  return (
    <View style={st.screen}>
      <Stack.Screen options={{ title: 'Wynajem dla grupy', headerStyle: { backgroundColor: C.bg }, headerTintColor: C.text }} />
      <ScrollView contentContainerStyle={st.content} keyboardShouldPersistTaps="handled">
        <Text style={st.h2}>Cały Zapiecek tylko dla Was</Text>
        <Text style={st.muted}>Sauny, basen, domki, ognisko — na wieczór firmowy, urodziny albo spotkanie z przyjaciółmi. Odpowiemy z ofertą; termin blokujemy dopiero po Twojej akceptacji.</Text>
        {fields.map((f) => (
          <View key={f.key} style={{ gap: 6 }}>
            <Text style={st.section}>{f.label}</Text>
            <TextInput accessibilityLabel={f.label} value={form[f.key]} onChangeText={(v) => setForm({ ...form, [f.key]: v })}
              multiline={f.multiline} placeholder={f.placeholder} placeholderTextColor="#8A7B6E" keyboardType={f.keyboard}
              autoCapitalize={f.key === 'email' ? 'none' : 'sentences'} maxLength={f.multiline ? 2000 : 200}
              style={{ minHeight: f.multiline ? 96 : 48, borderRadius: 12, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, color: C.text,
                paddingHorizontal: 12, paddingVertical: f.multiline ? 10 : 0, fontSize: 15, textAlignVertical: f.multiline ? 'top' : 'center' }} />
          </View>
        ))}
        <Button label={sending ? 'Wysyłam…' : 'Wyślij zapytanie'} onPress={sending ? undefined : send} />
      </ScrollView>
    </View>
  );
}
