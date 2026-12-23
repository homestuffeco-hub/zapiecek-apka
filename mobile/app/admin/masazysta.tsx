import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { A, as, Btn, Card, Field, Label, OwnerGate, Pill, ToggleRow, BottomBar } from '@/src/admin-ui';
import { catalog, getCatalog, newId, useCatalog, type Therapist } from '@/src/catalog';
import { TimeInput } from '@/src/time-input';
import { confirmAsk, notify } from '@/src/ui';

const COLORS = ['#B5712E', '#557366', '#4F6A8F', '#8F4F6A', '#6A8F4F', '#8F7A4F', '#4F8F8A', '#7A4F8F'];
const WEEK: [number, string][] = [[1, 'Poniedziałek'], [2, 'Wtorek'], [3, 'Środa'], [4, 'Czwartek'], [5, 'Piątek'], [6, 'Sobota'], [0, 'Niedziela']];
const toMin = (s: string) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };

const blank = (): Therapist => ({
  id: newId('t'), name: '', bio: '', external: true, active: true, allServices: true, serviceIds: [],
  color: COLORS[getCatalog().therapists.length % COLORS.length],
});

export default function AdminTherapistEditScreen() {
  return <OwnerGate title="Masażysta"><AdminTherapistEdit /></OwnerGate>;
}

function AdminTherapistEdit() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const cat = useCatalog();
  const person = cat.therapists.find((x) => x.id === id);
  const isNew = !person;
  // Tylko pola ruszone na tym ekranie. Reszta idzie za katalogiem, bo zmieniają ją też „Profil”, „Masaże i ceny” i sam masażysta.
  const [edits, setEdits] = useState<Partial<Therapist>>({});
  const [empty] = useState(blank);
  const t: Therapist = { ...(person ?? empty), ...edits };
  const set = (patch: Partial<Therapist>) => setEdits((x) => ({ ...x, ...patch }));
  const services = cat.services.filter((s) => !s.archived && !s.providerId); // własne masaże masażysta ma w swoim cenniku
  const categories = [...cat.categories].sort((a, b) => a.sort - b.sort);

  const setDay = (d: number, v: [string, string] | null) => set({ hours: { ...(t.hours ?? {}), [d]: v } });
  const toggleService = (sid: string, on: boolean) => {
    const cur = t.allServices ? services.map((s) => s.id) : t.serviceIds;
    const next = on ? Array.from(new Set([...cur, sid])) : cur.filter((x) => x !== sid);
    const all = services.every((s) => next.includes(s.id));
    set({ allServices: all, serviceIds: all ? [] : next });
  };

  const [saving, setSaving] = useState(false);
  const [account, setAccount] = useState(t.accountEmail ?? '');
  const [linking, setLinking] = useState(false);
  const link = async (email: string) => {
    setLinking(true);
    try {
      const r = await catalog.linkTherapistAccount(t.id, email);
      setAccount(email.trim());
      notify(r === 'linked' ? 'Konto powiązane' : 'Konto odłączone',
        r === 'linked' ? `${t.name} po zalogowaniu zobaczy swój grafik i otworzy w nim dyżury.` : `${t.name} nie ma już dostępu do grafiku.`);
    } catch (e) {
      notify('Nie udało się powiązać konta', (e as Error).message);
    } finally {
      setLinking(false);
    }
  };
  const setSelf = async (on: boolean) => { // zapisuje się od razu, osobną funkcją
    set({ selfManage: on });
    try { await catalog.setTherapistSelf(t.id, on); } catch (e) { notify('Nie udało się zapisać', (e as Error).message); }
    setEdits(({ selfManage: _, ...rest }) => rest);
  };
  const save = async () => {
    if (!t.name.trim()) return notify('Wpisz imię masażysty.');
    if (!t.external) {
      const bad = Object.values(t.hours ?? {}).some((h) => h && toMin(h[1]) <= toMin(h[0]));
      if (bad) return notify('Popraw godziny', 'Koniec pracy musi być po początku.');
    }
    if (!t.allServices && !t.serviceIds.length) return notify('Zaznacz masaże', 'Wybierz przynajmniej jeden masaż albo włącz „Wszystkie masaże”.');
    setSaving(true);
    try {
      if (id === 'new') await catalog.saveTherapist(t);
      else await catalog.editTherapist(id, edits);
      router.back();
    } catch (e) {
      notify('Nie udało się zapisać', (e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: isNew ? 'Nowy masażysta' : t.name || 'Masażysta', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <Card>
          <Field label="Imię" hint="Tak zobaczy klient przy rezerwacji" max={40} value={t.name} onChangeText={(name) => set({ name })} placeholder="np. Ania" autoFocus={isNew} />
          <Field label="Krótko o sobie" hint="Opcjonalnie: specjalizacja, doświadczenie" max={200} value={t.bio} onChangeText={(bio) => set({ bio })} multiline />
          <Label>Kolor w kalendarzu</Label>
          <View style={as.wrap}>
            {COLORS.map((c) => (
              <Pressable key={c} accessibilityRole="button" accessibilityLabel={`Kolor ${c}`} accessibilityState={{ selected: t.color === c }} onPress={() => set({ color: c })}
                style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: c, borderWidth: t.color === c ? 3 : 0, borderColor: A.text }} />
            ))}
          </View>
          <ToggleRow label="Przyjmuje klientów" hint="Wyłącz na czas dłuższej nieobecności albo gdy już nie pracuje" value={t.active} onChange={(active) => set({ active })} />
        </Card>

        <Card>
          <Label>Jak pracuje</Label>
          <View style={as.wrap}>
            <Pill label="Na etacie — stałe godziny" selected={!t.external} onPress={() => set({ external: false, hours: t.hours ?? { 1: ['10:00', '18:00'], 2: ['10:00', '18:00'], 3: ['10:00', '18:00'], 4: ['10:00', '18:00'], 5: ['10:00', '18:00'] } })} />
            <Pill label="Dochodzi — sam otwiera grafik" selected={t.external} onPress={() => set({ external: true })} />
          </View>
          {t.external ? (
            <Text style={as.hint}>Dni i godziny wpisuje sam w aplikacji: Konto → Mój grafik. Klienci widzą tylko otwarte dyżury.</Text>
          ) : WEEK.map(([d, label]) => {
            const h = t.hours?.[d] ?? null;
            return (
              <View key={d} style={{ gap: 6, borderTopWidth: 1, borderColor: A.line, paddingTop: 8 }}>
                <ToggleRow label={label} hint={h ? `${h[0]}–${h[1]}` : 'wolne'} value={!!h} onChange={(on) => setDay(d, on ? ['10:00', '18:00'] : null)} />
                {h ? (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16 }}>
                    <View style={{ gap: 2 }}><Text style={as.hint}>od</Text>
                      <TimeInput value={h[0]} label={`${label} od`} inputStyle={as.input} onChange={(v) => setDay(d, [v, h[1]])} /></View>
                    <View style={{ gap: 2 }}><Text style={as.hint}>do</Text>
                      <TimeInput value={h[1]} label={`${label} do`} inputStyle={as.input} onChange={(v) => setDay(d, [h[0], v])} /></View>
                  </View>
                ) : null}
              </View>
            );
          })}
        </Card>

        <Card>
          <ToggleRow label="Wszystkie masaże" hint="Nowe masaże też będzie robić automatycznie" value={t.allServices}
            onChange={(v) => set({ allServices: v, serviceIds: v ? [] : services.map((s) => s.id) })} />
          {!t.allServices ? [...categories, { id: null as string | null, name: 'Bez kategorii', sort: 99 }].map((c) => {
            const items = services.filter((s) => s.categoryId === c.id);
            if (!items.length) return null;
            return (
              <View key={c.id ?? 'none'} style={{ gap: 2 }}>
                <Text style={[as.hint, { fontWeight: '700', marginTop: 6 }]}>{c.name.toUpperCase()}</Text>
                {items.map((s) => <ToggleRow key={s.id} label={s.name} value={t.serviceIds.includes(s.id)} onChange={(v) => toggleService(s.id, v)} />)}
              </View>
            );
          }) : null}
        </Card>

        {!isNew ? (
          <Card>
            <Label hint="Zdjęcie, zdjęcie w tle, opis „o mnie” i kolor. Masażysta z kontem zmienia to sam w swoim panelu.">Profil dla klientów</Label>
            <Btn label="Otwórz profil" kind="secondary" onPress={() => router.push({ pathname: '/profil', params: { id: t.id } })} />
            <Btn label="Masaże i ceny tej osoby" kind="secondary" onPress={() => router.push({ pathname: '/cennik', params: { id: t.id } })} />
            <Btn label="Ceny wg dnia" kind="secondary" accessibilityLabel={`Ceny wg dnia: ${t.name}`} onPress={() => router.push({ pathname: '/ceny-dni', params: { id: t.id } })} />
            <Btn label="Przerwy tej osoby" kind="secondary" onPress={() => router.push({ pathname: '/przerwy', params: { id: t.id } })} />
            <Btn label="Wolne i limity tej osoby" kind="secondary" accessibilityLabel={`Wolne i limity: ${t.name}`} onPress={() => router.push({ pathname: '/wolne', params: { id: t.id } })} />
            <Btn label="Klienci i notatki" kind="secondary" accessibilityLabel={`Klienci i notatki: ${t.name}`} onPress={() => router.push({ pathname: '/moi-klienci', params: { id: t.id } })} />
            <Btn label="Wiadomości do klientów" kind="secondary" accessibilityLabel={`Wiadomości do klientów: ${t.name}`} onPress={() => router.push({ pathname: '/moje-wiadomosci', params: { id: t.id } })} />
            {cat.therapists.find((x) => x.id === t.id)?.active ? ( // grafik pokazuje tylko osoby, które przyjmują klientów
              <Btn label="Grafik tej osoby" kind="secondary" accessibilityLabel={`Grafik dyżurów: ${t.name}`}
                onPress={() => router.push({ pathname: '/grafik', params: { id: t.id } })} />
            ) : null}
            <ToggleRow label="Sam zarządza swoją ofertą" hint="Dodaje własne masaże, opisy i czasy bez pytania. Ty i tak możesz wszystko poprawić." value={t.selfManage !== false}
              onChange={setSelf} />
            <Btn label="Bony tej osoby" kind="secondary" accessibilityLabel={`Bony: ${t.name}`} onPress={() => router.push({ pathname: '/moje-bony', params: { id: t.id } })} />
            <Btn label="Program dukatów tej osoby" kind="secondary" onPress={() => router.push({ pathname: '/moje-dukaty', params: { id: t.id } })} />
          </Card>
        ) : null}

        {!isNew ? (
          <Card>
            <Label hint="Masażysta loguje się w aplikacji tak jak klienci (Facebook, Google, numer telefonu albo e-mail). Wpisz tu e-mail jego konta albo numer telefonu, jeśli wchodzi numerem telefonu. Konto z e-mailem i hasłem musi najpierw raz wejść przez Google na ten sam adres. Po powiązaniu i zalogowaniu ma swój Panel.">
              Konto do logowania
            </Label>
            <Field label="E-mail albo telefon" value={account} onChangeText={setAccount} placeholder="np. darek@gmail.com albo 600 100 200"
              autoCapitalize="none" />
            <Text style={as.hint}>{t.accountEmail ? `Powiązane z: ${t.accountEmail}` : 'Nie powiązano jeszcze żadnego konta.'}</Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Btn label={linking ? 'Zapisuję…' : 'Powiąż konto'} disabled={linking || !account.trim()} onPress={() => link(account)} style={{ flex: 2 }} />
              {t.accountEmail ? <Btn label="Odłącz" kind="secondary" disabled={linking} onPress={() => link('')} style={{ flex: 1 }} /> : null}
            </View>
          </Card>
        ) : null}

        {!isNew ? (
          <Btn label="Usuń masażystę" kind="danger" onPress={() => confirmAsk('Usunąć masażystę?',
            `${t.name} zniknie z listy. To konto straci dostęp do grafiku i klientów, a kalendarz Google się odłączy. Na czas przerwy lepiej wyłączyć „Przyjmuje klientów”.`, 'Usuń',
            async () => {
              try {
                const r = await catalog.removeTherapist(t.id);
                if (r === 'deactivated') notify('Wyłączono', `${t.name} ma historię wizyt, więc zostaje na liście, ale bez dostępu do grafiku i klientów. Żeby to przywrócić, wpisz w edycji adres konta jeszcze raz.`);
                router.back();
              } catch (e) {
                notify('Nie udało się usunąć', (e as Error).message);
              }
            })} />
        ) : null}
      </ScrollView>
      <BottomBar>
        <Btn label="Anuluj" kind="secondary" onPress={() => router.back()} style={{ flex: 1 }} />
        <Btn label={saving ? 'Zapisuję…' : 'Zapisz'} onPress={save} disabled={saving} style={{ flex: 2 }} />
      </BottomBar>
    </View>
  );
}
