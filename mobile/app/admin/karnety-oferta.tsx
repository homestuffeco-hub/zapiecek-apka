import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { A, act, AdminSwitch, as, Btn, Card, ModeBadge, OwnerGate, BottomBar } from '@/src/admin-ui';
import { entriesText, passAdmin, saving, usePasses } from '@/src/passes';
import { money } from '@/src/vouchers';

// Karnety w ofercie: co klient może kupić. Przełącznik chowa karnet, strzałki zmieniają kolejność.
export default function PassOffersScreen() {
  return <OwnerGate title="Karnety w ofercie"><PassOffers /></OwnerGate>;
}

function PassOffers() {
  const { adminOffers } = usePasses();
  const [error, setError] = useState<string | null>(null);
  useFocusEffect(useCallback(() => { passAdmin.offers().catch((e) => setError((e as Error).message)); }, []));
  const edit = (id: string) => router.push({ pathname: '/admin/karnet-rodzaj', params: { id } });

  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: 'Karnety w ofercie', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content}>
        <ModeBadge />
        <Text style={as.h1}>Karnety w ofercie</Text>
        <Text style={as.hint}>Sprawdzony układ: 5 wejść w cenie 4, ważne 3 miesiące. Karnet na saunę obejmuje też osobę towarzyszącą (2 osoby = 2 wejścia).</Text>
        {error ? <Text style={{ color: A.danger }}>{error}</Text> : null}
        {!adminOffers.length && !error ? <Text style={as.hint}>Brak karnetów — dodaj pierwszy przyciskiem na dole.</Text> : null}
        {adminOffers.map((o, i) => {
          const save = saving(o);
          return (
            <Card key={o.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10 }}>
              <Pressable accessibilityRole="button" accessibilityLabel={`Edytuj karnet ${o.title}`} onPress={() => edit(o.id)} style={{ flex: 1, gap: 2 }}>
                <Text style={as.hint}>{o.kind === 'sauna' ? 'Sauna' : o.kind === 'event' ? 'Wydarzenia' : 'Masaż'} · {entriesText(o.entries)} · ważny {o.validMonths} mies.</Text>
                <Text style={[as.body, { fontWeight: '700' }]}>{o.title}{o.therapist ? ` · u: ${o.therapist}` : ''}</Text>
                <Text style={as.hint}>{money(o.price)}{save ? ` · klient oszczędza ${money(save)}` : ''}</Text>
              </Pressable>
              <View style={{ gap: 2 }}>
                <Btn kind="link" label="↑" onPress={i > 0 ? () => act(passAdmin.moveOffer(o.id, -1)) : undefined} disabled={i === 0} />
                <Btn kind="link" label="↓" onPress={i < adminOffers.length - 1 ? () => act(passAdmin.moveOffer(o.id, 1)) : undefined} disabled={i === adminOffers.length - 1} />
              </View>
              <AdminSwitch value={o.visible} label={`${o.title} w sklepie`} onChange={(v) => act(passAdmin.setOfferVisible(o.id, v))} />
            </Card>
          );
        })}
      </ScrollView>
      <BottomBar>
        <Btn label="+ Dodaj karnet" onPress={() => edit('new')} style={{ flex: 1 }} />
      </BottomBar>
    </View>
  );
}
