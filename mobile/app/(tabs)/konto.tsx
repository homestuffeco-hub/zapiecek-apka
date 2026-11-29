import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { C } from '@/src/theme';
import { Button, Card, st, notify } from '@/src/ui';

// Zgody marketingowe: osobne, domyślnie włączone (decyzja właściciela 29.11.2026), zapisywane z datą do tabeli consents.
const consentLabels = {
  marketing_push: 'Promocje i nowości w powiadomieniach',
  marketing_sms: 'Promocje SMS',
  marketing_email: 'Newsletter e-mail',
} as const;
type ConsentKey = keyof typeof consentLabels;

export default function AccountScreen() {
  const [consents, setConsents] = useState<Record<ConsentKey, boolean>>({
    marketing_push: true, marketing_sms: true, marketing_email: true,
  });

  return (
    <SafeAreaView style={st.screen} edges={['top']}>
      <ScrollView contentContainerStyle={st.content}>
        <Text style={st.h1}>Konto</Text>

        <Card>
          <Text style={st.label}>Moje karnety i bilety</Text>
          <Text style={st.body}>Karnet 5 wejść na saunę · zostały 3</Text>
          <Text style={st.muted}>Bilet: Noc saunowa 12 gru · pokaż kod QR przy wejściu</Text>
        </Card>

        <Card>
          <Text style={st.label}>Program lojalnościowy</Text>
          <Text style={st.body}>Brakuje Ci 2 wizyt do darmowego wejścia na saunę</Text>
          <View style={{ height: 6, borderRadius: 3, backgroundColor: C.line }}>
            <View style={{ height: 6, borderRadius: 3, width: '60%', backgroundColor: C.accent }} />
          </View>
        </Card>

        <Card>
          <Text style={st.label}>Zgody</Text>
          {(Object.keys(consentLabels) as ConsentKey[]).map((k) => (
            <View key={k} style={{ flexDirection: 'row', alignItems: 'center', minHeight: 44 }}>
              <Text style={[st.body, { flex: 1 }]}>{consentLabels[k]}</Text>
              <Switch value={consents[k]} onValueChange={(v) => setConsents({ ...consents, [k]: v })}
                trackColor={{ true: C.accent, false: C.line }} accessibilityLabel={consentLabels[k]} />
            </View>
          ))}
          <Text style={st.muted}>Przypomnienia o wizytach wysyłamy zawsze — to część usługi.</Text>
        </Card>

        <Button label="Mój grafik (dla masażystów)" variant="ghost" onPress={() => router.push('/grafik')} />
        <Button label="Panel właściciela (szkic)" variant="ghost" onPress={() => router.push('/panel')} />
        <Button label="Usuń konto" variant="ghost"
          onPress={() => notify('Usunąć konto?', 'Usuniemy Twoje dane i historię wizyt. Tej operacji nie da się cofnąć.')} />
      </ScrollView>
    </SafeAreaView>
  );
}
