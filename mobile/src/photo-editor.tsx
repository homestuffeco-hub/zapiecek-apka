// Edytor zdjęć dla właściciela (wydarzenie, rodzaj, promocja): dodaj, zmień kolejność (pierwsze = okładka), usuń.
// Zdjęcia wysyłają się od razu do kosza „media”; lista ścieżek zapisuje się razem z formularzem.
import { useState } from 'react';
import { Image, Text, View } from 'react-native';
import { A, as, Btn, Card, Label } from './admin-ui';
import { mediaUrl, pickAndUploadSiteImage } from './media';
import { MAX_PHOTOS } from './photos';
import { notify } from './ui';

export function PhotoEditor({ photos, onChange, folder, label = 'Zdjęcia', hint }: {
  photos: string[]; onChange: (p: string[]) => void; folder: string; label?: string; hint?: string;
}) {
  const [busy, setBusy] = useState(false);
  const add = async () => {
    setBusy(true);
    try {
      const path = await pickAndUploadSiteImage(folder);
      if (path) onChange([...photos, path]);
    } catch (e) {
      notify('Nie udało się dodać zdjęcia', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const move = (i: number, step: -1 | 1) => {
    const j = i + step;
    if (j < 0 || j >= photos.length) return;
    const next = [...photos];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  return (
    <Card>
      <Label hint={hint ?? `Pierwsze zdjęcie jest okładką. Do ${MAX_PHOTOS} zdjęć, kolejność zmieniasz strzałkami.`}>{label}{photos.length ? ` (${photos.length})` : ''}</Label>
      {photos.map((p, i) => (
        <View key={p} style={{ gap: 6, borderTopWidth: i ? 1 : 0, borderColor: A.line, paddingTop: i ? 8 : 0 }}>
          <Image source={{ uri: mediaUrl(p)! }} style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: 12, backgroundColor: A.line }} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 14 }}>
            <Text style={as.hint}>{i === 0 ? 'Okładka' : `Zdjęcie ${i + 1}`}</Text>
            {i > 0 ? <Btn kind="link" label="↑ Wyżej" onPress={() => move(i, -1)} /> : null}
            {i < photos.length - 1 ? <Btn kind="link" label="↓ Niżej" onPress={() => move(i, 1)} /> : null}
            <Btn kind="link" label="Usuń" onPress={() => onChange(photos.filter((x) => x !== p))} />
          </View>
        </View>
      ))}
      {photos.length < MAX_PHOTOS ? <Btn label={busy ? 'Wysyłam…' : photos.length ? '+ Dodaj kolejne zdjęcie' : '+ Dodaj zdjęcie'} kind="secondary" onPress={busy ? undefined : add} disabled={busy} /> : null}
    </Card>
  );
}
