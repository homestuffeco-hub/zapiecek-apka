// „Moje promocje” (0061): masażysta sam dodaje, zmienia, ukrywa, kopiuje i usuwa promocje na swoje masaże.
import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { A, as, Btn, Card, ModeBadge } from '@/src/admin-ui';
import { useCatalog } from '@/src/catalog';
import { promoContents, promoPrice } from '@/src/promo-ui';
import { myPromotions, periodText, STATE_LABEL, type Promotion } from '@/src/promotions';
import { useSession } from '@/src/session';
import { confirmAsk, notify } from '@/src/ui';

export default function MyPromotionsScreen() {
  const s = useSession();
  const me = useCatalog().therapists.find((t) => t.id === s.me?.therapistId) ?? null;
  const meId = me?.id;
  const [list, setList] = useState<Promotion[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => { if (meId) myPromotions.list().then((l) => { setList(l); setError(null); }).catch((e) => setError((e as Error).message)); }, [meId]);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const header = <Stack.Screen options={{ title: 'Moje promocje', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />;
  if (!me) return <View style={[as.screen, as.content]}>{header}<Card><Text style={as.body}>{s.ready ? 'To konto nie jest kontem masażysty.' : 'Wczytuję…'}</Text></Card></View>;
  const canEdit = me.selfManage !== false;
  const act = async (p: Promotion, a: 'show' | 'hide' | 'duplicate' | 'delete') => {
    try {
      const r = await myPromotions.action(p.id, a);
      if (a === 'duplicate') notify('Skopiowano', 'Kopia jest ukryta — popraw ją i pokaż.');
      if (r === 'archived') notify('Usunięto', 'Rezerwacje z tej promocji zostają.');
      load();
    } catch (e) { notify('Nie udało się', (e as Error).message); }
  };
  const open = (id?: string) => router.push({ pathname: '/moja-promocja', params: id ? { id } : {} });

  return (
    <View style={as.screen}>
      {header}
      <ScrollView contentContainerStyle={as.content}>
        <ModeBadge />
        <Text style={as.h1}>Moje promocje</Text>
        <Text style={as.hint}>{canEdit ? 'Promocja na Twój masaż: sam ustalasz cenę, dni i limit. Klienci widzą ją na Start i w Twoim profilu, a rezerwują tylko u Ciebie.' : 'Zmiana promocji jest teraz wyłączona — napisz do właściciela Zapiecka.'}</Text>
        {canEdit ? <Btn label="+ Nowa promocja" onPress={() => open()} /> : null}
        {error ? <><Text style={{ color: A.danger }}>{error}</Text><Btn label="Spróbuj ponownie" kind="secondary" onPress={load} /></> : null}
        {!list && !error ? <Text style={as.hint}>Wczytuję…</Text> : null}
        {list && !list.length ? <Text style={as.hint}>Nie masz jeszcze żadnej promocji.</Text> : null}
        {(list ?? []).map((p) => {
          const sauna = p.eveningMode !== 'none' || p.eventMode !== 'none';
          return (
            <Card key={p.id} style={{ gap: 4 }}>
              <Text style={[as.hint, p.state === 'live' && { color: A.ok, fontWeight: '700' }]}>{STATE_LABEL[p.state]}{p.dukaty ? '' : ' · bez dukatów'}</Text>
              <Text style={[as.body, { fontWeight: '800' }]}>{p.title}</Text>
              <Text style={as.body}>{promoContents(p)} · {promoPrice(p)}</Text>
              <Text style={as.hint}>{[periodText(p), p.massageDates.length ? `wybrane dni: ${p.massageDates.length}` : null, p.maxUses != null ? `użyto ${p.used} z ${p.maxUses}` : `użyto ${p.used}`].filter(Boolean).join(' · ')}</Text>
              {sauna ? <Text style={as.hint}>Właściciel dodał tu saunę, więc tę promocję zmienia on.</Text> : null}
              {canEdit ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14 }}>
                  {sauna ? null : <Btn kind="link" label="Edytuj" onPress={() => open(p.id)} />}
                  <Btn kind="link" label={p.visible ? 'Ukryj' : 'Pokaż'} onPress={() => act(p, p.visible ? 'hide' : 'show')} />
                  {sauna ? null : <Btn kind="link" label="Kopiuj" onPress={() => act(p, 'duplicate')} />}
                  <Btn kind="link" label="Usuń" onPress={() => confirmAsk('Usunąć promocję?', p.used ? 'Zarezerwowane wizyty zostają w tej cenie.' : 'Zniknie na zawsze.', 'Usuń', () => act(p, 'delete'))} />
                </View>
              ) : null}
            </Card>
          );
        })}
      </ScrollView>
    </View>
  );
}
