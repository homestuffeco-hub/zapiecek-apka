// Panel → Zapytania → zmiana potwierdzonego wynajmu (0060) i wspólny wybór terminu wynajmu.
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { A, as, Btn, Field, Label, Pill, Row, Stepper } from './admin-ui';
import { formatPrice } from './catalog';
import { deskMay } from './desk';
import { useDays } from './clock';
import { moneyFromText, numberFromText } from './number-text';
import type { Inquiry, RentalEdit } from './owner';
import { loadRentalAdmin, quote, type Quote, type RentalSettings } from './rental';
import { useSession } from './session';
import { dayLabel, dayOf, formatTime, isoDate, timeRange } from './slots';
import { notify } from './ui';

const toHHMM = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const fmtDur = (m: number) => (m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`);

export type Term = { day: string; startMin: number; duration: number };
export const termOf = (start: Date, end: Date): Term =>
  ({ day: isoDate(start), startMin: start.getHours() * 60 + start.getMinutes(), duration: Math.max(60, Math.round((+end - +start) / 60_000)) });
export const termDates = (t: Term) => {
  const d = dayOf(t.day).date;
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, t.startMin);
  return { start, end: new Date(+start + t.duration * 60_000) };
};

export function TermPicker({ value, onChange }: { value: Term; onChange: (t: Term) => void }) {
  const days = useDays(180);
  // trwający wynajem mógł zacząć się wczoraj — jego dzień też musi być na liście
  const list = useMemo(() => { const l = days.map((d) => isoDate(d.date)); return l.includes(value.day) ? l : [value.day, ...l]; }, [days, value.day]);
  const { start, end } = termDates(value);
  return (
    <>
      <Text style={[as.body, { fontWeight: '800' }]}>Wybrany termin: {dayLabel(dayOf(value.day))}, {timeRange(start, end)}</Text>
      <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
        {list.map((iso) => {
          const d = dayOf(iso);
          const on = iso === value.day;
          return (
            <Pressable key={iso} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={`Wynajem ${dayLabel(d)}`} onPress={() => onChange({ ...value, day: iso })}
              style={{ minWidth: 54, minHeight: 60, paddingVertical: 8, paddingHorizontal: 6, borderRadius: 12, alignItems: 'center', justifyContent: 'center', borderWidth: 1,
                borderColor: on ? A.accent : A.line, backgroundColor: on ? A.accent : A.card }}>
              <Text style={{ fontSize: 11, color: on ? '#fff' : A.muted }}>{d.dow}</Text>
              <Text style={{ fontSize: 17, fontWeight: '800', color: on ? '#fff' : A.text }}>{d.num}</Text>
              <Text style={{ fontSize: 10, color: on ? '#fff' : A.muted }}>{d.mon}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <Row right={<Stepper label="Początek wynajmu" value={value.startMin} step={30} min={0} max={23 * 60 + 30} format={toHHMM} onChange={(startMin) => onChange({ ...value, startMin })} />}>
        <Label>Od</Label>
      </Row>
      <Row right={<Stepper label="Czas wynajmu" value={value.duration} step={30} min={60} max={72 * 60} format={fmtDur} onChange={(duration) => onChange({ ...value, duration })} />}>
        <Label hint={`do ${formatTime(end)}${isoDate(end) !== isoDate(start) ? ` (${dayLabel(dayOf(isoDate(end)))})` : ''}`}>Jak długo</Label>
      </Row>
    </>
  );
}

const sameKeys = (a: string[], b: string[]) => a.length === b.length && a.every((k) => b.includes(k));

/** owner = false: recepcja (0094). Cena idzie za cennikiem; gdy ustalił ją właściciel, on też zmienia, za co jest. Ukrytego telefonu nie da się wymazać. */
export function RentalEditForm({ q, owner, busy, onSave, onClose }: { q: Inquiry; owner: boolean; busy: boolean; onSave: (patch: RentalEdit) => void; onClose: () => void }) {
  const phones = deskMay(useSession(), 'phones');
  const sauna = q.kind === 'sauna';
  const locked = !owner && (!sauna || q.price !== q.quote); // cena nie z cennika: baza odmówi zmiany liczby osób i pozycji
  const oldKeys = q.packages.map((p) => p.key).filter(Boolean);
  const [term, setTerm] = useState<Term>(() => termOf(q.start!, q.end!));
  const [keys, setKeys] = useState(oldKeys);
  const [people, setPeople] = useState(q.people == null ? '' : String(q.people));
  const [whisks, setWhisks] = useState(String(q.whisks ?? 0));
  const [price, setPrice] = useState(q.price == null ? '' : String(q.price));
  const [name, setName] = useState(q.name);
  const [phone, setPhone] = useState(q.phone ?? '');
  const [settings, setSettings] = useState<RentalSettings | null>(null);
  useEffect(() => { if (sauna) loadRentalAdmin().then(setSettings).catch((e) => notify('Nie udało się wczytać cennika', (e as Error).message)); }, [sauna]);

  const nPeople = numberFromText(people), nWhisks = numberFromText(whisks) ?? 0, nPrice = moneyFromText(price);
  let calc: Quote | null = null;
  let calcError: string | null = null;
  if (sauna && settings) { try { calc = quote(settings, keys, nPeople ?? 0, nWhisks); } catch (e) { calcError = (e as Error).message; } }
  const offer = (settings?.packages ?? []).filter((p) => p.visible);

  const save = () => {
    const { start, end } = termDates(term);
    if (owner && nPrice != null && (!Number.isFinite(nPrice) || nPrice < 0)) return notify('Popraw cenę', 'Wpisz kwotę w złotych, np. 540.');
    if (nPeople != null && !(Number.isInteger(nPeople) && nPeople > 0)) return notify('Popraw liczbę osób');
    if (sauna && nPeople == null) return notify('Wpisz liczbę osób');
    const peopleChanged = nPeople !== q.people, whisksChanged = nWhisks !== (q.whisks ?? 0), keysChanged = !sameKeys(keys, oldKeys);
    if (keysChanged && !calc) return notify('Co jest wynajęte', calcError ?? 'Cennik jeszcze się wczytuje. Spróbuj za chwilę.');
    const patch: RentalEdit = {
      ...(+start !== +q.start! || +end !== +q.end! ? { start: start.toISOString(), end: end.toISOString() } : {}),
      ...(owner && nPrice !== q.price ? { price: nPrice == null ? '' : String(nPrice) } : {}),
      ...(peopleChanged ? { people: nPeople } : {}), ...(sauna && whisksChanged ? { whisks: nWhisks } : {}),
      // pozycje liczy baza; gdy czegoś nie ma już w cenniku, zostają takie jak były
      ...(sauna && calc && (keysChanged || peopleChanged || whisksChanged) ? { packages: keys } : {}),
      ...(name.trim() !== q.name ? { name: name.trim() } : {}), ...(phones && phone.trim() !== (q.phone ?? '') ? { phone: phone.trim() } : {}),
    };
    if (!Object.keys(patch).length) return notify('Nic się nie zmieniło');
    onSave(patch);
  };

  return (
    <View style={{ gap: 12 }}>
      <TermPicker value={term} onChange={setTerm} />
      {sauna && !locked ? (
        <>
          <Label>Co jest wynajęte</Label>
          <View style={as.wrap}>
            {offer.map((p) => <Pill key={p.key} label={p.name} selected={keys.includes(p.key)} onPress={() => setKeys(keys.includes(p.key) ? keys.filter((k) => k !== p.key) : [...keys, p.key])} />)}
          </View>
        </>
      ) : null}
      {locked ? null : <Field label="Liczba osób" value={people} onChangeText={(t) => setPeople(t.replace(/\D/g, ''))} keyboardType="number-pad" />}
      {sauna && !locked ? <Field label="Witki (szt.)" value={whisks} onChangeText={(t) => setWhisks(t.replace(/\D/g, ''))} keyboardType="number-pad" /> : null}
      {owner ? <Field label="Cena za wynajem (zł)" value={price} onChangeText={(t) => setPrice(t.replace(/[^\d.,]/g, ''))} keyboardType="decimal-pad" />
        : <Text style={as.hint}>{locked ? `${q.price != null ? `Cena: ${formatPrice(q.price)}. ` : ''}Ustalił ją właściciel, więc on zmienia też liczbę osób i to, co jest wynajęte.`
          : `${calc && calc.total !== q.price ? `Nowa cena z cennika: ${formatPrice(calc.total)}${q.price != null ? ` (teraz ${formatPrice(q.price)})` : ''}. ` : q.price != null ? `Cena: ${formatPrice(q.price)}. ` : ''}Inną cenę ustala właściciel.`}</Text>}
      {owner && calc && calc.total !== nPrice ? <Btn kind="link" label={`Wg cennika: ${formatPrice(calc.total)}. Wpisz tę cenę`} style={{ alignSelf: 'flex-start' }} onPress={() => setPrice(String(calc!.total))} /> : null}
      {calcError && !locked ? <Text style={as.hint}>Cennik: {calcError}{owner ? ' Cenę możesz wpisać dowolną.' : ''}</Text> : null}
      <Field label="Imię i nazwisko" value={name} onChangeText={setName} max={80} />
      {phones ? <Field label="Telefon" value={phone} onChangeText={setPhone} keyboardType="phone-pad" /> : null}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Btn label="Nie zmieniaj" kind="secondary" style={{ flex: 1 }} onPress={onClose} />
        <Btn label={busy ? 'Zapisuję…' : 'Zapisz zmiany'} style={{ flex: 1 }} onPress={busy ? undefined : save} disabled={busy} />
      </View>
    </View>
  );
}
