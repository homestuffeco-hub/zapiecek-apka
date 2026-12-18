// Panel → Sauna na wyłączność → Wiadomości do klienta (0060): treść i włącznik każdej wiadomości o wynajmie.
import { router, Stack } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { A, as, BottomBar, Btn, Card, Field, Label, ModeBadge, OwnerGate, Pill, ToggleRow } from '@/src/admin-ui';
import { loadRentalMessages, previewText, RENTAL_FIELDS, RENTAL_MESSAGE_LIST, saveRentalMessages, type RentalMessage, type RentalMessageKey, type RentalMessages } from '@/src/rental-messages';
import { notify } from '@/src/ui';

export default function RentalMessagesScreen() {
  return <OwnerGate title="Wiadomości o wynajmie"><RentalMessagesAdmin /></OwnerGate>;
}

function RentalMessagesAdmin() {
  const [m, setM] = useState<RentalMessages | null>(null);
  const [defaults, setDefaults] = useState<RentalMessages | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    setError(null);
    loadRentalMessages().then((r) => { setM(r.messages); setDefaults(r.defaults); }).catch((e) => setError((e as Error).message));
  }, []);
  useEffect(load, [load]);
  const header = <Stack.Screen options={{ title: 'Wiadomości o wynajmie', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />;
  if (!m || !defaults) {
    return (
      <View style={[as.screen, as.content]}>
        {header}
        <Text style={as.hint}>{error ?? 'Wczytuję…'}</Text>
        {error ? <Btn label="Spróbuj ponownie" kind="secondary" onPress={load} /> : null}
      </View>
    );
  }
  const upd = (key: RentalMessageKey, p: Partial<RentalMessage>) => setM((cur) => (cur ? { ...cur, [key]: { ...cur[key], ...p } } : cur));
  const save = async () => {
    setBusy(true);
    try { await saveRentalMessages(m); notify('Zapisano', 'Nowe teksty działają od następnej wiadomości.'); }
    catch (e) { notify('Nie udało się zapisać', (e as Error).message); } finally { setBusy(false); }
  };

  return (
    <View style={as.screen}>
      {header}
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Text style={as.hint}>Te wiadomości dostaje klient, który ma konto w aplikacji. Przy każdym wynajmie możesz jeszcze dopisać coś od siebie albo nie wysyłać nic.
          Wyrazy w klamrach, np. {'{termin}'}, aplikacja sama zamienia na dane z wynajmu.</Text>
        {RENTAL_MESSAGE_LIST.map(({ key, label, hint }) => {
          const x = m[key], d = defaults[key];
          return (
            <Card key={key}>
              <ToggleRow label={label} hint={hint} value={x.on} onChange={(on) => upd(key, { on })} />
              {x.on ? null : <Text style={[as.hint, { color: A.danger }]}>Wyłączona. Klient nie dostanie tej wiadomości, chyba że włączysz ją przy konkretnym wynajmie.</Text>}
              <Field label={`${label}: tytuł`} value={x.title} max={80} onChangeText={(title) => upd(key, { title })} />
              <Field label={`${label}: treść`} value={x.text} max={400} multiline onChangeText={(text) => upd(key, { text })} />
              <View style={as.wrap}>
                {RENTAL_FIELDS.map((f) => <Pill key={f.tag} label={`+ ${f.label}`} onPress={() => upd(key, { text: `${x.text.trimEnd()} ${f.tag}`.trimStart() })} />)}
              </View>
              <View style={{ backgroundColor: A.bg, borderRadius: 12, padding: 12, gap: 4 }}>
                <Label>Tak zobaczy to klient</Label>
                <Text style={[as.body, { fontWeight: '800' }]}>{x.title}</Text>
                <Text style={as.body}>{previewText(x.text)}</Text>
              </View>
              {x.title !== d.title || x.text !== d.text
                ? <Btn kind="link" label={`Przywróć domyślny tekst: ${label.toLowerCase()}`} style={{ alignSelf: 'flex-start' }} onPress={() => upd(key, { title: d.title, text: d.text })} /> : null}
            </Card>
          );
        })}
      </ScrollView>
      <BottomBar>
        <Btn label="Wróć" kind="secondary" onPress={() => router.back()} style={{ flex: 1 }} />
        <Btn label={busy ? 'Zapisuję…' : 'Zapisz wiadomości'} onPress={busy ? undefined : save} disabled={busy} style={{ flex: 2 }} />
      </BottomBar>
    </View>
  );
}
