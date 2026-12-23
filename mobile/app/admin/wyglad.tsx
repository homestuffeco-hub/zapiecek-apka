// Panel → Wygląd: paleta kolorów aplikacji dla wszystkich klientów (feedback klienta 08.12.2026).
// Zapis w bazie (admin_save_theme); klienci dostają nowe kolory przy następnym uruchomieniu aplikacji.
import { Stack } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { A, as, Btn, Card, ModeBadge, OwnerGate } from '@/src/admin-ui';
import { saveOwnerTheme, useAppearance } from '@/src/appearance';
import { DEFAULT_THEME, paletteFor, sameChoice, type ThemeChoice } from '@/src/theme';
import { ThemePicker } from '@/src/theme-ui';
import { confirmAsk, notify } from '@/src/ui';

export default function AdminLookScreen() {
  return <OwnerGate title="Wygląd aplikacji"><AdminLook /></OwnerGate>;
}

function AdminLook() {
  const ap = useAppearance();
  const current = ap.owner ?? DEFAULT_THEME;
  const [pick, setPick] = useState<ThemeChoice>(current);
  const [busy, setBusy] = useState(false);
  const changed = !sameChoice(pick, current);
  const save = () => confirmAsk('Zmienić kolory dla wszystkich?',
    `Klienci zobaczą paletę „${paletteFor(pick).name}” przy następnym uruchomieniu aplikacji. Ty zobaczysz ją od razu.`, 'Zmień kolory',
    async () => {
      setBusy(true);
      try {
        const ok = await saveOwnerTheme(pick);
        if (!ok) notify('Zapisano', 'Nowe kolory pojawią się po ponownym otwarciu aplikacji.');
        else if (ap.mine) notify('Zapisano', 'Na tym telefonie masz własne kolory (Konto → Wygląd) — klienci zobaczą nowe.');
      } catch (e) {
        notify('Nie udało się zapisać', (e as Error).message);
      } finally { setBusy(false); }
    });
  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: 'Wygląd aplikacji', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Text style={as.h1}>Kolory aplikacji</Text>
        <Card>
          <Text style={as.body}>Teraz klienci widzą: <Text style={{ fontWeight: '800' }}>{paletteFor(current).name}</Text>.</Text>
          <Text style={as.hint}>Wybierz paletę dla wszystkich. Każdy klient może jeszcze ustawić własne kolory na swoim telefonie (Konto → Wygląd). Masażyści dostaną własny kolor na swoim profilu.</Text>
        </Card>
        <ThemePicker value={pick} onChange={(c) => c && setPick(c)} frame={A.accent} textColor={A.text} mutedColor={A.muted} />
        <Btn label={busy ? 'Zapisuję…' : changed ? `Zapisz: ${paletteFor(pick).name}` : 'To są obecne kolory'} disabled={!changed || busy} onPress={save} />
      </ScrollView>
    </View>
  );
}
