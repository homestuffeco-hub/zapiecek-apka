// Zdjęcia wydarzeń, rodzajów wydarzeń i promocji (0047): do 30 na pozycję, pierwsze = okładka.
// Pliki leżą w koszu „media” (folder site/…), w bazie jest lista ścieżek.
import { call, getMode, getSupabase } from './backend';

export const MAX_PHOTOS = 30;

// Sprzątanie kosza (0049): pliki z wydarzeń, rodzajów i promocji, których nic już nie używa od co najmniej doby.
// W tle po zapisie albo usunięciu; błąd w niczym nie przeszkadza — spróbuje przy następnym zapisie.
export async function cleanUnusedPhotos() {
  if (getMode() !== 'live') return;
  try {
    const paths = await call<string[]>('admin_unused_photos');
    if (paths?.length) await getSupabase()?.storage.from('media').remove(paths);
  } catch { /* zostaje na następny raz */ }
}

// To samo dla folderu masażysty (0058): zdjęcia jego masaży, których już nie używa.
export async function cleanUnusedTherapistPhotos() {
  if (getMode() !== 'live') return;
  try {
    const paths = await call<string[]>('therapist_unused_photos');
    if (paths?.length) await getSupabase()?.storage.from('media').remove(paths);
  } catch { /* zostaje na następny raz */ }
}
