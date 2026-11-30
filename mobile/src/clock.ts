// „Dziś” dla ekranów z wyborem dnia. Aplikacja na telefonie potrafi wisieć w tle wiele dni —
// lista dni nie może zostać z dnia uruchomienia (wtedy kalendarz zaczynałby się od wczoraj).
// Sprawdzamy datę co minutę (tylko gdy jakiś ekran jej używa) i po powrocie do aplikacji (tickClock z session.ts).
import { useMemo, useSyncExternalStore } from 'react';
import { nextDays, type DayItem } from './slots';

const keyOf = () => new Date().toDateString();
let today = keyOf();
let timer: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<() => void>();

export function tickClock() {
  const k = keyOf();
  if (k === today) return;
  today = k;
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  if (!timer) timer = setInterval(tickClock, 60_000);
  return () => {
    listeners.delete(l);
    if (!listeners.size && timer) { clearInterval(timer); timer = null; }
  };
};

export const useToday = () => useSyncExternalStore(subscribe, () => today, () => today);

// Kolejne dni od dziś — przeliczane, gdy zmieni się data.
export function useDays(count: number): DayItem[] {
  const t = useToday();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => nextDays(count), [t, count]);
}
