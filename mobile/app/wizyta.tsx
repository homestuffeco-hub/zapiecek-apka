// Wizyta prowadzona przez masażystę (0061). Bez bookingId: nowy klient z telefonu. Z bookingId: zmiana terminu, masażu, ceny i odwołanie.
// Właściciel i recepcja (0094) otwierają nową wizytę z planu dnia i wybierają, u kogo. Recepcja: cena z cennika i tylko godziny z grafiku.
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { A, as, Btn, Card, Field, Label, ModeBadge, Pill, ToggleRow } from '@/src/admin-ui';
import { fetchAvailability, useAvailability, withBreak } from '@/src/availability';
import { askCancel } from '@/src/cancel-ask';
import { formatPrice, isBookable, offersVariant, priceFor, priceForAt, roomsOf, therapistDoes, useCatalog, variantLabel } from '@/src/catalog';
import { useDays } from '@/src/clock';
import { breakFor, missingBreak } from '@/src/massage-rules';
import { moneyFromText } from '@/src/number-text';
import { pickRule } from '@/src/price-rules';
import { HEALTH_HINT } from '@/src/remarks';
import { ClientRemarks } from '@/src/remarks-ui';
import { accountMissing, refreshIfStale, useSession } from '@/src/session';
import { dayLabel, dayOf, formatDateTime, formatTime, freeSlots, isoDate } from '@/src/slots';
import { confirmAsk, notify } from '@/src/ui';
import { addVisit, cancelVisit, editVisit, isOutsideSchedule, type VisitEdit } from '@/src/visits';

type P = { bookingId?: string; day?: string; start?: string; name?: string; phone?: string; note?: string; clientRemarks?: string; apart?: string; price?: string; minutes?: string; service?: string; what?: string;
  therapistId?: string; walkIn?: string; locked?: string }; // locked: 'package' = pakiet z sauną, 'price' = cena z promocji Zapiecka
const DAYS_AHEAD = 60;
const parseTime = (t: string) => { const m = /^(\d{1,2})[:.](\d{2})$/.exec(t.trim()); return m && +m[1] < 24 && +m[2] < 60 ? { h: +m[1], m: +m[2] } : null; };

export default function VisitScreen() {
  const s = useSession();
  const p = useLocalSearchParams<P>();
  const cat = useCatalog();
  useFocusEffect(useCallback(() => { refreshIfStale(); }, [])); // the price counted here is saved with the visit, so it needs fresh price rules
  const header = <Stack.Screen options={{ title: p.bookingId ? 'Zmień wizytę' : 'Wpisz klienta', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />;
  const mine = cat.therapists.find((t) => t.id === s.me?.therapistId);
  const desk = !!s.desk && !p.bookingId; // cudzą wizytę recepcja zmienia w /admin/rezerwacja
  const problem = !s.ready ? 'Wczytuję…' : accountMissing(s) ? 'Brak połączenia. Nie udało się wczytać Twojego konta.' : !s.isOwner && !desk && !mine ? 'Wizyty zmieniają masażyści i właściciel. Zaloguj się swoim kontem.'
    : !s.isOwner && !desk && mine?.selfManage === false ? 'Samodzielna zmiana wizyt jest teraz wyłączona — napisz do właściciela Zapiecka.' : null;
  if (problem) return <View style={[as.screen, as.content]}>{header}<Card><Text style={as.body}>{problem}</Text></Card></View>;
  return <View style={as.screen}>{header}<VisitForm p={p} owner={s.isOwner} desk={desk} myId={s.me?.therapistId ?? null} /></View>;
}

function VisitForm({ p, owner, desk, myId }: { p: P; owner: boolean; desk: boolean; myId: string | null }) {
  const cat = useCatalog();
  const DAYS = useDays(DAYS_AHEAD);
  const isNew = !p.bookingId;
  const old = p.start ? new Date(p.start) : null;
  const staff = cat.therapists.filter((t) => t.active);
  const [therapistId, setTherapistId] = useState<string | null>(p.therapistId ?? myId ?? null);
  const t = staff.find((x) => x.id === therapistId) ?? null;
  const listOnly = desk && (!myId || therapistId !== myId); // cudza wizyta wpisywana przez recepcję: cena z cennika i godzina z grafiku
  const [name, setName] = useState(p.name ?? '');
  const [phone, setPhone] = useState(p.phone ?? '');
  const [note, setNote] = useState(p.note ?? '');
  const [day, setDay] = useState(old ? isoDate(old) : p.day ?? isoDate(new Date()));
  const [time, setTime] = useState(old ? formatTime(old) : '');
  const [room, setRoom] = useState<string | null>(null);
  const [serviceId, setServiceId] = useState<string | null>(null);
  const [variantId, setVariantId] = useState<string | null>(null);
  const [typedPrice, setTypedPrice] = useState(p.price ?? '');
  const [ownPrice, setOwnPrice] = useState(false); // true once somebody types a price: the price list no longer changes it
  const [tell, setTell] = useState(true);
  const [clientNote, setClientNote] = useState('');
  const [busy, setBusy] = useState(false);
  const { rules } = useAvailability();
  const [avail, setAvail] = useState<Awaited<ReturnType<typeof fetchAvailability>> | null>(null);
  useEffect(() => { let on = true; fetchAvailability(DAYS_AHEAD + 1).then((a) => { if (on) setAvail(a); }).catch(() => {}); return () => { on = false; }; }, []);

  const services = t ? cat.services.filter((s) => isBookable(s) && therapistDoes(t, s.id) && s.variants.some((v) => offersVariant(t, v))) : [];
  const service = services.find((s) => s.id === serviceId) ?? null;
  const variants = service && t ? service.variants.filter((v) => offersVariant(t, v)) : [];
  const variant = variants.find((v) => v.id === variantId) ?? null;
  const minutes = variant?.minutes ?? (Number(p.minutes) || 0);
  const rooms = roomsOf(cat);
  const locked = !owner && p.locked === 'package', priceLocked = locked || (!owner && p.locked === 'price');
  const hasAccount = !isNew && p.walkIn !== '1';
  const days = DAYS.some((d) => isoDate(d.date) === day) ? DAYS : [dayOf(day), ...DAYS];
  // podpowiedzi wolnych godzin; każdą inną można wpisać ręcznie. Zmieniana wizyta (i sprzątanie po niej) nie zajmuje miejsca samej sobie
  const own = old ? avail?.busy.find((b) => b.roomId && b.therapistId === p.therapistId && +b.start === +old) : null;
  const others = (avail?.busy ?? []).filter((b) => b !== own && !(own && !b.therapistId && b.roomId === own.roomId && +b.start === +own.end));
  const slots = t && minutes && avail ? freeSlots({ day: dayOf(day).date, serviceId: service?.id ?? '', durationMin: minutes, rooms, leadMin: 0, stepMin: avail.rules.stepMin, shifts: avail.shifts, busy: others,
    therapists: [withBreak({ id: t.id, name: t.name, external: t.external, hours: t.hours }, avail.rules, variant?.id)] }) : [];

  const pickService = (id: string) => {
    const s = services.find((x) => x.id === id);
    const v = s && t ? s.variants.find((x) => offersVariant(t, x)) : null;
    setServiceId(id); setVariantId(v?.id ?? null);
  };
  // Price from the price list for the chosen massage, person, day and hour (price rules, 0077). Counted on every render, so it always fits the choice.
  // Without a chosen massage the visit keeps its price: moving it to another day changes nothing (same as in the database).
  const hm = parseTime(time), dayDate = dayOf(day).date;
  const at = hm ? new Date(dayDate.getFullYear(), dayDate.getMonth(), dayDate.getDate(), hm.h, hm.m) : null;
  const auto = (listOnly || !ownPrice) && !priceLocked && !!service && !!variant;
  const base = variant ? priceFor(t, variant) : null;
  const listPrice = service && variant && at ? priceForAt(t, service, variant, at, cat.priceRules) : base;
  const price = auto ? (listPrice == null ? '' : String(listPrice)) : typedPrice;
  const rule = auto && at && listPrice !== base ? pickRule(cat.priceRules, { providerId: t?.id ?? null, serviceId: service.id, variantId: variant.id }, at) : null;

  const run = async (fn: (outside: boolean) => Promise<unknown>, ok: [string, string?], outside = false) => {
    setBusy(true);
    try { await fn(outside); notify(ok[0], ok[1]); router.back(); }
    catch (e) {
      if (isOutsideSchedule(e) && !outside && !listOnly) confirmAsk('Grafik jest wtedy zamknięty', `${(e as Error).message}\n\nZapisać mimo to? Wizyta będzie poza godzinami pracy.`, 'Zapisz mimo to', () => run(fn, ok, true));
      else notify('Nie udało się zapisać', (e as Error).message);
    } finally { setBusy(false); }
  };

  const save = () => {
    if (!at) return notify('Godzina', 'Wybierz wolną godzinę albo wpisz ją w formie 14:30.');
    const start = at;
    const cost = moneyFromText(price);
    if (cost != null && (!Number.isFinite(cost) || cost < 0 || cost > 10000)) return notify('Cena', 'Wpisz kwotę od 0 do 10 000 zł.');
    // przerwa jest dla klientów; tutaj tylko pytamy
    const ownRow = old ? avail?.busy.find((b) => b.roomId && b.therapistId === t?.id && +b.start === +old) : null;
    const gap = t && minutes && avail ? missingBreak(avail.busy, t.id, start, new Date(+start + minutes * 60_000), variant || !ownRow ? breakFor(avail.rules, t.id, variant?.id) : ownRow.breakMin ?? 0, old) : null;
    const gapText = gap === 'before' ? 'Ta wizyta zaczyna się w trakcie przerwy po poprzednim kliencie.' : gap === 'after' ? 'Po tej wizycie zabraknie pełnej przerwy przed następnym klientem.' : '';
    if (isNew) {
      if (!t) return notify('Wybierz masażystę');
      if (!service || !variant) return notify('Wybierz masaż i czas');
      if (name.trim().length < 2) return notify('Wpisz imię klienta');
      const add = () => void run((outside) => addVisit({ therapistId: owner || listOnly ? t.id : undefined, serviceId: service.id, variantId: variant.id, start, resourceId: room, name: name.trim(), phone: phone.trim(), note: note.trim(),
        ...(cost == null || listOnly ? {} : { price: cost }) }, outside), ['Wizyta zapisana', `${name.trim()} · ${formatDateTime(start)}`]);
      return gap ? confirmAsk('Bez pełnej przerwy', `${gapText}\n\nZapisać mimo to?`, 'Zapisz mimo to', add) : add();
    }
    const oldPrice = p.price ? Number(p.price) : null;
    const e: VisitEdit = {
      ...(!locked && old && +start !== +old ? { start } : {}), ...(!locked && room ? { resourceId: room } : {}),
      ...(!locked && service && variant ? { serviceId: service.id, variantId: variant.id } : {}),
      // a typed price goes with a new massage even when it equals the old one; without it the database takes the price list
      ...(!priceLocked && cost != null && (cost !== oldPrice || (ownPrice && !!service && !!variant)) ? { price: cost } : {}),
      ...(name.trim() !== (p.name ?? '').trim() ? { forName: name.trim() } : {}), ...(!hasAccount && phone.trim() !== (p.phone ?? '').trim() ? { phone: phone.trim() } : {}),
      ...(note.trim() !== (p.note ?? '').trim() ? { note: note.trim(), apart: p.apart === '1' } : {}),
    };
    if (!Object.keys(e).length) return notify('Nic nie zmieniono');
    const visible = e.start || e.resourceId || e.serviceId || e.price !== undefined;
    const lines = [e.start ? `Nowy termin: ${formatDateTime(start)}` : null, service && variant ? `Masaż: ${service.name}, ${variant.minutes} min` : null, e.price !== undefined ? `Cena: ${formatPrice(e.price)}` : null,
      e.resourceId ? `Gabinet: ${rooms.find((r) => r.id === room)?.name ?? ''}` : null, e.forName !== undefined ? `Klient: ${e.forName || '—'}` : null, e.phone !== undefined ? `Telefon: ${e.phone || '—'}` : null, e.note !== undefined ? 'Notatka zmieniona' : null].filter(Boolean).join('\n');
    const info = !visible ? '' : !hasAccount ? '\n\nTen klient nie ma konta, więc zadzwoń do niego.' : tell ? '\n\nKlient od razu dostanie wiadomość.' : '\n\nKlient NIE dostanie wiadomości.';
    const warn = gap && (e.start || e.serviceId) ? `\n\nUwaga: ${gapText}` : '';
    confirmAsk('Zapisać zmiany?', lines + warn + info, 'Zapisz', () => run((outside) => editVisit(p.bookingId!, e, { clientNote: tell ? clientNote : '', notify: tell }, outside), ['Zapisano']));
  };
  const cancel = () => askCancel({ bookingId: p.bookingId!, title: 'Odwołać wizytę?', yes: 'Odwołaj wizytę', rules, hasAccount,
    message: `${p.what ?? ''}\n\nTermin będzie znowu wolny. ${!hasAccount ? 'Ten klient nie ma konta, więc zadzwoń do niego.' : tell ? 'Klient od razu dostanie wiadomość.' : 'Klient NIE dostanie wiadomości.'}` },
    (byClient) => run(() => cancelVisit(p.bookingId!, { clientNote: tell ? clientNote : '', notify: tell }, byClient), ['Wizyta odwołana']));

  return (
    <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
      <ModeBadge />
      <Text style={as.h1}>{isNew ? 'Klient z telefonu' : 'Zmień wizytę'}</Text>
      {p.what ? <Text style={as.hint}>{p.what}</Text> : null}
      {locked ? <Card><Text style={as.body}>Ta wizyta jest w pakiecie z sauną. Termin, masaż, cenę i odwołanie załatwia właściciel Zapiecka. Tutaj poprawisz imię i notatkę.</Text></Card> : null}

      {isNew && (owner || desk) ? (
        <Card>
          <Label>U kogo</Label>
          <View style={as.wrap}>{staff.map((x) => <Pill key={x.id} label={x.name} selected={therapistId === x.id} onPress={() => { setTherapistId(x.id); setServiceId(null); setVariantId(null); }} />)}</View>
        </Card>
      ) : null}

      <Card>
        <Field label="Imię i nazwisko" value={name} onChangeText={setName} max={80} placeholder="np. Anna Kowalska" />
        {hasAccount ? (p.phone ? <Text style={as.hint}>Telefon z konta klienta: {p.phone}</Text> : null) : <Field label="Telefon" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="np. 600 100 200" />}
        {p.bookingId ? <ClientRemarks bookingId={p.bookingId} note={p.clientRemarks ?? ''} canDelete /> : null}
        <Field label="Notatka" hint={HEALTH_HINT} value={note} onChangeText={setNote} max={500} multiline />
      </Card>

      {locked ? null : (
        <>
          <Card>
            <Label hint={isNew ? undefined : `Bez wyboru zostaje: ${p.service || 'masaż'}${p.minutes ? ` ${p.minutes} min` : ''}`}>Masaż</Label>
            {t && !services.length ? <Text style={as.hint}>Ta osoba nie ma jeszcze masaży w ofercie.</Text> : null}
            <View style={as.wrap}>{services.map((s) => <Pill key={s.id} label={s.name} selected={serviceId === s.id} onPress={() => pickService(s.id)} />)}</View>
            {variants.length ? (
              <>
                <Label>Czas</Label>
                <View style={as.wrap}>{variants.map((v) => <Pill key={v.id} label={`${variantLabel(v)} · ${formatPrice(priceFor(t, v))}`} selected={variantId === v.id} onPress={() => setVariantId(v.id)} />)}</View>
              </>
            ) : null}
            {priceLocked ? <Text style={as.hint}>Cena jest z promocji Zapiecka, zmienia ją właściciel.</Text>
              : listOnly ? (variant ? <Text style={as.body}>Cena z cennika: {listPrice == null ? 'do ustalenia z właścicielem' : formatPrice(listPrice)}</Text> : null)
              : <Field label="Cena tej wizyty (zł)" hint="Z cennika, możesz wpisać inną" value={price} onChangeText={(x) => { setOwnPrice(true); setTypedPrice(x.replace(/[^\d.,]/g, '')); }} keyboardType="decimal-pad" max={8} />}
            {rule ? <Text style={as.hint}>Cena z regułą: {rule.name}</Text> : null}
          </Card>

          <Card>
            <Label>Dzień</Label>
            <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {days.map((d) => {
                const iso = isoDate(d.date), on = iso === day;
                return (
                  <Pressable key={iso} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={dayLabel(d)} onPress={() => setDay(iso)}
                    style={{ minWidth: 54, minHeight: 60, paddingVertical: 8, paddingHorizontal: 6, borderRadius: 12, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: on ? A.accent : A.line, backgroundColor: on ? A.accent : A.card }}>
                    <Text style={{ fontSize: 11, color: on ? '#fff' : A.muted }}>{d.dow}</Text>
                    <Text style={{ fontSize: 17, fontWeight: '800', color: on ? '#fff' : A.text }}>{d.num}</Text>
                    <Text style={{ fontSize: 10, color: on ? '#fff' : A.muted }}>{d.mon}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
            <Field label="Godzina" value={time} onChangeText={setTime} placeholder="np. 14:30" keyboardType="numbers-and-punctuation" max={5} />
            {minutes && avail ? (
              <>
                <Label hint={slots.length ? undefined : listOnly ? 'Wybierz inny dzień. Wizytę poza grafikiem wpisze właściciel.' : 'Możesz wpisać godzinę ręcznie, także poza grafikiem'}>{slots.length ? `Wolne: ${dayLabel(dayOf(day))}` : `${dayLabel(dayOf(day))}: brak wolnych godzin w grafiku`}</Label>
                <View style={as.wrap}>{slots.map((x) => <Pill key={x.time} label={x.time} selected={time === x.time} onPress={() => setTime(x.time)} />)}</View>
              </>
            ) : null}
            <Label hint="Bez wyboru aplikacja sama znajdzie wolny">Gabinet</Label>
            <View style={as.wrap}>{rooms.map((r) => <Pill key={r.id} label={r.name} selected={room === r.id} onPress={() => setRoom(room === r.id ? null : r.id)} />)}</View>
          </Card>
        </>
      )}

      {hasAccount && !locked ? (
        <Card>
          <ToggleRow label="Powiadom klienta" hint="O zmianie terminu, masażu, ceny albo o odwołaniu" value={tell} onChange={setTell} />
          {tell ? <Field label="Dopisek od Ciebie" hint="Opcjonalnie" value={clientNote} onChangeText={setClientNote} multiline max={300} /> : null}
        </Card>
      ) : null}

      <Btn label={busy ? 'Zapisuję…' : isNew ? 'Zapisz wizytę' : 'Zapisz zmiany'} onPress={busy ? undefined : save} disabled={busy} />
      {!isNew && !locked ? <Btn label="Odwołaj wizytę" kind="danger" onPress={busy ? undefined : cancel} disabled={busy} /> : null}
    </ScrollView>
  );
}
