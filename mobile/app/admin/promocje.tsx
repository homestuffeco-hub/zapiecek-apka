// Panel → Promocje (0044): właściciel sam dodaje, edytuje, ukrywa, kopiuje i usuwa promocje (dowolna liczba).
import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { A, as, Btn, Card, ModeBadge, OwnerGate } from '@/src/admin-ui';
import { promoContents, promoPrice } from '@/src/promo-ui';
import { EVENT_MODE_LABEL, lowestMissing, lowestText, periodText, promoAdmin, STATE_LABEL, TIMING_LABEL, type Promotion } from '@/src/promotions';
import { confirmAsk, notify } from '@/src/ui';

export default function AdminPromotionsScreen() {
  return <OwnerGate title="Promocje"><AdminPromotions /></OwnerGate>;
}

function AdminPromotions() {
  const [list, setList] = useState<Promotion[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => { promoAdmin.list().then((l) => { setList(l); setError(null); }).catch((e) => setError((e as Error).message)); }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const act = async (fn: () => Promise<unknown>, ok?: string) => {
    try { await fn(); if (ok) notify(ok); load(); } catch (e) { notify('Nie udało się', (e as Error).message); }
  };

  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: 'Promocje', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content}>
        <ModeBadge />
        <Text style={as.h1}>Promocje</Text>
        <Text style={as.hint}>Pakiety: masaż, wieczór w saunie albo wydarzenie. Promocje masażystów też tu są i możesz je zmieniać. Sam ustawiasz, co wchodzi w pakiet, jedną lub kilka cen, dni, limit i dukaty — i zmieniasz to, kiedy chcesz.</Text>
        <Btn label="+ Nowa promocja" onPress={() => router.push('/admin/promocja')} />
        {error ? <Text style={{ color: A.danger }}>{error}</Text> : null}
        {!list && !error ? <Text style={as.hint}>Wczytuję…</Text> : null}
        {list && !list.length ? <Text style={as.hint}>Nie ma jeszcze żadnej promocji.</Text> : null}
        {(list ?? []).map((p) => (
          <Card key={p.id} style={{ gap: 4, opacity: p.state === 'live' ? 1 : 0.75 }}>
            <Text style={[as.hint, p.state === 'live' && { color: A.ok, fontWeight: '700' }]}>{STATE_LABEL[p.state]}{p.dukaty ? '' : ' · bez dukatów'}{p.therapistName ? ` · promocja masażysty: ${p.therapistName}` : ''}</Text>
            <Text style={[as.body, { fontWeight: '800' }]}>{p.title}</Text>
            <Text style={as.body}>{promoContents(p)} · {p.options.length ? p.options.map((o) => `${o.label} ${o.price} zł`).join(', ') : promoPrice(p)}</Text>
            <Text style={as.hint}>
              {[periodText(p), p.massageDates.length ? `dni masażu: ${p.massageDates.length}` : null, p.eveningMode === 'dates' ? `wybrane wieczory: ${p.eveningDates.length}` : p.eveningMode === 'any' ? 'każdy wieczór w okresie' : null,
                p.eventMode !== 'none' ? EVENT_MODE_LABEL[p.eventMode].toLowerCase() : null, p.massageTiming !== 'any' ? `masaż: ${TIMING_LABEL[p.massageTiming].toLowerCase()}` : null,
                p.maxUses != null ? `użyto ${p.used} z ${p.maxUses}` : `użyto ${p.used}`].filter(Boolean).join(' · ')}
            </Text>
            {lowestText(p) ? <Text style={as.hint}>{lowestText(p)}</Text> : null}
            {p.visible && lowestMissing(p) ? <Text style={[as.hint, { color: A.danger }]}>Brakuje najniższej ceny z 30 dni przed obniżką. Dotknij „Edytuj” i wpisz ją pod ceną.</Text> : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14 }}>
              <Btn kind="link" label="Edytuj" onPress={() => router.push({ pathname: '/admin/promocja', params: { id: p.id } })} />
              <Btn kind="link" label={p.visible ? 'Ukryj' : 'Pokaż'} onPress={() => act(() => promoAdmin.setVisible(p.id, !p.visible))} />
              <Btn kind="link" label="Kopiuj" onPress={() => act(() => promoAdmin.duplicate(p.id), 'Kopia jest ukryta — popraw ją i pokaż.')} />
              <Btn kind="link" label="Usuń" onPress={() => confirmAsk('Usunąć promocję?', p.used ? 'Ma już rezerwacje — trafi do archiwum, historia zostaje.' : 'Zniknie na zawsze.', 'Usuń',
                () => act(async () => { const r = await promoAdmin.remove(p.id); notify(r === 'archived' ? 'Przeniesiono do archiwum' : 'Usunięto'); }))} />
            </View>
          </Card>
        ))}
      </ScrollView>
    </View>
  );
}
