// Lista gości na wieczór w saunie albo wydarzenie (panel właściciela): kto przyjdzie, ile osób, kontakt,
// dopisanie gościa z telefonu (zajmuje miejsca jak rezerwacja z aplikacji) i odwołanie.
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { A, as, Btn, Card, Field, Label, Row, Stepper } from './admin-ui';
import { useAvailability } from './availability';
import { askCancel } from './cancel-ask';
import { guestCancelNote, osob } from './event-people';
import { plural } from './plural';
import { saunaAdmin, useSauna, type Guest, type GuestList } from './sauna';
import { useSession } from './session';
import { failTitle } from './sure-booking';
import { notify } from './ui';
import { settleParams, settleSummary } from './settlement';
import { packageDone } from './packages';

/** `start`, `end` = when the event starts and ends (the booking screen offers "Nieobecność" after the start; nobody is told about
 *  a cancelled booking after the end); a sauna evening finds its own hours by `day`. */
export function GuestsCard({ sessionId, day, left, canAdd, version, label, start, end }: {
  sessionId: string | null; day: string | null; left: number; canAdd: boolean; version?: unknown; label?: string; start?: Date | null; end?: Date | null;
}) {
  const { isOwner } = useSession();
  const { sauna } = useSauna();
  const { rules } = useAvailability();
  const evening = day ? sauna?.evenings.find((e) => e.date === day) : null;
  const startsAt = start ?? evening?.start ?? null, endsAt = end ?? evening?.end ?? null;
  const [list, setList] = useState<GuestList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [seats, setSeats] = useState(2);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      setList(await saunaAdmin.guests(sessionId, day));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [sessionId, day]);
  useEffect(() => { load(); }, [load, version]);
  // powrót z „Rozlicz wizytę” — odśwież listę
  const seen = useRef(false);
  useFocusEffect(useCallback(() => { if (seen.current) load(); seen.current = true; }, [load]));

  const add = async () => {
    if (!name.trim()) return notify('Wpisz imię i nazwisko gościa');
    setSaving(true);
    try {
      await saunaAdmin.addGuest({ sessionId, day, seats: Math.min(seats, Math.max(1, left)), name, phone, known: list?.guests.map((g) => g.bookingId) });
      setName(''); setPhone(''); setSeats(2);
      await load();
    } catch (e) {
      notify(failTitle(e, 'Nie udało się dopisać'), (e as Error).message);
      load();
    } finally {
      setSaving(false);
    }
  };
  const cancel = async (g: Guest) => {
    let pack: Awaited<ReturnType<typeof saunaAdmin.packageInfo>>;
    try { pack = await saunaAdmin.packageInfo(g.bookingId); } catch (e) { return notify('Nie udało się', (e as Error).message); } // bez tego nie wiemy, czy druga część ma zostać
    const note = guestCancelNote({ client: g.settle && g.settle.clientId, phone: g.phone }, !!endsAt && +endsAt <= Date.now());
    askCancel({ bookingId: g.bookingId, title: 'Odwołać rezerwację?', message: [`${g.name} · ${osob(g.seats)}. Miejsca wrócą do puli.`, note].filter(Boolean).join('\n\n'), yes: 'Odwołaj',
      rules, hasAccount: !!g.settle?.clientId, pack, owner: isOwner }, async (byClient) => {
      try { await saunaAdmin.cancelGuest(g.bookingId, byClient, !!pack && !byClient); if (pack) notify('Rezerwacja odwołana', packageDone(byClient, isOwner)); await load(); } catch (e) { notify('Nie udało się odwołać', (e as Error).message); }
    });
  };

  const guests = list?.guests ?? [];
  const people = guests.reduce((a, g) => a + g.seats, 0);
  return (
    <>
      <Card>
        <Label hint={guests.length ? `${guests.length} ${plural(guests.length, 'rezerwacja', 'rezerwacje', 'rezerwacji')} · razem ${osob(people)}` : undefined}>Goście</Label>
        {error ? <Text style={{ color: A.danger }}>{error}</Text> : null}
        {!list && !error ? <Text style={as.hint}>Wczytuję…</Text> : null}
        {list && !guests.length ? <Text style={as.hint}>{canAdd ? 'Nikt się jeszcze nie zapisał.' : 'Lista jest pusta.'}</Text> : null}
        {guests.map((g) => (
          <View key={g.bookingId} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, borderTopWidth: 1, borderColor: A.line, paddingTop: 8 }}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[as.body, { fontWeight: '700' }]}>{g.name} · {osob(g.seats)}</Text>
              <Text style={as.hint}>
                {[g.bookedBy ? `rezerwuje: ${g.bookedBy}` : null, g.phone ? `tel. ${g.phone}` : null, g.email, g.note?.replace('tel. (telefon ukryty)', 'telefon ukryty'),
                  g.source === 'admin' ? 'dopisany przez obsługę' : 'z aplikacji'].filter(Boolean).join(' · ')}
              </Text>
              {g.settle ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text style={[as.body, { flex: 1, fontWeight: '700' }, g.settle.settled && { color: A.ok }]}>{settleSummary(g.settle, !!g.pass)}</Text>
                  <Btn kind={g.settle.settled ? 'link' : 'secondary'} label={g.settle.settled ? 'Zmień' : 'Rozlicz'}
                    onPress={() => router.push({ pathname: '/admin/rozlicz', params: settleParams({ bookingId: g.bookingId, name: g.name,
                      what: `${label ?? 'Sauna / wydarzenie'} · ${osob(g.seats)}`, price: g.price ?? null, pass: !!g.pass, s: g.settle! }) })} />
                </View>
              ) : null}
            </View>
            {/* po końcu zmienia i odwołuje tylko właściciel (0094, 0096), więc recepcja nie dostaje przycisków, które i tak odmówią */}
            {g.settle?.settled || (!isOwner && endsAt && +endsAt <= Date.now()) ? null : (
              <View style={{ alignItems: 'flex-end' }}>
                <Btn label="Zmień" kind="link" onPress={() => router.push({ pathname: '/admin/rezerwacja', params: { bookingId: g.bookingId,
                  kind: day ? 'evening' : 'event', name: g.name, note: g.note ?? '', seats: String(g.seats), what: `${label ?? 'Sauna / wydarzenie'} · ${osob(g.seats)}`,
                  start: startsAt?.toISOString() ?? '', walkIn: g.settle && !g.settle.clientId ? '1' : '0' } })} />
                <Btn label="Odwołaj" kind="link" onPress={() => cancel(g)} />
              </View>
            )}
          </View>
        ))}
        {list?.waiting.length ? (
          <View style={{ gap: 4, borderTopWidth: 1, borderColor: A.line, paddingTop: 8 }}>
            <Text style={as.label}>Lista oczekujących ({list.waiting.length})</Text>
            {list.waiting.map((w, i) => (
              <Text key={`${w.email}-${i}`} style={as.hint}>{i + 1}. {w.name} · {osob(w.seats)}{w.phone ? ` · tel. ${w.phone}` : ''}{w.email ? ` · ${w.email}` : ''}</Text>
            ))}
            <Text style={as.hint}>Gdy zwolni się miejsce, zadzwoń albo napisz do pierwszej osoby z listy.</Text>
          </View>
        ) : null}
      </Card>

      {canAdd ? (
        <Card>
          <Label hint="Rezerwacja przez telefon albo Messengera — wpisz ją tutaj, żeby limit miejsc się zgadzał">Dopisz gościa</Label>
          <Field label="Imię i nazwisko" value={name} onChangeText={setName} max={80} placeholder="np. Anna Kowalska" />
          <Field label="Telefon" hint="Opcjonalnie" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="np. 600 100 200" />
          <Row right={<Stepper label="Liczba osób" value={Math.min(seats, Math.max(1, left))} step={1} min={1} max={Math.max(1, left)} format={(v) => String(v)} onChange={setSeats} />}>
            <Label hint={`Wolnych miejsc: ${left}`}>Liczba osób</Label>
          </Row>
          <Btn label={saving ? 'Zapisuję…' : 'Dopisz gościa'} onPress={add} disabled={saving || left < 1} />
          {left < 1 ? <Text style={as.hint}>{isOwner ? 'Brak wolnych miejsc — zwiększ limit, żeby dopisać kolejną osobę.' : 'Brak wolnych miejsc. Limit zmienia właściciel.'}</Text> : null}
        </Card>
      ) : null}
    </>
  );
}
