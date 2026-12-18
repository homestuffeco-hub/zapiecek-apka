// Własny masaż masażysty (0058): dodaje, opisuje, wycenia, chowa, kopiuje i usuwa go sam. Właściciel otwiera z ?t=<masażysta>.
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { A, as, BottomBar, Btn, Card, ModeBadge } from '@/src/admin-ui';
import { getCatalog, ownServices, useCatalog, validateService, type Service } from '@/src/catalog';
import { pickAndUploadProviderImage } from '@/src/media';
import { blankService, ServiceForm } from '@/src/service-form';
import { useSession } from '@/src/session';
import { confirmAsk, notify } from '@/src/ui';

export default function OwnServiceScreen() {
  const ses = useSession();
  const { id, t: tid } = useLocalSearchParams<{ id?: string; t?: string }>();
  const cat = useCatalog();
  const asOwner = ses.isOwner && !!tid;
  const targetId = asOwner ? tid : ses.me?.therapistId ?? undefined;
  const t = cat.therapists.find((x) => x.id === targetId);
  const who = asOwner ? tid : undefined; // masażysta zapisuje „swój” (baza sama wie, kto to)
  const isNew = !id || id === 'new';
  const [s, setS] = useState<Service | null>(isNew ? blankService(getCatalog().categories[0]?.id ?? null) : null);
  const [mine, setMine] = useState<Service[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  useEffect(() => {
    if (!targetId) return;
    ownServices.list(who).then((l) => {
      setMine(l);
      if (isNew) return;
      const found = l.find((x) => x.id === id);
      if (found) setS(found); else setError('Nie ma takiego masażu.');
    }).catch((e) => setError((e as Error).message));
  }, [targetId, who, id, isNew]);

  const header = <Stack.Screen options={{ title: isNew ? 'Nowy masaż' : 'Mój masaż', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />;
  if (!t || !s) return <View style={[as.screen, as.content]}>{header}<Card><Text style={as.body}>{error ?? (ses.ready && !t ? 'To konto nie jest kontem masażysty.' : 'Wczytuję…')}</Text></Card></View>;
  const set = (patch: Partial<Service>) => setS((x) => (x ? { ...x, ...patch } : x));

  const save = async () => {
    if (uploading) return notify('Zdjęcie jeszcze się wysyła', 'Zapisz za chwilę.');
    const errors = validateService(s, mine);
    if (errors.length) return notify('Popraw, zanim zapiszesz', errors.join('\n'));
    setBusy(true);
    try { await ownServices.save(who, s); router.back(); } catch (e) { notify('Nie udało się zapisać', (e as Error).message); } finally { setBusy(false); }
  };
  const remove = () => confirmAsk('Usunąć masaż?', `„${s.name}” zniknie z oferty. Umówione wizyty zostają.`, 'Usuń', async () => {
    try {
      const r = await ownServices.action(who, s.id, 'delete');
      if (r === 'archived') notify('Przeniesiono do archiwum', 'Masaż ma historię, więc znajdziesz go w archiwum na dole listy i możesz go przywrócić.');
      router.back();
    } catch (e) { notify('Nie udało się usunąć', (e as Error).message); }
  });
  const duplicate = async () => {
    try {
      const copy = await ownServices.action(who, s.id, 'duplicate');
      notify('Skopiowano', 'Kopia jest ukryta — popraw ją i pokaż klientom.');
      router.replace({ pathname: '/moj-masaz', params: { id: copy, ...(who ? { t: who } : {}) } });
    } catch (e) { notify('Nie udało się skopiować', (e as Error).message); }
  };

  return (
    <View style={as.screen}>
      {header}
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Text style={as.hint}>{asOwner ? `Ten masaż wykonuje tylko ${t.name}.` : 'Ten masaż klienci zarezerwują tylko u Ciebie. Zapis działa od razu.'}</Text>
        <ServiceForm key={s.id} s={s} set={set} isNew={isNew} onBusy={setUploading} upload={() => pickAndUploadProviderImage(t.id, 'cover')} />
        {!isNew ? (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Btn label="Duplikuj" kind="secondary" onPress={duplicate} style={{ flex: 1 }} />
            <Btn label="Usuń" kind="danger" onPress={remove} style={{ flex: 1 }} />
          </View>
        ) : null}
      </ScrollView>
      <BottomBar>
        <Btn label="Anuluj" kind="secondary" onPress={() => router.back()} style={{ flex: 1 }} />
        <Btn label={busy ? 'Zapisuję…' : uploading ? 'Wysyłam zdjęcie…' : 'Zapisz'} onPress={save} disabled={busy || uploading} style={{ flex: 2 }} />
      </BottomBar>
    </View>
  );
}
