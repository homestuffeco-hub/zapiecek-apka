// Kalendarz Google (migracja 0032): ustawienia właściciela i masażysty.
// Robot Google (konto usługi) ma dostęp do kalendarzy, które mu udostępniono — aplikacja pokazuje jego adres,
// zapisuje adresy kalendarzy i stan połączenia. Samą wymianę z Google robi baza + funkcja serwerowa calendar-sync.
import { Share } from 'react-native';
import { call, getMode } from './backend';

export type CalStatus = 'pending' | 'ok' | 'no_access' | 'error';
export type CalSend = { massage: boolean; sauna: boolean; event: boolean; rental: boolean };
export type CalTarget = {
  calendarId: string; send: CalSend; status: CalStatus;
  lastError: string | null; lastOkAt: string | null; lastPullAt: string | null;
};
export type CalTherapist = { id: string; name: string; active: boolean; target: CalTarget | null; busyNext7: number };
export type AdminCalendar = { serviceEmail: string | null; owner: CalTarget | null; pending: number; therapists: CalTherapist[] };
export type MyCalendar = { serviceEmail: string | null; target: CalTarget | null; busyNext7: number };

type Raw = Record<string, unknown>;
export const DEFAULT_SEND: CalSend = { massage: true, sauna: true, event: true, rental: true };

const parseTarget = (r: unknown): CalTarget | null => {
  if (!r || typeof r !== 'object') return null;
  const x = r as Raw;
  const s = (x.send ?? {}) as Raw;
  return {
    calendarId: String(x.calendarId ?? ''),
    send: { massage: s.massage !== false, sauna: s.sauna !== false, event: s.event !== false, rental: s.rental !== false },
    status: (['pending', 'ok', 'no_access', 'error'].includes(String(x.status)) ? x.status : 'pending') as CalStatus,
    lastError: x.lastError ? String(x.lastError) : null,
    lastOkAt: x.lastOkAt ? String(x.lastOkAt) : null,
    lastPullAt: x.lastPullAt ? String(x.lastPullAt) : null,
  };
};
const parseAdmin = (r: Raw): AdminCalendar => ({
  serviceEmail: r?.serviceEmail ? String(r.serviceEmail) : null,
  owner: parseTarget(r?.owner),
  pending: Number(r?.pending ?? 0),
  therapists: ((r?.therapists as Raw[]) ?? []).map((t) => ({
    id: String(t.id), name: String(t.name ?? ''), active: t.active !== false, target: parseTarget(t.target), busyNext7: Number(t.busyNext7 ?? 0),
  })),
});
const parseMine = (r: Raw): MyCalendar => ({
  serviceEmail: r?.serviceEmail ? String(r.serviceEmail) : null, target: parseTarget(r?.target), busyNext7: Number(r?.busyNext7 ?? 0),
});

// ── tryb przykładowy (bez bazy) ─────────────────────────────────────────────────────────────
const DEMO_ROBOT = 'zapiecek-kalendarz@sauna-zapiecek.iam.gserviceaccount.com';
const demoTarget = (calendarId: string, status: CalStatus = 'ok'): CalTarget =>
  ({ calendarId, send: { ...DEFAULT_SEND }, status, lastError: null, lastOkAt: new Date().toISOString(), lastPullAt: new Date().toISOString() });
let demo: AdminCalendar = {
  serviceEmail: DEMO_ROBOT,
  owner: null,
  pending: 0,
  therapists: [
    { id: 'demo-ania', name: 'Ania', active: true, target: demoTarget('ania.masaze@gmail.com'), busyNext7: 2 },
    { id: 'demo-siergiej', name: 'Siergiej', active: true, target: null, busyNext7: 0 },
    { id: 'demo-darek', name: 'Darek', active: true, target: null, busyNext7: 0 },
  ],
};
let demoMine: MyCalendar = { serviceEmail: DEMO_ROBOT, target: null, busyNext7: 0 };

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
/** Ta sama zasada co w bazie (calendar_normalize_id): pusty = odłącz, inaczej adres kalendarza. */
export function normalizeCalendarId(v: string): string | null {
  const x = v.trim().toLowerCase();
  if (!x) return null;
  if (x.length > 254 || !EMAIL_RE.test(x)) throw new Error('Podaj adres kalendarza Google — zwykle Twój Gmail, np. jan.kowalski@gmail.com');
  return x;
}

export async function loadAdminCalendar(): Promise<AdminCalendar> {
  if (getMode() === 'demo') return demo;
  return parseAdmin(await call<Raw>('admin_calendar'));
}

export async function saveOwnerCalendar(calendarId: string, send: CalSend): Promise<AdminCalendar> {
  if (getMode() === 'demo') {
    const id = normalizeCalendarId(calendarId);
    demo = { ...demo, owner: id ? { ...demoTarget(id, 'pending'), send } : null };
    return demo;
  }
  return parseAdmin(await call<Raw>('admin_save_calendar', { p: { calendarId, send } }));
}

export async function setTherapistCalendar(therapistId: string, calendarId: string): Promise<AdminCalendar> {
  if (getMode() === 'demo') {
    const id = normalizeCalendarId(calendarId);
    demo = { ...demo, therapists: demo.therapists.map((t) => (t.id === therapistId ? { ...t, target: id ? demoTarget(id, 'pending') : null } : t)) };
    return demo;
  }
  return parseAdmin(await call<Raw>('admin_set_therapist_calendar', { p_provider: therapistId, p_calendar: calendarId }));
}

export async function resyncCalendar(): Promise<AdminCalendar> {
  if (getMode() === 'demo') return demo;
  return parseAdmin(await call<Raw>('admin_calendar_resync'));
}

export async function loadMyCalendar(): Promise<MyCalendar> {
  if (getMode() === 'demo') return demoMine;
  return parseMine(await call<Raw>('therapist_calendar'));
}

export async function saveMyCalendar(calendarId: string): Promise<MyCalendar> {
  if (getMode() === 'demo') {
    const id = normalizeCalendarId(calendarId);
    demoMine = { ...demoMine, target: id ? demoTarget(id, 'pending') : null };
    return demoMine;
  }
  return parseMine(await call<Raw>('therapist_save_calendar', { p_calendar: calendarId }));
}

/** Krótki opis stanu po polsku. */
export function statusText(t: CalTarget | null): { text: string; tone: 'ok' | 'wait' | 'bad' | 'none' } {
  if (!t) return { text: 'Nie podłączony', tone: 'none' };
  switch (t.status) {
    case 'ok': return { text: 'Działa', tone: 'ok' };
    case 'pending': return { text: 'Łączę… (do 2 minut po zapisaniu)', tone: 'wait' };
    case 'no_access': return { text: t.lastError ?? 'Brak dostępu — udostępnij kalendarz adresowi robota.', tone: 'bad' };
    default: return { text: t.lastError ?? 'Błąd połączenia — spróbujemy ponownie.', tone: 'bad' };
  }
}

/** Udostępnij adres robota (np. sobie na komputer albo masażyście) — bez dodatkowych modułów. */
export function shareRobotEmail(email: string) {
  return Share.share({
    message: `Adres do udostępnienia kalendarza Google (Sauna Zapiecek):\n${email}\n\n` +
      'Na komputerze: calendar.google.com → po lewej „Moje kalendarze” → trzy kropki przy swoim kalendarzu → ' +
      '„Ustawienia i udostępnianie” → po lewej „Udostępnione dla” → „Dodaj osoby i grupy” → wklej adres → uprawnienie ' +
      '„Wprowadzanie zmian i wyświetlanie szczegółów wydarzeń” → „Wyślij”.',
  });
}

/** Nazwy przycisków jak w pomocy Google (support.google.com/calendar/answer/37082?hl=pl, sprawdzone 24.12.2026). */
export const SHARE_STEPS = [
  'Na komputerze wejdź na calendar.google.com (na telefonie ta opcja jest tylko w przeglądarce w „wersji na komputer”).',
  'Po lewej, w „Moje kalendarze”, znajdź swój kalendarz (zwykle Twoje imię i nazwisko). Kliknij przy nim trzy kropki („Więcej”) → „Ustawienia i udostępnianie”.',
  'Po lewej kliknij „Udostępnione dla”, a potem „Dodaj osoby i grupy”.',
  'Wklej adres robota (wyżej) i wybierz uprawnienie „Wprowadzanie zmian i wyświetlanie szczegółów wydarzeń” (nie to z dopiskiem „wolne/zajęte”) → „Wyślij”.',
  'Tutaj wpisz adres swojego kalendarza (zwykle Twój Gmail) i zapisz. Po 1–2 minutach zobaczysz „Działa”.',
];
