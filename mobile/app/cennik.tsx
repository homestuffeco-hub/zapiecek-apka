// „Moje masaże i ceny” (migracja 0025): masażysta sam wybiera, które masaże robi, w jakim czasie i za ile.
// Opisy i czasy masaży ustala Zapiecek; puste pole ceny = cena Zapiecka. Właściciel otwiera z ?id=.
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { A, AdminSwitch, as, Card, ModeBadge, Row } from '@/src/admin-ui';
import { formatPrice, isBookable, offersVariant, setTherapistPrice, setTherapistService, therapistDoes, useCatalog, type Therapist, type Variant } from '@/src/catalog';
import { useSession } from '@/src/session';
import { notify } from '@/src/ui';

export default function PriceListScreen() {
  const s = useSession();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const cat = useCatalog();
  const targetId = s.isOwner && id ? id : s.me?.therapistId ?? (s.isOwner ? id : undefined);
  const t = cat.therapists.find((x) => x.id === targetId);
  const title = s.isOwner && id ? `Cennik: ${t?.name ?? ''}` : 'Moje masaże i ceny';
  const header = <Stack.Screen options={{ title, headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />;
  if (!t) return <View style={[as.screen, as.content]}>{header}<Card><Text style={as.body}>{s.ready ? 'To konto nie jest kontem masażysty.' : 'Wczytuję…'}</Text></Card></View>;
  const services = cat.services.filter(isBookable);
  const who = s.isOwner && id ? t.id : undefined; // masażysta zapisuje „swój” (baza sama wie, kto to)
  const run = (p: Promise<unknown>) => p.catch((e) => notify('Nie udało się zapisać', (e as Error).message));
  return (
    <View style={as.screen}>
      {header}
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Text style={as.h1}>{title}</Text>
        <Text style={as.hint}>Zaznacz masaże, które robisz, i wpisz swoją cenę. Puste pole = cena Zapiecka. Zmiana nie rusza wizyt, które klienci już zarezerwowali.</Text>
        {services.map((sv) => {
          const on = therapistDoes(t, sv.id);
          return (
            <Card key={sv.id}>
              <Row right={<AdminSwitch value={on} label={`Robię: ${sv.name}`} onChange={(v) => run(setTherapistService(who, sv.id, v))} />}>
                <Text style={as.h2}>{sv.name}</Text>
              </Row>
              {on ? sv.variants.map((v) => <VariantRow key={v.id} t={t} v={v} who={who} run={run} />) : null}
            </Card>
          );
        })}
      </ScrollView>
    </View>
  );
}

function VariantRow({ t, v, who, run }: { t: Therapist; v: Variant; who?: string; run: (p: Promise<unknown>) => void }) {
  const offered = offersVariant(t, v);
  const own = t.prices?.[v.id]?.price;
  const [text, setText] = useState(own != null ? String(own) : '');
  const save = () => {
    const raw = text.trim().replace(',', '.');
    const price = raw === '' ? null : Number(raw);
    if (price != null && (!Number.isFinite(price) || price < 0 || price > 5000)) { notify('Cena', 'Wpisz cenę od 0 do 5000 zł.'); return; }
    if ((price ?? null) === (own ?? null)) return;
    run(setTherapistPrice(who, v.id, true, price));
  };
  return (
    <View style={{ borderTopWidth: 1, borderColor: A.line, paddingTop: 8, gap: 6 }}>
      <Row right={<AdminSwitch value={offered} label={`${v.minutes} min — robię`} onChange={(x) => run(setTherapistPrice(who, v.id, x, x ? (own ?? null) : null))} />}>
        <Text style={as.body}>{v.label ? `${v.label} · ` : ''}{v.minutes} min</Text>
      </Row>
      {offered ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <TextInput value={text} onChangeText={setText} onBlur={save} onSubmitEditing={save} keyboardType="decimal-pad"
            placeholder={`cena Zapiecka: ${formatPrice(v.price)}`} placeholderTextColor="#A99A8C" accessibilityLabel={`Moja cena: ${v.minutes} min`}
            style={[as.input, { flex: 1 }]} />
          <Text style={as.body}>zł</Text>
        </View>
      ) : <Text style={as.hint}>Klienci nie zobaczą u Ciebie tego czasu.</Text>}
    </View>
  );
}
