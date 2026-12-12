import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { A, as, Btn, Card, ModeBadge, TileGrid } from '@/src/admin-ui';
import { useSession } from '@/src/session';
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
import { C } from '@/src/theme';
import { pushAdmin, type AppUsers } from '@/src/push';

// Panel właściciela (jasny motyw). Kalendarz gabinetów z prawdziwej zajętości (app_availability).
const DAY_START = 8, DAY_LEN = 15; // 8:00–23:00
const hours = (d: Date) => d.getHours() + d.getMinutes() / 60;

// Zakładka „Panel” — widać ją tylko u właściciela i masażystów (app/(tabs)/_layout.tsx).
// Wejście wprost z adresu /panel bez uprawnień pokazuje prośbę o zalogowanie.
export default function StaffPanelScreen() {
  const s = useSession();
  if (s.isOwner) return <OwnerPanel />;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: A.bg }} edges={['top']}>
      <ScrollView contentContainerStyle={[as.content, { gap: 12 }]}>
        <Text style={as.h1}>{s.me?.therapistId ? 'Panel masażysty' : 'Panel'}</Text>
        {!s.ready ? <Text style={as.hint}>Wczytuję…</Text>
          : s.me?.therapistId ? <TherapistPanel name={s.me.fullName || s.me.email || ''} />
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

function TherapistPanel({ name }: { name: string }) {
  const items = [
    { label: 'Mój plan dnia', sub: 'moi klienci i dyżury, dzień po dniu', to: '/plan' },
    { label: 'Mój grafik', sub: 'otwórz albo zamknij godziny pracy', to: '/grafik' },
    { label: 'Mój profil', sub: 'zdjęcie, opis, kolor — tak widzą Cię klienci', to: '/profil' },
    { label: 'Moje masaże i ceny', sub: 'co robisz, w jakim czasie i za ile', to: '/cennik' },
    { label: 'Mój utarg', sub: 'rozliczone wizyty: dziś, tydzień, miesiąc', to: '/utarg' },
    { label: 'Moje dukaty', sub: 'program lojalnościowy Twoich klientów', to: '/moje-dukaty' },
    { label: 'Moje karnety', sub: 'karnety na Twoje masaże, zamówienia do opłacenia', to: '/moje-karnety' },
    { label: 'Mój kalendarz Google', sub: 'wizyty w Twoim kalendarzu, zajęte godziny blokują rezerwacje', to: '/moj-kalendarz' },
  ] as const;
  return (
    <>
      <Text style={as.hint}>Zalogowano: {name}</Text>
      {items.map((x) => (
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
  const [users, setUsers] = useState<AppUsers | null>(null);
  useEffect(() => { pushAdmin.appUsers().then(setUsers).catch(() => {}); }, []);
  useEffect(() => { reloadInquiries().catch(() => {}); voucherAdmin.overview().catch(() => {}); passAdmin.overview().catch(() => {}); }, []);
  const newInquiries = inquiries.filter((q) => q.status === 'new').length;
  const cat = useCatalog();
  const { busy, shifts } = useAvailability();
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
  const tiles = [
    { label: 'Masaże', sub: `${cat.services.filter((x) => !x.archived && x.visible !== false).length} w ofercie`, to: '/admin/masaze' },
    { label: 'Masażyści', sub: `${cat.therapists.filter((x) => x.active).length} przyjmuje`, to: '/admin/masazysci' },
    { label: 'Kategorie', sub: `${cat.categories.length} grup`, to: '/admin/kategorie' },
  ] as const;
  const tiles0 = [
    { label: 'Plan dnia', sub: 'masaże, sauna, wydarzenia, zadania', to: '/plan' },
    { label: 'Powiadomienia', sub: 'wyślij wiadomość, automaty', to: '/admin/push' },
    { label: 'Zapytania o wynajem', sub: newInquiries ? `${newInquiries} ${plural(newInquiries, 'nowe', 'nowe', 'nowych')}` : 'sauna na wyłączność, cały obiekt', to: '/admin/zapytania' },
  ] as const;
  const tiles2 = [
    { label: 'Sauna', sub: sauna ? `${sauna.price == null ? 'ustaw cenę' : `${sauna.price} zł`} · limit ${sauna.capacity}` : 'wieczory', to: '/admin/sauna' },
    { label: 'Sauna na wyłączność', sub: 'cennik wynajmu, kalkulator', to: '/admin/wylacznosc' },
    { label: 'Wydarzenia', sub: `${events.length} ${plural(events.length, 'nadchodzące', 'nadchodzące', 'nadchodzących')}`, to: '/admin/wydarzenia' },
    { label: 'Opinie', sub: 'oceny i Google', to: '/admin/opinie' },
    { label: 'Program lojalnościowy', sub: 'dukaty, karta wizyt, kampanie, utarg', to: '/admin/lojalnosc' },
  ] as const;
  const tiles3 = [
    { label: 'Aktualności', sub: posts.length ? `${posts.length} na ekranie Start` : 'promocje i nowości', to: '/admin/aktualnosci' },
    { label: 'Ławka', sub: 'forum: zgłoszenia, działy, zasady', to: '/admin/lawka' },
    { label: 'Blog — wiedza', sub: `${articles.length} ${plural(articles.length, 'artykuł', 'artykuły', 'artykułów')}`, to: '/admin/wiedza' },
    { label: 'Ekran główny', sub: 'kolejność i własne panele', to: '/admin/panele' },
    { label: 'Opis sauny', sub: 'tekst i zdjęcia', to: '/admin/o-saunie' },
    { label: 'Wygląd', sub: 'kolory aplikacji', to: '/admin/wyglad' },
  ] as const;
  const vouchersWarn = !!vo?.pending;
  const vouchersSub = vo?.pending ? `${vo.pending} do opłacenia` : vo ? `${vo.active} aktywnych · sprzedaj, sprawdź kod` : 'sprzedaj, sprawdź kod';
  const saunaToday = tonight && tonight.status !== 'closed' && tonight.date === isoDate(new Date()) ? `${tonight.taken}/${tonight.capacity}` : '—';
  const t = { color: C.panelText };
  const clamp = (h: number) => Math.min(Math.max(h, DAY_START), DAY_START + DAY_LEN);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.panelBg }} edges={['top']}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 12 }}>
        <Text style={[t, { fontSize: 26, fontWeight: '800' }]}>Panel właściciela</Text>
        <ModeBadge />
        <TileGrid min={110} max={3}>
          {[[String(massages.length), `masaży ${dayIdx === 0 ? 'dziś' : dayLabel(day)}`], [saunaToday, 'os. w saunie dziś'], [String(dayShifts.length), 'dyżurów dochodzących']].map(([n, l]) => (
            <View key={l} style={{ flex: 1, backgroundColor: '#fff', borderRadius: 14, padding: 12 }}>
              <Text style={[t, { fontSize: 22, fontWeight: '800' }]}>{n}</Text>
              <Text style={{ color: '#6B5A4C', fontSize: 12 }}>{l}</Text>
            </View>
          ))}
        </TileGrid>

        <AppUsersCard u={users} />

        <TileGrid>
          {tiles0.map((x) => (
            <Pressable key={x.label} accessibilityRole="button" onPress={() => router.push(x.to)}
              style={({ pressed }) => ({ flex: 1, backgroundColor: '#fff', borderRadius: 14, padding: 12, gap: 2, borderWidth: 1, borderColor: pressed ? '#9A5F24' : '#E6DCCF' })}>
              <Text style={[t, { fontSize: 15, fontWeight: '800' }]}>{x.label}</Text>
              <Text style={{ color: x.label.startsWith('Zapytania') && newInquiries ? '#B3261E' : '#6B5A4C', fontSize: 12, fontWeight: x.label.startsWith('Zapytania') && newInquiries ? '700' : '400' }}>{x.sub}</Text>
            </Pressable>
          ))}
        </TileGrid>

        <TileGrid>
          <Pressable accessibilityRole="button" accessibilityLabel="Bony podarunkowe" onPress={() => router.push('/admin/bony')}
            style={({ pressed }) => ({ flex: 1, backgroundColor: '#fff', borderRadius: 14, padding: 12, gap: 2, borderWidth: 1, borderColor: pressed || vouchersWarn ? (vouchersWarn ? '#B3261E' : '#9A5F24') : '#E6DCCF' })}>
            <Text style={[t, { fontSize: 15, fontWeight: '800' }]}>Bony 🎁</Text>
            <Text style={{ color: vouchersWarn ? '#B3261E' : '#6B5A4C', fontSize: 12, fontWeight: vouchersWarn ? '700' : '400' }}>{vouchersSub}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Karnety" onPress={() => router.push('/admin/karnety')}
            style={({ pressed }) => ({ flex: 1, backgroundColor: '#fff', borderRadius: 14, padding: 12, gap: 2, borderWidth: 1, borderColor: pressed || po?.pending ? (po?.pending ? '#B3261E' : '#9A5F24') : '#E6DCCF' })}>
            <Text style={[t, { fontSize: 15, fontWeight: '800' }]}>Karnety 🎟️</Text>
            <Text style={{ color: po?.pending ? '#B3261E' : '#6B5A4C', fontSize: 12, fontWeight: po?.pending ? '700' : '400' }}>
              {po?.pending ? `${po.pending} do opłacenia` : po ? `${po.active} aktywnych · odbij wejście` : 'sprzedaj, odbij wejście'}
            </Text>
          </Pressable>
        </TileGrid>

        <Text style={[t, { fontWeight: '800' }]}>Zarządzaj ofertą</Text>
        <TileGrid>
          {[...tiles, ...tiles2, ...tiles3].map((x) => (
            <Pressable key={x.label} accessibilityRole="button" onPress={() => router.push(x.to)}
              style={({ pressed }) => ({ flex: 1, backgroundColor: '#fff', borderRadius: 14, padding: 12, gap: 2, borderWidth: 1, borderColor: pressed ? '#9A5F24' : '#E6DCCF' })}>
              <Text style={[t, { fontSize: 15, fontWeight: '800' }]}>{x.label}</Text>
              <Text style={{ color: x.label === 'Sauna' && sauna?.price == null ? '#B3261E' : '#6B5A4C', fontSize: 12 }}>{x.sub}</Text>
            </Pressable>
          ))}
        </TileGrid>
        {upcomingEvent ? (
          <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/admin/wydarzenie', params: { id: upcomingEvent.id } })}
            style={({ pressed }) => ({ backgroundColor: '#fff', borderRadius: 14, padding: 12, borderWidth: 1, borderColor: pressed ? '#9A5F24' : '#E6DCCF' })}>
            <Text style={{ color: '#6B5A4C', fontSize: 12 }}>Najbliższe wydarzenie · {dayLabel(dayOf(isoDate(upcomingEvent.start)))}</Text>
            <Text style={[t, { fontSize: 15, fontWeight: '800' }]}>{upcomingEvent.title}</Text>
            <Text style={{ color: '#6B5A4C', fontSize: 12 }}>sprzedane {upcomingEvent.taken} z {upcomingEvent.capacity}{upcomingEvent.waiting ? ` · czeka ${upcomingEvent.waiting}` : ''}</Text>
          </Pressable>
        ) : null}
        <Pressable accessibilityRole="button" onPress={() => router.push('/grafik')}
          style={({ pressed }) => ({ backgroundColor: '#fff', borderRadius: 14, padding: 12, borderWidth: 1, borderColor: pressed ? '#9A5F24' : '#E6DCCF' })}>
          <Text style={[t, { fontSize: 15, fontWeight: '800' }]}>Grafik masażystów</Text>
          <Text style={{ color: '#6B5A4C', fontSize: 12 }}>Otwieraj i zamykaj dyżury dochodzących</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Kalendarz Google" onPress={() => router.push('/admin/kalendarz')}
          style={({ pressed }) => ({ backgroundColor: '#fff', borderRadius: 14, padding: 12, borderWidth: 1, borderColor: pressed ? '#9A5F24' : '#E6DCCF' })}>
          <Text style={[t, { fontSize: 15, fontWeight: '800' }]}>Kalendarz Google</Text>
          <Text style={{ color: '#6B5A4C', fontSize: 12 }}>Wizyty w Twoim kalendarzu i u masażystów; ich zajęte godziny blokują rezerwacje</Text>
        </Pressable>

        <Text style={[t, { fontWeight: '800' }]}>Gabinety</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
          {DAYS.map((d, i) => (
            <Pressable key={d.key} accessibilityRole="button" accessibilityLabel={dayLabel(d)} onPress={() => setDayIdx(i)}
              style={{ paddingHorizontal: 12, minHeight: 36, borderRadius: 18, justifyContent: 'center', backgroundColor: i === dayIdx ? '#9A5F24' : '#fff', borderWidth: 1, borderColor: '#E6DCCF' }}>
              <Text style={{ color: i === dayIdx ? '#fff' : C.panelText, fontWeight: '600', fontSize: 13 }}>{i === 0 ? 'Dziś' : `${d.dow} ${d.num}`}</Text>
            </Pressable>
          ))}
        </ScrollView>
        <View style={{ backgroundColor: '#fff', borderRadius: 14, padding: 12, gap: 8 }}>
          {rooms.map((r) => {
            const blocks = today.filter((b) => b.roomId === r.id);
            return (
              <View key={r.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={{ width: 72, fontSize: 12, fontWeight: '700', color: '#4A3D34' }}>{r.name}</Text>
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
      </ScrollView>
    </SafeAreaView>
  );
}

// Ile osób ma aplikację: konta, telefony, aktywni, jak się zarejestrowali. Dotknięcie → Powiadomienia.
function AppUsersCard({ u }: { u: AppUsers | null }) {
  const t = { color: C.panelText };
  const n = (x: number | undefined) => (u ? String(x ?? 0) : '–');
  const m = u?.methods;
  const ways = m ? [
    [m.google, 'Google'], [m.email, 'e-mail'], [m.facebook, 'Facebook'], [m.phone, 'telefon'], [m.other, 'inaczej'],
  ].filter(([c, l]) => Number(c) > 0 || l === 'Google' || l === 'e-mail').map(([c, l]) => `${l} ${c}`).join(' · ') : '';
  const stats: [string, string][] = [
    [n(u?.clients), u?.clientsNew7 ? `kont klientów · +${u.clientsNew7} w tym tyg.` : 'kont klientów'],
    [n(u?.phones), 'telefonów z aplikacją'],
    [n(u?.active7), 'aktywnych (7 dni)'],
    [n(u?.active30), 'aktywnych (30 dni)'],
  ];
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Użytkownicy aplikacji" onPress={() => router.push('/admin/push')}
      style={{ backgroundColor: '#fff', borderRadius: 14, padding: 12, gap: 8 }}>
      <Text style={[t, { fontSize: 16, fontWeight: '800' }]}>Użytkownicy aplikacji</Text>
      <TileGrid min={110} max={4}>
        {stats.map(([v, l]) => (
          <View key={l} style={{ flex: 1, backgroundColor: C.panelBg, borderRadius: 12, padding: 10 }}>
            <Text style={[t, { fontSize: 22, fontWeight: '800' }]}>{v}</Text>
            <Text style={{ color: '#6B5A4C', fontSize: 12 }}>{l}</Text>
          </View>
        ))}
      </TileGrid>
      {ways ? <Text style={{ color: '#6B5A4C', fontSize: 12 }}>Rejestracja: {ways}</Text> : null}
      <Text style={{ color: '#6B5A4C', fontSize: 11 }}>Aktywni = otworzyli aplikację albo zalogowali się w tym czasie. Pobrań ze strony nie da się policzyć.</Text>
    </Pressable>
  );
}
