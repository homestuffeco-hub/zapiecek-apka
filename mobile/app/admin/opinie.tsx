// Opinie klientów: średnia ocen, ostatnie oceny z kontaktem i ustawienia prośby o opinię w Google.
import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, ScrollView, Text, View } from 'react-native';
import { A, act, as, Btn, Card, Field, ModeBadge, OwnerGate, Pill, ToggleRow } from '@/src/admin-ui';
import { loadAdminReviews, saveReviewSettings, type AdminReviews, type ReviewSettings } from '@/src/reviews';
import { formatDateTime } from '@/src/slots';
import { notify } from '@/src/ui';

export default function AdminReviewsScreen() {
  return <OwnerGate title="Opinie"><AdminReviewsView /></OwnerGate>;
}

const stars = (n: number) => '★'.repeat(n) + '☆'.repeat(Math.max(0, 5 - n));

function AdminReviewsView() {
  const [data, setData] = useState<AdminReviews | null>(null);
  const [form, setForm] = useState<ReviewSettings>({ enabled: true, googleUrl: '', delayHours: 3 });
  const [error, setError] = useState<string | null>(null);
  const [low, setLow] = useState(false);
  const load = () => loadAdminReviews().then((d) => { setData(d); setForm({ ...d.settings, googleUrl: d.settings.googleUrl ?? '' }); }).catch((e) => setError((e as Error).message));
  useEffect(() => { load(); }, []);

  const save = () => act(saveReviewSettings(form).then((s) => {
    setForm({ ...s, googleUrl: s.googleUrl ?? '' });
    notify('Zapisano', s.googleUrl ? `Prośba o opinię pójdzie ${s.delayHours} h po wizycie.` : 'Bez linku Google prośby nie są wysyłane.');
  }));
  const shown = (data?.items ?? []).filter((x) => !low || x.rating <= 3);

  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: 'Opinie', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Text style={as.h1}>Opinie klientów</Text>
        {error ? <Text style={{ color: A.danger }}>{error}</Text> : null}
        <Card>
          <Text style={as.h2}>{data?.avg != null ? `${String(data.avg).replace('.', ',')} ★ średnio` : 'Jeszcze bez ocen'}</Text>
          <Text style={as.hint}>{data ? `${data.count} ocen w aplikacji · ${data.asked} próśb o opinię w ostatnich 30 dniach` : 'Wczytuję…'}</Text>
        </Card>

        <Card>
          <Text style={as.h2}>Prośba o opinię w Google</Text>
          <Text style={as.hint}>Kilka godzin po wizycie klient dostaje powiadomienie „Jak było w Zapiecku?”. Ocena z gwiazdkami trafia do Ciebie, a przycisk „Wystaw opinię w Google” widzi każdy — Google zabrania proszenia o opinię tylko zadowolonych. Najwyżej raz na 60 dni na klienta, nie w nocy. Słaba ocena (1–3 ★) — od razu dostajesz powiadomienie, żeby zadzwonić.</Text>
          <ToggleRow label="Wysyłaj prośby o opinię" value={form.enabled} onChange={(v) => setForm({ ...form, enabled: v })} />
          <Field label="Link do opinii Google" hint="Profil Firmy w Google → „Poproś o opinie” → skopiuj link"
            value={form.googleUrl ?? ''} onChangeText={(t) => setForm({ ...form, googleUrl: t })} autoCapitalize="none" autoCorrect={false} keyboardType="url"
            placeholder="https://g.page/r/…/review" />
          <Text style={as.label}>Ile godzin po wizycie</Text>
          <View style={as.wrap}>
            {[1, 2, 3, 6, 24].map((h) => <Pill key={h} label={`${h} h`} selected={form.delayHours === h} onPress={() => setForm({ ...form, delayHours: h })} />)}
          </View>
          <Btn label="Zapisz" onPress={save} />
          {form.googleUrl ? <Btn label="Sprawdź link" kind="secondary" onPress={() => Linking.openURL(form.googleUrl!).catch(() => notify('Nie udało się otworzyć linku'))} /> : null}
        </Card>

        <View style={as.wrap}>
          <Pill label="Wszystkie" selected={!low} onPress={() => setLow(false)} />
          <Pill label="Do wyjaśnienia (1–3 ★)" selected={low} onPress={() => setLow(true)} tone="danger" />
        </View>
        {data && !shown.length ? <Text style={as.hint}>{low ? 'Brak słabych ocen 🙂' : 'Gdy klienci ocenią wizyty, zobaczysz je tutaj.'}</Text> : null}
        {shown.map((x) => (
          <Card key={x.id} style={{ gap: 4, paddingVertical: 10 }}>
            <Text style={{ color: x.rating <= 3 ? A.danger : A.accent, fontSize: 18 }} accessibilityLabel={`${x.rating} z 5 gwiazdek`}>{stars(x.rating)}</Text>
            <Text style={[as.body, { fontWeight: '700' }]}>{x.name}{x.service ? ` · ${x.service}` : ''}</Text>
            {x.comment ? <Text style={as.body}>„{x.comment}”</Text> : null}
            <Text style={as.hint}>{formatDateTime(new Date(x.at))}{x.phone ? ` · ${x.phone}` : ''}{x.email ? ` · ${x.email}` : ''}</Text>
            {x.phone ? <Btn label={`Zadzwoń: ${x.phone}`} kind="secondary" onPress={() => Linking.openURL(`tel:${x.phone!.replace(/[^+0-9]/g, '')}`)} /> : null}
          </Card>
        ))}
      </ScrollView>
    </View>
  );
}
