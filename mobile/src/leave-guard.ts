// Asks before leaving a screen with unsaved changes: the "Wróć" button, the header arrow, Android back and closing the tab on web.
import { usePreventRemove } from 'expo-router';
import { confirmAsk } from './ui';

/** `discard` must clear the changes, so that `dirty` turns false together with leaving. */
export function useLeaveGuard(dirty: boolean, message: string, discard: () => void) {
  usePreventRemove(dirty, ({ repeat }) => confirmAsk('Porzucić zmiany?', message, 'Porzuć zmiany', () => { discard(); repeat(); }));
}
