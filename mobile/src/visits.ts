// Wizyty prowadzone przez masażystę (0061): zmiana terminu, masażu i ceny, odwołanie, klient z telefonu.
// Właściciel może to samo u każdej osoby (therapistId). Reguły i granice pilnuje baza.
import { reloadAvailability } from './availability';
import { ApiError, call, getMode } from './backend';

export type VisitEdit = { start?: Date; resourceId?: string; serviceId?: string; variantId?: string; price?: number; forName?: string; phone?: string; note?: string };
export type VisitTell = { clientNote?: string; notify?: boolean };
export type NewVisit = { therapistId?: string; serviceId: string; variantId: string; start: Date; resourceId?: string | null; name: string; phone: string; note: string; price?: number };

// Poza otwartym grafikiem baza odmawia tym kodem — ekran pyta i ponawia z allowOutside.
export const isOutsideSchedule = (e: unknown) => e instanceof ApiError && e.code === 'ZV001';
const noDemo = () => { if (getMode() === 'demo') throw new ApiError('W trybie przykładowym nie da się zmieniać wizyt.'); };
const refresh = () => reloadAvailability().catch(() => {});

export async function editVisit(id: string, e: VisitEdit, tell: VisitTell = {}, allowOutside = false) {
  noDemo();
  await call('therapist_edit_visit', { p_booking: id, p: {
    ...e, ...(e.start ? { start: e.start.toISOString() } : {}),
    ...(tell.clientNote?.trim() ? { clientNote: tell.clientNote.trim() } : {}), ...(tell.notify === undefined ? {} : { notify: tell.notify }), ...(allowOutside ? { allowOutside: true } : {}),
  } });
  await refresh();
}
export async function addVisit(v: NewVisit, allowOutside = false): Promise<string> {
  noDemo();
  const { therapistId, start, ...rest } = v;
  const id = await call<string>('therapist_add_visit', { p: { ...rest, ...(therapistId ? { id: therapistId } : {}), start: start.toISOString(), ...(allowOutside ? { allowOutside: true } : {}) } });
  await refresh();
  return id;
}
export async function cancelVisit(id: string, tell: VisitTell = {}) {
  noDemo();
  await call('therapist_cancel_visit', { p_booking: id, p_client_note: tell.clientNote?.trim() || null, p_notify: tell.notify ?? true });
  await refresh();
}
