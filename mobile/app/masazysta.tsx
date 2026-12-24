// Profil masażysty dla klienta — jego „mały kraj”: zdjęcie, opis, jego masaże i rezerwacja u niego.
// 0074: specialties, languages, certificates and a gallery — each section only when the therapist filled it in.
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Image, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { formatPrice, isBookable, isCatalogLoaded, offersVariant, priceFor, serviceText, therapistDoes, useCatalog, variantLabel } from '@/src/catalog';
import { NotDoctorsLine } from '@/src/disclaimer-ui';
import { mediaUrl } from '@/src/media';
import { NotHere, useStartLoad } from '@/src/no-connection';
import { CoverImage, PhotoGallery } from '@/src/photo-gallery';
import { PromoCard } from '@/src/promo-ui';
import { usePromotions } from '@/src/promotions';
import { ProfileHero, profileColors } from '@/src/profile-ui';
import { certificateLine, speaksLine } from '@/src/therapist-extras';
import { C, isHex, onColor } from '@/src/theme';
import { Card, st } from '@/src/ui';

export default function TherapistProfileScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const cat = useCatalog();
  const start = useStartLoad();
  const promos = usePromotions().list.filter((x) => x.therapistId === id); // jego promocje (0061)
  // certificate photo shown big under its row: tap the thumbnail to open, tap the big photo to close
  const [openPhoto, setOpenPhoto] = useState<string | null>(null);
  const t = cat.therapists.find((x) => x.id === id && x.active);
  if (!t) {
    return (
      <SafeAreaView style={st.screen} edges={['bottom']}>
        <Stack.Screen options={{ title: 'Masażysta' }} />
        <View style={st.content}><NotHere loaded={isCatalogLoaded()} gone="Ten masażysta teraz nie przyjmuje." {...start} /></View>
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
  const specialties = t.specialties ?? [], certificates = t.certificates ?? [], gallery = t.gallery ?? [];
  const languagesText = speaksLine(t.languages);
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
        {specialties.length || languagesText ? (
          <Card style={card}>
            {specialties.length ? (
              <>
                <Text style={[st.label, { color: accent }]}>Specjalizacje</Text>
                <View style={st.wrap}>
                  {specialties.map((x, i) => (
                    <View key={`${x}-${i}`} style={{ borderWidth: 1, borderColor: p.line, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6 }}>
                      <Text style={{ color: p.text, fontSize: 14, fontWeight: '600' }}>{x}</Text>
                    </View>
                  ))}
                </View>
              </>
            ) : null}
            {languagesText ? <Text style={[st.body, { color: p.text }]}>{languagesText}</Text> : null}
          </Card>
        ) : null}
        {certificates.length ? (
          <Card style={card}>
            <Text style={[st.label, { color: accent }]}>Certyfikaty i szkolenia</Text>
            {certificates.map((c, i) => {
              const url = mediaUrl(c.photo);
              const open = !!url && openPhoto === c.photo;
              return (
                <View key={`${c.name}-${i}`} style={{ gap: 8 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    {url ? (
                      <Pressable accessibilityRole="button" accessibilityLabel={`${open ? 'Zamknij' : 'Pokaż'} zdjęcie: ${c.name}`} accessibilityState={{ expanded: open }}
                        onPress={() => setOpenPhoto(open ? null : c.photo)}>
                        <Image source={{ uri: url }} accessibilityIgnoresInvertColors style={{ width: 56, height: 56, borderRadius: 8, backgroundColor: p.line }} />
                      </Pressable>
                    ) : <Text importantForAccessibility="no" accessibilityElementsHidden style={{ color: accent, fontSize: 18, lineHeight: 24 }}>✓</Text>}
                    <Text style={[st.body, { color: p.text, flex: 1 }]}>{certificateLine(c)}</Text>
                  </View>
                  {open && url ? (
                    <Pressable accessibilityRole="button" accessibilityLabel={`Zamknij zdjęcie: ${c.name}`} onPress={() => setOpenPhoto(null)}>
                      <Image source={{ uri: url }} accessibilityIgnoresInvertColors resizeMode="contain" style={{ width: '100%', aspectRatio: 3 / 4, borderRadius: 12, backgroundColor: p.line }} />
                    </Pressable>
                  ) : null}
                </View>
              );
            })}
          </Card>
        ) : null}
        {gallery.length ? (
          <View style={{ gap: 8 }}>
            <Text style={[st.label, { color: accent }]}>Galeria</Text>
            <PhotoGallery photos={gallery} />
          </View>
        ) : null}
        {promos.map((x) => <PromoCard key={x.id} p={x} onPress={() => router.push({ pathname: '/promocja', params: { id: x.id } })} />)}
        <Text style={[st.label, { color: accent }]}>Masaże</Text>
        <NotDoctorsLine color={p.muted} bar={accent} />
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
