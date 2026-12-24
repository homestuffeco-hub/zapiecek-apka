// Forum: wiersz tematu (lista) — wspólny dla forum i panelu; zasady do zaakceptowania przed pierwszym wpisem.
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { FORUM_RULES_URL } from './config';
import { acceptRules, ago, BADGE_LABEL, type ForumTopic } from './forum';
import { plural } from './plural';
import { C } from './theme';
import { Button, Card, CheckRow, DocLink, notify, st } from './ui';

// Pełne zasady ze strony: w aplikacji jest skrót, który właściciel zmienia w Panelu.
export const ForumRulesLink = () => <DocLink label="Pełne zasady forum" url={FORUM_RULES_URL} />;

// Wymóg Google Play: kto chce pisać, najpierw akceptuje zasady. Pokazywane zamiast formularza, raz na konto.
export function RulesGate({ rules }: { rules: string }) {
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const accept = async () => {
    if (!checked) return notify('Zaznacz zgodę', 'Przeczytaj zasady i zaznacz, że je akceptujesz.');
    setBusy(true);
    try { await acceptRules(); } catch (e) { notify('Nie udało się zapisać', (e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Card>
      <Text accessibilityRole="header" style={st.h2}>Zanim napiszesz pierwszy raz</Text>
      <Text style={st.body}>{rules}</Text>
      <Text style={st.muted}>Wpisy, które łamią zasady, usuwamy, a ich autorów możemy zablokować.</Text>
      <ForumRulesLink />
      <CheckRow label="Znam i akceptuję zasady forum" checked={checked} onToggle={() => setChecked(!checked)} />
      <Button label={busy ? 'Zapisuję…' : 'Akceptuję i chcę pisać'} onPress={busy ? undefined : accept} style={checked ? undefined : { opacity: 0.5 }} />
    </Card>
  );
}

export function TopicRow({ t, sectionName }: { t: ForumTopic; sectionName?: string }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Temat: ${t.title}`} onPress={() => router.push({ pathname: '/lawka-temat', params: { id: t.id } })}
      style={({ pressed }) => [st.card, pressed && { borderColor: C.accent }, t.hidden && { opacity: 0.6 }]}>
      <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
        {t.pinned ? <Text style={{ color: C.accent, fontWeight: '800', fontSize: 12 }}>📌 PRZYPIĘTY</Text> : null}
        {t.locked ? <Text style={{ color: C.muted, fontWeight: '800', fontSize: 12 }}>🔒 zamknięty</Text> : null}
        {t.hidden ? <Text style={{ color: C.danger, fontWeight: '800', fontSize: 12 }}>ukryty{t.hiddenReason ? ` — ${t.hiddenReason}` : ''}</Text> : null}
        {sectionName ? <Text style={[st.muted, { fontSize: 12 }]}>{sectionName}</Text> : null}
      </View>
      <Text style={st.h2}>{t.title}</Text>
      {t.excerpt ? <Text style={st.muted} numberOfLines={2}>{t.excerpt}</Text> : null}
      <Text style={[st.muted, { fontSize: 12 }]}>
        {t.author}{t.badge ? ` · ${BADGE_LABEL[t.badge]}` : ''} · {t.posts} {plural(t.posts, 'odpowiedź', 'odpowiedzi', 'odpowiedzi')} · {ago(t.lastAt)}
      </Text>
    </Pressable>
  );
}

