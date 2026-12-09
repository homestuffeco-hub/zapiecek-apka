// Profil masażysty dla klienta — jego „mały kraj”: zdjęcie, opis, jego masaże i rezerwacja u niego.
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { formatPrice, isBookable, offersVariant, priceFor, therapistDoes, useCatalog, variantLabel } from '@/src/catalog';
import { ProfileHero, therapistAccent } from '@/src/profile-ui';
import { C, isHex, onColor } from '@/src/theme';
import { Card, st } from '@/src/ui';

export default function TherapistProfileScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const cat = useCatalog();
  const t = cat.therapists.find((x) => x.id === id && x.active);
  if (!t) {
    return (
      <SafeAreaView style={st.screen} edges={['bottom']}>
        <Stack.Screen options={{ title: 'Masażysta' }} />
        <View style={st.content}><Text style={st.muted}>{cat.therapists.length ? 'Ten masażysta teraz nie przyjmuje.' : 'Wczytuję…'}</Text></View>
      </SafeAreaView>
    );
  }
  const color = isHex(t.color) ? t.color : C.accent;
  const accent = therapistAccent(t);
  const services = cat.services.filter((s) => isBookable(s) && therapistDoes(t, s.id) && s.variants.some((v) => offersVariant(t, v)));
  const book = (serviceId?: string) => router.push({ pathname: '/masaz', params: { t: t.id, ...(serviceId ? { s: serviceId } : {}) } });
  return (
    <SafeAreaView style={st.screen} edges={['bottom']}>
      <Stack.Screen options={{ title: t.name }} />
      <ScrollView contentContainerStyle={[st.content, { gap: 14 }]}>
        <ProfileHero t={t} />
        <Pressable accessibilityRole="button" onPress={() => book()}
          style={{ backgroundColor: color, borderRadius: 14, paddingVertical: 14, alignItems: 'center' }}>
          <Text style={{ color: onColor(color), fontWeight: '800', fontSize: 16 }}>Zarezerwuj u: {t.name}</Text>
        </Pressable>
        {t.about ? (
          <Card>
            <Text style={[st.label, { color: accent }]}>O mnie</Text>
            <Text style={st.body}>{t.about}</Text>
          </Card>
        ) : null}
        <Text style={[st.label, { color: accent }]}>Masaże</Text>
        {services.length ? services.map((s) => (
          <Pressable key={s.id} accessibilityRole="button" accessibilityLabel={`${s.name} — zarezerwuj`} onPress={() => book(s.id)}>
            <Card style={{ gap: 4 }}>
              <Text style={st.h2}>{s.name}</Text>
              {s.short ? <Text style={st.muted}>{s.short}</Text> : null}
              <Text style={[st.body, { color: accent, fontWeight: '700' }]}>{s.variants.filter((v) => offersVariant(t, v)).map((v) => `${variantLabel(v)} · ${formatPrice(priceFor(t, v))}`).join('   ')}</Text>
            </Card>
          </Pressable>
        )) : <Text style={st.muted}>Lista masaży pojawi się wkrótce.</Text>}
      </ScrollView>
    </SafeAreaView>
  );
}
