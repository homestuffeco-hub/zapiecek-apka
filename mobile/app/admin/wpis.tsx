import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { A, as, Btn, Card, Field, Label, ModeBadge, OwnerGate, Pill, ToggleRow, BottomBar } from '@/src/admin-ui';
import { contentAdmin, CTA_TARGETS, ctaLabel, getContentState, POST_KINDS, type PostDraft, type PostKind } from '@/src/content';
import { PostCard } from '@/src/content-ui';
import { dayLabel, dayOf, isoDate } from '@/src/slots';
import { C } from '@/src/theme';
import { confirmAsk, notify } from '@/src/ui';

const plusDays = (n: number) => { const t = new Date(); return isoDate(new Date(t.getFullYear(), t.getMonth(), t.getDate() + n)); };
const UNTIL: [string, number | null][] = [['Bez końca', null], ['Tydzień', 7], ['2 tygodnie', 14], ['Miesiąc', 30]];

// Jeden wpis na ekran Start: rodzaj, tytuł, treść, przycisk do ekranu aplikacji, publikacja, „pokazuj do”.
export default function AdminPostScreen() {
  return <OwnerGate title="Wpis"><AdminPost /></OwnerGate>;
}

function AdminPost() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const existing = id && id !== 'new' ? getContentState().adminPosts.find((p) => p.id === id) ?? null : null;
  const [d, setD] = useState<PostDraft>(() => existing
    ? { id: existing.id, kind: existing.kind, title: existing.title, body: existing.body, ctaTarget: existing.ctaTarget,
        published: existing.state === 'live', showUntil: existing.state === 'expired' ? null : existing.showUntil }
    : { id: null, kind: 'promo', title: '', body: '', ctaTarget: '/masaz', published: true, showUntil: null });
  const [saving, setSaving] = useState(false);
  const [changed, setChanged] = useState<Partial<PostDraft>>({}); // zapis istniejącego wpisu bierze resztę świeżo z bazy
  const set = (patch: Partial<PostDraft>) => { setD((x) => ({ ...x, ...patch })); setChanged((x) => ({ ...x, ...patch })); };

  const save = async () => {
    if (!d.title.trim()) return notify('Wpisz tytuł');
    setSaving(true);
    try {
      if (existing) await contentAdmin.editPost(existing.id, changed); else await contentAdmin.savePost(d);
      router.back();
    } catch (e) {
      notify('Nie udało się zapisać', (e as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const remove = () => existing && confirmAsk('Usunąć wpis?', `„${existing.title}” zniknie z aplikacji.`, 'Usuń', async () => {
    try { await contentAdmin.deletePost(existing.id); router.back(); } catch (e) { notify('Nie udało się usunąć', (e as Error).message); }
  });

  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: existing ? 'Edytuj wpis' : 'Nowy wpis', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <View style={{ backgroundColor: C.bg, borderRadius: 16, padding: 12, gap: 6 }}>
          <Text style={{ color: C.muted, fontSize: 12, fontWeight: '700' }}>TAK ZOBACZY KLIENT NA EKRANIE START</Text>
          <PostCard p={{ kind: d.kind, title: d.title, body: d.body, ctaLabel: ctaLabel(d.ctaTarget) }} />
        </View>

        <Card>
          <Label>Rodzaj</Label>
          <View style={as.wrap}>
            {(Object.keys(POST_KINDS) as PostKind[]).map((k) => <Pill key={k} label={POST_KINDS[k]} selected={d.kind === k} onPress={() => set({ kind: k })} />)}
          </View>
          <Field label="Tytuł" max={80} value={d.title} onChangeText={(title) => set({ title })} placeholder="np. Nowość: masaż świecą" autoFocus={!existing} />
          <Field label="Treść" hint={d.kind === 'promo' ? 'Krótko: 1–3 zdania. Gdy piszesz o obniżonej cenie, podaj też najniższą z 30 dni przed obniżką.' : 'Krótko: 1–3 zdania'} max={1000} value={d.body} onChangeText={(body) => set({ body })} multiline
            placeholder="np. Ciepły wosk z masłem shea. W grudniu −15% na pierwszą wizytę." />
        </Card>

        <Card>
          <Label hint="Klient dotknie przycisku i od razu trafi do rezerwacji">Przycisk</Label>
          <View style={as.wrap}>
            <Pill label="Bez przycisku" selected={!d.ctaTarget} onPress={() => set({ ctaTarget: null })} />
            {CTA_TARGETS.map((t) => <Pill key={t.target} label={t.name} selected={d.ctaTarget === t.target} onPress={() => set({ ctaTarget: t.target })} />)}
          </View>
        </Card>

        <Card>
          <ToggleRow label="Pokazuj na ekranie Start" hint="Wyłączony = szkic, klienci go nie widzą" value={d.published} onChange={(published) => set({ published })} />
          <Label hint={d.showUntil ? `Ostatni dzień: ${dayLabel(dayOf(d.showUntil))}` : 'Wpis zostaje, dopóki go nie wyłączysz'}>Jak długo</Label>
          <View style={as.wrap}>
            {UNTIL.map(([label, days]) => (
              <Pill key={label} label={label} selected={days == null ? !d.showUntil : d.showUntil === plusDays(days)}
                onPress={() => set({ showUntil: days == null ? null : plusDays(days) })} />
            ))}
          </View>
        </Card>

        {existing ? <Btn label="Usuń wpis" kind="danger" onPress={remove} /> : null}
      </ScrollView>
      <BottomBar>
        <Btn label="Anuluj" kind="secondary" onPress={() => router.back()} style={{ flex: 1 }} />
        <Btn label={saving ? 'Zapisuję…' : 'Zapisz'} onPress={save} disabled={saving} style={{ flex: 2 }} />
      </BottomBar>
    </View>
  );
}
