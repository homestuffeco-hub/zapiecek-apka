import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { Image, Pressable, ScrollView, Text, View } from 'react-native';
import { A, act, AdminSwitch, as, BottomBar, Btn, Card, Field, Label, ModeBadge, OwnerGate, Pill } from '@/src/admin-ui';
import {
  isCustom, loadHomeLayout, movePanel, newPanel, PANEL_TARGETS, panelName, saveHomeLayout, useHomeLayout, type Panel,
} from '@/src/home';
import { mediaUrl, pickAndUploadSiteImage } from '@/src/media';
import { confirmAsk, notify } from '@/src/ui';

// Ekran Start klienta: kolejność, ukrywanie i własne panele. Zmiany widać u klientów po „Zapisz”.
export default function AdminPanelsScreen() {
  return <OwnerGate title="Ekran główny"><AdminPanels /></OwnerGate>;
}

function AdminPanels() {
  const { panels, loaded } = useHomeLayout();
  const [draft, setDraft] = useState<Panel[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { act(loadHomeLayout()); }, []);
  const list = draft ?? panels;
  const change = (id: string, patch: Partial<Panel>) => setDraft(list.map((p) => (p.id === id ? { ...p, ...patch } : p)));

  const add = () => {
    const p = newPanel();
    setDraft([p, ...list]);
    setOpen(p.id);
  };
  const remove = (p: Panel) => confirmAsk('Usunąć panel?', panelName(p), 'Usuń panel', () => setDraft(list.filter((x) => x.id !== p.id)));
  const photo = async (p: Panel) => {
    try {
      const path = await pickAndUploadSiteImage('home');
      if (path) change(p.id, { image: path });
    } catch (e) {
      notify('Nie udało się', (e as Error).message);
    }
  };
  const save = async () => {
    if (list.some((p) => isCustom(p.id) && !p.title?.trim())) return notify('Brakuje tytułu', 'Każdy własny panel musi mieć tytuł.');
    setBusy(true);
    try {
      await saveHomeLayout(list);
      setDraft(null);
      notify('Zapisano', 'Klienci zobaczą nowy układ.');
    } catch (e) {
      notify('Nie udało się', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: 'Ekran główny', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Text style={as.hint}>Strzałki zmieniają kolejność, przełącznik ukrywa panel. Logo i powitanie zawsze są na górze.</Text>
        {!loaded ? <Text style={as.hint}>Wczytuję…</Text> : null}
        <Btn label="+ Dodaj własny panel" kind="secondary" onPress={add} />
        {list.map((p, i) => (
          <Card key={p.id}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View>
                <Pressable accessibilityRole="button" accessibilityLabel={`${panelName(p)}: wyżej`} style={as.arrow} onPress={() => setDraft(movePanel(list, i, -1))}>
                  <Text style={{ color: i === 0 ? A.line : A.accent, fontSize: 18 }}>▲</Text>
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel={`${panelName(p)}: niżej`} style={as.arrow} onPress={() => setDraft(movePanel(list, i, 1))}>
                  <Text style={{ color: i === list.length - 1 ? A.line : A.accent, fontSize: 18 }}>▼</Text>
                </Pressable>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={as.h2}>{panelName(p)}</Text>
                <Text style={as.hint}>{p.hidden ? 'ukryty' : isCustom(p.id) ? 'własny panel' : 'widoczny'}</Text>
              </View>
              <AdminSwitch label={`Pokaż panel ${panelName(p)}`} value={!p.hidden} onChange={(v) => change(p.id, { hidden: !v })} />
            </View>
            {isCustom(p.id) ? (
              open === p.id ? (
                <>
                  <Field label="Tytuł" max={80} value={p.title ?? ''} onChangeText={(t) => change(p.id, { title: t })} />
                  <Field label="Tekst" max={600} multiline value={p.text ?? ''} onChangeText={(t) => change(p.id, { text: t })} />
                  {mediaUrl(p.image) ? <Image source={{ uri: mediaUrl(p.image)! }} style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: 12 }} /> : null}
                  <Btn label={p.image ? 'Zmień zdjęcie' : 'Dodaj zdjęcie'} kind="secondary" onPress={() => photo(p)} />
                  {p.image ? <Btn label="Usuń zdjęcie" kind="link" onPress={() => change(p.id, { image: null })} /> : null}
                  <Field label="Napis na przycisku (opcjonalnie)" max={40} value={p.button ?? ''} onChangeText={(t) => change(p.id, { button: t })} />
                  <Label hint="Dokąd prowadzi przycisk">Przycisk otwiera</Label>
                  <View style={as.wrap}>
                    {PANEL_TARGETS.map((x) => <Pill key={x.to} label={x.name} selected={p.to === x.to} onPress={() => change(p.id, { to: p.to === x.to ? null : x.to })} />)}
                  </View>
                  <Btn label="Usuń panel" kind="danger" onPress={() => remove(p)} />
                </>
              ) : <Btn label="Edytuj treść" kind="link" style={{ alignSelf: 'flex-start' }} onPress={() => setOpen(p.id)} />
            ) : null}
          </Card>
        ))}
      </ScrollView>
      {draft ? (
        <BottomBar>
          <Btn label="Cofnij zmiany" kind="secondary" style={{ flex: 1 }} onPress={() => setDraft(null)} />
          <Btn label={busy ? 'Zapisuję…' : 'Zapisz'} style={{ flex: 1 }} disabled={busy} onPress={save} />
        </BottomBar>
      ) : null}
    </View>
  );
}
