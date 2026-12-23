// Mój portfel: dukaty (saldo, ważność, historia), karta wizyt, trwające kampanie, polecanie znajomych, urodziny, zasady programu.
import { router, Stack } from 'expo-router';
import { FeatureOff, useFeatureOn } from '@/src/config-ui';
import { useState } from 'react';
import { ScrollView, Share, Text, TextInput, View } from 'react-native';
import { useAvailability } from '@/src/availability';
import { dukatyReturnText } from '@/src/dukaty-pay';
import { claimReferral, dukaty, ENTRY_LABEL, KIND_LABEL, loadWallet, mult, plDate, referralShareText, setBirthDate, useWallet, zl, type WalletEntry } from '@/src/loyalty';
import { CampaignBanner, cardHint, paidVisits, StampDots } from '@/src/loyalty-ui';
import { NotHere, useMine } from '@/src/no-connection';
import { plural } from '@/src/plural';
import { Avatar } from '@/src/profile-ui';
import { useSession } from '@/src/session';
import { formatDateTime } from '@/src/slots';
import { C } from '@/src/theme';
import { Button, Card, notify, st } from '@/src/ui';

const input = { minHeight: 48, borderWidth: 1, borderColor: C.line, borderRadius: 12, paddingHorizontal: 12, color: C.text, backgroundColor: C.bg, fontSize: 16 } as const;

function EntryRow({ e }: { e: WalletEntry }) {
  const plus = e.points > 0;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, borderTopWidth: 1, borderColor: C.line, paddingTop: 8 }}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[st.body, e.undone && { textDecorationLine: 'line-through', color: C.muted }]}>{ENTRY_LABEL[e.kind] ?? e.kind}{e.note && e.note !== ENTRY_LABEL[e.kind] ? ` · ${e.note}` : ''}{e.wallet ? ` · u: ${e.wallet}` : ''}</Text>
        <Text style={st.muted}>{formatDateTime(new Date(e.at))}{e.multiplier && e.multiplier > 1 ? ` · kampania ${mult(e.multiplier)}` : ''}
          {plus && e.expiresOn && !e.undone ? ` · ważne do ${plDate(e.expiresOn)}` : ''}{e.undone ? ' · cofnięte' : ''}</Text>
      </View>
      <Text style={{ color: plus ? C.accent : C.muted, fontWeight: '800', fontSize: 15 }}>{plus ? '+' : '−'}{Math.abs(e.points)}</Text>
    </View>
  );
}

export default function WalletScreen() {
  // wyłączone przez właściciela (Panel → Funkcje aplikacji): karta zamiast portfela, także z linku i powiadomienia
  return useFeatureOn('dukaty') ? <WalletBody /> : <FeatureOff label="Mój portfel" />;
}

function WalletBody() {
  const s = useSession();
  const w = useWallet();
  const { rules } = useAvailability();
  const [code, setCode] = useState('');
  const [birth, setBirth] = useState('');
  const [busy, setBusy] = useState(false);
  const [all, setAll] = useState(false);
  const { error, again } = useMine((on) => loadWallet(on));
  const header = <Stack.Screen options={{ title: 'Mój portfel', headerStyle: { backgroundColor: C.bg }, headerTintColor: C.text }} />;

  if (!w) return <View style={[st.screen, st.content]}>{header}<NotHere loaded={false} gone="" error={error} again={again} /></View>;
  const r = w.rules;
  const loggedIn = w.loggedIn || s.mode === 'demo';
  const now = w.campaigns.filter((c) => c.status === 'now');
  const soon = w.campaigns.filter((c) => c.status === 'upcoming');
  const kinds = r.stampKinds.map((k) => KIND_LABEL[k]).join(', ');

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); } catch (e) { notify('Nie udało się', (e as Error).message); } finally { setBusy(false); }
  };
  const claim = () => run(async () => {
    const res = await claimReferral(code);
    if (!res.ok) { notify('Kod nie zadziałał', res.error ?? 'Spróbuj ponownie.'); return; }
    setCode('');
    notify('Kod przyjęty 🎁', res.friendPoints ? `Po pierwszej opłaconej wizycie dostaniesz ${dukaty(res.friendPoints)} (${zl(Math.round(res.friendPoints * r.valuePer100) / 100)}).` : 'Dziękujemy!');
  });
  const saveBirth = () => run(async () => {
    await setBirthDate(birth);
    setBirth('');
    notify('Zapisane 🎂', r.birthdayPoints > 0 ? `W dniu urodzin dostaniesz ${dukaty(r.birthdayPoints)} w prezencie.` : 'Dziękujemy!');
  });
  const share = () => {
    if (!w.referral) return;
    const msg = referralShareText(w.referral.code, r.referralFriendPoints, r.valuePer100);
    Share.share({ message: msg }).catch(() => notify('Twój kod', msg));
  };

  return (
    <View style={st.screen}>
      {header}
      <ScrollView contentContainerStyle={st.content} keyboardShouldPersistTaps="handled">
        {!r.enabled ? (
          <Card><Text style={st.body}>Program lojalnościowy jest teraz wstrzymany. Zebrane dukaty są bezpieczne.</Text></Card>
        ) : null}

        {loggedIn ? (
          <Card>
            <Text style={st.label}>Saldo</Text>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' }}>
              <Text style={{ color: C.text, fontSize: 30, fontWeight: '800' }}>{dukaty(w.balance)}</Text>
              <Text style={{ color: C.accent, fontSize: 18, fontWeight: '800' }}>= {zl(w.value)}</Text>
            </View>
            {w.expiring ? <Text style={{ color: C.danger }}>⏳ {dukaty(w.expiring.points)} traci ważność {plDate(w.expiring.date)} — wykorzystaj przy najbliższej wizycie.</Text> : null}
            <Text style={st.muted}>Płacisz nimi w „Moich wizytach” albo zaraz po rezerwacji: od {dukaty(r.minRedeem)}, do {r.maxRedeemPercent}% ceny wizyty.</Text>
            <Button label="Zarezerwuj wizytę" onPress={() => router.push('/rezerwuj')} />
          </Card>
        ) : (
          <Card>
            <Text style={st.label}>Program Dukaty</Text>
            <Text style={st.h2}>Za każdą złotówkę — dukat</Text>
            <Text style={st.body}>Załóż konto, a dukaty i pieczątki będą zbierać się same przy każdej wizycie.{r.welcomeEnabled && r.welcomePoints > 0 ? ` Na start: ${dukaty(r.welcomePoints)}.` : ''}</Text>
            <Button label="Załóż konto" onPress={() => router.push('/konto')} />
          </Card>
        )}

        {now.map((c) => <CampaignBanner key={c.id ?? c.title} c={c} />)}

        {r.stampsEnabled ? (
          <Card>
            <Text style={st.label}>Karta wizyt</Text>
            <Text style={st.h2}>Po {paidVisits(r.cardSize)} — {r.rewardTitle.toLowerCase()}</Text>
            {loggedIn ? <StampDots count={w.card.count} size={w.card.size} /> : <StampDots count={0} size={r.cardSize} />}
            {loggedIn ? <Text style={st.muted}>{cardHint(w)}</Text> : null}
            <Text style={st.muted}>Pieczątka za każdą opłaconą wizytę ({kinds}). Nagroda: bon do {zl(r.rewardValue)} w Moich bonach.{w.card.rewards ? ` Zdobyte nagrody: ${w.card.rewards}.` : ''}</Text>
          </Card>
        ) : null}

        {w.therapists.length ? (
          <Card>
            <Text style={st.label}>Dukaty u masażystów</Text>
            <Text style={st.muted}>Każdy masażysta ma swój program: dukaty i pieczątki za jego masaże zbierasz u niego i płacisz nimi tylko u niego.</Text>
            {w.therapists.map((t) => (
              <View key={t.id} style={{ flexDirection: 'row', gap: 10, alignItems: 'center', borderTopWidth: 1, borderColor: C.line, paddingTop: 10 }}>
                <Avatar t={{ name: t.name, color: t.color ?? C.accent, photo: t.photo }} size={44} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={st.body}>{t.name}{loggedIn ? `: ${dukaty(t.balance)} = ${zl(t.value)}` : ''}</Text>
                  {t.rules.enabled ? (
                    <>
                      {loggedIn && t.rules.stampsEnabled ? <StampDots count={t.card.count} size={t.card.size} /> : null}
                      <Text style={st.muted}>{String(t.rules.earnPerZloty).replace('.', ',')} {plural(Math.ceil(t.rules.earnPerZloty), 'dukat', 'dukaty', 'dukatów')} za 1 zł · 100 dukatów = {zl(t.rules.valuePer100)}{t.rules.stampsEnabled ? ` · po ${paidVisits(t.rules.cardSize)}: ${t.rules.rewardTitle.toLowerCase()}` : ''}</Text>
                    </>
                  ) : <Text style={st.muted}>Program wstrzymany — zebrane dukaty są bezpieczne.</Text>}
                </View>
              </View>
            ))}
          </Card>
        ) : null}

        {soon.length ? (
          <Card>
            <Text style={st.label}>Wkrótce</Text>
            {soon.map((c) => <CampaignBanner key={c.id ?? c.title} c={c} />)}
          </Card>
        ) : null}

        {loggedIn && r.referralEnabled && w.referral ? (
          <Card>
            <Text style={st.label}>Poleć znajomym</Text>
            <Text style={st.body}>Znajomy wpisuje Twój kod przy zakładaniu konta. Po jego pierwszej opłaconej wizycie
              {r.referralPoints > 0 ? ` Ty dostajesz ${dukaty(r.referralPoints)}` : ''}{r.referralFriendPoints > 0 ? `${r.referralPoints > 0 ? ', a' : ''} on ${dukaty(r.referralFriendPoints)}` : ''}.</Text>
            <View style={{ backgroundColor: C.bg, borderRadius: 12, padding: 12, alignItems: 'center' }}>
              <Text accessibilityLabel={`Twój kod: ${w.referral.code.split('').join(' ')}`} style={{ color: C.accent, fontSize: 26, fontWeight: '800', letterSpacing: 4 }}>{w.referral.code}</Text>
            </View>
            <Button label="Wyślij kod znajomym" onPress={share} />
            {w.referral.friends ? <Text style={st.muted}>Poleciłeś: {w.referral.friends} · nagrodzone: {w.referral.rewarded}</Text> : null}
            {w.referral.canClaim ? (
              <View style={{ gap: 8, borderTopWidth: 1, borderColor: C.line, paddingTop: 10 }}>
                <Text style={st.body}>Masz kod od znajomego?</Text>
                <TextInput value={code} onChangeText={(t) => setCode(t.replace(/[^0-9A-Za-z]/g, '').toUpperCase().slice(0, 12))} placeholder="Kod polecający"
                  placeholderTextColor="#8A7B6E" autoCapitalize="characters" autoCorrect={false} style={input} accessibilityLabel="Kod polecający od znajomego" />
                <Button label={busy ? 'Chwileczkę…' : 'Wpisz kod'} variant="ghost" onPress={busy ? undefined : claim} />
              </View>
            ) : null}
          </Card>
        ) : null}

        {loggedIn && r.birthdayEnabled && r.birthdayPoints > 0 ? (
          <Card>
            <Text style={st.label}>Urodziny</Text>
            {w.birthDate ? (
              <Text style={st.body}>🎂 {plDate(w.birthDate).slice(0, 5)} — w tym dniu dostaniesz {dukaty(r.birthdayPoints)} w prezencie.</Text>
            ) : (
              <>
                <Text style={st.body}>Podaj datę urodzin, a w tym dniu dostaniesz {dukaty(r.birthdayPoints)} ({zl(Math.round(r.birthdayPoints * r.valuePer100) / 100)}) w prezencie.</Text>
                <TextInput value={birth} onChangeText={setBirth} placeholder="np. 12.05.1990" placeholderTextColor="#8A7B6E" keyboardType="numbers-and-punctuation"
                  style={input} accessibilityLabel="Data urodzenia" />
                <Button label={busy ? 'Chwileczkę…' : 'Zapisz datę'} variant="ghost" onPress={busy ? undefined : saveBirth} />
                <Text style={st.muted}>Datę wpisujesz raz.</Text>
              </>
            )}
          </Card>
        ) : null}

        <Card>
          <Text style={st.label}>Jak to działa</Text>
          <Text style={st.body}>• {r.earnPerZloty === 1 ? 'Każda złotówka zapłacona w Zapiecku = 1 dukat' : `1 zł = ${String(r.earnPerZloty).replace('.', ',')} dukata`} (masaże, sauna, wydarzenia, bony i karnety kupione na Twoje konto).</Text>
          <Text style={st.body}>• {dukaty(100)} = {zl(r.valuePer100)} rabatu na kolejną wizytę.</Text>
          <Text style={st.body}>• Dukaty są ważne {r.validMonths} {plural(r.validMonths, 'miesiąc', 'miesiące', 'miesięcy')} od zdobycia — najpierw wydajemy te najstarsze.</Text>
          {r.multiplierNow > 1 ? <Text style={st.body}>• Teraz trwa kampania: {mult(r.multiplierNow)} dukatów!</Text> : null}
          <Text style={st.muted}>Dukaty i pieczątki dopisujemy po opłaceniu wizyty na miejscu. {dukatyReturnText(rules)} Dukatów nie wymieniamy na gotówkę.</Text>
        </Card>

        {loggedIn && w.history.length ? (
          <Card>
            <Text style={st.label}>Historia</Text>
            {(all ? w.history : w.history.slice(0, 8)).map((e) => <EntryRow key={e.id} e={e} />)}
            {!all && w.history.length > 8 ? <Button label="Pokaż całą historię" variant="ghost" onPress={() => setAll(true)} /> : null}
          </Card>
        ) : null}
      </ScrollView>
    </View>
  );
}
