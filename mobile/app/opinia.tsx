// Ocena wizyty: gwiazdki i komentarz dla właściciela + „Wystaw opinię w Google” (dla każdego, bez względu na ocenę).
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { loadReviewInfo, submitReview, type ReviewInfo } from '@/src/reviews';
import { refreshBookings, useSession } from '@/src/session';
import { C } from '@/src/theme';
import { Button, Card, notify, st } from '@/src/ui';

const LABELS = ['', 'Słabo', 'Mogło być lepiej', 'W porządku', 'Bardzo dobrze', 'Wspaniale!'];

export default function ReviewScreen() {
  const { b } = useLocalSearchParams<{ b?: string }>();
  const s = useSession();
  const [info, setInfo] = useState<ReviewInfo | null>(null);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [sent, setSent] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    loadReviewInfo(b ?? null).then((i) => {
      setInfo(i);
      if (i.mine) { setRating(i.mine.rating); setComment(i.mine.comment ?? ''); }
    }).catch(() => setInfo({ googleUrl: null, booking: null, mine: null }));
  }, [b, s.me?.id]);

  const send = async () => {
    if (!rating) return notify('Wybierz gwiazdki', 'Dotknij od 1 do 5 gwiazdek.');
    if (s.mode === 'live' && !s.me) { notify('Zaloguj się', 'Ocenę może wystawić zalogowany klient.'); return router.push('/konto'); }
    setSaving(true);
    try {
      await submitReview(info?.booking ? info.booking.id : null, rating, comment.trim());
      setSent(true);
      refreshBookings(); // oceniona wizyta znika z „Moich wizyt”
    } catch (e) {
      notify('Nie udało się wysłać', (e as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const google = () => info?.googleUrl && Linking.openURL(info.googleUrl).catch(() => notify('Nie udało się otworzyć Google'));

  return (
    <ScrollView style={st.screen} contentContainerStyle={st.content} keyboardShouldPersistTaps="handled">
      <Text style={st.h1}>Jak było?</Text>
      {info?.booking?.service ? <Text style={st.muted}>{info.booking.service}</Text> : null}
      {!sent ? (
        <Card>
          <Text style={st.body}>Twoja ocena trafia prosto do nas — czytamy każdą.</Text>
          <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 6, paddingVertical: 6 }}>
            {[1, 2, 3, 4, 5].map((n) => (
              <Pressable key={n} accessibilityRole="button" accessibilityLabel={`${n} z 5 gwiazdek`} accessibilityState={{ selected: rating === n }}
                onPress={() => setRating(n)} hitSlop={6} style={{ padding: 4 }}>
                <Text style={{ fontSize: 38, color: n <= rating ? C.accent : C.line }}>★</Text>
              </Pressable>
            ))}
          </View>
          <Text style={[st.body, { textAlign: 'center', minHeight: 22, fontWeight: '700' }]}>{LABELS[rating]}</Text>
          <TextInput value={comment} onChangeText={setComment} maxLength={1000} multiline accessibilityLabel="Komentarz"
            placeholder={rating && rating <= 3 ? 'Co możemy poprawić? Odezwiemy się.' : 'Co Ci się podobało? (nieobowiązkowe)'} placeholderTextColor="#8A7B6E"
            style={{ minHeight: 90, textAlignVertical: 'top', borderWidth: 1, borderColor: C.line, borderRadius: 12, padding: 12, color: C.text, backgroundColor: C.surface, fontSize: 16 }} />
          <Button label={saving ? 'Wysyłam…' : 'Wyślij ocenę'} onPress={send} />
        </Card>
      ) : (
        <Card>
          <Text style={st.h2}>Dziękujemy! 🌿</Text>
          <Text style={st.body}>{rating <= 3 ? 'Przykro nam, że nie było idealnie. Przeczytamy to i postaramy się poprawić.' : 'Bardzo nas to cieszy.'}</Text>
        </Card>
      )}
      {info?.googleUrl ? (
        <Card>
          <Text style={st.label}>Opinia w Google</Text>
          <Text style={st.body}>Masz minutę? Twoja opinia w Google pomaga innym znaleźć Zapiecek. Każda jest dla nas ważna.</Text>
          <Button label="Wystaw opinię w Google" variant={sent ? 'primary' : 'ghost'} onPress={google} />
        </Card>
      ) : null}
      {/* uwaga Pawła nr 27: ocena jest dobrowolna; po wysłaniu (albo gdy ocena już jest) zostaje zwykłe „Wróć” */}
      <Button label={sent || info?.mine ? 'Wróć' : 'Nie tym razem'} variant="ghost" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
    </ScrollView>
  );
}
