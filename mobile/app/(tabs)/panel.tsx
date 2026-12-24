import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useFocusEffect, type Href } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { LayoutAnimation, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { A, as, Btn, Card, Field, ModeBadge, NoConnection, TileGrid } from '@/src/admin-ui';
import { routeOn, useConfig } from '@/src/app-config';
import type { DeskRights } from '@/src/desk';
import { applyLayout, deskTiles, EMPTY_LAYOUT, filterTiles, groupTiles, isDefaultLayout, isOpen, moveTile, ownerTiles, PANEL_LAYOUT_KEY, PANEL_STORE_KEY, parseLayout, parseSaved, togglePin, waitingLabel, type GroupId, type OpenState, type PanelLayout, type PanelTile } from '@/src/panel-layout';
import { accountMissing, refreshRole, useSession } from '@/src/session';
import { useAvailability } from '@/src/availability';
import { roomsOf, useCatalog } from '@/src/catalog';
import { useContent } from '@/src/content';
import { reloadInquiries, useOwner } from '@/src/owner';
import { plural } from '@/src/plural';
import { nextEvent, useSauna } from '@/src/sauna';
import { dayLabel, dayOf, isoDate, nextDays } from '@/src/slots';
import { TasksCard } from '@/src/tasks';
import { useDays } from '@/src/clock';
import { useVouchers, voucherAdmin } from '@/src/vouchers';
import { passAdmin, usePasses } from '@/src/passes';
import { paymentAdmin, usePayments } from '@/src/payments';
import { confirmAsk, notify } from '@/src/ui';

// Panel właściciela (jasny motyw). Kalendarz gabinetów z prawdziwej zajętości (app_availability).
const DAY_START = 8, DAY_LEN = 15; // 8:00–23:00
const hours = (d: Date) => d.getHours() + d.getMinutes() / 60;
// Płynne przesunięcie kafelków przy układaniu (Android i iPhone; na webie bez animacji, bez błędu).
const animateLayout = () => LayoutAnimation?.configureNext?.(LayoutAnimation.create(220, LayoutAnimation.Types.easeInEaseOut, LayoutAnimation.Properties.opacity));

// Zakładka „Panel” — widać ją tylko u właściciela, masażystów i w roli Recepcja / Menedżer (app/(tabs)/_layout.tsx).
// Wejście wprost z adresu /panel bez uprawnień pokazuje prośbę o zalogowanie.
export default function StaffPanelScreen() {
  const s = useSession();
  useFocusEffect(useCallback(() => { refreshRole(); }, [])); // właściciel mógł właśnie dać albo odebrać rolę recepcji (0094)
  if (s.isOwner) return <OwnerPanel />;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: A.bg }} edges={['top']}>
      <ScrollView contentContainerStyle={[as.content, { gap: 12 }]}>
        <Text style={as.h1} accessibilityRole="header">{s.desk ? 'Panel recepcji' : s.me?.therapistId ? 'Panel masażysty' : 'Panel'}</Text>
        {s.ready && s.desk ? <DeskPanel rights={s.desk} name={s.me?.therapistId ? null : s.me?.fullName || s.me?.email || ''} /> : null}
        {s.ready && s.desk && s.me?.therapistId ? <Text style={as.h2} accessibilityRole="header">Moja praca masażysty</Text> : null}
        {!s.ready ? <Text style={as.hint}>Wczytuję…</Text>
          : s.me?.therapistId ? <TherapistPanel name={s.me.fullName || s.me.email || ''} wholeDay={!!s.desk} />
          : s.desk ? null
          : accountMissing(s) ? <NoConnection />
          : (
            <Card>
              <Text style={as.h2}>Dla obsługi Zapiecka</Text>
              <Text style={as.body}>{s.me ? 'To konto nie ma dostępu do panelu. Jeśli pracujesz w Zapiecku, poproś właściciela o dopisanie Twojego e-maila.' : 'Właściciel i masażyści logują się w zakładce Konto. Po zalogowaniu panel pojawi się tutaj.'}</Text>
              <Btn label="Przejdź do konta" onPress={() => router.push('/konto')} />
            </Card>
          )}
      </ScrollView>
    </SafeAreaView>
  );
}

// Rola Recepcja / Menedżer (0094): kafelki tylko tych części, które otwiera jej baza. Reszta Panelu zostaje u właściciela.
const noEdit = () => {};
function DeskPanel({ rights, name }: { rights: DeskRights; name: string | null }) {
  const { inquiries } = useOwner();
  const { overview: vo } = useVouchers();
  const { overview: po } = usePasses();
  const cfg = useConfig();
  useFocusEffect(useCallback(() => {
    reloadInquiries().catch(() => {}); voucherAdmin.overview().catch(() => {}); passAdmin.overview().catch(() => {});
  }, []));
  const tiles = deskTiles({
    newInquiries: inquiries.filter((q) => q.status === 'new').length,
    vouchers: vo ? { pending: vo.pending, active: vo.active } : null, passes: po ? { pending: po.pending, active: po.active } : null,
  }, rights).filter((x) => routeOn(cfg.features, x.to));
  return (
    <>
      {name ? <Text style={as.hint}>Zalogowano: {name}</Text> : null}
      <PanelTiles tiles={tiles} editing={false} pinned={[]} onMove={noEdit} onPin={noEdit} />
      <Text style={as.hint}>Ceny, ofertę, wygląd i zwroty prowadzi właściciel. Każda zmiana zapisuje się z Twoim imieniem.</Text>
    </>
  );
}

// wholeDay: osoba ma też rolę recepcji, więc plan dnia (cały, nie tylko swój) ma już wyżej
function TherapistPanel({ name, wholeDay }: { name: string; wholeDay: boolean }) {
  const items = [
    { label: 'Mój plan dnia', sub: 'moi klienci: zmień, odwołaj albo wpisz wizytę', to: '/plan' },
    { label: 'Mój grafik', sub: 'otwórz albo zamknij godziny pracy', to: '/grafik' },
    { label: 'Moje przerwy', sub: 'ile czasu potrzebujesz po masażu, także po wybranym zabiegu', to: '/przerwy' },
    { label: 'Moje wolne i limity', sub: 'urlop i dni wolne, własne wyprzedzenie, najwyżej ile wizyt dziennie', to: '/wolne' },
    { label: 'Moi klienci', sub: 'stali klienci i notatki', to: '/moi-klienci' },
    { label: 'Moje wiadomości do klientów', sub: 'potwierdzenia i przypomnienia', to: '/moje-wiadomosci' },
    { label: 'Mój profil', sub: 'zdjęcie, opis, kolor, tło i Twój link do rezerwacji', to: '/profil' },
    { label: 'Moje masaże i ceny', sub: 'dodaj swój masaż, opis, czas i cenę', to: '/cennik' },
    { label: 'Moje ceny wg dnia', sub: 'weekend drożej, dni taniej', to: '/ceny-dni' },
    { label: 'Moje promocje', sub: 'własna cena, dni i limit na Twój masaż', to: '/moje-promocje' },
    { label: 'Mój utarg', sub: 'rozliczone wizyty: dziś, tydzień, miesiąc', to: '/utarg' },
    { label: 'Moje dukaty', sub: 'program lojalnościowy Twoich klientów', to: '/moje-dukaty' },
    { label: 'Moje karnety', sub: 'karnety na Twoje masaże, zamówienia do opłacenia', to: '/moje-karnety' },
    { label: 'Moje bony', sub: 'oferta, sprzedaż, realizacja', to: '/moje-bony' },
    { label: 'Mój kalendarz Google', sub: 'wizyty w Twoim kalendarzu, zajęte godziny blokują rezerwacje', to: '/moj-kalendarz' },
  ] as const;
  return (
    <>
      <Text style={as.hint}>Zalogowano: {name}</Text>
      {items.filter((x) => !(wholeDay && x.to === '/plan')).map((x) => (
        <Pressable key={x.to} accessibilityRole="button" accessibilityLabel={x.label} onPress={() => router.push(x.to)}>
          <Card>
            <Text style={as.h2}>{x.label}</Text>
            <Text style={as.hint}>{x.sub}</Text>
          </Card>
        </Pressable>
      ))}
    </>
  );
}

function OwnerPanel() {
  const DAYS = useDays(7);
  const [dayIdx, setDayIdx] = useState(0);
  const { inquiries } = useOwner();
  const { posts, articles } = useContent();
  const { overview: vo } = useVouchers();
  const { overview: po } = usePasses();
  const { waiting: payments } = usePayments();
  const [query, setQuery] = useState('');
  // zwinięcie grup zapamiętane na tym telefonie; `touched` — grupy dotknięte w tej wizycie (te nie otwierają się same)
  const [saved, setSaved] = useState<OpenState | null>(null);
  const [touched, setTouched] = useState<ReadonlySet<GroupId>>(() => new Set());
  // własny układ kafelków (przypięte na górze, kolejność w grupie) — też zapamiętany na tym telefonie; `editing` = tryb „Ułóż”
  const [layout, setLayout] = useState<PanelLayout>(EMPTY_LAYOUT);
  const [editing, setEditing] = useState(false);
  // wyłączone funkcje (0071) chowają też swoje kafelki; włączyć je z powrotem można w „Funkcje aplikacji”
  const cfg = useConfig();
  // przy każdym wejściu w Panel: świeże liczniki, a grupa, w której coś czeka, znowu otwiera się sama
  useFocusEffect(useCallback(() => {
    setTouched(new Set());
    reloadInquiries().catch(() => {}); voucherAdmin.overview().catch(() => {}); passAdmin.overview().catch(() => {}); paymentAdmin.waiting().catch(() => {});
  }, []));
  useEffect(() => {
    let cancelled = false;
    AsyncStorage.getItem(PANEL_STORE_KEY)
      .then((raw) => { if (!cancelled) setSaved((cur) => cur ?? parseSaved(raw)); })
      .catch(() => { if (!cancelled) setSaved((cur) => cur ?? {}); });
    // gdy właściciel zdążył coś przypiąć przed odczytem, jego ruch wygrywa z zapisem
    AsyncStorage.getItem(PANEL_LAYOUT_KEY)
      .then((raw) => { if (!cancelled) setLayout((cur) => (isDefaultLayout(cur) ? parseLayout(raw) : cur)); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);
  const newInquiries = inquiries.filter((q) => q.status === 'new').length;
  const cat = useCatalog();
  const { busy, shifts, rules } = useAvailability();
  const { sauna, events } = useSauna();
  const tonight = sauna?.evenings[0];
  const upcomingEvent = nextEvent(events);
  const day = DAYS[dayIdx];
  const rooms = roomsOf(cat);
  const nameOf = (id: string | null) => cat.therapists.find((x) => x.id === id)?.name ?? '';
  const colorOf = (id: string | null) => cat.therapists.find((x) => x.id === id)?.color ?? '#9A5F24';
  const today = busy.filter((b) => b.start.toDateString() === day.key);
  const massages = today.filter((b) => b.roomId && b.therapistId);
  const dayShifts = shifts.filter((s) => s.start.toDateString() === day.key);
  const tiles = applyLayout(ownerTiles({
    services: cat.services.filter((x) => !x.archived && x.visible !== false).length,
    therapists: cat.therapists.filter((x) => x.active).length,
    categories: cat.categories.length, breakMin: rules.breakMin || 0, newInquiries,
    vouchers: vo ? { pending: vo.pending, active: vo.active } : null,
    passes: po ? { pending: po.pending, active: po.active } : null,
    sauna: sauna ? { price: sauna.price, capacity: sauna.capacity } : null,
    events: events.length, posts: posts.length, articles: articles.length, payments,
  }).filter((x) => routeOn(cfg.features, x.to)), layout);
  const searching = query.trim().length > 0;
  const groups = groupTiles(searching ? filterTiles(tiles, query) : tiles);
  const toggle = (id: GroupId, open: boolean) => {
    const next: OpenState = { ...(saved ?? {}), [id]: !open };
    setSaved(next);
    setTouched((cur) => new Set(cur).add(id));
    AsyncStorage.setItem(PANEL_STORE_KEY, JSON.stringify(next)).catch(() => {});
  };
  // układ kafelków: każda zmiana od razu na ekranie (z animacją) i do pamięci telefonu
  const saveLayout = (next: PanelLayout) => {
    if (next === layout) return;
    animateLayout();
    setLayout(next);
    AsyncStorage.setItem(PANEL_LAYOUT_KEY, JSON.stringify(next))
      .catch(() => notify('Nie udało się zapamiętać układu', 'Zmiana zostanie do zamknięcia aplikacji. Spróbuj jeszcze raz za chwilę.'));
  };
  const pin = (to: string) => saveLayout(togglePin(layout, to));
  const move = (to: string, step: -1 | 1) => saveLayout(moveTile(layout, tiles, to, step));
  const resetLayout = () => confirmAsk('Przywrócić domyślny układ?', 'Wszystkie kafelki wrócą na swoje miejsca, a „Przypięte” zniknie.', 'Przywróć', () => saveLayout(EMPTY_LAYOUT));
  const setEditMode = (on: boolean) => { animateLayout(); setEditing(on); };
  const saunaToday = tonight && tonight.status !== 'closed' && tonight.date === isoDate(new Date()) ? `${tonight.taken}/${tonight.capacity}` : '—';
  const t = { color: A.text };
  const clamp = (h: number) => Math.min(Math.max(h, DAY_START), DAY_START + DAY_LEN);
  const counters = (
    <TileGrid min={110} max={3} maxScale={1.2}>
      {[[String(massages.length), `masaży ${dayIdx === 0 ? 'dziś' : dayLabel(day)}`], [saunaToday, 'os. w saunie dziś'], [String(dayShifts.length), 'dyżurów dochodzących']].map(([n, l]) => (
        <View key={l} style={{ flex: 1, backgroundColor: A.card, borderRadius: 14, padding: 12 }}>
          <Text style={[t, { fontSize: 22, fontWeight: '800' }]}>{n}</Text>
          <Text style={{ color: A.muted, fontSize: 12 }}>{l}</Text>
        </View>
      ))}
    </TileGrid>
  );
  const nextEventCard = upcomingEvent ? (
    <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/admin/wydarzenie', params: { id: upcomingEvent.id } })}
      style={({ pressed }) => ({ backgroundColor: A.card, borderRadius: 14, padding: 12, borderWidth: 1, borderColor: pressed ? A.accent : A.line })}>
      <Text style={{ color: A.muted, fontSize: 12 }}>Najbliższe wydarzenie · {dayLabel(dayOf(isoDate(upcomingEvent.start)))}</Text>
      <Text style={[t, { fontSize: 15, fontWeight: '800' }]}>{upcomingEvent.title}</Text>
      <Text style={{ color: A.muted, fontSize: 12 }}>sprzedane {upcomingEvent.taken} z {upcomingEvent.capacity}{upcomingEvent.waiting ? ` · czeka ${upcomingEvent.waiting}` : ''}</Text>
    </Pressable>
  ) : null;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: A.bg }} edges={['top']}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 32 }} keyboardShouldPersistTaps="handled">
        <Text accessibilityRole="header" style={[t, { fontSize: 26, fontWeight: '800' }]}>Panel właściciela</Text>
        <ModeBadge />
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Field label="Szukaj w Panelu" value={query} onChangeText={setQuery} placeholder="np. bony, grafik, ceny"
              autoCorrect={false} autoCapitalize="none" returnKeyType="search" />
          </View>
          {query ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Wyczyść szukanie" onPress={() => setQuery('')}
              style={({ pressed }) => ({ width: 48, minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: A.line, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? A.accentSoft : A.card })}>
              <Text style={{ color: A.accent, fontSize: 24, fontWeight: '700' }}>×</Text>
            </Pressable>
          ) : (
            // „Ułóż” — kolejność i przypinanie kafelków (edycja na maxa, W3a); w trakcie układania ten sam przycisk to „Gotowe”
            <Pressable accessibilityRole="button" accessibilityState={{ selected: editing }}
              accessibilityLabel={editing ? 'Zakończ układanie kafelków' : 'Ułóż kafelki: kolejność i przypinanie'} onPress={() => setEditMode(!editing)}
              style={({ pressed }) => ({ minHeight: 48, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: A.accent, alignItems: 'center', justifyContent: 'center',
                backgroundColor: editing ? A.accent : pressed ? A.accentSoft : A.card })}>
              <Text style={{ color: editing ? A.card : A.accent, fontSize: 14, fontWeight: '800' }}>{editing ? 'Gotowe' : 'Ułóż'}</Text>
            </Pressable>
          )}
        </View>
        {editing && !searching ? (
          <View style={{ backgroundColor: A.accentSoft, borderRadius: 14, padding: 12, gap: 6 }}>
            <Text style={{ color: A.text, fontSize: 14, lineHeight: 20 }}>
              <Text style={{ fontWeight: '800' }}>Układasz Panel.</Text> ◀ ▶ przesuwają kafelek w jego grupie, „Przypnij” daje go na górę, do „Przypięte”. Układ zapamiętuje ten telefon.
            </Text>
            {!isDefaultLayout(layout) ? <Btn label="Przywróć domyślny układ" kind="link" onPress={resetLayout} /> : null}
          </View>
        ) : null}

        {searching && !groups.length ? <Text style={as.body}>Nic nie pasuje do „{query.trim()}”.</Text> : null}
        {/* gdy wszystkie kafelki „Dziś” są przypięte, liczniki dnia i najbliższe wydarzenie zostają na górze */}
        {!searching && !groups.some((g) => g.id === 'dzis') ? <>{counters}{nextEventCard}</> : null}
        {groups.map((g) => {
          // przy szukaniu i układaniu widać wszystkie grupy, także zwinięte
          const open = searching || editing || isOpen(g.id, saved, g.waiting, touched.has(g.id));
          return (
            <View key={g.id} style={{ gap: 8 }}>
              <GroupHeader title={g.title} count={g.tiles.length} waiting={g.waiting} open={open} onToggle={searching || editing ? undefined : () => toggle(g.id, open)} />
              {open && !searching && g.id === 'dzis' ? counters : null}
              {open ? <PanelTiles tiles={g.tiles} editing={editing && !searching} pinned={layout.pinned} onMove={move} onPin={pin} /> : null}
              {open && !searching && g.id === 'dzis' ? nextEventCard : null}
            </View>
          );
        })}

        {searching ? null : <>
        <Text style={[t, { fontWeight: '800' }]}>Gabinety</Text>
        <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
          {DAYS.map((d, i) => (
            <Pressable key={d.key} accessibilityRole="button" accessibilityLabel={dayLabel(d)} onPress={() => setDayIdx(i)}
              style={{ paddingHorizontal: 12, minHeight: 36, borderRadius: 18, justifyContent: 'center', backgroundColor: i === dayIdx ? '#9A5F24' : '#fff', borderWidth: 1, borderColor: '#E6DCCF' }}>
              <Text style={{ color: i === dayIdx ? '#fff' : A.text, fontWeight: '600', fontSize: 13 }}>{i === 0 ? 'Dziś' : `${d.dow} ${d.num}`}</Text>
            </Pressable>
          ))}
        </ScrollView>
        <View style={{ backgroundColor: '#fff', borderRadius: 14, padding: 12, gap: 8 }}>
          {rooms.map((r) => {
            const blocks = today.filter((b) => b.roomId === r.id);
            return (
              <View key={r.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text numberOfLines={2} accessibilityLabel={r.name} style={{ width: 72, fontSize: 12, fontWeight: '700', color: '#4A3D34' }}>{r.name}</Text>
                <View style={{ flex: 1, height: 26, borderRadius: 6, backgroundColor: '#F1EAE1', overflow: 'hidden' }}>
                  {blocks.map((b) => {
                    const s = clamp(hours(b.start)), e = clamp(hours(b.end));
                    if (e <= s) return null;
                    return (
                      <View key={`${+b.start}-${b.therapistId}`} style={{ position: 'absolute', top: 0, bottom: 0, left: `${((s - DAY_START) / DAY_LEN) * 100}%`,
                        width: `${((e - s) / DAY_LEN) * 100}%`, backgroundColor: b.therapistId ? colorOf(b.therapistId) : '#C9BBAA',
                        borderRadius: 4, justifyContent: 'center', paddingHorizontal: 3 }}>
                        <Text numberOfLines={1} style={{ color: '#fff', fontSize: 10, fontWeight: '700' }}>{b.therapistId ? nameOf(b.therapistId) : ''}</Text>
                      </View>
                    );
                  })}
                </View>
              </View>
            );
          })}
          <Text style={{ color: '#6B5A4C', fontSize: 11 }}>8:00–23:00 · kolor = masażysta, szary = sprzątanie{massages.length ? '' : ' · brak wizyt tego dnia'}</Text>
        </View>

        <Text style={[t, { fontWeight: '800' }]}>Do zrobienia</Text>
        <TasksCard />
        </>}
      </ScrollView>
    </SafeAreaView>
  );
}

// Nagłówek grupy: nazwa, liczba kafelków, czerwona etykieta „2 nowe”; dotknięcie zwija albo rozwija (przy szukaniu — sam napis).
function GroupHeader({ title, count, waiting, open, onToggle }: { title: string; count: number; waiting: number; open: boolean; onToggle?: () => void }) {
  const badge = waitingLabel(waiting);
  const label = `${title}, ${count} ${plural(count, 'kafelek', 'kafelki', 'kafelków')}${badge ? `, ${badge}` : ''}`;
  const body = (
    <>
      <Text style={{ flex: 1, color: A.text, fontSize: 18, fontWeight: '800' }}>
        {title} <Text style={{ color: A.muted, fontWeight: '600' }}>· {count}</Text>
      </Text>
      {badge ? (
        <View style={{ backgroundColor: A.danger, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 3 }}>
          <Text style={{ color: A.card, fontSize: 13, fontWeight: '800' }}>{badge}</Text>
        </View>
      ) : null}
      {onToggle ? <Text style={{ color: A.accent, fontSize: 16, fontWeight: '800' }}>{open ? '▲' : '▼'}</Text> : null}
    </>
  );
  if (!onToggle) return <View accessibilityRole="header" accessibilityLabel={label} style={[groupRow, { minHeight: 40 }]}>{body}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded: open }} aria-expanded={open} onPress={onToggle}
      style={({ pressed }) => [groupRow, { minHeight: 52, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1, borderColor: A.line, backgroundColor: pressed ? A.line : A.accentSoft }]}>
      {body}
    </Pressable>
  );
}
const groupRow = { flexDirection: 'row', alignItems: 'center', gap: 10 } as const;

// Kafelki Panelu: dwie kolumny także przy dużej czcionce (do liczenia kolumn najwyżej ×1,2), podpis najwyżej w 2 liniach.
// W trybie „Ułóż” kafelek nie otwiera ekranu, a pod podpisem ma strzałki ◀ ▶ i „Przypnij” / „Odepnij”.
function PanelTiles({ tiles, editing, pinned, onMove, onPin }: {
  tiles: PanelTile[]; editing: boolean; pinned: readonly string[]; onMove: (to: string, step: -1 | 1) => void; onPin: (to: string) => void;
}) {
  return (
    <TileGrid min={124} max={3} maxScale={1.2}>
      {tiles.map((x, i) => {
        const red = !!x.alert || !!x.warn;
        const isPinned = pinned.includes(x.to);
        const box = (pressed: boolean) => ({ flex: 1, minHeight: 72, backgroundColor: A.card, borderRadius: 14, paddingVertical: 12, paddingHorizontal: 10, gap: 2,
          borderWidth: 1, borderColor: x.alert ? A.danger : pressed || editing ? A.accent : A.line } as const);
        const body = (
          <>
            {/* jedno długie słowo („Powiadomienia”) raczej się zmniejszy, niż złamie w pół */}
            <Text numberOfLines={/\s/.test(x.label) ? 2 : 1} adjustsFontSizeToFit minimumFontScale={0.7} style={{ color: A.text, fontSize: 15, fontWeight: '800' }}>{x.label}</Text>
            <Text numberOfLines={2} style={{ color: red ? A.danger : A.muted, fontSize: 12, fontWeight: red ? '700' : '400' }}>{x.sub}</Text>
            {editing ? (
              <View style={{ gap: 6, marginTop: 8 }}>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <TileControl label="◀" accessibilityLabel={`Przesuń wcześniej: ${x.label}`} disabled={i === 0} onPress={() => onMove(x.to, -1)} />
                  <TileControl label="▶" accessibilityLabel={`Przesuń dalej: ${x.label}`} disabled={i === tiles.length - 1} onPress={() => onMove(x.to, 1)} />
                </View>
                <TileControl label={isPinned ? 'Odepnij' : 'Przypnij'} accessibilityLabel={isPinned ? `Odepnij: ${x.label}` : `Przypnij na górę: ${x.label}`} onPress={() => onPin(x.to)} />
              </View>
            ) : null}
          </>
        );
        // w trybie układania kafelek jest zwykłym pudełkiem: nic nie otwiera i czytnik ekranu nie mówi „przycisk”
        if (editing) return <View key={x.to} style={box(false)}>{body}</View>;
        return (
          <Pressable key={x.to} accessibilityRole="button" accessibilityLabel={`${x.label}: ${x.sub}`} onPress={() => router.push(x.to as Href)} style={({ pressed }) => box(pressed)}>
            {body}
          </Pressable>
        );
      })}
    </TileGrid>
  );
}

// Mały przycisk w kafelku przy układaniu: wysokość 48 (pole dotyku), wyłączony na krawędzi grupy.
function TileControl({ label, accessibilityLabel, onPress, disabled }: { label: string; accessibilityLabel: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress}
      style={({ pressed }) => ({ flex: 1, minHeight: 48, paddingHorizontal: 8, borderRadius: 10, borderWidth: 1, borderColor: A.line, alignItems: 'center', justifyContent: 'center',
        backgroundColor: pressed ? A.accentSoft : A.bg, opacity: disabled ? 0.35 : 1 })}>
      <Text style={{ color: A.accent, fontSize: 14, fontWeight: '800' }}>{label}</Text>
    </Pressable>
  );
}
