// Ekran, gdy coś się zepsuje podczas rysowania (zamiast angielskiego „Something went wrong” z Expo Router).
// Błąd złapany tutaj nie dochodzi do zgłaszania awarii sam, więc zgłaszamy go ręcznie.
// Celowo tylko podstawowe klocki React Native: wspólne komponenty mogły być przyczyną awarii.
import type { ErrorBoundaryProps } from 'expo-router';
import { useEffect } from 'react';
import { Pressable, ScrollView, Text } from 'react-native';
import { reportError } from './crash-reports';
import { C } from './theme';

export function ErrorScreen({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => { reportError(error); }, [error]);
  return (
    <ScrollView style={{ flex: 1, backgroundColor: C.bg }} contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24, gap: 16 }}>
      <Text accessibilityRole="header" style={{ color: C.text, fontSize: 24, fontWeight: '800' }}>Coś poszło nie tak</Text>
      <Text style={{ color: C.text, fontSize: 16, lineHeight: 23 }}>
        Ten ekran się zaciął. Spróbuj ponownie. Jeśli to nie pomoże, zamknij aplikację i otwórz ją jeszcze raz.
      </Text>
      <Pressable accessibilityRole="button" onPress={() => { retry(); }}
        style={{ minHeight: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20, backgroundColor: C.accent }}>
        <Text style={{ color: C.onAccent, fontSize: 16, fontWeight: '700' }}>Spróbuj ponownie</Text>
      </Pressable>
      <Text style={{ color: C.muted, fontSize: 13 }}>Szczegóły dla obsługi: {String(error?.message ?? error).slice(0, 160)}</Text>
    </ScrollView>
  );
}
