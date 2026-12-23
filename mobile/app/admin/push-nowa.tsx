import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { A, as, Btn, Card, Field, Label, ModeBadge, OwnerGate, Pill, Row, Stepper, BottomBar } from '@/src/admin-ui';
import { pushAdmin, ROUTES, TEMPLATES, TOPIC_LABELS, type CampaignTopic, type Reach } from '@/src/push';
import { useSauna } from '@/src/sauna';
import { dayLabel, dayOf, formatDateTime, isoDate, nextDays } from '@/src/slots';
import { useDays } from '@/src/clock';
import { C } from '@/src/theme';
import { confirmAsk, notify } from '@/src/ui';

const toHHMM = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const TOPICS = (Object.keys(TOPIC_LABELS) as CampaignTopic[]).filter((t) => t !== 'info');

// Nowa wiadomość do klientów: szablon, temat, treść, przycisk, odbiorcy, kiedy; podgląd i zasięg przed wysłaniem.
export default function AdminPushNewScreen() {
  return <OwnerGate title="Nowa wiadomość"><AdminPushNew /></OwnerGate>;
}

function AdminPushNew() {
  const DAYS = useDays(14);
  const params = useLocalSearchParams<{ template?: string; title?: string; body?: string; route?: string; routeId?: string; audience?: string }>();
  const start = TEMPLATES.find((t) => t.key === params.template) ?? TEMPLATES[0];
  const [tpl, setTpl] = useState(start.key);
  const [topic, setTopic] = useState<CampaignTopic>(start.topic);
  const [title, setTitle] = useState(params.title ?? start.title);
  const [body, setBody] = useState(params.body ?? start.body);
  const [route, setRoute] = useState(params.route ?? start.route);
  const [routeId] = useState<string | null>(params.routeId ?? null);
  const [audience, setAudience] = useState(params.audience ?? start.audience ?? 'all');
  const [later, setLater] = useState(false);
  const [day, setDay] = useState(isoDate(DAYS[0].date));
  const [minutes, setMinutes] = useState(17 * 60);
  const [reach, setReach] = useState<Reach | null>(null);
  const [sending, setSending] = useState(false);
  const { events } = useSauna();

  const audiences = useMemo(() => [
    { key: 'all', label: 'Wszyscy' },
    { key: 'recent', label: 'Bywalcy (ostatnie 2 miesiące)' },
    { key: 'lapsed:30', label: 'Dawno nie byli (30+ dni)' },
    { key: `free_tonight:${isoDate(new Date())}`, label: 'Wszyscy poza dzisiejszymi gośćmi sauny' },
    ...events.filter((e) => e.status !== 'past').slice(0, 5).map((e) => ({ key: `session:${e.id}`, label: `Uczestnicy: ${e.title}` })),
  ], [events]);
  const forParticipants = audience.startsWith('session:');
  const effTopic: CampaignTopic = forParticipants ? 'info' : topic;

  useEffect(() => {
    let alive = true;
    setReach(null);
    pushAdmin.reach(effTopic, audience).then((r) => { if (alive) setReach(r); }).catch(() => {});
    return () => { alive = false; };
  }, [effTopic, audience]);

  const pick = (key: string) => {
    const t = TEMPLATES.find((x) => x.key === key)!;
    setTpl(key); setTopic(t.topic); setTitle(t.title); setBody(t.body); setRoute(t.route);
    if (t.audience) setAudience(t.audience);
  };
  const d0 = dayOf(day).date;
  const when = later ? new Date(d0.getFullYear(), d0.getMonth(), d0.getDate(), 0, minutes) : null;
  const hourNow = new Date().getHours() + new Date().getMinutes() / 60;
  const night = !later && !forParticipants && (hourNow < 9 || hourNow > 21);

  const send = () => {
    if (!title.trim() || !body.trim()) return notify('Wpisz tytuł i treść');
    if (later && when && +when <= Date.now()) return notify('Wybierz godzinę w przyszłości');
    const who = audiences.find((a) => a.key === audience)?.label ?? 'Wszyscy';
    confirmAsk(later ? 'Zaplanować wiadomość?' : 'Wysłać wiadomość?',
      `${title}\n\nOdbiorcy: ${who}${reach ? ` (na telefon: ${reach.push}, w aplikacji: ${reach.inbox})` : ''}${when ? `\nKiedy: ${formatDateTime(when)}` : ''}`,
      later ? 'Zaplanuj' : 'Wyślij', async () => {
        setSending(true);
        try {
          const r = await pushAdmin.send({ topic: effTopic, title, body, route, routeId, audience, scheduledFor: when });
          notify(r.sentNow ? 'Wysłano 🎉' : 'Zaplanowano',
            r.sentNow ? `Na telefon: ${r.push} os., w skrzynce aplikacji: ${r.inbox} os.` : `Wyślemy ${formatDateTime(new Date(r.scheduledFor))}${night ? ' (po nocy — o 9:00)' : ''}.`);
          router.back();
        } catch (e) {
          notify('Nie udało się wysłać', (e as Error).message);
        } finally {
          setSending(false);
        }
      });
  };
  const whatsapp = () => Linking.openURL(`https://wa.me/?text=${encodeURIComponent(`${title}\n${body}`)}`)
    .catch(() => notify('Nie udało się otworzyć WhatsApp'));

  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: 'Nowa wiadomość', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Card>
          <Label hint="Gotowy, życzliwy tekst — popraw szczegóły">Szablon</Label>
          <View style={as.wrap}>
            {TEMPLATES.map((t) => <Pill key={t.key} label={t.label} selected={tpl === t.key} onPress={() => pick(t.key)} />)}
          </View>
        </Card>

        <Card>
          <Field label="Tytuł" max={65} value={title} onChangeText={setTitle} placeholder="np. Noc Kupały już w sobotę! 🔥" />
          <Field label="Treść" hint="Krótko i po ludzku — jak do znajomego" max={240} value={body} onChangeText={setBody} multiline />
          {!forParticipants ? (
            <>
              <Label hint="Klient sam wybiera, o czym chce dostawać wiadomości">Temat</Label>
              <View style={as.wrap}>
                {TOPICS.map((t) => <Pill key={t} label={TOPIC_LABELS[t]} selected={topic === t} onPress={() => setTopic(t)} />)}
              </View>
            </>
          ) : <Text style={as.hint}>Wiadomość dla uczestników to informacja (np. „weź ręcznik”) — dostaną ją wszyscy zapisani, bez limitów.</Text>}
          <Label hint="Po dotknięciu wiadomości klient trafi na ten ekran">Prowadzi do</Label>
          <View style={as.wrap}>
            {routeId ? <Pill label="Ten artykuł" selected /> : ROUTES.map((r) => <Pill key={r.route} label={r.label} selected={route === r.route} onPress={() => setRoute(r.route)} />)}
          </View>
        </Card>

        <Card>
          <Label>Do kogo</Label>
          <View style={as.wrap}>
            {audiences.map((a) => <Pill key={a.key} label={a.label} selected={audience === a.key} onPress={() => setAudience(a.key)} />)}
          </View>
          <Text style={as.hint}>
            {reach ? `Na telefon: ${reach.push} os. · w skrzynce aplikacji: ${reach.inbox} os.${reach.optedOut ? ` · ${reach.optedOut} nie chce tego tematu` : ''}${reach.cap ? ` · ${reach.cap} ma już limit na ten tydzień` : ''}` : 'Liczę odbiorców…'}
          </Text>
        </Card>

        <Card>
          <Label>Kiedy</Label>
          <View style={as.wrap}>
            <Pill label="Teraz" selected={!later} onPress={() => setLater(false)} />
            <Pill label="Zaplanuj" selected={later} onPress={() => setLater(true)} />
          </View>
          {night ? <Text style={as.hint}>Teraz jest pora nocna — wiadomość wyjdzie rano o 9:00.</Text> : null}
          {later ? (
            <>
              <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                {DAYS.map((d) => {
                  const iso = isoDate(d.date);
                  const on = iso === day;
                  return (
                    <Pressable key={iso} accessibilityRole="button" accessibilityLabel={`Wyślij ${dayLabel(d)}`} onPress={() => setDay(iso)}
                      style={{ paddingHorizontal: 12, minHeight: 38, borderRadius: 19, justifyContent: 'center', borderWidth: 1,
                        borderColor: on ? A.accent : A.line, backgroundColor: on ? A.accent : A.card }}>
                      <Text style={{ color: on ? '#fff' : A.text, fontWeight: '700', fontSize: 13 }}>{d.dow} {d.num}</Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
              <Row right={<Stepper label="Godzina wysyłki" value={minutes} step={30} min={9 * 60} max={21 * 60} format={toHHMM} onChange={setMinutes} />}>
                <Label>O godzinie</Label>
              </Row>
            </>
          ) : null}
        </Card>

        <View style={{ backgroundColor: C.bg, borderRadius: 16, padding: 12, gap: 8 }}>
          <Text style={{ color: C.muted, fontSize: 12, fontWeight: '700' }}>TAK ZOBACZY KLIENT NA TELEFONIE</Text>
          <View style={{ backgroundColor: '#3A322C', borderRadius: 14, padding: 12, gap: 2 }}>
            <Text style={{ color: C.muted, fontSize: 11 }}>ZAPIECEK · teraz</Text>
            <Text style={{ color: C.text, fontWeight: '800' }} numberOfLines={1}>{title || 'Tytuł wiadomości'}</Text>
            <Text style={{ color: C.text, fontSize: 13 }} numberOfLines={3}>{body || 'Treść wiadomości'}</Text>
          </View>
        </View>

        <Btn label="Wyślij też na WhatsApp" kind="secondary" onPress={whatsapp} />
        <Text style={as.hint}>Otworzy WhatsApp z gotowym tekstem — wybierasz grupę i wysyłasz.</Text>
      </ScrollView>
      <BottomBar>
        <Btn label="Anuluj" kind="secondary" onPress={() => router.back()} style={{ flex: 1 }} />
        <Btn label={sending ? 'Wysyłam…' : later ? 'Zaplanuj' : 'Wyślij'} onPress={send} disabled={sending} style={{ flex: 2 }} />
      </BottomBar>
    </View>
  );
}
