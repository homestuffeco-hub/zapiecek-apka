// Uwagi klienta w formularzu zmiany wizyty (0095): obsługa je czyta, a na prośbę klienta może usunąć. Swoją notatkę pisze w osobnym polu.
import { useState } from 'react';
import { Text, View } from 'react-native';
import { A, as, Btn, Label } from './admin-ui';
import { deleteRemarks } from './remarks';
import { confirmAsk, notify } from './ui';

export function ClientRemarks({ bookingId, note }: { bookingId: string; note: string }) {
  const [gone, setGone] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!note.trim()) return null;
  if (gone) return <Text accessibilityLiveRegion="polite" style={as.hint}>Uwagi klienta są usunięte.</Text>;
  const remove = () => confirmAsk('Usunąć uwagi klienta?', 'Znikną także u klienta. Tego nie da się cofnąć.', 'Usuń uwagi', async () => {
    setBusy(true);
    try { await deleteRemarks(bookingId); setGone(true); }
    catch (e) { notify('Nie udało się usunąć', (e as Error).message); }
    finally { setBusy(false); }
  });
  return (
    <View style={{ backgroundColor: A.accentSoft, borderRadius: 10, padding: 10, gap: 4 }}>
      <Label hint="Klient wpisał je sam. Znikną 30 dni po wizycie.">Uwagi klienta</Label>
      <Text style={as.body}>{note}</Text>
      <Btn kind="link" label={busy ? 'Usuwam…' : 'Usuń uwagi klienta'} disabled={busy} onPress={remove} style={{ alignSelf: 'flex-start' }} />
    </View>
  );
}
