// „Mój utarg” (0026): rozliczone masaże masażysty — dziś / 7 dni / miesiąc, sposób płatności, rabat z jego dukatów.
import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { A, as, Card, ModeBadge, Pill } from '@/src/admin-ui';
import { addDays, isoToday, loadTherapistRevenue, METHOD_LABEL, METHODS, zl, type Revenue } from '@/src/loyalty';
import { plural } from '@/src/plural';
import { useSession } from '@/src/session';

type Range = 'today' | 'week' | 'month';
const RANGE_LABEL: Record<Range, string> = { today: 'Dziś', week: '7 dni', month: 'Ten miesiąc' };
const rangeDates = (r: Range): [string, string] => {
  const t = isoToday();
  if (r === 'today') return [t, t];
  if (r === 'week') return [addDays(t, -6), t];
  return [`${t.slice(0, 8)}01`, t];
};

export default function MyRevenueScreen() {
  const s = useSession();
  const [range, setRange] = useState<Range>('today');
  const [rev, setRev] = useState<Revenue | null>(null);
  const [error, setError] = useState<string | null>(null);
  // liczy się tylko najnowszy odczyt: spóźniona kwota za dziś nie stanie pod „Ten miesiąc”
  const request = useRef(0);
  const load = useCallback(() => {
    const [f, t] = rangeDates(range), mine = ++request.current;
    loadTherapistRevenue(f, t).then((r) => { if (mine === request.current) { setRev(r); setError(null); } })
      .catch((e) => { if (mine === request.current) setError((e as Error).message); });
  }, [range]);
  const pick = (r: Range) => { if (r !== range) { setRange(r); setRev(null); setError(null); } };
  useEffect(() => { if (s.me?.therapistId || s.mode === 'demo') load(); }, [load, s.me?.therapistId, s.mode]);
  const seen = useRef(false);
  useFocusEffect(useCallback(() => { if (seen.current) load(); seen.current = true; }, [load]));
  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: 'Mój utarg', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content}>
        <ModeBadge />
        <Text style={as.h1}>Mój utarg</Text>
        {!s.me?.therapistId && s.mode !== 'demo' ? <Card><Text style={as.body}>{s.ready ? 'Utarg masażysty widzi zalogowany masażysta.' : 'Wczytuję…'}</Text></Card> : (
          <Card>
            <View style={as.wrap}>{(Object.keys(RANGE_LABEL) as Range[]).map((r) => <Pill key={r} label={RANGE_LABEL[r]} selected={range === r} onPress={() => pick(r)} />)}</View>
            {error ? <Text style={{ color: A.danger }}>{error}</Text> : null}
            {rev ? (
              <>
                <Text style={{ fontSize: 28, fontWeight: '800', color: A.text }}>{zl(rev.total)}</Text>
                <Text style={as.hint}>{rev.count} {plural(rev.count, 'rozliczona wizyta', 'rozliczone wizyty', 'rozliczonych wizyt')} (kwoty zapłacone na miejscu)</Text>
                <Text style={as.body}>{METHODS.filter((m) => rev.byMethod[m] > 0).map((m) => `${METHOD_LABEL[m]} ${zl(rev.byMethod[m])}`).join(' · ') || '—'}</Text>
                <Text style={as.hint}>Sprzedane bony {zl(rev.vouchersSold)} · karnety {zl(rev.passesSold)} (osobno, poza kwotą u góry)</Text>
                <Text style={as.hint}>Sprzedane bony: Twoja część (bez części za saunę)</Text>
                <Text style={as.hint}>Rabat z Twoich dukatów: {zl(rev.dukatyRedeemed)}</Text>
                {rev.unsettled ? (
                  <Pressable accessibilityRole="button" onPress={() => router.push('/plan')}>
                    <Text style={{ color: A.danger, fontWeight: '700' }}>⚠️ {rev.unsettled} {plural(rev.unsettled, 'wizyta po terminie nierozliczona', 'wizyty po terminie nierozliczone', 'wizyt po terminie nierozliczonych')} — otwórz Plan dnia i dotknij „Rozlicz”</Text>
                  </Pressable>
                ) : null}
              </>
            ) : !error ? <Text style={as.hint}>Wczytuję…</Text> : null}
          </Card>
        )}
      </ScrollView>
    </View>
  );
}
