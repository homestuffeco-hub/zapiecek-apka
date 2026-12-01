import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { A, act, as, Btn, Card, Field, Label, OwnerGate, Pill, Stepper, ToggleRow, BottomBar } from '@/src/admin-ui';
import { BADGES, catalog, getCatalog, newId, therapistDoes, useCatalog, validateService, type Service } from '@/src/catalog';
import { ServiceCard } from '@/src/components';
import { C } from '@/src/theme';
import { confirmAsk, notify } from '@/src/ui';

const blank = (categoryId: string | null): Service => ({
  id: newId('s'), categoryId, name: '', short: '', description: '', badge: null, visible: true,
  variants: [{ id: newId('v'), minutes: 60, price: null }],
});
const fmtMin = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60}` : ''}` : `${m} min`);

export default function AdminServiceEditScreen() {
  return <OwnerGate title="Masaż"><AdminServiceEdit /></OwnerGate>;
}

function AdminServiceEdit() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const cat = useCatalog();
  const isNew = id === 'new' || !cat.services.some((s) => s.id === id);
  const [s, setS] = useState<Service>(() => structuredClone(getCatalog().services.find((x) => x.id === id)) ?? blank(getCatalog().categories[0]?.id ?? null));
  const [priceText, setPriceText] = useState<Record<string, string>>(() => Object.fromEntries(s.variants.map((v) => [v.id, v.price == null ? '' : String(v.price)])));
  const set = (patch: Partial<Service>) => setS((x) => ({ ...x, ...patch }));
  const setVariant = (vid: string, patch: Partial<Service['variants'][number]>) =>
    set({ variants: s.variants.map((v) => (v.id === vid ? { ...v, ...patch } : v)) });

  const [saving, setSaving] = useState(false);
  const save = async () => {
    const errors = validateService(s);
    if (errors.length) return notify('Popraw, zanim zapiszesz', errors.join('\n'));
    setSaving(true);
    try {
      await catalog.saveService(s);
      router.back();
    } catch (e) {
      notify('Nie udało się zapisać', (e as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const remove = () => confirmAsk('Usunąć masaż?', `„${s.name}” zniknie z oferty. Znajdziesz go w Archiwum i możesz go przywrócić. Historia rezerwacji zostaje.`, 'Usuń', async () => {
    try { await catalog.archiveService(s.id); router.back(); } catch (e) { notify('Nie udało się usunąć', (e as Error).message); }
  });
  const duplicate = async () => {
    try {
      const copyId = await catalog.duplicateService(s.id);
      router.replace({ pathname: '/admin/masaz', params: { id: copyId } });
    } catch (e) {
      notify('Nie udało się zduplikować', (e as Error).message);
    }
  };
  const staff = cat.therapists.filter((t) => t.active);

  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: isNew ? 'Nowy masaż' : 'Edytuj masaż', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <View style={{ backgroundColor: C.bg, borderRadius: 16, padding: 12, gap: 6 }}>
          <Text style={{ color: C.muted, fontSize: 12, fontWeight: '700' }}>TAK ZOBACZY KLIENT</Text>
          <ServiceCard s={s} />
        </View>

        <Card>
          <Field label="Nazwa" max={60} value={s.name} onChangeText={(name) => set({ name })} placeholder="np. Masaż relaksacyjny" autoFocus={isNew} />
          <Field label="Krótki opis" hint="Jedno zdanie widoczne na liście" max={120} value={s.short} onChangeText={(short) => set({ short })} placeholder="np. Całe ciało, spokojne tempo, ciepły olej" />
          <Field label="Pełny opis" hint="Klient zobaczy go po wybraniu masażu" value={s.description} onChangeText={(description) => set({ description })} multiline placeholder="Dla kogo, jak wygląda, czego się spodziewać…" />
        </Card>

        <Card>
          <Label hint="Ten sam masaż może mieć kilka czasów, każdy z własną ceną">Czas i cena</Label>
          {s.variants.map((v) => (
            <View key={v.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <Stepper value={v.minutes} step={15} min={15} max={240} format={fmtMin} onChange={(minutes) => setVariant(v.id, { minutes })} />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1, minWidth: 120 }}>
                <TextInput value={priceText[v.id] ?? ''} keyboardType="decimal-pad" placeholder="cena" placeholderTextColor="#A99A8C"
                  accessibilityLabel={`Cena za ${v.minutes} minut`}
                  onChangeText={(t) => {
                    const clean = t.replace(',', '.').replace(/[^\d.]/g, '');
                    setPriceText((p) => ({ ...p, [v.id]: clean }));
                    setVariant(v.id, { price: clean === '' ? null : Number(clean) });
                  }}
                  style={[as.input, { flex: 1 }]} />
                <Text style={as.body}>zł</Text>
              </View>
              {s.variants.length > 1 ? (
                <Pressable accessibilityLabel="Usuń ten czas" onPress={() => set({ variants: s.variants.filter((x) => x.id !== v.id) })} hitSlop={8}>
                  <Text style={{ color: A.danger, fontSize: 22, paddingHorizontal: 4 }}>×</Text>
                </Pressable>
              ) : null}
            </View>
          ))}
          <Btn label="+ Dodaj inny czas" kind="link" onPress={() => {
            const last = s.variants[s.variants.length - 1];
            const v = { id: newId('v'), minutes: Math.min(240, (last?.minutes ?? 30) + 30), price: null };
            set({ variants: [...s.variants, v] });
          }} />
          <Text style={as.hint}>Puste pole ceny = klient zobaczy „cena do ustalenia”.</Text>
        </Card>

        <Card>
          <Label>Kategoria</Label>
          <View style={as.wrap}>
            {[...cat.categories].sort((a, b) => a.sort - b.sort).map((c) => (
              <Pill key={c.id} label={c.name} selected={s.categoryId === c.id} onPress={() => set({ categoryId: c.id })} />
            ))}
            <Pill label="Bez kategorii" selected={s.categoryId === null} onPress={() => set({ categoryId: null })} />
          </View>
          <Btn label="Zarządzaj kategoriami" kind="link" onPress={() => router.push('/admin/kategorie')} />
        </Card>

        <Card>
          <Label hint="Wyróżnia masaż na liście u klienta">Oznaczenie</Label>
          <View style={as.wrap}>
            <Pill label="Brak" selected={!s.badge} onPress={() => set({ badge: null })} />
            {BADGES.map((b) => <Pill key={b.id} label={b.label} selected={s.badge === b.id} onPress={() => set({ badge: b.id })} />)}
          </View>
          <ToggleRow label="Widoczny dla klientów" hint="Wyłącz, żeby schować masaż bez usuwania (np. sezonowy)" value={s.visible !== false} onChange={(v) => set({ visible: v })} />
        </Card>

        <Card>
          <Label hint={isNew ? 'Ustawisz po zapisaniu masażu' : 'Zmiana zapisuje się od razu'}>Kto wykonuje ten masaż</Label>
          {isNew ? <Text style={as.hint}>Domyślnie: wszyscy, którzy robią „wszystkie masaże”.</Text> : staff.map((t) => (
            <ToggleRow key={t.id} label={t.name} hint={t.external ? 'dochodzi' : 'na etacie'} value={therapistDoes(t, s.id)}
              onChange={(v) => act(catalog.setTherapistDoes(t.id, s.id, v))} />
          ))}
          {!isNew && !staff.some((t) => therapistDoes(t, s.id)) ? (
            <Text style={{ color: A.danger, fontWeight: '700' }}>Nikt nie wykonuje tego masażu — klienci nie zarezerwują go.</Text>
          ) : null}
        </Card>

        {!isNew ? (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Btn label="Duplikuj" kind="secondary" onPress={duplicate} style={{ flex: 1 }} />
            <Btn label="Usuń" kind="danger" onPress={remove} style={{ flex: 1 }} />
          </View>
        ) : null}
      </ScrollView>
      <BottomBar>
        <Btn label="Anuluj" kind="secondary" onPress={() => router.back()} style={{ flex: 1 }} />
        <Btn label={saving ? 'Zapisuję…' : 'Zapisz'} onPress={save} disabled={saving} style={{ flex: 2 }} />
      </BottomBar>
    </View>
  );
}
