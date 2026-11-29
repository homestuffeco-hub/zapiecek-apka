// Wspólne elementy treści: karta wpisu (Start i podgląd w panelu) oraz tekst artykułu.
import { Text, View } from 'react-native';
import { POST_KINDS, type PostKind } from './content';
import { C } from './theme';
import { Button, Card, st } from './ui';

export function PostCard({ p, onCta }: {
  p: { kind: PostKind; title: string; body: string; ctaLabel: string | null }; onCta?: () => void;
}) {
  const promo = p.kind === 'promo';
  return (
    <Card style={promo ? { backgroundColor: '#4A3020', borderColor: '#4A3020' } : undefined}>
      <Text style={[st.label, promo && { color: C.text }]}>{POST_KINDS[p.kind]}</Text>
      <Text style={st.h2}>{p.title || 'Tytuł wpisu'}</Text>
      {p.body ? <Text style={st.muted}>{p.body}</Text> : null}
      {p.ctaLabel ? <Button label={p.ctaLabel} style={{ alignSelf: 'flex-start' }} onPress={onCta} /> : null}
    </Card>
  );
}

// Tekst artykułu: akapity oddzielone pustą linią; krótka pierwsza linia akapitu bez kropki = śródtytuł; „•” = punkt listy.
export function ArticleBody({ body }: { body: string }) {
  const paragraphs = body.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  return (
    <View style={{ gap: 14 }}>
      {paragraphs.map((p, i) => {
        const lines = p.split('\n').map((l) => l.trim()).filter(Boolean);
        const headed = lines.length > 1 && lines[0].length < 70 && !/[.:,;]$/.test(lines[0]);
        const rest = headed ? lines.slice(1) : lines;
        return (
          <View key={i} style={{ gap: 5 }}>
            {headed ? <Text style={[st.body, { fontWeight: '800', fontSize: 16 }]}>{lines[0]}</Text> : null}
            {rest.map((l, j) => l.startsWith('•') ? (
              <View key={j} style={{ flexDirection: 'row', gap: 8, paddingLeft: 2 }}>
                <Text style={[st.body, { color: C.accent }]}>•</Text>
                <Text style={[st.body, { flex: 1, lineHeight: 22 }]}>{l.replace(/^•\s*/, '')}</Text>
              </View>
            ) : (
              <Text key={j} style={[st.body, { lineHeight: 22 }]}>{l}</Text>
            ))}
          </View>
        );
      })}
    </View>
  );
}
