// Formularz masażu — ten sam u właściciela (Panel → Masaże) i u masażysty („Dodaj swój masaż”, 0058).
import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { A, as, Btn, Card, Field, Label, Pill, ToggleRow } from './admin-ui';
import { BY_PHONE_HINT, usesDevice } from './booking-terms';
import { BADGES, newId, useCatalog, type Service } from './catalog';
import { ServiceCard } from './components';
import { moneyFromText } from './number-text';
import { PhotoEditor } from './photo-editor';
import { C } from './theme';
import { MinutesInput } from './time-input';

export const blankService = (categoryId: string | null): Service => ({
  id: newId('s'), categoryId, name: '', short: '', description: '', badge: null, visible: true, photos: [],
  variants: [{ id: newId('v'), minutes: 60, price: null }],
});

export function ServiceForm({ s, set, isNew, onBusy, upload, children }: {
  s: Service; set: (patch: Partial<Service>) => void; isNew: boolean; onBusy: (busy: boolean) => void;
  upload?: () => Promise<string | null>; // masażysta wysyła zdjęcia do własnego folderu
  children?: React.ReactNode; // np. zarządzanie kategoriami (tylko właściciel)
}) {
  const cat = useCatalog();
  const [priceText, setPriceText] = useState<Record<string, string>>(() => Object.fromEntries(s.variants.map((v) => [v.id, v.price == null ? '' : String(v.price).replace('.', ',')])));
  const setVariant = (vid: string, patch: Partial<Service['variants'][number]>) =>
    set({ variants: s.variants.map((v) => (v.id === vid ? { ...v, ...patch } : v)) });
  return (
    <>
      <View style={{ backgroundColor: C.bg, borderRadius: 16, padding: 12, gap: 6 }}>
        <Text style={{ color: C.muted, fontSize: 12, fontWeight: '700' }}>TAK ZOBACZY KLIENT</Text>
        <ServiceCard s={{ ...s, variants: s.variants.map((v) => (Number.isNaN(v.price) ? { ...v, price: null } : v)) }} />
      </View>

      <Card>
        <Field label="Nazwa" max={60} value={s.name} onChangeText={(name) => set({ name })} placeholder="np. Masaż relaksacyjny" autoFocus={isNew} />
        <Field label="Krótki opis" hint="Jedno zdanie widoczne na liście" max={120} value={s.short} onChangeText={(short) => set({ short })} placeholder="np. Całe ciało, spokojne tempo, ciepły olej" />
        <Field label="Pełny opis" hint="Klient zobaczy go po wybraniu masażu" max={4000} value={s.description} onChangeText={(description) => set({ description })} multiline placeholder="Dla kogo, jak wygląda, czego się spodziewać…" />
        {usesDevice(`${s.name} ${s.short} ${s.description}`) ? <Text style={as.hint}>{BY_PHONE_HINT}</Text> : null}
      </Card>

      <Card>
        <Label hint="Wpisz dowolny czas, od 5 do 480 minut. Ten sam masaż może mieć kilka czasów, każdy z własną ceną">Czas i cena</Label>
        {s.variants.map((v) => (
          <View key={v.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <MinutesInput value={v.minutes} label="Czas masażu" inputStyle={as.input} textStyle={as.body} onChange={(minutes) => setVariant(v.id, { minutes })} />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1, minWidth: 130 }}>
              <TextInput value={priceText[v.id] ?? ''} keyboardType="decimal-pad" placeholder="cena" placeholderTextColor="#A99A8C"
                accessibilityLabel={`Cena za ${v.minutes} minut`}
                onChangeText={(t) => {
                  const clean = t.replace(/[^\d.,\s]/g, '');
                  setPriceText((p) => ({ ...p, [v.id]: clean }));
                  setVariant(v.id, { price: moneyFromText(clean) }); // nieczytelna kwota = NaN: validateService nie pozwoli jej zapisać
                }}
                style={[as.input, { flex: 1, minWidth: 0 }]} />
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
          set({ variants: [...s.variants, { id: newId('v'), minutes: Math.min(480, (last?.minutes ?? 30) + 30), price: null }] });
        }} />
        <Text style={as.hint}>Puste pole ceny = klient zobaczy „cena do ustalenia”.</Text>
      </Card>

      <PhotoEditor photos={s.photos ?? []} onChange={(photos) => set({ photos })} folder="masaze" label="Zdjęcia masażu" onBusy={onBusy} upload={upload} />

      <Card>
        <Label>Kategoria</Label>
        <View style={as.wrap}>
          {[...cat.categories].sort((a, b) => a.sort - b.sort).map((c) => (
            <Pill key={c.id} label={c.name} selected={s.categoryId === c.id} onPress={() => set({ categoryId: c.id })} />
          ))}
          <Pill label="Bez kategorii" selected={s.categoryId === null} onPress={() => set({ categoryId: null })} />
        </View>
        {children}
      </Card>

      <Card>
        <Label hint="Wyróżnia masaż na liście u klienta">Oznaczenie</Label>
        <View style={as.wrap}>
          <Pill label="Brak" selected={!s.badge} onPress={() => set({ badge: null })} />
          {BADGES.map((b) => <Pill key={b.id} label={b.label} selected={s.badge === b.id} onPress={() => set({ badge: b.id })} />)}
        </View>
        {s.badge === 'promo' ? <Text style={as.hint}>Obniżasz cenę? Dodaj promocję w zakładce Promocje: tam wpiszesz najniższą cenę z 30 dni, którą trzeba pokazać klientowi.</Text> : null}
        <ToggleRow label="Widoczny dla klientów" hint="Wyłącz, żeby schować masaż bez usuwania (np. sezonowy)" value={s.visible !== false} onChange={(v) => set({ visible: v })} />
      </Card>
    </>
  );
}
