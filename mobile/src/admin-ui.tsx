// Elementy Panelu właściciela: jasne, duże, czytelne — do szybkiej edycji kciukiem.
import { router, Stack } from 'expo-router';
import { Children, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View, type TextInputProps, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { deskMay, type DeskRight } from './desk';
import { moneyFromText, numberFromText } from './number-text';
import { accountMissing, refreshRole, retry, useSession } from './session';
import { notify } from './ui';

export const A = {
  bg: '#F6F1EA', card: '#FFFFFF', text: '#1C1714', muted: '#6B5A4C', line: '#E6DCCF',
  accent: '#9A5F24', accentSoft: '#F3E6D6', danger: '#B3261E', ok: '#2E6B4E',
};

export function Card({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  return <View style={[as.card, style]}>{children}</View>;
}

/** Kafelki w siatce, która sama dobiera liczbę kolumn do szerokości ekranu i wielkości czcionki w telefonie.
 *  `min` — najmniejsza szerokość kafelka przy zwykłej czcionce; przy powiększonej rośnie razem z nią,
 *  więc słowa („Powiadomienia”, „lojalnościowy”) nie łamią się w pół — zamiast tego jest mniej kolumn.
 *  `maxScale` — do liczenia kolumn bierze najwyżej taki mnożnik czcionki (sam tekst rośnie dalej);
 *  Panel właściciela: dwie kolumny także przy dużej czcionce (uwaga Pawła nr 35). */
export function TileGrid({ children, min = 150, max = 4, maxScale = 99 }: { children: React.ReactNode; min?: number; max?: number; maxScale?: number }) {
  const { fontScale } = useWindowDimensions();
  const [width, setWidth] = useState(0);
  const gap = 8;
  const need = min * Math.min(maxScale, Math.max(1, fontScale || 1));
  const cols = width ? Math.max(1, Math.min(max, Math.floor((width + gap) / (need + gap)))) : 2;
  const items = Children.toArray(children);
  // ostatni, niepełny rząd rozciąga się na całą szerokość (bez pustej dziury po prawej)
  const rest = items.length % cols;
  const size = (n: number) => Math.floor((width - gap * (n - 1)) / n);
  return (
    <View onLayout={(e) => setWidth(Math.floor(e.nativeEvent.layout.width))} style={{ flexDirection: 'row', flexWrap: 'wrap', gap }}>
      {items.map((child, i) => (
        <View key={i} style={width ? { width: size(rest && i >= items.length - rest ? rest : cols) } : { flexBasis: '45%', flexGrow: 1 }}>{child}</View>
      ))}
    </View>
  );
}

export function Label({ children, hint }: { children: React.ReactNode; hint?: string }) {
  return (
    <View style={{ gap: 2 }}>
      <Text style={as.label}>{children}</Text>
      {hint ? <Text style={as.hint}>{hint}</Text> : null}
    </View>
  );
}

/** `count` — own length for the counter, when the limit is not checked with value.length. */
export function Field({ label, hint, max, value, count = value.length, ...rest }: TextInputProps & { label: string; hint?: string; max?: number; value: string; count?: number }) {
  const over = max != null && count > max;
  return (
    <View style={{ gap: 6 }}>
      {/* the label block shrinks and wraps (flex: 1), the counter never does — a long hint used to push "x/200" past the card edge */}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', gap: 10 }}>
        <View style={{ flex: 1 }}><Label hint={hint}>{label}</Label></View>
        {max ? <Text style={[as.hint, { flexShrink: 0 }, over && { color: A.danger, fontWeight: '700' }]}>{count}/{max}</Text> : null}
      </View>
      <TextInput value={value} placeholderTextColor="#A99A8C" accessibilityLabel={label}
        style={[as.input, rest.multiline && { minHeight: 96, textAlignVertical: 'top' }, over && { borderColor: A.danger }]} {...rest} />
    </View>
  );
}

export function ToggleRow({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <Pressable onPress={() => onChange(!value)} accessibilityRole="switch" accessibilityState={{ checked: value }} aria-checked={value} accessibilityLabel={label}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 }}>
      <View style={{ flex: 1 }}><Label hint={hint}>{label}</Label></View>
      {/* sam wygląd przełącznika — dotyka się całego wiersza (przełącznik w przycisku myli czytnik ekranu) */}
      <SwitchLook value={value} />
    </Pressable>
  );
}

function SwitchLook({ value }: { value: boolean }) {
  return (
    <View style={{ width: 44, height: 26, borderRadius: 13, padding: 3, backgroundColor: value ? A.accent : A.line, alignItems: value ? 'flex-end' : 'flex-start' }}>
      <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: '#fff' }} />
    </View>
  );
}

// Przełącznik w kolorach marki (na web RN potrzebuje osobnych propsów kolorów).
export function AdminSwitch({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label: string }) {
  // pole dotyku 48×48 (systemowy Switch na Androidzie ok. 40×20), rola „przełącznik” dla czytnika ekranu
  return (
    <Pressable accessibilityRole="switch" accessibilityState={{ checked: value }} aria-checked={value} accessibilityLabel={label} onPress={() => onChange(!value)}
      style={{ minWidth: 52, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}>
      <SwitchLook value={value} />
    </Pressable>
  );
}

export function Pill({ label, selected, onPress, tone, disabled, accessibilityLabel }: {
  label: string; selected?: boolean; onPress?: () => void; tone?: 'danger'; disabled?: boolean; accessibilityLabel?: string;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityState={{ selected, disabled }} onPress={onPress} disabled={disabled}
      style={[{ minHeight: 48, justifyContent: 'center' }, disabled && { opacity: 0.6 }]}>
      <View style={[as.pill, selected && { backgroundColor: A.accent, borderColor: A.accent }, tone === 'danger' && { borderColor: A.danger }]}>
        <Text style={[as.pillText, selected && { color: '#fff' }, tone === 'danger' && { color: A.danger }]}>{label}</Text>
      </View>
    </Pressable>
  );
}

export function Btn({ label, onPress, kind = 'primary', style, disabled, accessibilityLabel }: {
  label: string; onPress?: () => void; kind?: 'primary' | 'secondary' | 'danger' | 'link'; style?: ViewStyle; disabled?: boolean; accessibilityLabel?: string;
}) {
  const bg = kind === 'primary' ? A.accent : kind === 'secondary' ? A.card : 'transparent';
  const color = kind === 'primary' ? '#fff' : kind === 'danger' ? A.danger : A.accent;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onPress} disabled={disabled}
      style={({ pressed }) => [as.btn, { backgroundColor: bg }, kind === 'secondary' && { borderWidth: 1, borderColor: A.line },
        kind === 'link' && { minHeight: 48, minWidth: 48, paddingHorizontal: 4 }, (pressed || disabled) && { opacity: 0.6 }, style]}>
      <Text style={{ color, fontSize: 15, fontWeight: '700' }}>{label}</Text>
    </Pressable>
  );
}

// Pole liczbowe bez sztucznych limitów (właściciel wpisuje, ile chce): przecinek albo kropka, `integer` zaokrągla do całych.
// `optional`: puste pole = null (np. „bez limitu”). Bez tego puste pole wraca do liczby sprzed pisania, a przy `emptyAs` znaczy tę liczbę
// (dopłata: 0). Liczbę, która się wtedy zapisze, widać w pustym polu na szaro.
// Tekst, którego nie da się odczytać („1.200” to nie 1,20 zł), też zostawia liczbę sprzed pisania i pole od razu o tym mówi.
// `fraction`: dowolny ułamek, np. 0,125 dukata za złotówkę; bez tego najwyżej grosze.
type NumberFieldProps = { label: string; hint?: string; suffix?: string; integer?: boolean; fraction?: boolean } & (
  { optional?: false; emptyAs?: number; value: number; onChange: (n: number) => void } | { optional: true; value: number | null; onChange: (n: number | null) => void });
export function NumberField({ label, hint, suffix, integer, fraction, ...p }: NumberFieldProps) {
  const show = (n: number | null) => (n == null ? '' : String(n).replace('.', ','));
  const read = (t: string) => { const n = fraction ? numberFromText(t) : moneyFromText(t); return n != null && integer ? Math.round(n) : n; };
  const [text, setText] = useState(show(p.value));
  const before = useRef(p.value);
  const typed = useRef(p.value); // liczba wysłana przez pisanie w tym polu
  // Wartość zmieniona z zewnątrz (np. „Przywróć zalecane”): pokaż ją. Tego, co ktoś właśnie pisze, nie podmieniamy: z „12,5” zrobiłoby się „13”,
  // a następna cyfra dałaby „130”; skasowana cena nie dałaby się wpisać od nowa. Zapisaną liczbę widać po wyjściu z pola.
  useEffect(() => { if (p.value !== typed.current) { typed.current = p.value; setText(show(p.value)); } // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.value]);
  const type = (t: string) => {
    const clean = t.replace(/[^\d.,]/g, ''), n = read(clean);
    setText(clean);
    if (p.optional) { const next = Number.isNaN(n) ? before.current : n; typed.current = next; p.onChange(next); return; }
    const next = n == null && p.emptyAs != null ? p.emptyAs : n == null || Number.isNaN(n) ? before.current : n;
    if (next != null) { typed.current = next; p.onChange(next); }
  };
  const unread = text !== show(p.value) && Number.isNaN(read(text));
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <View style={{ flex: 1 }}>
        <Label hint={hint}>{label}</Label>
        {unread ? <Text accessibilityLiveRegion="polite" style={[as.hint, { color: A.danger }]}>{`Nie rozumiem tej liczby. ${p.value == null ? 'Zostaje puste.' : `Zostaje ${show(p.value)}.`}`}</Text> : null}
      </View>
      <TextInput value={text} accessibilityLabel={label} keyboardType={integer ? 'number-pad' : 'decimal-pad'} placeholder={show(p.value)} placeholderTextColor="#A99A8C"
        onFocus={() => { before.current = p.value; }} onChangeText={type} onBlur={() => setText(show(p.value))} style={[as.input, { width: 110, textAlign: 'right' }]} />
      {suffix ? <Text style={as.body}>{suffix}</Text> : null}
    </View>
  );
}

export function Stepper({ value, onChange, step, min, max, format, compact, label }: {
  value: number; onChange: (v: number) => void; step: number; min: number; max: number; format: (v: number) => string;
  compact?: boolean; label?: string;
}) {
  // compact: visual box 38×40 so the row fits next to its label, but the touch area stays 48×48 (hitSlop) like every other control
  const box = compact ? { width: 38, height: 40 } : null;
  const slop = compact ? { top: 4, bottom: 4, left: 5, right: 5 } : undefined;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: compact ? 4 : 6 }}>
      <Pressable accessibilityRole="button" accessibilityLabel={label ? `${label}: mniej` : 'mniej'} hitSlop={slop} onPress={() => onChange(Math.max(min, value - step))} style={[as.step, box]}><Text style={as.stepText}>−</Text></Pressable>
      <Text style={{ minWidth: compact ? 50 : 64, textAlign: 'center', fontSize: compact ? 15 : 16, fontWeight: '800', color: A.text }}>{format(value)}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={label ? `${label}: więcej` : 'więcej'} hitSlop={slop} onPress={() => onChange(Math.min(max, value + step))} style={[as.step, box]}><Text style={as.stepText}>+</Text></Pressable>
    </View>
  );
}

// Wiersz „etykieta po lewej, przycisk/licznik po prawej” — etykieta zawija się, licznik zawsze mieści się na ekranie.
export function Row({ children, right }: { children: React.ReactNode; right: React.ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <View style={{ flex: 1 }}>{children}</View>
      {right}
    </View>
  );
}

export const as = StyleSheet.create({
  screen: { flex: 1, backgroundColor: A.bg },
  // dół: miejsce na pasek z przyciskami (BottomBar) + systemowy pasek telefonu
  content: { padding: 16, gap: 14, paddingBottom: 160 },
  card: { backgroundColor: A.card, borderRadius: 16, padding: 14, gap: 12, borderWidth: 1, borderColor: A.line },
  h1: { fontSize: 22, fontWeight: '800', color: A.text },
  h2: { fontSize: 16, fontWeight: '800', color: A.text },
  label: { fontSize: 14, fontWeight: '700', color: A.text },
  hint: { fontSize: 12, color: A.muted },
  body: { fontSize: 15, color: A.text },
  input: { minHeight: 48, borderWidth: 1, borderColor: A.line, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, color: A.text, backgroundColor: '#FFFDFB' },
  pill: { minHeight: 38, paddingHorizontal: 14, borderRadius: 19, borderWidth: 1, borderColor: A.line, justifyContent: 'center', backgroundColor: A.card },
  pillText: { fontSize: 14, fontWeight: '600', color: A.text },
  btn: { minHeight: 50, borderRadius: 14, paddingHorizontal: 18, paddingVertical: 10, alignItems: 'center', justifyContent: 'center' },
  step: { width: 48, height: 48, borderRadius: 12, borderWidth: 1, borderColor: A.line, alignItems: 'center', justifyContent: 'center', backgroundColor: A.card },
  stepText: { fontSize: 20, fontWeight: '700', color: A.text },
  // tło pełne: przez półprzezroczyste prześwitywała lista pod przyciskiem
  bottomBar: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: 16, paddingBottom: 24, backgroundColor: A.bg, borderTopWidth: 1, borderColor: A.line, flexDirection: 'row', gap: 10 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  // strzałki ▲▼ (kolejność na liście): szerokie pole dotyku
  arrow: { minWidth: 48, minHeight: 40, alignItems: 'center', justifyContent: 'center' },
});

// Dolny pasek z przyciskami (Zapisz / Anuluj / + Dodaj). Na Androidzie z przyciskami nawigacji i na iPhone z kreską
// na dole odsuwa się od systemowego paska — wcześniej „Zapisz” wchodził pod przyciski telefonu.
export function BottomBar({ children }: { children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  return <View style={[as.bottomBar, { paddingBottom: Math.max(24, insets.bottom + 12) }]}>{children}</View>;
}

// Akcja bez czekania na wynik (przełączniki, strzałki): błąd z bazy pokazujemy po ludzku.
export function act(p: Promise<unknown>) {
  p.catch((e) => notify('Nie udało się', (e as Error)?.message ?? String(e)));
}

// Zamiast „Zaloguj się”, gdy logowanie jest, a konta nie dało się wczytać (session.ts → accountMissing).
export function NoConnection() {
  const { error } = useSession();
  const [retrying, setRetrying] = useState(false);
  if (retrying || !error) return <Text style={as.hint}>Wczytuję…</Text>;
  return (
    <Card>
      <Text style={as.h2}>Brak połączenia</Text>
      <Text style={as.body}>{error}</Text>
      <Btn label="Spróbuj ponownie" onPress={() => { setRetrying(true); retry().finally(() => setRetrying(false)); }} />
    </Card>
  );
}

// Panel tylko dla właściciela. W aplikacji: konto z rolą właściciela; w podglądzie i trybie przykładowym — zawsze.
export function OwnerGate({ children, title }: { children: React.ReactNode; title: string }) {
  return <Gate title={title} allowed={(s) => s.isOwner}>{children}</Gate>;
}

// Ekran właściciela, z którego korzysta też Recepcja / Menedżer (0094). `need` = działa tylko z tym przełącznikiem.
// Lista tych ekranów jest zamknięta: tests/desk.test.mjs pilnuje, żeby każdy inny ekran Panelu miał OwnerGate.
export function DeskGate({ children, title, need }: { children: React.ReactNode; title: string; need?: DeskRight }) {
  useEffect(() => { refreshRole(); }, []); // odebrana rola albo wyłączony przełącznik zamyka też już otwartą aplikację
  // klucz: po zmianie przełącznika ekran wczytuje dane od nowa, już według nowych uprawnień
  return <Gate key={JSON.stringify(useSession().desk)} title={title} allowed={(s) => (need ? deskMay(s, need) : s.isOwner || !!s.desk)}>{children}</Gate>;
}

function Gate({ children, title, allowed }: { children: React.ReactNode; title: string; allowed: (s: ReturnType<typeof useSession>) => boolean }) {
  const s = useSession();
  const header = <Stack.Screen options={{ title, headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />;
  if (!s.ready) return <View style={[as.screen, as.content]}>{header}<Text style={as.hint}>Wczytuję…</Text></View>;
  if (allowed(s)) return <>{children}</>;
  if (accountMissing(s)) return <View style={[as.screen, as.content]}>{header}<NoConnection /></View>;
  return (
    <View style={[as.screen, as.content]}>
      {header}
      <Card>
        <Text style={as.h2}>Tylko dla właściciela</Text>
        <Text style={as.body}>{s.desk ? 'Ta część Panelu jest poza rolą Recepcja / Menedżer. Jeśli jej potrzebujesz, porozmawiaj z właścicielem.'
          : s.me ? 'To konto nie ma uprawnień właściciela.' : 'Zaloguj się kontem właściciela, żeby zarządzać ofertą.'}</Text>
        {s.desk ? <Btn label="Wróć do Panelu" onPress={() => router.replace('/panel')} /> : <Btn label="Przejdź do konta" onPress={() => router.push('/konto')} />}
      </Card>
    </View>
  );
}

// Pasek trybu: skąd pochodzą dane.
export function ModeBadge() {
  const s = useSession();
  const label = s.mode === 'live' ? 'Na żywo — baza Supabase' : s.mode === 'preview' ? 'Podgląd na żywo — Twoja baza przez connector' : 'Dane przykładowe (bez połączenia z bazą)';
  const color = s.mode === 'demo' ? A.muted : A.ok;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />
      <Text style={[as.hint, { color }]}>{label}</Text>
    </View>
  );
}
