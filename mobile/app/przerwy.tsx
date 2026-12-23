// Przerwy i godziny masażu (0065, uwaga Pawła z 19.12.2026). Jeden ekran dla obu stron:
//  * właściciel: zasady ogólne, sprzątanie gabinetów i przerwy każdej osoby (wejście z Panelu albo z ?id= z cennika),
//  * masażysta: swoja przerwa i przerwa po wybranym zabiegu.
// Puste pole = szersza zasada (zabieg → osoba → ogólna). Zapis jednym przyciskiem, żeby nic nie przepadło przy cofnięciu.
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { A, as, BottomBar, Btn, Card, Label, ModeBadge, Pill, ToggleRow } from '@/src/admin-ui';
import { saveBreak, saveMassageRules, useAvailability } from '@/src/availability';
import { refreshed } from '@/src/backend';
import { isBookable, offersVariant, reloadCatalog, roomsOf, useCatalog } from '@/src/catalog';
import { nextAfter, ownBreak, type MassageRules } from '@/src/massage-rules';
import { accountMissing, retry, useSession } from '@/src/session';
import { fmtMinutes } from '@/src/time-input';
import { confirmAsk, notify } from '@/src/ui';

export default function BreaksScreen() {
  const s = useSession();
  const { loadedAt } = useAvailability();
  const header = <Stack.Screen options={{ title: s.isOwner ? 'Przerwy i godziny' : 'Moje przerwy', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />;
  const missing = s.mode !== 'demo' && !loadedAt;
  const problem = !s.ready || (missing && !s.error) ? 'Wczytuję…' : missing ? `Nie udało się wczytać przerw. ${s.error}` : accountMissing(s) ? 'Brak połączenia. Nie udało się wczytać Twojego konta.' : !s.isOwner && !s.me?.therapistId ? 'Przerwy ustawiają masażyści i właściciel. Zaloguj się swoim kontem.' : null;
  if (problem) return <View style={[as.screen, as.content]}>{header}<Card><Text style={as.body}>{problem}</Text>{s.ready && s.error ? <Btn label="Spróbuj ponownie" onPress={() => { retry(); }} /> : null}</Card></View>;
  return <View style={as.screen}>{header}<Breaks owner={s.isOwner} myId={s.me?.therapistId ?? null} /></View>;
}

type RuleKey = 'breakMin' | 'stepMin' | 'leadMin' | 'cancelHours' | 'maxAheadDays' | 'maxOpen' | 'eventMaxSeats';
const RULES: { key: RuleKey; label: string; hint: string; unit: string }[] = [
  { key: 'breakMin', label: 'Przerwa po każdym masażu', hint: 'Tyle czasu ma masażysta, zanim klient może zarezerwować następny masaż. 0 = bez przerwy', unit: 'min' },
  { key: 'stepMin', label: 'Co ile minut pokazywać godziny', hint: '30 = 12:00, 12:30, 13:00. 15 = częściej', unit: 'min' },
  { key: 'leadMin', label: 'Najpóźniej przed wizytą', hint: 'Bliższych godzin klient nie zobaczy. 120 = dwie godziny', unit: 'min' },
  { key: 'cancelHours', label: 'Bezpłatne odwołanie', hint: 'Do ilu godzin przed masażem albo wydarzeniem. Klient widzi to przy rezerwacji. Puste = do rozpoczęcia i nic nie piszemy', unit: 'h' },
  // zasady rezerwacji jako pola (0072, edycja na maxa W4) — dotąd wpisane na stałe: 180 dni, 8 masaży, 20 miejsc
  { key: 'maxAheadDays', label: 'Najdalej naprzód', hint: 'Tyle dni do przodu klient może zarezerwować masaż. Aplikacja pokazuje najwyżej 60 dni', unit: 'dni' },
  { key: 'maxOpen', label: 'Zaplanowane masaże na klienta', hint: 'Więcej umówi się tylko telefonicznie (ochrona przed blokowaniem terminów)', unit: 'szt.' },
  { key: 'eventMaxSeats', label: 'Miejsca w jednej rezerwacji', hint: 'Na wydarzenie albo wieczór w saunie; większa grupa pisze do Was', unit: 'os.' },
];
// przełączniki zasad (0072): „Dowolna osoba” przy wyborze masażysty i pilnowanie okna odwołania przez bazę
const FLAGS: { key: 'anyPerson' | 'cancelEnforce'; label: string; hint: string }[] = [
  { key: 'anyPerson', label: 'Klient może wybrać „Dowolna osoba”', hint: 'Wyłączone = klient zawsze wskazuje konkretną osobę' },
  { key: 'cancelEnforce', label: 'Odwołania pilnuje aplikacja', hint: 'Dotyczy masaży i wydarzeń. Po terminie z pola „Bezpłatne odwołanie” klient nie odwoła sam, tylko zobaczy prośbę o telefon. Wyłączone = klient odwołuje do rozpoczęcia' },
];

function Breaks({ owner, myId }: { owner: boolean; myId: string | null }) {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const cat = useCatalog();
  const { rules } = useAvailability();
  const staff = cat.therapists.filter((t) => t.active || t.id === id);
  const [pickedId, setPickedId] = useState<string | null>(owner ? id ?? staff[0]?.id ?? null : myId);
  const t = cat.therapists.find((x) => x.id === pickedId) ?? null;
  // tylko zmienione pola; klucz: zasada, „room:<id>” albo „<osoba>|<zabieg>”
  const [edits, setEdits] = useState<Record<string, string>>({});
  // przełączniki: tylko zmienione (klucz → nowa wartość)
  const [flags, setFlags] = useState<Partial<Record<'anyPerson' | 'cancelEnforce', boolean>>>({});
  const [busy, setBusy] = useState(false);
  const rooms = roomsOf(cat);
  const canEdit = owner || t?.selfManage !== false;

  const ruleText = (k: RuleKey) => edits[k] ?? (rules[k] == null ? '' : String(rules[k]));
  const flagOn = (k: 'anyPerson' | 'cancelEnforce') => flags[k] ?? rules[k];
  const setFlag = (k: 'anyPerson' | 'cancelEnforce', v: boolean) => setFlags((f) => { const next = { ...f }; if (v === rules[k]) delete next[k]; else next[k] = v; return next; });
  const roomText = (r: { id: string; bufferMin: number }) => edits[`room:${r.id}`] ?? String(r.bufferMin);
  const saved = (tid: string, vid: string | null) => { const v = ownBreak(rules, tid, vid); return v == null ? '' : String(v); };
  const breakText = (tid: string, vid: string | null) => edits[`${tid}|${vid ?? ''}`] ?? saved(tid, vid);
  const set = (key: string, text: string, was: string) => setEdits((e) => {
    const clean = text.replace(/\D/g, ''), next = { ...e };
    if (clean === was) delete next[key]; else next[key] = clean;
    return next;
  });

  // to, co zobaczy klient po zapisaniu (z wpisanych, jeszcze niezapisanych liczb)
  const general = ruleText('breakMin') === '' ? rules.breakMin : Number(ruleText('breakMin'));
  const personBreak = t ? (breakText(t.id, null) === '' ? general : Number(breakText(t.id, null))) : general;
  const changed = Object.keys(edits).length + Object.keys(flags).length;

  const save = async () => {
    for (const r of RULES) if (r.key !== 'cancelHours' && edits[r.key] === '') return notify(r.label, 'Wpisz liczbę. Zero też jest w porządku.');
    for (const r of RULES) if (['maxAheadDays', 'maxOpen', 'eventMaxSeats'].includes(r.key) && edits[r.key] !== undefined && Number(edits[r.key]) < 1) return notify(r.label, 'Wpisz liczbę od 1 w górę.');
    if (rooms.some((r) => edits[`room:${r.id}`] === '')) return notify('Sprzątanie gabinetu', 'Wpisz liczbę minut. Zero też jest w porządku.');
    const tooBig = Object.entries(edits).find(([k, v]) => k.includes('|') && Number(v) > 600);
    if (tooBig) {
      const tid = tooBig[0].split('|')[0];
      setPickedId(tid);
      return notify(`Przerwa: ${cat.therapists.find((x) => x.id === tid)?.name ?? ''}`, 'Wpisz od 0 do 600 minut.');
    }
    setBusy(true);
    // zapisane pola od razu znikają z listy zmian: po błędzie zostaje tylko to, co się nie zapisało
    const done = (keys: string[]) => setEdits((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !keys.includes(k))));
    try {
      const ruleKeys = RULES.map((r) => r.key).filter((k) => k in edits), roomKeys = rooms.filter((r) => `room:${r.id}` in edits);
      const flagKeys = FLAGS.map((f) => f.key).filter((k) => k in flags);
      if (ruleKeys.length || roomKeys.length || flagKeys.length) {
        const patch: Partial<Pick<MassageRules, RuleKey | 'anyPerson' | 'cancelEnforce'>> = {};
        for (const k of ruleKeys) { if (k === 'cancelHours') patch.cancelHours = edits[k] === '' ? null : Number(edits[k]); else patch[k] = Number(edits[k]); }
        for (const k of flagKeys) patch[k] = flags[k];
        await saveMassageRules({ ...patch, ...(roomKeys.length ? { rooms: roomKeys.map((r) => ({ id: r.id, bufferMin: Number(edits[`room:${r.id}`]) })) } : {}) });
        if (roomKeys.length) await refreshed(reloadCatalog(true));
        done([...ruleKeys, ...roomKeys.map((r) => `room:${r.id}`)]);
        setFlags({});
      }
      for (const [key, text] of Object.entries(edits).filter(([k]) => k.includes('|'))) {
        const [tid, vid] = key.split('|');
        await saveBreak({ ...(owner ? { id: tid } : {}), variantId: vid || null, minutes: text === '' ? null : Number(text) });
        done([key]);
      }
      notify('Zapisano', 'Klienci od razu widzą nowe wolne godziny. Umówione wizyty zostają bez zmian.');
    } catch (e) { notify('Nie udało się zapisać', (e as Error).message); } finally { setBusy(false); }
  };

  const treatments = t ? cat.services.filter((x) => isBookable(x) && (x.providerId ? x.providerId === t.id : t.allServices || t.serviceIds.includes(x.id)))
    .map((x) => ({ s: x, variants: x.variants.filter((v) => offersVariant(t, v)) })).filter((x) => x.variants.length) : [];
  const field = (key: string, value: string, was: string, label: string, unit: string, placeholder = '') => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <TextInput value={value} editable={canEdit && !busy} keyboardType="number-pad" maxLength={5} placeholder={placeholder} placeholderTextColor="#A99A8C" accessibilityLabel={`${label}, ${unit === 'h' ? 'godziny' : unit === 'min' ? 'minuty' : unit === 'dni' ? 'dni' : 'liczba'}`}
        selectTextOnFocus onChangeText={(x) => set(key, x, was)} style={[as.input, { width: 84, textAlign: 'center' }, key in edits && { borderColor: A.accent }]} />
      <Text style={[as.body, { width: 34 }]}>{unit}</Text>
    </View>
  );
  const line = { flexDirection: 'row', alignItems: 'center', gap: 10, borderTopWidth: 1, borderColor: A.line, paddingTop: 10 } as const;

  return (
    <>
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Text style={as.h1}>{owner ? 'Przerwy i godziny' : 'Moje przerwy'}</Text>
        {owner ? (
          <>
            <Card>
              <Text style={as.h2}>Dla wszystkich</Text>
              {RULES.map((r) => (
                <View key={r.key} style={line}>
                  <View style={{ flex: 1 }}><Label hint={r.hint}>{r.label}</Label></View>
                  {field(r.key, ruleText(r.key), rules[r.key] == null ? '' : String(rules[r.key]), r.label, r.unit)}
                </View>
              ))}
              <Text style={as.hint}>Przykład: masaż 60 min o 12:00 → następny od {nextAfter('12:00', 60, general)}, masaż 90 min o 12:00 → następny od {nextAfter('12:00', 90, general)}.</Text>
              {FLAGS.map((f) => (
                <View key={f.key} style={[line, { paddingTop: 4 }]}>
                  <View style={{ flex: 1 }}>
                    <ToggleRow label={f.label} hint={f.hint} value={flagOn(f.key)} onChange={(v) => { if (!busy) setFlag(f.key, v); }} />
                  </View>
                </View>
              ))}
            </Card>
            {rooms.length ? (
              <Card>
                <Text style={as.h2}>Sprzątanie gabinetu</Text>
                <Text style={as.hint}>Tyle po masażu zajęty jest sam gabinet, także dla innej osoby.</Text>
                {rooms.map((r) => (
                  <View key={r.id} style={line}>
                    <Text style={[as.body, { flex: 1 }]}>{r.name}</Text>
                    {field(`room:${r.id}`, roomText(r), String(r.bufferMin), `Sprzątanie: ${r.name}`, 'min')}
                  </View>
                ))}
              </Card>
            ) : null}
            <Text style={as.h2}>U masażysty</Text>
            <View style={as.wrap}>{staff.map((x) => <Pill key={x.id} label={x.name} selected={x.id === pickedId} onPress={() => setPickedId(x.id)} />)}</View>
          </>
        ) : null}

        {t ? (
          <>
            {!canEdit ? <Card><Text style={as.body}>Samodzielna zmiana oferty jest teraz wyłączona. Napisz do właściciela Zapiecka.</Text></Card> : null}
            <Card>
              <View style={[line, { borderTopWidth: 0, paddingTop: 0 }]}>
                <View style={{ flex: 1 }}><Label hint={`Puste = ogólna Zapiecka (${general} min). 0 = bez przerwy`}>{owner ? `${t.name}: po każdym masażu` : 'Po każdym masażu'}</Label></View>
                {field(`${t.id}|`, breakText(t.id, null), saved(t.id, null), 'Przerwa po każdym masażu', 'min', String(general))}
              </View>
            </Card>
            <Card>
              <Label hint="Po dłuższym zabiegu możesz potrzebować więcej czasu. Puste = jak po każdym masażu">Po wybranym zabiegu</Label>
              {!treatments.length ? <Text style={as.hint}>{owner ? 'Ta osoba nie ma jeszcze masaży w ofercie.' : 'Nie masz jeszcze masaży w ofercie.'}</Text> : null}
              {treatments.map(({ s, variants }) => variants.map((v) => {
                const text = breakText(t.id, v.id), rest = text === '' ? personBreak : Number(text);
                return (
                  <View key={v.id} style={line}>
                    <View style={{ flex: 1 }}>
                      <Text style={as.body}>{s.name}, {v.label ? `${v.label}, ` : ''}{fmtMinutes(v.minutes)}</Text>
                      <Text style={as.hint}>12:00 → następny od {nextAfter('12:00', v.minutes, rest)}</Text>
                    </View>
                    {field(`${t.id}|${v.id}`, text, saved(t.id, v.id), `Przerwa po: ${s.name}, ${v.minutes} min`, 'min', String(personBreak))}
                  </View>
                );
              }))}
            </Card>
          </>
        ) : null}
        <Text style={as.hint}>Przerwa dotyczy rezerwacji klientów. {owner ? 'Ty i masażyści możecie' : 'Ty i właściciel możecie'} wpisać wizytę bliżej, aplikacja tylko zapyta.</Text>
      </ScrollView>
      <BottomBar>
        {changed ? <Btn label="Cofnij zmiany" kind="secondary" onPress={() => confirmAsk('Cofnąć zmiany?', 'Liczby i przełączniki wrócą do zapisanych.', 'Cofnij', () => { setEdits({}); setFlags({}); })} style={{ flex: 1 }} /> : null}
        <Btn label={busy ? 'Zapisuję…' : changed ? `Zapisz (${changed})` : 'Zapisane'} onPress={busy || !changed ? undefined : save} disabled={busy || !changed} style={{ flex: 2 }} />
      </BottomBar>
    </>
  );
}
