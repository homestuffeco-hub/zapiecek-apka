// Portfel klienta (Panel → Program lojalnościowy → szukaj): saldo, karta wizyt, wydatki, polecenia, historia;
// ręczna korekta dukatów (zawsze z powodem — klient go widzi) i pieczątek.
import { Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Linking, ScrollView, Text, View } from 'react-native';
import { A, as, Btn, Card, Field, ModeBadge, OwnerGate, Pill } from '@/src/admin-ui';
import { adjustDukaty, adjustStamps, dukaty, ENTRY_LABEL, loadClientWallet, mult, plDate, zl, type ClientWallet } from '@/src/loyalty';
import { StampDots } from '@/src/loyalty-ui';
import { formatDateTime } from '@/src/slots';
import { updateClient } from '@/src/owner';
import { confirmAsk, notify } from '@/src/ui';

export default function ClientWalletScreen() {
  return <OwnerGate title="Portfel klienta"><ClientWalletView /></OwnerGate>;
}

function ClientWalletView() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const [w, setW] = useState<ClientWallet | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pts, setPts] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [fName, setFName] = useState('');
  const [fPhone, setFPhone] = useState('');
  const [fBirth, setFBirth] = useState('');
  const load =useCallback(() => { if (id) loadClientWallet(id).then(setW).catch((e) => setError((e as Error).message)); }, [id]);
  useEffect(() => { load(); }, [load]);

  const adjust = (sign: 1 | -1) => {
    const n = Math.abs(parseInt(pts.replace(/\D/g, ''), 10));
    if (!n) return notify('Wpisz liczbę dukatów');
    if (note.trim().length < 3) return notify('Wpisz powód', 'Np. „przeprosiny za spóźnienie” albo „pomyłka przy rozliczeniu”. Klient zobaczy go w historii.');
    confirmAsk(sign > 0 ? 'Dodać dukaty?' : 'Odjąć dukaty?', `${sign > 0 ? '+' : '−'}${dukaty(n)} · ${note.trim()}`, sign > 0 ? 'Dodaj' : 'Odejmij', async () => {
      setBusy(true);
      try { setW(await adjustDukaty(w!.id, sign * n, note)); setPts(''); setNote(''); notify('Zapisano', sign > 0 ? 'Klient dostał powiadomienie o prezencie.' : undefined); }
      catch (e) { notify('Nie udało się', (e as Error).message); }
      finally { setBusy(false); }
    });
  };
  const saveClient = async () => {
    const birth = fBirth.trim();
    if (birth && !/^\d{4}-\d{2}-\d{2}$/.test(birth)) return notify('Data urodzenia', 'Wpisz w formie 1980-05-17 albo zostaw puste.');
    setBusy(true);
    try { await updateClient(w!.id, { fullName: fName, phone: fPhone, birthDate: birth || null }); setEditing(false); notify('Zapisano'); load(); }
    catch (e) { notify('Nie udało się zapisać', (e as Error).message); }
    finally { setBusy(false); }
  };
  const stamp = (d: 1 | -1) => adjustStamps(w!.id, d, d > 0 ? 'Dodane ręcznie' : undefined).then(setW).catch((e) => notify('Nie udało się', (e as Error).message));

  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: 'Portfel klienta', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        {error ? <Text style={{ color: A.danger }}>{error}</Text> : null}
        {!w && !error ? <Text style={as.hint}>Wczytuję…</Text> : null}
        {w ? (
          <>
            <Card>
              <Text style={as.h2}>{w.name}</Text>
              <Text style={as.hint}>{[w.email, w.phone, w.birthDate ? `urodziny ${plDate(w.birthDate).slice(0, 5)}` : null].filter(Boolean).join(' · ')}</Text>
              {w.phone ? <Btn kind="link" label={`Zadzwoń: ${w.phone}`} onPress={() => Linking.openURL(`tel:${w.phone!.replace(/[^+0-9]/g, '')}`)} /> : null}
              <Text style={{ fontSize: 26, fontWeight: '800', color: A.text }}>{dukaty(w.balance)} = {zl(w.value)}</Text>
              <Text style={as.hint}>Portfel Zapiecka{w.therapists.length ? ` · u masażystów: ${w.therapists.map((t) => `${t.name} ${dukaty(t.balance)}, karta ${t.card.count}/${t.card.size}`).join(' · ')}` : ''}</Text>
              <Text style={as.body}>{w.visits} rozliczonych wizyt · zapłacił na miejscu {zl(w.spent)}</Text>
              <Text style={as.hint}>{[w.referredBy ? `polecił(a): ${w.referredBy}` : null, w.friends ? `poleconych osób: ${w.friends}` : null].filter(Boolean).join(' · ') || 'Bez poleceń'}</Text>
            </Card>

            <Card>
              <Text style={as.h2}>Dane klienta</Text>
              {editing ? (
                <>
                  <Field label="Imię i nazwisko" value={fName} onChangeText={setFName} max={80} />
                  <Field label="Telefon" value={fPhone} onChangeText={setFPhone} keyboardType="phone-pad" max={30} />
                  <Field label="Data urodzenia" hint="RRRR-MM-DD, albo puste" value={fBirth} onChangeText={setFBirth} max={10} placeholder="np. 1980-05-17" />
                  <Text style={as.hint}>E-mail należy do konta logowania i tu się go nie zmienia.</Text>
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <Btn label="Anuluj" kind="secondary" style={{ flex: 1 }} onPress={() => setEditing(false)} />
                    <Btn label={busy ? 'Zapisuję…' : 'Zapisz'} style={{ flex: 1 }} onPress={busy ? undefined : saveClient} disabled={busy} />
                  </View>
                </>
              ) : (
                <Btn label="Popraw dane klienta" kind="secondary" onPress={() => { setFName(w.name ?? ''); setFPhone(w.phone ?? ''); setFBirth(w.birthDate ?? ''); setEditing(true); }} />
              )}
            </Card>

            <Card>
              <Text style={as.h2}>Karta wizyt {w.card.count}/{w.card.size}</Text>
              <StampDots count={w.card.count} size={w.card.size} light />
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <Btn label="− pieczątka" kind="secondary" style={{ flex: 1 }} onPress={() => stamp(-1)} disabled={!w.card.count} />
                <Btn label="+ pieczątka" kind="secondary" style={{ flex: 1 }} onPress={() => stamp(1)} />
              </View>
              <Text style={as.hint}>Ręcznie np. za wizytę sprzed aplikacji. Komplet — klient od razu dostaje bon nagrodę.</Text>
            </Card>

            <Card>
              <Text style={as.h2}>Dodaj albo odejmij dukaty</Text>
              <View style={as.wrap}>{[50, 100, 200, 500].map((n) => <Pill key={n} label={String(n)} selected={pts === String(n)} onPress={() => setPts(String(n))} />)}</View>
              <Field label="Liczba dukatów" value={pts} onChangeText={(t) => setPts(t.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" placeholder="np. 100" />
              <Field label="Powód (klient go zobaczy)" value={note} onChangeText={setNote} max={200} placeholder="np. przeprosiny za spóźnienie" />
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <Btn label="Odejmij" kind="secondary" style={{ flex: 1 }} onPress={busy ? undefined : () => adjust(-1)} disabled={busy} />
                <Btn label="Dodaj" style={{ flex: 1 }} onPress={busy ? undefined : () => adjust(1)} disabled={busy} />
              </View>
            </Card>

            <Card>
              <Text style={as.h2}>Historia</Text>
              {!w.history.length ? <Text style={as.hint}>Jeszcze nic.</Text> : null}
              {w.history.map((e) => (
                <View key={e.id} style={{ flexDirection: 'row', gap: 10, borderTopWidth: 1, borderColor: A.line, paddingTop: 6 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={[as.body, e.undone && { textDecorationLine: 'line-through', color: A.muted }]}>{ENTRY_LABEL[e.kind] ?? e.kind}{e.note && e.note !== ENTRY_LABEL[e.kind] ? ` · ${e.note}` : ''}</Text>
                    <Text style={as.hint}>{formatDateTime(new Date(e.at))}{e.multiplier && e.multiplier > 1 ? ` · ${mult(e.multiplier)}` : ''}
                      {e.points > 0 && e.remaining != null && !e.undone ? ` · zostało ${e.remaining}, ważne do ${plDate(e.expiresOn)}` : ''}</Text>
                  </View>
                  <Text style={{ fontWeight: '800', color: e.points > 0 ? A.ok : A.muted }}>{e.points > 0 ? '+' : '−'}{Math.abs(e.points)}</Text>
                </View>
              ))}
            </Card>
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}
