// Panel → Forum → decyzja o wpisie (0095): ukryj wpis albo zablokuj autora. Powód jest obowiązkowy, bo autor dostaje go w wiadomości.
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { A, as, Btn, Card, Field, NumberField, OwnerGate, Pill } from '@/src/admin-ui';
import { DECISION_REASONS, decisionProblem, forumAdmin, REASON_MAX, type ForumDecision } from '@/src/forum';
import { notify } from '@/src/ui';

export default function ForumDecisionScreen() {
  return <OwnerGate title="Decyzja o wpisie"><Decision /></OwnerGate>;
}

function Decision() {
  const q = useLocalSearchParams<{ kind: string; id: string; action: string; author?: string; text?: string }>();
  const kind = q.kind === 'topic' ? 'topic' : 'post';
  const action: ForumDecision = q.action === 'ban' ? 'ban' : 'hide';
  const ban = action === 'ban';
  const title = ban ? 'Zablokuj autora' : 'Ukryj wpis';
  const [reason, setReason] = useState('');
  const [days, setDays] = useState<number | null>(7);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const problem = decisionProblem(action, reason, days);
    if (problem) return notify(title, problem);
    setBusy(true);
    try {
      await forumAdmin.decide(kind, q.id, action, reason, days);
      notify(ban ? 'Zablokowano' : 'Ukryto', 'Autor, który ma konto, dostał wiadomość z powodem.');
      if (router.canGoBack()) router.back(); else router.replace('/admin/lawka');
    } catch (e) { notify('Nie udało się', (e as Error).message); } finally { setBusy(false); }
  };

  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title, headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <Text accessibilityRole="header" style={as.h1}>{title}{q.author ? `: ${q.author}` : ''}</Text>
        {q.text ? <Card><Text style={as.body} numberOfLines={6}>{q.text}</Text></Card> : null}
        <Text style={as.hint}>
          {ban ? 'Ta osoba nie napisze nic na forum, a jej wpis zostanie ukryty. Czytać może dalej, a rezerwacje, bony i karnety działają jak dotąd.' : 'Wpis zniknie z forum. Autor dalej będzie go widział u siebie.'}
          {' '}Autor dostanie w aplikacji wiadomość z powodem i informacją, jak się odwołać.
        </Text>
        <Card>
          <Field label="Powód" hint="Zobaczy go autor wpisu. Napisz, która zasada została złamana." value={reason} onChangeText={setReason} max={REASON_MAX} multiline />
          <View style={as.wrap}>
            {DECISION_REASONS.map((r) => <Pill key={r} label={r} selected={reason.trim() === r} onPress={() => setReason(r)} />)}
          </View>
          {ban ? <NumberField label="Na ile dni" hint="Puste pole: bez daty końca" suffix="dni" integer optional value={days} onChange={setDays} /> : null}
        </Card>
        <Btn label={busy ? 'Zapisuję…' : title} disabled={busy} onPress={save} />
        <Btn kind="link" label="Wróć bez zmian" onPress={() => { if (router.canGoBack()) router.back(); else router.replace('/admin/lawka'); }} />
      </ScrollView>
    </View>
  );
}
