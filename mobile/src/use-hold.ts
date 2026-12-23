// Zapis po pytaniu „Na pewno?”: od dotknięcia do „Nie” albo końca zapisu przyciski czekają, więc drugie dotknięcie nie wyśle tego samego jeszcze raz.
import { useRef, useState } from 'react';

/** `const { busy, hold, free } = useHold()`, potem `onPress={hold(() => confirmAsk(…, async () => { …; free(); }, free))}` i `disabled={busy}`. */
export function useHold() {
  const held = useRef(false); // stan zmieni się dopiero przy następnym rysowaniu, a drugie dotknięcie bywa szybsze
  const [busy, setBusy] = useState(false);
  const free = () => { held.current = false; setBusy(false); };
  const hold = (ask: () => void) => () => { if (held.current) return; held.current = true; setBusy(true); ask(); };
  return { busy, hold, free };
}
