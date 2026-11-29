// Prosty wspólny stan dyżurów na czas wersji próbnej (bez bazy).
// Docelowo: tabela provider_shifts w Supabase + subskrypcja zmian (realtime).
import { useSyncExternalStore } from 'react';
import { initialShifts } from './mock';
import type { Shift } from './slots';

let shifts: Shift[] = initialShifts;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const shiftStore = {
  get: () => shifts,
  subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; },
  // Zwraca komunikat błędu albo null. Ta sama zasada co w bazie (no_overlap_shift).
  add(s: Omit<Shift, 'id'>): string | null {
    if (s.end <= s.start) return 'Koniec musi być po początku';
    if (shifts.some((x) => x.therapistId === s.therapistId && x.start < s.end && s.start < x.end))
      return 'Ten dyżur nachodzi na inny Twój dyżur';
    shifts = [...shifts, { ...s, id: Math.random().toString(36).slice(2) }];
    emit();
    return null;
  },
  remove(id: string) { shifts = shifts.filter((x) => x.id !== id); emit(); },
};

export const useShifts = () => useSyncExternalStore(shiftStore.subscribe, shiftStore.get, shiftStore.get);
