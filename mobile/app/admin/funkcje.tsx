// Panel → Funkcje aplikacji (0071, edycja na maxa): właściciel włącza albo wyłącza całe części aplikacji jednym
// przełącznikiem. Wyłączona część znika klientom z paska na dole, ze Startu, z Konta i z Panelu; dane zostają.
import { Stack } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { A, as, Card, ModeBadge, OwnerGate, ToggleRow } from '@/src/admin-ui';
import { FEATURE_LIST, saveConfig, useConfig, type FeatureKey } from '@/src/app-config';
import { notify } from '@/src/ui';

export default function FeaturesScreen() {
  return <OwnerGate title="Funkcje aplikacji"><FeaturesAdmin /></OwnerGate>;
}

function FeaturesAdmin() {
  const { features } = useConfig();
  const [busy, setBusy] = useState<FeatureKey | null>(null);
  const off = FEATURE_LIST.filter((f) => !features[f.key]).length;
  // zapis od razu po dotknięciu; w trakcie zapisu przełącznik nie przyjmuje drugiego dotknięcia
  const toggle = async (key: FeatureKey, on: boolean) => {
    if (busy) return;
    setBusy(key);
    try {
      await saveConfig('features', { [key]: on });
    } catch (e) {
      notify('Nie udało się zapisać', (e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: 'Funkcje aplikacji', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content}>
        <ModeBadge />
        <Text style={as.hint}>
          Wyłączona część znika klientom od razu: z paska na dole, ze Startu, z Konta i z Panelu. Dane (bony, karnety, dukaty, wpisy) zostają —
          po włączeniu wszystko wraca. {off ? `Wyłączone: ${off}.` : 'Wszystko włączone.'}
        </Text>
        {FEATURE_LIST.map((f) => (
          <Card key={f.key}>
            <ToggleRow label={f.label} hint={f.hint} value={features[f.key]} onChange={(on) => { toggle(f.key, on); }} />
            {busy === f.key ? <Text style={as.hint}>Zapisuję…</Text>
              : !features[f.key] ? <Text style={[as.hint, { color: A.danger }]}>Wyłączone — klienci tego nie widzą.</Text> : null}
          </Card>
        ))}
      </ScrollView>
    </View>
  );
}
