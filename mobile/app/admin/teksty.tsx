// Panel → Teksty aplikacji (0071, edycja na maxa): nazwy zakładek, powitanie na Start, nagłówki i podpisy ekranów.
// Puste pole = tekst domyślny (pokazany jako podpowiedź). Zapis jednym przyciskiem.
import { router, Stack } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { A, as, BottomBar, Btn, Card, Field, ModeBadge, OwnerGate } from '@/src/admin-ui';
import { saveConfig, TEXT_GROUPS, TEXTS, useSavedConfig } from '@/src/app-config';
import { notify } from '@/src/ui';

export default function TextsScreen() {
  return <OwnerGate title="Teksty aplikacji"><TextsAdmin /></OwnerGate>;
}

function TextsAdmin() {
  const { saved } = useSavedConfig();
  const [form, setForm] = useState<Record<string, string>>(() => ({ ...saved.texts }));
  const [busy, setBusy] = useState(false);
  const dirty = useRef(false);
  // ustawienia z bazy mogą dojść chwilę po otwarciu ekranu: dopóki właściciel nic nie wpisał, formularz idzie za nimi
  useEffect(() => { if (!dirty.current) setForm({ ...saved.texts }); }, [saved.texts]);
  const edit = (key: string, v: string) => { dirty.current = true; setForm((cur) => ({ ...cur, [key]: v })); };
  const current = (key: string) => (form[key] ?? '').trim();
  const changed = TEXTS.some((t) => current(t.key) !== (saved.texts[t.key] ?? ''));
  const over = TEXTS.find((t) => current(t.key).length > t.max);

  const save = async () => {
    if (over) return notify(`${over.label}: najwyżej ${over.max} znaków`, 'Skróć tekst albo przywróć domyślny.');
    setBusy(true);
    try {
      const patch: Record<string, string | null> = {};
      for (const t of TEXTS) { const v = current(t.key); if (v !== (saved.texts[t.key] ?? '')) patch[t.key] = v || null; }
      await saveConfig('texts', patch);
      dirty.current = false;
      notify('Zapisano', 'Nowe teksty widać od razu; klienci zobaczą je przy następnym otwarciu aplikacji.');
    } catch (e) {
      notify('Nie udało się zapisać', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: 'Teksty aplikacji', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Text style={as.hint}>Puste pole = tekst domyślny (widać go jako szarą podpowiedź). Zmiany zapisują się jednym przyciskiem na dole.</Text>
        {TEXT_GROUPS.map((g) => (
          <Card key={g.id}>
            <Text style={as.h2}>{g.title}</Text>
            <Text style={as.hint}>{g.hint}</Text>
            {TEXTS.filter((t) => t.group === g.id).map((t) => (
              <View key={t.key} style={{ gap: 4 }}>
                <Field label={t.label} hint={t.hint ?? `Domyślnie: „${t.def}”`} placeholder={t.def} placeholderTextColor={A.muted} value={form[t.key] ?? ''} max={t.max}
                  onChangeText={(v) => edit(t.key, v)} />
                {current(t.key) ? <Btn kind="link" label="Przywróć domyślny" style={{ alignSelf: 'flex-start' }} onPress={() => edit(t.key, '')} /> : null}
              </View>
            ))}
          </Card>
        ))}
      </ScrollView>
      <BottomBar>
        <Btn label="Wróć" kind="secondary" onPress={() => router.back()} style={{ flex: 1 }} />
        <Btn label={busy ? 'Zapisuję…' : changed ? 'Zapisz teksty' : 'Zapisane'} onPress={busy || !changed ? undefined : save} disabled={busy || !changed} style={{ flex: 2 }} />
      </BottomBar>
    </View>
  );
}
