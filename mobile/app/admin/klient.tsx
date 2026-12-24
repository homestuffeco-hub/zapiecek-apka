// Karta klienta (Panel → Klienci albo Program lojalnościowy → szukaj): saldo, karta wizyt, wydatki, polecenia, historia;
// ręczna korekta dukatów (zawsze z powodem — klient go widzi) i pieczątek.
// Od 0078: notatka i etykiety właściciela, nieobecności i blokada rezerwacji online, ostatnie rezerwacje.
import { Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { A, as, Btn, Card, Field, Label, ModeBadge, OwnerGate, Pill, ToggleRow } from '@/src/admin-ui';
import { addLabel, BLOCK_REASON_MAX, CLIENT_NOTE_MAX, isVip, LABEL_MAX_LENGTH, lateCancelLine, MAX_LABELS, noShowLine, plDate as plDay, type ClientBooking, type ClientFlags, type ClientFlagsPatch } from '@/src/client-flags';
import { loadClientFlags, markNoShow, saveClientFlags } from '@/src/client-flags-api';
import { blockClient, CLIENT_REASON_MAX, loadNotice, reasonProblem, warnClient, type ClientNotice } from '@/src/client-notices';
import { adjustDukaty, adjustStamps, dukaty, ENTRY_LABEL, loadClientWallet, mult, plDate, zl, type ClientWallet } from '@/src/loyalty';
import { StampDots } from '@/src/loyalty-ui';
import { formatDateTime, formatTime } from '@/src/slots';
import { moneyFromText } from '@/src/number-text';
import { updateClient } from '@/src/owner';
import { HEALTH_HINT } from '@/src/remarks';
import { confirmAsk, notify } from '@/src/ui';

export default function ClientWalletScreen() {
  return <OwnerGate title="Klient"><ClientWalletView /></OwnerGate>;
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
    const n = moneyFromText(pts); // „1.000” to nie 1 dukat
    if (!n || !Number.isInteger(n)) return notify('Wpisz liczbę dukatów', 'Całą liczbę, np. 100.');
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
      <Stack.Screen options={{ title: 'Klient', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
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
              <Label>Portfel klienta</Label>
              <Text style={{ fontSize: 26, fontWeight: '800', color: A.text }}>{dukaty(w.balance)} = {zl(w.value)}</Text>
              <Text style={as.hint}>Portfel Zapiecka{w.therapists.length ? ` · u masażystów: ${w.therapists.map((t) => `${t.name} ${dukaty(t.balance)}, karta ${t.card.count}/${t.card.size}`).join(' · ')}` : ''}</Text>
              <Text style={as.body}>{w.visits} rozliczonych wizyt · zapłacił na miejscu {zl(w.spent)}</Text>
              <Text style={as.hint}>{[w.referredBy ? `polecił(a): ${w.referredBy}` : null, w.friends ? `poleconych osób: ${w.friends}` : null].filter(Boolean).join(' · ') || 'Bez poleceń'}</Text>
            </Card>

            <ClientFlagsCards key={w.id} id={w.id} />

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
              <Field label="Liczba dukatów" value={pts} onChangeText={(t) => setPts(t.replace(/[^\d.,]/g, '').slice(0, 6))} keyboardType="number-pad" placeholder="np. 100" />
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

// Label as a chip; the whole chip removes it (48 pt touch area, the ✕ says what the tap does) — like SpecialtyPill in app/profil.tsx.
function LabelPill({ label, disabled, onRemove }: { label: string; disabled: boolean; onRemove: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Usuń etykietę: ${label}`} disabled={disabled} onPress={onRemove} style={{ minHeight: 48, justifyContent: 'center' }}>
      <View style={[as.pill, { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: A.accentSoft, borderColor: A.accentSoft }]}>
        <Text style={as.pillText}>{label}</Text>
        <Text style={[as.pillText, { color: A.accent }]}>✕</Text>
      </View>
    </Pressable>
  );
}

const isPast = (b: ClientBooking) => !!b.start && +new Date(b.start) <= Date.now();
const canMarkNoShow = (b: ClientBooking) => isPast(b) && !b.settled && (b.status === 'confirmed' || b.status === 'pending');
// Says only what is known: a past visit without settlement does not prove that the client came.
function statusWord(b: ClientBooking): string {
  if (b.status === 'cancelled') return b.lateCancel ? 'odwołana w ostatniej chwili' : 'odwołana';
  if (b.status === 'no_show') return 'nieobecność';
  if (b.settled) return 'rozliczona';
  if (b.status === 'completed') return 'zakończona';
  if (!isPast(b)) return 'zaplanowana';
  return b.status === 'pending' ? 'niepotwierdzona' : 'nierozliczona';
}

function BookingRow({ b, busy, onMark }: { b: ClientBooking; busy: boolean; onMark: (b: ClientBooking, on: boolean) => void }) {
  const when = b.start ? `${plDay(b.start)}, ${formatTime(new Date(b.start))}` : 'bez terminu';
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, borderTopWidth: 1, borderColor: A.line, paddingTop: 6 }}>
      <View style={{ flex: 1 }}>
        <Text style={as.body}>{b.title}</Text>
        <Text style={as.hint}>{when}{b.price != null ? ` · ${zl(b.price)}` : ''}</Text>
        <Text style={[as.hint, { fontWeight: '700' }, (b.status === 'no_show' || (b.status === 'cancelled' && b.lateCancel)) && { color: A.danger }]}>{statusWord(b)}</Text>
      </View>
      {canMarkNoShow(b) ? <Btn kind="link" label="Nieobecność" accessibilityLabel={`Zaznacz nieobecność: ${b.title}, ${when}`} disabled={busy} onPress={() => onMark(b, true)} /> : null}
      {b.status === 'no_show' ? <Btn kind="link" label="Cofnij" accessibilityLabel={`Cofnij nieobecność: ${b.title}, ${when}`} disabled={busy} onPress={() => onMark(b, false)} /> : null}
    </View>
  );
}

// Pills and switches while a save is running: dimmed like a disabled Btn and not tappable.
const BUSY = { opacity: 0.6, pointerEvents: 'none' } as const;

// Owner's private data about the client (0078): loaded on its own, so a problem here never hides the wallet.
function ClientFlagsCards({ id }: { id: string }) {
  const [f, setF] = useState<ClientFlags | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null); // unsaved text; null = as saved
  const [reason, setReason] = useState<string | null>(null);
  const [notice, setNotice] = useState<ClientNotice | null>(null); // 0095: ostatnie ostrzeżenie i powód wysłany klientowi
  const [told, setTold] = useState(''); // powód, który klient dostanie w wiadomości
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState<'note' | 'labels' | 'block' | 'reason' | 'visit' | 'warn' | null>(null);
  const req = useRef(0);

  const load = useCallback(async () => {
    const n = ++req.current;
    // bez danych o ostrzeżeniu karta działa dalej, znika tylko jedna linijka
    try { const [d, w] = await Promise.all([loadClientFlags(id), loadNotice(id).catch(() => null)]); if (req.current === n) { setF(d); setNotice(w); setError(null); } return w; }
    catch (e) { if (req.current === n) setError((e as Error).message); return null; }
  }, [id]);
  useEffect(() => { void load(); return () => { req.current++; }; }, [load]);

  if (!f) {
    return (
      <Card>
        <Text style={as.h2}>Notatka, etykiety i rezerwacje</Text>
        {error ? <><Text style={[as.body, { color: A.danger }]}>{error}</Text><Btn label="Spróbuj ponownie" kind="secondary" onPress={load} /></> : <Text style={as.hint}>Wczytuję…</Text>}
      </Card>
    );
  }

  const save = async (what: 'note' | 'labels' | 'block' | 'reason', p: Omit<ClientFlagsPatch, 'clientId'>, done?: () => void) => {
    if (busy) return;
    setBusy(what);
    try {
      const r = await saveClientFlags({ clientId: id, ...p });
      req.current++; // a load started earlier would bring back the old state
      setF(r); setError(null);
      done?.();
    } catch (e) { notify('Nie udało się zapisać', (e as Error).message); } finally { setBusy(null); }
  };
  // a draft is dropped only when nothing was typed while saving
  const saveNote = () => { if (note !== null) void save('note', { note }, () => { setNote((cur) => (cur === note ? null : cur)); notify('Zapisano'); }); };
  const saveReason = () => { if (reason !== null) void save('reason', { blockReason: reason }, () => { setReason((cur) => (cur === reason ? null : cur)); notify('Zapisano'); }); };

  const vip = isVip(f.labels);
  const add = (text: string, done?: () => void) => {
    const r = addLabel(f.labels, text);
    if (r.problem) return notify('Sprawdź etykietę', r.problem);
    void save('labels', { labels: r.list }, done);
  };
  const toggleVip = () => { if (vip) void save('labels', { labels: f.labels.filter((l) => !isVip([l])) }); else add('VIP'); };

  // Ostrzeżenie i blokada wysyłają klientowi wiadomość z powodem (0095). Prywatna notatka o blokadzie zostaje tylko tutaj.
  const tell = async (what: 'warn' | 'block', go: () => Promise<void>) => {
    if (busy) return;
    setBusy(what);
    try { await go(); setTold(''); } catch (e) { notify('Nie udało się', (e as Error).message); } finally { setBusy(null); }
  };
  const warn = () => {
    const problem = reasonProblem(told);
    if (problem) return notify('Wpisz powód', problem);
    confirmAsk('Wysłać ostrzeżenie?', `Klient dostanie w aplikacji wiadomość: jeśli to się powtórzy, rezerwacje online mogą zostać zablokowane.\n\nPowód: ${told.trim()}`, 'Wyślij', () => {
      void tell('warn', async () => { setNotice(await warnClient(id, told)); notify('Wysłane', 'Klient dostał ostrzeżenie w aplikacji.'); });
    });
  };
  const toggleBlock = (on: boolean) => {
    if (busy) return;
    if (on) {
      const problem = reasonProblem(told);
      if (problem) return notify('Wpisz powód', problem);
      confirmAsk('Zablokować rezerwacje?', `${notice?.warnedAt ? '' : 'Klient nie dostał jeszcze ostrzeżenia w aplikacji, a regulamin je obiecuje. Możesz najpierw wysłać ostrzeżenie albo zadzwonić.\n\n'}Klient od razu dostanie wiadomość z powodem: ${told.trim()}\n\nOdblokujesz tu w każdej chwili.`, 'Zablokuj', () => {
        void tell('block', async () => { const r = await blockClient(id, told); req.current++; setF(r); setNotice((cur) => ({ warnedAt: cur?.warnedAt ?? null, reason: told.trim() })); setError(null); });
      });
    } else confirmAsk('Odblokować?', 'Licznik nieobecności zacznie się od nowa.', 'Odblokuj', () => { void save('block', { blocked: false }); });
  };
  const mark = (b: ClientBooking, on: boolean) => {
    if (busy) return;
    const go = async () => {
      setBusy('visit');
      try {
        const r = await markNoShow(b.id, on);
        const w = await load();
        if (on && r.blocked && !f.blocked) notify('Klient zablokowany', `To już ${noShowLine(r.noShows)}, więc rezerwacje online tego klienta są zablokowane. Klient dostał wiadomość z powodem.`);
        else if (on && w?.warnedAt && w.warnedAt !== notice?.warnedAt) notify('Klient dostał ostrzeżenie', 'Kolejna nieobecność zablokuje mu rezerwacje online.');
      } catch (e) { notify('Nie udało się', (e as Error).message); } finally { setBusy(null); }
    };
    if (on) confirmAsk('Zaznaczyć nieobecność?', `${b.title}. Karnet, bon ani dukaty nie wracają same. Żeby je oddać, cofnij nieobecność i odwołaj rezerwację.`, 'Zaznacz nieobecność', () => { void go(); });
    else confirmAsk('Cofnąć nieobecność?', `${b.title}.${f.blocked ? ' Blokada zostanie, zdejmiesz ją osobno.' : ' Rezerwacja znów będzie aktywna.'}`, 'Cofnij nieobecność', () => { void go(); });
  };

  const since = plDay(f.noShowResetAt);
  const blockedOn = plDay(f.blockedAt);
  const noteText = note ?? f.note, reasonText = reason ?? f.blockReason;
  const limit = f.settings.noShowLimit;
  return (
    <>
      {error ? <Card><Text style={[as.body, { color: A.danger }]}>{error}</Text><Btn label="Spróbuj ponownie" kind="secondary" onPress={load} /></Card> : null}
      <Card>
        <Text style={as.h2}>Notatka i etykiety</Text>
        <Field label="Notatka właściciela" hint={`Klient jej nie zobaczy w aplikacji. ${HEALTH_HINT}`} value={noteText} max={CLIENT_NOTE_MAX} multiline onChangeText={setNote} placeholder="np. woli popołudnia" />
        <Btn label={busy === 'note' ? 'Zapisuję…' : 'Zapisz notatkę'} kind="secondary" disabled={!!busy || noteText === f.note || noteText.length > CLIENT_NOTE_MAX} onPress={saveNote} />
        <Label hint="Dotknij etykiety, żeby ją usunąć.">Etykiety{f.labels.length ? ` (${f.labels.length}/${MAX_LABELS})` : ''}</Label>
        <View style={[as.wrap, busy && BUSY]}>
          <Pill label={vip ? '✓ VIP' : 'VIP'} selected={vip} onPress={toggleVip} />
          {f.labels.filter((l) => !isVip([l])).map((l) => <LabelPill key={l} label={l} disabled={!!busy} onRemove={() => { void save('labels', { labels: f.labels.filter((x) => x !== l) }); }} />)}
        </View>
        {f.labels.length < MAX_LABELS ? (
          <>
            <Field label="Nowa etykieta" value={label} max={LABEL_MAX_LENGTH} onChangeText={setLabel} placeholder="np. Stały" returnKeyType="done"
              onSubmitEditing={() => add(label, () => setLabel(''))} />
            <Btn label={busy === 'labels' ? 'Zapisuję…' : 'Dodaj etykietę'} kind="secondary" disabled={!!busy || !label.trim()} onPress={() => add(label, () => setLabel(''))} />
          </>
        ) : <Text style={as.hint}>To już komplet ({MAX_LABELS}). Usuń którąś, żeby dodać nową.</Text>}
      </Card>

      <Card>
        <Text style={as.h2}>Nieobecności i blokada</Text>
        <Text style={as.body}>{noShowLine(f.noShows)}{since ? ` (licznik od ${since})` : ''}</Text>
        {f.lateCancels ? <Text style={as.body}>{lateCancelLine(f.lateCancels)}</Text> : null}
        <Text style={as.hint}>{limit === null ? 'Automatyczna blokada jest wyłączona.' : `Automatyczna blokada: ${noShowLine(limit)}, zawsze po ostrzeżeniu.`} Zmienisz to w Panelu: Klienci → Blokada po nieobecnościach i eksport.</Text>
        {notice?.warnedAt ? <Text style={as.body}>Ostrzeżenie wysłane {plDay(notice.warnedAt)}</Text> : null}
        {!f.blocked ? (
          <>
            <Field label="Powód dla klienta" hint="Klient dostanie go w wiadomości o ostrzeżeniu albo blokadzie. Bez informacji o zdrowiu." value={told} max={CLIENT_REASON_MAX} multiline onChangeText={setTold}
              placeholder="np. dwa odwołania w ostatniej chwili" />
            <Btn label={busy === 'warn' ? 'Wysyłam…' : 'Wyślij ostrzeżenie'} kind="secondary" disabled={!!busy} onPress={warn} />
          </>
        ) : null}
        <View style={busy ? BUSY : null}><ToggleRow label="Zablokuj rezerwacje online" value={f.blocked} onChange={toggleBlock} /></View>
        {f.blocked && blockedOn ? (
          <Text style={[as.body, { color: A.danger }]}>
            {f.blockedAuto ? `Zablokowano automatycznie ${blockedOn}${f.noShows ? ` po ${f.noShows} ${f.noShows === 1 ? 'nieobecności' : 'nieobecnościach'}` : ''}` : `Zablokowano ${blockedOn}`}
          </Text>
        ) : null}
        {f.blocked && notice?.reason ? <Text style={as.hint}>Powód wysłany klientowi: {notice.reason}</Text> : null}
        <Field label="Uwaga o blokadzie (tylko dla Ciebie)" value={reasonText} max={BLOCK_REASON_MAX} multiline onChangeText={setReason} placeholder="np. trzy nieobecności z rzędu" />
        {reasonText !== f.blockReason ? <Btn label={busy === 'reason' ? 'Zapisuję…' : 'Zapisz uwagę'} kind="secondary" disabled={!!busy || reasonText.length > BLOCK_REASON_MAX} onPress={saveReason} /> : null}
      </Card>

      <Card>
        <Label hint="Ostatnie 30, od najnowszej.">Rezerwacje</Label>
        {!f.bookings.length ? <Text style={as.hint}>Ten klient nie ma jeszcze rezerwacji.</Text> : null}
        {f.bookings.map((b) => <BookingRow key={b.id} b={b} busy={!!busy} onMark={mark} />)}
      </Card>
    </>
  );
}
