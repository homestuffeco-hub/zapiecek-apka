// Zdjęcia w Supabase Storage, kosz „media” (migracja 0024): publiczny odczyt po adresie, zapis tylko do własnego
// folderu (masażysta: providers/<jego id>/, właściciel: wszędzie). W bazie zapisujemy ścieżkę, adres składamy tutaj.
// Zwykłe importy (nie „na żądanie”): web dzieli wtedy aplikację na kilka plików, a podgląd na claude.ai przyjmuje jeden.
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as Picker from 'expo-image-picker';
import { ApiError, apiError, getMode, getSupabase } from './backend';
import { SUPABASE_URL } from './config';

export const mediaUrl = (path?: string | null) => (path ? `${SUPABASE_URL}/storage/v1/object/public/media/${path}` : null);
export const canUpload = () => getMode() === 'live' && !!getSupabase();

// photo = square (avatar), cover = 16:9 (background, Start photo), logo = wide 8:3 (logo banner, 0071),
// gallery = 16:9 (therapist gallery, 0074 — the frame PhotoGallery and PhotoEditor show, so nothing framed in the picker is cut off),
// document = 3:4 (certificate or diploma photo, 0074). File name prefix = kind.
type Kind = 'photo' | 'cover' | 'logo' | 'gallery' | 'document';
const SIZE: Record<Kind, number> = { photo: 600, cover: 1400, logo: 1200, gallery: 1200, document: 1000 };
const ASPECT: Record<Kind, [number, number]> = { photo: [1, 1], cover: [16, 9], logo: [8, 3], gallery: [16, 9], document: [3, 4] };

// Wybór zdjęcia z galerii (z kadrowaniem), zmniejszenie do rozsądnego rozmiaru i wysyłka.
// Zwraca ścieżkę pliku albo null, gdy ktoś zrezygnował.
export const pickAndUploadProviderImage = (providerId: string, kind: Kind) => pickAndUpload(`providers/${providerId}`, kind);
// Zdjęcia właściciela na ekrany aplikacji (kosz „media”, folder site/ — zapis tylko dla właściciela).
export const pickAndUploadSiteImage = (folder: string) => pickAndUpload(`site/${folder}`, 'cover');
// Marka (Panel → Marka i logo): własne logo (szerokie) albo zdjęcie na Start (16:9) — folder site/marka.
export const pickAndUploadBrandImage = (kind: 'logo' | 'cover') => pickAndUpload('site/marka', kind);

const UPLOAD_FAILED = 'Nie udało się wysłać zdjęcia. Spróbuj jeszcze raz.';
/** Błąd wysyłki po polsku: brak sieci osobno, reszta (telefon, moduł zdjęć, Storage piszą po angielsku) jednym zdaniem. */
export function uploadError(e: unknown): ApiError {
  const err = apiError(String((e as Error | null)?.message ?? e));
  return err.code === 'network' ? err : new ApiError(UPLOAD_FAILED, 'storage');
}

async function pickAndUpload(dir: string, kind: Kind): Promise<string | null> {
  if (!canUpload()) throw new ApiError('Zdjęcia dodasz w aplikacji na telefonie (po zalogowaniu).', 'demo');
  try {
    return await sendPicked(dir, kind);
  } catch (e) {
    throw uploadError(e);
  }
}

async function sendPicked(dir: string, kind: Kind): Promise<string | null> {
  const res = await Picker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: ASPECT[kind], quality: 1 });
  if (res.canceled || !res.assets?.[0]) return null;
  const ctx = ImageManipulator.manipulate(res.assets[0].uri);
  if ((res.assets[0].width ?? 0) > SIZE[kind]) ctx.resize({ width: SIZE[kind] });
  const img = await (await ctx.renderAsync()).saveAsync({ compress: 0.8, format: SaveFormat.JPEG });
  const body = await (await fetch(img.uri)).arrayBuffer();
  const path = `${dir}/${kind}-${Date.now()}.jpg`;
  const { error } = await getSupabase()!.storage.from('media').upload(path, body, { contentType: 'image/jpeg', upsert: false });
  if (error) throw error;
  return path;
}

// Sprzątanie starego zdjęcia po podmianie (błąd nie przeszkadza — plik najwyżej zostanie).
export async function removeMedia(path?: string | null) {
  if (!path || !canUpload()) return;
  try { await getSupabase()!.storage.from('media').remove([path]); } catch { /* zostaje */ }
}
