// Panel → Marka i logo (0071, edycja na maxa): nazwa obiektu, hasło, własne logo i zdjęcie na Start, tło ramki z logo.
// Logo i zdjęcie zapisują się od razu po wysłaniu (jak zdjęcia w profilu masażysty); nazwa, hasło, tło i przełączniki — przyciskiem „Zapisz”.
import { router, Stack } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Image, ScrollView, Text, View } from 'react-native';
import { A, as, BottomBar, Btn, Card, Field, Label, ModeBadge, OwnerGate, Pill, ToggleRow } from '@/src/admin-ui';
import { BRAND_DEFAULTS, LOGO_BG_LIST, saveConfig, useSavedConfig, type LogoBg } from '@/src/app-config';
import { logoBoxColor } from '@/src/brand-ui';
import { canUpload, mediaUrl, pickAndUploadBrandImage, removeMedia } from '@/src/media';
import { notify } from '@/src/ui';

export default function BrandScreen() {
  return <OwnerGate title="Marka i logo"><BrandAdmin /></OwnerGate>;
}

type Form = { name: string; tagline: string; logoBg: LogoBg; logoOn: boolean; heroOn: boolean };
const fromSaved = (b: { name?: string; tagline?: string; logoBg?: LogoBg; logoOn?: boolean; heroOn?: boolean }): Form => ({
  name: b.name ?? '', tagline: b.tagline ?? '', logoBg: b.logoBg ?? BRAND_DEFAULTS.logoBg, logoOn: b.logoOn ?? BRAND_DEFAULTS.logoOn, heroOn: b.heroOn ?? BRAND_DEFAULTS.heroOn,
});

function BrandAdmin() {
  const { saved, cfg } = useSavedConfig();
  const [form, setForm] = useState<Form>(() => fromSaved(saved.brand));
  const [busy, setBusy] = useState<'save' | 'logo' | 'hero' | null>(null);
  const dirty = useRef(false);
  useEffect(() => { if (!dirty.current) setForm(fromSaved(saved.brand)); }, [saved.brand]);
  const edit = (p: Partial<Form>) => { dirty.current = true; setForm((cur) => ({ ...cur, ...p })); };
  const base = fromSaved(saved.brand);
  const changed = form.name.trim() !== base.name || form.tagline.trim() !== base.tagline || form.logoBg !== base.logoBg || form.logoOn !== base.logoOn || form.heroOn !== base.heroOn;

  const save = async () => {
    if (form.name.trim().length > 60) return notify('Nazwa: najwyżej 60 znaków');
    if (form.tagline.trim().length > 80) return notify('Hasło pod nazwą: najwyżej 80 znaków');
    setBusy('save');
    try {
      await saveConfig('brand', { name: form.name.trim() || null, tagline: form.tagline.trim() || null, logoBg: form.logoBg, logoOn: form.logoOn, heroOn: form.heroOn });
      dirty.current = false;
      notify('Zapisano', 'Klienci zobaczą zmiany przy następnym otwarciu aplikacji.');
    } catch (e) {
      notify('Nie udało się zapisać', (e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  // logo i zdjęcie: wysyłka do kosza „media” (site/marka), od razu zapis w ustawieniach, stary plik sprzątany
  const upload = async (kind: 'logo' | 'hero') => {
    setBusy(kind);
    try {
      const path = await pickAndUploadBrandImage(kind === 'logo' ? 'logo' : 'cover');
      if (!path) return;
      const old = kind === 'logo' ? saved.brand.logoPath : saved.brand.heroPath;
      await saveConfig('brand', kind === 'logo' ? { logoPath: path } : { heroPath: path });
      removeMedia(old);
    } catch (e) {
      notify(kind === 'logo' ? 'Logo' : 'Zdjęcie', (e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const drop = async (kind: 'logo' | 'hero') => {
    const old = kind === 'logo' ? saved.brand.logoPath : saved.brand.heroPath;
    try {
      await saveConfig('brand', kind === 'logo' ? { logoPath: null } : { heroPath: null });
      removeMedia(old);
    } catch (e) {
      notify('Nie udało się', (e as Error).message);
    }
  };

  const logoUri = mediaUrl(cfg.brand.logoPath);
  const heroUri = mediaUrl(cfg.brand.heroPath);
  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: 'Marka i logo', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Text style={as.hint}>Nazwa i hasło pojawiają się tam, gdzie aplikacja mówi o Was (np. na karcie wyłączonej funkcji i przy logo). Ikona aplikacji na telefonie zmienia się tylko z nową wersją w sklepie.</Text>

        <Card>
          <Field label="Nazwa obiektu" placeholder={BRAND_DEFAULTS.name} placeholderTextColor={A.muted} value={form.name} max={60} onChangeText={(name) => edit({ name })} />
          <Field label="Hasło pod nazwą" hint="np. motto albo krótki opis" placeholder={BRAND_DEFAULTS.tagline} placeholderTextColor={A.muted} value={form.tagline} max={80} onChangeText={(tagline) => edit({ tagline })} />
        </Card>

        <Card>
          <ToggleRow label="Logo u góry Startu i przy logowaniu" hint="Wyłączone = ekran zaczyna się od powitania" value={form.logoOn} onChange={(logoOn) => edit({ logoOn })} />
          {form.logoOn ? (
            <>
              <Label hint="Tak wygląda ramka z logo">Podgląd</Label>
              <View style={{ backgroundColor: logoBoxColor(form.logoBg), borderRadius: 18, borderWidth: 1, borderColor: A.line, padding: 14, alignItems: 'center' }}>
                <Image accessibilityIgnoresInvertColors source={logoUri ? { uri: logoUri } : require('../../assets/images/logo-banner.png')} resizeMode="contain" style={{ width: '100%', aspectRatio: 900 / 337 }} />
              </View>
              <Label hint="Krem pasuje do logo mandali; przy własnym logo wybierz tło, na którym wygląda najlepiej">Tło ramki</Label>
              <View style={as.wrap}>
                {LOGO_BG_LIST.map((o) => <Pill key={o.key} label={o.label} selected={form.logoBg === o.key} onPress={() => edit({ logoBg: o.key })} />)}
              </View>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Btn label={busy === 'logo' ? 'Wysyłam…' : logoUri ? 'Zmień własne logo' : 'Wgraj własne logo'} kind="secondary" style={{ flex: 1 }} disabled={!!busy} onPress={() => upload('logo')} />
                {logoUri ? <Btn label="Wróć do logo Zapiecka" kind="secondary" style={{ flex: 1 }} disabled={!!busy} onPress={() => drop('logo')} /> : null}
              </View>
              <Text style={as.hint}>Najlepiej szerokie logo (ok. 900 × 340 px), PNG albo JPG; przy wyborze przytniesz je do szerokiego kadru.</Text>
            </>
          ) : null}
        </Card>

        <Card>
          <ToggleRow label="Zdjęcie na Start pod logo" hint="Np. sauna, ognisko, zespół — klient widzi je zaraz po otwarciu" value={form.heroOn} onChange={(heroOn) => edit({ heroOn })} />
          {form.heroOn ? (
            <>
              {heroUri ? <Image accessibilityIgnoresInvertColors source={{ uri: heroUri }} resizeMode="cover" style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: 14 }} />
                : <Text style={as.hint}>Jeszcze nie ma zdjęcia — Start wygląda jak dotąd, dopóki go nie dodasz.</Text>}
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Btn label={busy === 'hero' ? 'Wysyłam…' : heroUri ? 'Zmień zdjęcie' : 'Dodaj zdjęcie'} kind="secondary" style={{ flex: 1 }} disabled={!!busy} onPress={() => upload('hero')} />
                {heroUri ? <Btn label="Usuń zdjęcie" kind="secondary" style={{ flex: 1 }} disabled={!!busy} onPress={() => drop('hero')} /> : null}
              </View>
            </>
          ) : null}
        </Card>
        {!canUpload() ? <Text style={as.hint}>Logo i zdjęcie wyślesz w aplikacji na telefonie, po zalogowaniu (tu, w podglądzie, wysyłanie plików nie działa).</Text> : null}
      </ScrollView>
      <BottomBar>
        <Btn label="Wróć" kind="secondary" onPress={() => router.back()} style={{ flex: 1 }} />
        <Btn label={busy === 'save' ? 'Zapisuję…' : changed ? 'Zapisz' : 'Zapisane'} onPress={busy || !changed ? undefined : save} disabled={!!busy || !changed} style={{ flex: 2 }} />
      </BottomBar>
    </View>
  );
}
