// Profil masażysty dla klienta — jego „mały kraj”: zdjęcie, opis, jego masaże i rezerwacja u niego.
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { formatPrice, isBookable, offersVariant, priceFor, serviceText, therapistDoes, useCatalog, variantLabel } from '@/src/catalog';
import { CoverImage } from '@/src/photo-gallery';
import { PromoCard } from '@/src/promo-ui';
import { usePromotions } from '@/src/promotions';
import { ProfileHero, profileColors } from '@/src/profile-ui';
import { C, isHex, onColor } from '@/src/theme';
import { Card, st } from '@/src/ui';

export default function TherapistProfileScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const cat = useCatalog();
  const promos = usePromotions().list.filter((x) => x.therapistId === id); // jego promocje (0061)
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
  const p = profileColors(t); // tło wybrane przez masażystę (0058)
  const accent = p.accent;
  const card = { backgroundColor: p.surface, borderColor: p.line };
  const services = cat.services.filter((s) => isBookable(s) && therapistDoes(t, s.id) && s.variants.some((v) => offersVariant(t, v)))
    .sort((a, b) => Number(!!b.providerId) - Number(!!a.providerId)); // własne masaże na górze
  const book = (serviceId?: string) => router.push({ pathname: '/masaz', params: { t: t.id, ...(serviceId ? { s: serviceId } : {}) } });
  return (
    <SafeAreaView style={[st.screen, { backgroundColor: p.bg }]} edges={['bottom']}>
      <Stack.Screen options={{ title: t.name, headerStyle: { backgroundColor: p.bg }, headerTintColor: p.text }} />
      <ScrollView contentContainerStyle={[st.content, { gap: 14 }]}>
        <ProfileHero t={t} textColor={p.text} mutedColor={p.muted} ringColor={p.bg} />
        <Pressable accessibilityRole="button" onPress={() => book()}
          style={{ backgroundColor: color, borderRadius: 14, paddingVertical: 14, alignItems: 'center' }}>
          <Text style={{ color: onColor(color), fontWeight: '800', fontSize: 16 }}>Zarezerwuj u: {t.name}</Text>
        </Pressable>
        {t.about ? (
          <Card style={card}>
            <Text style={[st.label, { color: accent }]}>O mnie</Text>
            <Text style={[st.body, { color: p.text }]}>{t.about}</Text>
          </Card>
        ) : null}
        {promos.map((x) => <PromoCard key={x.id} p={x} onPress={() => router.push({ pathname: '/promocja', params: { id: x.id } })} />)}
        <Text style={[st.label, { color: accent }]}>Masaże</Text>
        {services.length ? services.map((s) => (
          <Pressable key={s.id} accessibilityRole="button" accessibilityLabel={`${s.name} — zarezerwuj`} onPress={() => book(s.id)}>
            <Card style={{ gap: 4, ...card }}>
              <CoverImage photos={s.photos ?? []} height={120} />
              <Text style={[st.h2, { color: p.text }]}>{s.name}</Text>
              {serviceText(s, t).short ? <Text style={[st.muted, { color: p.muted }]}>{serviceText(s, t).short}</Text> : null}
              <Text style={[st.body, { color: accent, fontWeight: '700' }]}>{s.variants.filter((v) => offersVariant(t, v)).map((v) => `${variantLabel(v)} · ${formatPrice(priceFor(t, v))}`).join('   ')}</Text>
            </Card>
          </Pressable>
        )) : <Text style={[st.muted, { color: p.muted }]}>Lista masaży pojawi się wkrótce.</Text>}
      </ScrollView>
    </SafeAreaView>
  );
}
