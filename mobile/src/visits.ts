// Wizyty prowadzone przez masażystę (0061): zmiana terminu, masażu i ceny, odwołanie, klient z telefonu.
// Właściciel może to samo u każdej osoby (therapistId). Reguły i granice pilnuje baza.
import { reloadAvailability } from './availability';
import { ApiError, call, getMode, refreshed } from './backend';
import { saveStaffNote } from './remarks';

/** `apart`: `note` to sama notatka obsługi, bez uwag klienta (0095). */
export type VisitEdit = { start?: Date; resourceId?: string; serviceId?: string; variantId?: string; price?: number; forName?: string; phone?: string; note?: string; apart?: boolean };
export type VisitTell = { clientNote?: string; notify?: boolean };
export type NewVisit = { therapistId?: string; serviceId: string; variantId: string; start: Date; resourceId?: string | null; name: string; phone: string; note: string; price?: number };

// Poza otwartym grafikiem baza odmawia tym kodem — ekran pyta i ponawia z allowOutside.
export const isOutsideSchedule = (e: unknown) => e instanceof ApiError && e.code === 'ZV001';
const noDemo = () => { if (getMode() === 'demo') throw new ApiError('W trybie przykładowym nie da się zmieniać wizyt.'); };
// Wizyta jest już zapisana: kłopot z odczytem zajętości nie może wyglądać jak nieudany zapis (backend.ts → refreshed).
const refresh = () => refreshed(reloadAvailability());

export async function editVisit(id: string, e: VisitEdit, tell: VisitTell = {}, allowOutside = false) {
  noDemo();
  const { note, apart, ...rest } = e;
  if (note !== undefined && apart) await saveStaffNote(id, note); // notatka pierwsza: gdy baza odrzuci nowy termin, ponowny zapis niczego nie zepsuje
  const v = note !== undefined && !apart ? { ...rest, note } : rest;
  if (Object.keys(v).length) await call('therapist_edit_visit', { p_booking: id, p: {
    ...v, ...(e.start ? { start: e.start.toISOString() } : {}),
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
/** `byClient`: to klient zrezygnował, więc po terminie bon albo wejście z karnetu nie wraca (0088). Bez tego odwołujemy my. */
/** `keepOther`: odwołujemy jedną część pakietu, druga zostaje do decyzji klienta (0095; tylko właściciel). */
export async function cancelVisit(id: string, tell: VisitTell = {}, byClient = false, keepOther = false) {
  noDemo();
  await call(keepOther ? 'admin_cancel_package_part' : 'therapist_cancel_visit', { p_booking: id, p_client_note: tell.clientNote?.trim() || null, p_notify: tell.notify ?? true, ...(byClient ? { p_by_client: true } : {}) });
  await refresh();
}
