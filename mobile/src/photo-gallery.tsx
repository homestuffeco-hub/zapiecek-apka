// Zdjęcia dla klienta: okładka (miniatura na karcie) i przewijana galeria (szczegóły).
import { Image, ScrollView, View, useWindowDimensions } from 'react-native';
import { mediaUrl } from './media';
import { C } from './theme';

export function CoverImage({ photos, height = 120 }: { photos: string[]; height?: number }) {
  if (!photos.length) return null;
  return <Image source={{ uri: mediaUrl(photos[0])! }} accessibilityLabel="Zdjęcie" accessibilityIgnoresInvertColors style={{ width: '100%', height, borderRadius: 12, backgroundColor: C.line }} />;
}

export function PhotoGallery({ photos }: { photos: string[] }) {
  const { width } = useWindowDimensions();
  if (!photos.length) return null;
  const w = Math.min(width - 72, 420);
  if (photos.length === 1) return <CoverImage photos={photos} height={Math.round(w * 9 / 16)} />;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
      {photos.map((p, i) => (
        <View key={p}>
          <Image source={{ uri: mediaUrl(p)! }} accessibilityLabel={`Zdjęcie ${i + 1} z ${photos.length}`} accessibilityIgnoresInvertColors style={{ width: w, height: Math.round(w * 9 / 16), borderRadius: 12, backgroundColor: C.line }} />
        </View>
      ))}
    </ScrollView>
  );
}
