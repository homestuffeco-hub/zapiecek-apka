// Ławka: wiersz tematu (lista) — wspólny dla Ławki i panelu.
import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { ago, BADGE_LABEL, type ForumTopic } from './forum';
import { plural } from './plural';
import { C } from './theme';
import { st } from './ui';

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

