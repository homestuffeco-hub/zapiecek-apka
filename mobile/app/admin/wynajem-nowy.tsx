import { router, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { A, as, Btn, Card, DeskGate, Field, Label, ModeBadge, Pill } from '@/src/admin-ui';
import { formatPrice } from '@/src/catalog';
import { moneyFromText, numberFromText } from '@/src/number-text';
import { addRental } from '@/src/owner';
import { loadRentalAdmin, quote, type Quote, type RentalSettings } from '@/src/rental';
import { TermPicker, termDates, type Term } from '@/src/rental-edit';
import { useSession } from '@/src/session';
import { isoDate } from '@/src/slots';
import { notify } from '@/src/ui';


// Panel → Zapytania o wynajem → „+ Wpisz wynajem” (uwaga Pawła nr 37): klient zadzwonił i zarezerwował saunę.
// Właściciel albo recepcja (0094, cena tylko z cennika) wpisuje termin, co jest wynajęte i kontakt; baza od razu blokuje strefę saun (admin_add_rental, 0070).
export default function NewRentalScreen() {
  return <DeskGate title="Wpisz wynajem"><NewRental /></DeskGate>;
}

function NewRental() {
  const owner = useSession().isOwner;
  const [settings, setSettings] = useState<RentalSettings | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [term, setTerm] = useState<Term>(() => ({ day: isoDate(new Date(Date.now() + 86_400_000)), startMin: 18 * 60, duration: 3 * 60 }));
  const [ownDuration, setOwnDuration] = useState(false); // dopóki właściciel nie zmieni czasu, czas idzie za cennikiem
  const [keys, setKeys] = useState<string[]>([]);
  const [people, setPeople] = useState('');
  const [whisks, setWhisks] = useState('0');
  const [price, setPrice] = useState<string | null>(null); // null = cena z cennika
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoadError(null);
    loadRentalAdmin().then((s) => { if (!cancelled) setSettings(s); }).catch((e) => { if (!cancelled) setLoadError((e as Error).message); });
    return () => { cancelled = true; };
  }, [attempt]);

  const nPeople = numberFromText(people), nWhisks = numberFromText(whisks) ?? 0;
  let calc: Quote | null = null;
  let calcError: string | null = null;
  if (settings && keys.length && nPeople != null) { try { calc = quote(settings, keys, nPeople, nWhisks); } catch (e) { calcError = (e as Error).message; } }
  const hours = calc?.hours ?? null;
  useEffect(() => { if (hours && !ownDuration) setTerm((t) => ({ ...t, duration: hours * 60 })); }, [hours, ownDuration]);

  const offer = (settings?.packages ?? []).filter((p) => p.visible);
  const paidWhisks = offer.some((p) => keys.includes(p.key) && p.whisks === 'paid');
  const priceText = price ?? (calc ? String(calc.total) : '');
  const nPrice = moneyFromText(priceText);
  const onTerm = (t: Term) => { if (t.duration !== term.duration) setOwnDuration(true); setTerm(t); };
  const toggle = (k: string) => setKeys((cur) => (cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]));

  const save = async () => {
    if (!keys.length) return notify('Co jest wynajęte?', 'Zaznacz saunę albo jacuzzi.');
    if (nPeople == null || !Number.isInteger(nPeople) || nPeople < 1) return notify('Wpisz liczbę osób');
    if (!calc) return notify('Co jest wynajęte', calcError ?? 'Cennik jeszcze się wczytuje. Spróbuj za chwilę.');
    if (nPrice != null && (!Number.isFinite(nPrice) || nPrice < 0)) return notify('Popraw cenę', 'Wpisz kwotę w złotych, np. 540.');
    if (name.trim().length < 2) return notify('Wpisz imię i nazwisko klienta');
    if (!phone.trim()) return notify('Wpisz telefon klienta', 'Klient nie ma konta w aplikacji — telefon to jedyny kontakt z nim.');
    const { start, end } = termDates(term);
    setBusy(true);
    try {
      await addRental({ start: start.toISOString(), end: end.toISOString(), name: name.trim(), phone: phone.trim(), people: nPeople, packages: keys, whisks: nWhisks,
        ...(price == null ? {} : { price: nPrice == null ? '' : String(nPrice) }), note: note.trim() }, calc);
      notify('Termin zablokowany', 'Wynajem jest w planie dnia. Klient nie ma konta, więc zadzwoń do niego.');
      router.back();
    } catch (e) {
      notify('Nie udało się zapisać', (e as Error).message);
      setBusy(false);
    }
  };

  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: 'Wpisz wynajem', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Text style={as.h1} accessibilityRole="header">Sauna na wyłączność z telefonu</Text>
        <Text style={as.hint}>Klient zadzwonił i zarezerwował? Wpisz termin i dane — strefa saun od razu będzie zajęta, a wynajem pojawi się w planie dnia. Gabinety masażu zostają wolne.</Text>

        <Card>
          <Label>Termin</Label>
          <TermPicker value={term} onChange={onTerm} />
        </Card>

        <Card>
          <Label hint="Cena i czas liczą się z cennika">Co jest wynajęte</Label>
          {loadError ? (
            <>
              <Text style={{ color: A.danger }}>Nie udało się wczytać cennika: {loadError}</Text>
              <Btn kind="secondary" label="Spróbuj ponownie" onPress={() => setAttempt((n) => n + 1)} style={{ alignSelf: 'flex-start' }} />
            </>
          ) : !settings ? <Text style={as.hint}>Wczytuję cennik…</Text> : !offer.length ? (
            <Text style={as.hint}>{owner ? 'Cennik jest pusty. Dodaj pozycje w Panel → Sauna na wyłączność.' : 'Cennik jest pusty. Pozycje dodaje właściciel.'}</Text>
          ) : (
            <View style={as.wrap}>
              {offer.map((p) => <Pill key={p.key} label={`${keys.includes(p.key) ? '✓ ' : ''}${p.name}`} selected={keys.includes(p.key)} onPress={() => toggle(p.key)} />)}
            </View>
          )}
          <Field label="Liczba osób" value={people} onChangeText={(t) => setPeople(t.replace(/\D/g, ''))} keyboardType="number-pad" placeholder="np. 6" />
          {paidWhisks ? <Field label="Witki (szt.)" hint="Płatne według cennika" value={whisks} onChangeText={(t) => setWhisks(t.replace(/\D/g, ''))} keyboardType="number-pad" /> : null}
          {calc ? (
            <View style={{ gap: 2 }}>
              {calc.items.map((i) => <Text key={i.key} style={as.body}>• {i.name} · {i.hours} h · {formatPrice(i.price)}</Text>)}
              <Text style={[as.body, { fontWeight: '800' }]}>Wg cennika: {formatPrice(calc.total)}</Text>
            </View>
          ) : null}
          {calcError ? <Text style={{ color: A.danger }}>{calcError}</Text> : null}
        </Card>

        {owner ? <Card>
          <Field label="Cena (zł)" hint="Podpowiedź z cennika — możesz wpisać inną" value={priceText} onChangeText={(t) => setPrice(t.replace(/[^\d.,]/g, ''))}
            keyboardType="decimal-pad" placeholder="np. 540" />
          {calc && price != null && nPrice !== calc.total ? (
            <Btn kind="link" label={`Wg cennika: ${formatPrice(calc.total)}. Wpisz tę cenę`} style={{ alignSelf: 'flex-start' }} onPress={() => setPrice(null)} />
          ) : null}
        </Card> : null}

        <Card>
          <Field label="Imię i nazwisko" value={name} onChangeText={setName} max={80} autoCapitalize="words" />
          <Field label="Telefon" hint="Klient nie ma konta — wiadomości z aplikacji nie dostanie" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="np. 600 100 200" />
          <Field label="Notatka" hint={owner ? 'Tylko dla Ciebie: zaliczka, ustalenia…' : 'Dla właściciela: ustalenia, prośby klienta. Po zapisaniu zobaczy ją tylko właściciel.'} value={note} onChangeText={setNote} multiline max={2000} />
        </Card>

        <Btn label={busy ? 'Zapisuję…' : 'Zablokuj termin'} onPress={busy ? undefined : save} disabled={busy} />
        <Btn label="Wróć do listy" kind="secondary" onPress={() => router.back()} />
      </ScrollView>
    </View>
  );
}
