// Uwagi klienta do wizyty (0095): osobno od notatek obsługi. Klient widzi i usuwa swoje, masażysta tej wizyty i właściciel widzą jedno i drugie.
// 30 dni po wizycie uwagi klienta kasuje sama baza (erase_old_remarks).
import { call, getMode } from './backend';
import type { Raw } from './sauna';

/** Podpowiedź przy każdej notatce obsługi o kliencie. */
export const HEALTH_HINT = 'Nie wpisuj informacji o zdrowiu bez zgody klienta.';

export type MyRemark = { bookingId: string; start: Date | null; note: string };
export type Split = { clientNote: string | null; staffNote: string | null };
/** Tekst, w którym baza zakryła recepcji telefon albo e-mail (0094): takiego nie nadpisze, więc ekran nie daje jej pola. */
export const hasHidden = (text: string | null | undefined): boolean => /\((telefon|e-mail) ukryty\)/.test(text ?? '');

const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null);

export async function loadMyRemarks(): Promise<MyRemark[]> {
  if (getMode() !== 'live') return []; // wizyty klienta są tylko w aplikacji na telefonie
  return ((await call<Raw[]>('my_booking_remarks')) ?? []).flatMap((r) => {
    const note = text(r.note);
    return note ? [{ bookingId: String(r.bookingId), start: r.start ? new Date(String(r.start)) : null, note }] : [];
  });
}

export async function deleteRemarks(bookingId: string) {
  if (getMode() === 'demo') return;
  await call('delete_booking_remarks', { p_booking: bookingId });
}

/** Notatka obsługi osobno, słowo w słowo. Tylko gdy ekran zna podział; wspólny tekst zapisują funkcje edycji, a uwagi klienta oddziela od niego baza. */
export async function saveStaffNote(bookingId: string, note: string) {
  await call('set_staff_note', { p_booking: bookingId, p_note: note });
}

/** Podział dla obsługi. Gdy się nie uda, plan dnia pokazuje jeden wspólny tekst, tak jak dotąd. */
export async function loadSplit(bookingIds: string[]): Promise<Map<string, Split>> {
  if (getMode() === 'demo' || !bookingIds.length) return new Map();
  const rows = await call<Raw[]>('booking_remarks', { p_bookings: bookingIds }).catch(() => null);
  return new Map((rows ?? []).map((r) => [String(r.bookingId), { clientNote: text(r.clientNote), staffNote: text(r.staffNote) }]));
}

/** Co stoi przy wizycie w planie dnia. Bez podziału (`split` puste) nie wiadomo, kto to napisał, więc podpis obejmuje jedno i drugie. */
export function remarkLines(note: string | null, split: Split | null, walkIn: boolean): { label: string; text: string }[] {
  if (!split) return note ? [{ label: walkIn ? 'Notatka' : 'Uwagi i notatki', text: note }] : [];
  return [{ label: 'Uwagi klienta', text: split.clientNote }, { label: 'Notatka', text: split.staffNote }].flatMap((x) => (x.text ? [{ label: x.label, text: x.text }] : []));
}

/** Uwagi do wizyt, których nie ma już na liście „Moje wizyty” (minione i odwołane). */
export const pastRemarks = (all: MyRemark[], shown: { id: string }[]): MyRemark[] => all.filter((r) => !shown.some((b) => b.id === r.bookingId));
