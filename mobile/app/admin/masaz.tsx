import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { A, act, as, Btn, Card, Label, OwnerGate, ToggleRow, BottomBar } from '@/src/admin-ui';
import { catalog, getCatalog, therapistDoes, useCatalog, validateService, type Service } from '@/src/catalog';
import { blankService, ServiceForm } from '@/src/service-form';
import { confirmAsk, notify } from '@/src/ui';

export default function AdminServiceEditScreen() {
  return <OwnerGate title="Masaż"><AdminServiceEdit /></OwnerGate>;
}

function AdminServiceEdit() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const cat = useCatalog();
  const isNew = id === 'new' || !cat.services.some((s) => s.id === id);
  const [s, setS] = useState<Service>(() => {
    const found = structuredClone(getCatalog().services.find((x) => x.id === id));
    // czasy dodane przez masażystów do wspólnego masażu zmienia się w ich cennikach — baza ich stąd nie rusza
    return found ? { ...found, variants: found.variants.filter((v) => !v.providerId) } : blankService(getCatalog().categories[0]?.id ?? null);
  });
  const author = s.providerId ? cat.therapists.find((x) => x.id === s.providerId) ?? null : null;
  const extra = cat.services.find((x) => x.id === id)?.variants.filter((v) => v.providerId) ?? [];
  const [uploading, setUploading] = useState(false);
  const set = (patch: Partial<Service>) => setS((x) => ({ ...x, ...patch }));

  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (uploading) return notify('Zdjęcie jeszcze się wysyła', 'Zapisz za chwilę.');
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
        {author ? <Text style={as.hint}>To własny masaż: {author.name}. Rezerwuje się go tylko u tej osoby.</Text> : null}
        <ServiceForm s={s} set={set} isNew={isNew} onBusy={setUploading}>
          <Btn label="Zarządzaj kategoriami" kind="link" onPress={() => router.push('/admin/kategorie')} />
        </ServiceForm>
        {extra.length ? <Text style={as.hint}>Czasy dodane przez masażystów (zmieniasz je w cenniku tej osoby): {extra.map((v) => `${v.minutes} min · ${cat.therapists.find((x) => x.id === v.providerId)?.name ?? ''}`).join(', ')}.</Text> : null}

        {!s.providerId ? (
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
        ) : null}

        {!isNew ? (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Btn label="Duplikuj" kind="secondary" onPress={duplicate} style={{ flex: 1 }} />
            <Btn label="Usuń" kind="danger" onPress={remove} style={{ flex: 1 }} />
          </View>
        ) : null}
      </ScrollView>
      <BottomBar>
        <Btn label="Anuluj" kind="secondary" onPress={() => router.back()} style={{ flex: 1 }} />
        <Btn label={saving ? 'Zapisuję…' : uploading ? 'Wysyłam zdjęcie…' : 'Zapisz'} onPress={save} disabled={saving || uploading} style={{ flex: 2 }} />
      </BottomBar>
    </View>
  );
}
