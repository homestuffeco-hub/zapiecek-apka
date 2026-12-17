// Zdjęcia wydarzeń, rodzajów wydarzeń i promocji (0047): do 30 na pozycję, pierwsze = okładka.
// Pliki leżą w koszu „media” (folder site/…), w bazie jest lista ścieżek.
import { ApiError, call, getMode } from './backend';

export const MAX_PHOTOS = 30;
export type PhotoKind = 'event' | 'type' | 'promotion';

export async function setPhotos(kind: PhotoKind, id: string, photos: string[]) {
  if (getMode() === 'demo') throw new ApiError('W trybie przykładowym nie da się zapisać zdjęć.');
  await call('admin_set_photos', { p_kind: kind, p_id: id, p_photos: photos });
}

export const samePhotos = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
