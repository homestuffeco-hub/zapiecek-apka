import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { C } from '@/src/theme';
import { Button, st, notify } from '@/src/ui';

// Zapytanie o wynajem całego obiektu / prywatną turę → tabela venue_inquiries, powiadomienie do właściciela.
const fields = [
  { key: 'name', label: 'Imię i nazwisko' },
  { key: 'company', label: 'Firma (opcjonalnie)' },
  { key: 'phone', label: 'Telefon' },
  { key: 'people', label: 'Liczba osób' },
  { key: 'when', label: 'Preferowany termin' },
  { key: 'message', label: 'Czego potrzebujecie?' },
] as const;

export default function InquiryScreen() {
  const [form, setForm] = useState<Record<string, string>>({});
  return (
    <View style={st.screen}>
      <Stack.Screen options={{ title: 'Wynajem dla grupy', headerStyle: { backgroundColor: C.bg }, headerTintColor: C.text }} />
      <ScrollView contentContainerStyle={st.content}>
        <Text style={st.muted}>Odpowiemy z ofertą. Termin blokujemy dopiero po Twojej akceptacji.</Text>
        {fields.map((f) => (
          <View key={f.key} style={{ gap: 6 }}>
            <Text style={st.section}>{f.label}</Text>
            <TextInput accessibilityLabel={f.label} value={form[f.key] ?? ''} onChangeText={(v) => setForm({ ...form, [f.key]: v })}
              multiline={f.key === 'message'} placeholderTextColor={C.muted}
              style={{ minHeight: f.key === 'message' ? 96 : 44, borderRadius: 12, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, color: C.text, paddingHorizontal: 12, fontSize: 15 }} />
          </View>
        ))}
        <Button label="Wyślij zapytanie" onPress={() => { notify('Dziękujemy!', 'Odezwiemy się wkrótce.'); router.back(); }} />
      </ScrollView>
    </View>
  );
}
