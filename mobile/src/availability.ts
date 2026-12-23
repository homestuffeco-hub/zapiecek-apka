// Zajętość gabinetów i masażystów + dyżury (grafik) — z bazy (app_availability) albo przykładowe.
import { useSyncExternalStore } from 'react';
import { ApiError, call, getMode, myTherapistId, refreshed } from './backend';
import { demoSpendPass } from './passes';
import { busy as demoBusy } from './mock';
import { breakFor, DAYS_FETCHED, DEMO_RULES, OLD_RULES, readRules, type MassageRules, type TherapistRule } from './massage-rules';
import type { Busy, Shift } from './slots';
import { shiftStore } from './store';

type State = { busy: Busy[]; shifts: Shift[]; rules: MassageRules; loadedAt: number };
const withBreaks = (busy: Busy[]) => busy.map((b) => (b.roomId && b.therapistId && b.breakMin == null ? { ...b, breakMin: DEMO_RULES.breakMin } : b));
let state: State = { busy: withBreaks(demoBusy), shifts: shiftStore.get(), rules: DEMO_RULES, loadedAt: 0 };
const listeners = new Set<() => void>();
const set = (next: State) => { state = next; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useAvailability = () => useSyncExternalStore(subscribe, () => state, () => state);
export const getAvailability = () => state;
shiftStore.subscribe(() => { if (getMode() === 'demo') set({ ...state, shifts: shiftStore.get() }); });

type Row = { roomId: string | null; therapistId: string | null; start: string; end: string; id?: string; breakMin?: number };

// Tryb przykładowy (0072): wolne i własne zasady masażystów tylko w pamięci, do zamknięcia aplikacji.
export type TimeOff = { id: string; start: Date; end: Date; reason: string | null; source: 'own' | 'google' };
let demoTimeOffs: (TimeOff & { therapistId: string })[] = [];
const demoTherapistRules: Record<string, TherapistRule> = {};
const demoAll = (): Busy[] => [...withBreaks(demoBusy), ...demoTimeOffs.map((t) => ({ roomId: null, therapistId: t.therapistId, start: t.start, end: t.end }))];
const demoRules = (): MassageRules => ({ ...DEMO_RULES, therapists: { ...demoTherapistRules } });

export function clearAvailability() { set({ busy: [], shifts: [], rules: OLD_RULES, loadedAt: 0 }); }

// Zajętość na dłuższy okres (kalendarz promocji) — bez zmieniania stanu ekranu Masaż.
export async function fetchAvailability(days: number): Promise<{ busy: Busy[]; shifts: Shift[]; rules: MassageRules }> {
  if (getMode() === 'demo') return { busy: demoAll(), shifts: shiftStore.get(), rules: demoRules() };
  const from = new Date(); from.setHours(0, 0, 0, 0);
  const to = new Date(from.getTime() + days * 86_400_000);
  const r = await call<{ busy: Row[]; shifts: Row[]; rules?: Partial<MassageRules> }>('app_availability', { p_from: from.toISOString(), p_to: to.toISOString() });
  return {
    busy: (r?.busy ?? []).map((b) => ({ roomId: b.roomId, therapistId: b.therapistId, start: new Date(b.start), end: new Date(b.end), breakMin: b.breakMin })),
    rules: readRules(r?.rules),
    shifts: (r?.shifts ?? []).map((s) => ({ id: s.id!, therapistId: s.therapistId!, start: new Date(s.start), end: new Date(s.end) })),
  };
}
// Zawsze cały zakres: ile dni pokazać, mówią zasady (daysShown), a one przychodzą w tej samej odpowiedzi.
export async function reloadAvailability() {
  set({ ...(await fetchAvailability(DAYS_FETCHED)), loadedAt: Date.now() });
}

// Dyżury: masażysta swoje, właściciel wszystkich (pilnuje baza). Zwraca komunikat błędu albo null.
export async function addShift(therapistId: string, start: Date, end: Date): Promise<string | null> {
  if (getMode() === 'demo') return shiftStore.add({ therapistId, start, end });
  try {
    const id = await call<string>('shift_add', { p_therapist: therapistId, p_start: start.toISOString(), p_end: end.toISOString() });
    set({ ...state, shifts: [...state.shifts, { id, therapistId, start, end }] });
    await refreshed(reloadAvailability());
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

export async function removeShift(id: string): Promise<string | null> {
  if (getMode() === 'demo') {
    const s = shiftStore.get().find((x) => x.id === id);
    if (s && demoBusy.some((b) => b.therapistId === s.therapistId && b.start < s.end && s.start < b.end)) {
      return 'Masz w tym czasie klientów — najpierw przenieś ich wizyty.';
    }
    shiftStore.remove(id);
    return null;
  }
  try {
    await call('shift_remove', { p_id: id });
    set({ ...state, shifts: state.shifts.filter((x) => x.id !== id) });
    await refreshed(reloadAvailability());
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

// Przerwy i godziny (0065): zasady ogólne i gabinety — właściciel; przerwa osoby albo po zabiegu — masażysta swoją, właściciel każdą (id).
export type RulesPatch = Partial<Pick<MassageRules, 'breakMin' | 'stepMin' | 'leadMin' | 'cancelHours' | 'maxAheadDays' | 'maxOpen' | 'eventMaxSeats' | 'anyPerson' | 'cancelEnforce'>>
  & { rooms?: { id: string; bufferMin: number }[] };
const noDemo = () => { if (getMode() === 'demo') throw new ApiError('W trybie przykładowym nie da się zmieniać przerw.'); };
export async function saveMassageRules(p: RulesPatch) {
  noDemo();
  await call('admin_save_massage_rules', { p });
  const { rooms, ...rules } = p; // bufory gabinetów są w katalogu
  set({ ...state, rules: { ...state.rules, ...rules } });
  await refreshed(reloadAvailability());
}
export async function saveBreak(p: { id?: string; variantId: string | null; minutes: number | null }) {
  noDemo();
  await call('therapist_save_break', { p });
  const therapistId = p.id ?? myTherapistId();
  if (therapistId) {
    const others = state.rules.breaks.filter((b) => b.therapistId !== therapistId || b.variantId !== p.variantId);
    set({ ...state, rules: { ...state.rules, breaks: p.minutes == null ? others : [...others, { therapistId, variantId: p.variantId, minutes: p.minutes }] } });
  }
  await refreshed(reloadAvailability());
}

// ===== Własne zasady i wolne masażysty (0072): masażysta u siebie, właściciel z `id`.
const demoTarget = (id?: string) => id ?? 'demo';
type OffRow = { id: string; start: string; end: string; reason: string | null; source?: string };
const toOff = (r: OffRow): TimeOff => ({ id: r.id, start: new Date(r.start), end: new Date(r.end), reason: r.reason, source: r.source === 'google' ? 'google' : 'own' });
export async function loadTimeOffs(id?: string): Promise<{ rules: TherapistRule; timeOffs: TimeOff[] }> {
  if (getMode() === 'demo') {
    return { rules: demoTherapistRules[demoTarget(id)] ?? { leadMin: null, maxPerDay: null }, timeOffs: demoTimeOffs.filter((t) => t.therapistId === demoTarget(id)) };
  }
  const r = await call<{ rules?: TherapistRule; timeOffs?: OffRow[] }>('therapist_time_offs', { p: id ? { id } : {} });
  return { rules: { leadMin: r?.rules?.leadMin ?? null, maxPerDay: r?.rules?.maxPerDay ?? null }, timeOffs: (r?.timeOffs ?? []).map(toOff) };
}
export async function saveTherapistRules(p: { id?: string; leadMin: number | null; maxPerDay: number | null }): Promise<void> {
  if (getMode() === 'demo') { demoTherapistRules[demoTarget(p.id)] = { leadMin: p.leadMin, maxPerDay: p.maxPerDay }; set({ ...state, rules: demoRules() }); return; }
  await call('therapist_save_rules', { p });
  const tid = p.id ?? myTherapistId();
  if (tid) set({ ...state, rules: { ...state.rules, therapists: { ...state.rules.therapists, [tid]: { leadMin: p.leadMin, maxPerDay: p.maxPerDay } } } });
  await refreshed(reloadAvailability());
}
export async function addTimeOff(p: { id?: string; start: Date; end: Date; reason: string }): Promise<void> {
  if (getMode() === 'demo') {
    if (p.end <= p.start) throw new ApiError('Koniec wolnego musi być po początku.');
    const tid = demoTarget(p.id);
    if (demoBusy.some((b) => b.therapistId === tid && b.start < p.end && p.start < b.end)) throw new ApiError('W tym czasie są już umówione wizyty. Najpierw przenieś je albo odwołaj, potem wpisz wolne.');
    demoTimeOffs = [...demoTimeOffs, { id: `off-${Date.now().toString(36)}`, therapistId: tid, start: p.start, end: p.end, reason: p.reason.trim() || null, source: 'own' }];
    set({ ...state, busy: demoAll() });
    return;
  }
  await call('therapist_time_off_add', { p: { ...(p.id ? { id: p.id } : {}), start: p.start.toISOString(), end: p.end.toISOString(), reason: p.reason } });
  set({ ...state, busy: [...state.busy, { roomId: null, therapistId: p.id ?? myTherapistId(), start: p.start, end: p.end }] });
  await refreshed(reloadAvailability());
}
export async function removeTimeOff(p: { id?: string; timeOffId: string }): Promise<void> {
  if (getMode() === 'demo') { demoTimeOffs = demoTimeOffs.filter((t) => t.id !== p.timeOffId); set({ ...state, busy: demoAll() }); return; }
  await call('therapist_time_off_remove', { p });
  await refreshed(reloadAvailability()); // bez świeżych danych godziny zostają zajęte: klient nie zarezerwuje niczego na zapas
}
/** Osoba dla freeSlots razem z przerwą po wybranym zabiegu. */
export const withBreak = <T extends { id: string }>(t: T, rules: MassageRules, variantId?: string | null) => ({ ...t, breakMin: breakFor(rules, t.id, variantId) });

// Rezerwacja masażu. W podglądzie wyłączona (rezerwuje zalogowany klient w aplikacji).
export async function bookMassage(b: { serviceId: string; variantId: string; roomId: string; therapistId: string; start: Date; durationMin: number; passId?: string | null }) {
  const mode = getMode();
  if (mode === 'preview') throw new ApiError('W podglądzie rezerwacje są wyłączone — klient rezerwuje w aplikacji po zalogowaniu.');
  if (mode === 'demo') {
    demoBusy.push({ roomId: b.roomId, therapistId: b.therapistId, start: b.start, end: new Date(b.start.getTime() + b.durationMin * 60_000) });
    set({ ...state, busy: withBreaks(demoBusy) });
    if (b.passId) demoSpendPass(b.passId, 1);
    return 'demo';
  }
  const id = await call<string>('book_appointment', {
    p_service: b.serviceId, p_resource: b.roomId, p_provider: b.therapistId, p_start: b.start.toISOString(), p_variant: b.variantId,
    ...(b.passId ? { p_pass: b.passId } : {}),
  });
  set({ ...state, busy: [...state.busy, { roomId: b.roomId, therapistId: b.therapistId, start: b.start, end: new Date(b.start.getTime() + b.durationMin * 60_000), breakMin: breakFor(state.rules, b.therapistId, b.variantId) }] });
  await refreshed(reloadAvailability());
  return id;
}

export async function cancelBooking(id: string) {
  await call('cancel_booking', { p_booking: id });
  await refreshed(reloadAvailability()); // bez świeżych danych termin wygląda jeszcze na zajęty; resztę pilnuje baza
}
