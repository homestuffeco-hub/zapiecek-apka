// Rodzaje wydarzeń zarządzane przez właściciela (0045): dodaj, zmień, ukryj, kolejność, usuń (archiwum, gdy była historia).
import { ApiError, call, getMode, refreshed } from './backend';
import { moneyFromText } from './number-text';
import { cleanUnusedPhotos } from './photos';
import { reloadEvents, type Raw } from './sauna';

export type EventTypeFull = {
  id: string; name: string; short: string; description: string; minutes: number; price: number | null;
  health: boolean; visible: boolean; events: number; upcoming: number; photos: string[];
};
export type EventTypeDraft = { id?: string; name: string; short: string; description: string; minutes: number; price: string; health: boolean; visible: boolean; photos: string[] };

const parse = (r: Raw): EventTypeFull => ({
  id: String(r.id), name: String(r.name ?? ''), short: String(r.short ?? ''), description: String(r.description ?? ''),
  minutes: Number(r.minutes ?? 120), price: r.price == null ? null : Number(r.price), health: !!r.health, visible: r.visible !== false,
  events: Number(r.events ?? 0), upcoming: Number(r.upcoming ?? 0), photos: ((r.photos as unknown[]) ?? []).map(String),
});
const noDemo = () => { if (getMode() === 'demo') throw new ApiError('W trybie przykładowym nie da się zmieniać rodzajów wydarzeń.'); };

export const eventTypes = {
  async list(): Promise<EventTypeFull[]> {
    if (getMode() === 'demo') return [];
    return ((await call<Raw[]>('admin_event_types')) ?? []).map(parse);
  },
  async save(d: EventTypeDraft): Promise<string> {
    noDemo();
    const id = await call<string>('admin_save_event_type', { p: {
      id: d.id ?? null, name: d.name, short: d.short, description: d.description, minutes: d.minutes,
      price: moneyFromText(d.price), health: d.health, visible: d.visible,
      photos: d.photos, // podpowiadają się w nowych wydarzeniach; w tym samym zapisie (0049)
    } });
    cleanUnusedPhotos();
    await refreshed(reloadEvents());
    return id;
  },
  /** Zmiana istniejącego rodzaju: świeży wiersz z bazy + tylko pola ruszone na ekranie. */
  async edit(id: string, change: Partial<EventTypeDraft>): Promise<string> {
    noDemo();
    const t = (await eventTypes.list()).find((x) => x.id === id);
    if (!t) throw new ApiError('Nie ma już tego rodzaju.');
    return eventTypes.save({ ...draftOfType(t), ...change, id });
  },
  async move(id: string, dir: -1 | 1) { noDemo(); await call('admin_move_event_type', { p_id: id, p_dir: dir }); await refreshed(reloadEvents()); },
  async remove(id: string): Promise<'deleted' | 'archived'> {
    noDemo();
    const r = await call<'deleted' | 'archived'>('admin_delete_event_type', { p_id: id });
    await refreshed(reloadEvents());
    cleanUnusedPhotos();
    return r;
  },
};

// Oświadczenie o braku przeciwwskazań klient i tak potwierdza przy każdym wydarzeniu — nowy rodzaj domyślnie je wymaga.
export const blankType = (): EventTypeDraft => ({ name: '', short: '', description: '', minutes: 120, price: '', health: true, visible: true, photos: [] });
export const draftOfType = (t: EventTypeFull): EventTypeDraft => ({
  id: t.id, name: t.name, short: t.short, description: t.description, minutes: t.minutes, price: t.price == null ? '' : String(t.price), health: t.health, visible: t.visible,
  photos: t.photos,
});
