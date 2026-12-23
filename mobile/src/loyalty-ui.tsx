// Elementy programu lojalnościowego wspólne dla ekranów: kropki karty wizyt, karta portfela na Start, pasek kampanii.
import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { textOf, useConfig } from './app-config';
import { campaignText, dukaty, visitsLeft, zl, type Campaign, type Wallet } from './loyalty';
import { plural } from './plural';
import { C } from './theme';
import { Card, st } from './ui';

// ● ● ● ○ ○ ○ 🎁 — ostatnia kropka to nagroda.
export function StampDots({ count, size, light }: { count: number; size: number; light?: boolean }) {
  const on = light ? '#9A5F24' : C.accent;
  const off = light ? '#E6DCCF' : C.line;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }} accessible accessibilityLabel={`Karta wizyt: ${count} z ${size}`}>
      {Array.from({ length: size }, (_, i) => {
        const last = i === size - 1;
        const filled = i < count;
        return (
          <View key={i} style={{ width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center',
            backgroundColor: filled ? on : 'transparent', borderWidth: 2, borderColor: filled ? on : off }}>
            {last ? <Text style={{ fontSize: 12 }}>🎁</Text> : filled ? <Text style={{ color: light ? '#fff' : C.onAccent, fontSize: 12, fontWeight: '800' }}>✓</Text> : null}
          </View>
        );
      })}
    </View>
  );
}

/** „po 7 opłaconych wizytach”: tyle pieczątek daje nagrodę, następna wizyta jest za bon. */
export const paidVisits = (n: number) => `${n} ${plural(n, 'opłaconej wizycie', 'opłaconych wizytach', 'opłaconych wizytach')}`;
export function cardHint(w: Wallet) {
  const left = visitsLeft(w.card);
  if (left === 0) return `Komplet! ${w.rules.rewardTitle} czeka w Moich bonach`;
  return `Jeszcze ${left} ${plural(left, 'opłacona wizyta', 'opłacone wizyty', 'opłaconych wizyt')} do: ${w.rules.rewardTitle} (do ${zl(w.rules.rewardValue)})`;
}

export function CampaignBanner({ c }: { c: Campaign }) {
  return (
    <View style={{ backgroundColor: C.soft, borderRadius: 12, padding: 10, gap: 2, borderWidth: 1, borderColor: C.accent }}>
      <Text style={{ color: C.accent, fontWeight: '800', fontSize: 14 }}>🔥 {c.title}</Text>
      <Text style={st.muted}>{c.description ? `${c.description} · ` : ''}{campaignText(c)}</Text>
    </View>
  );
}

// Karta na ekranie Start: saldo, karta wizyt, trwająca kampania. Niezalogowany — zaproszenie do programu.
export function WalletCard({ w, loggedIn }: { w: Wallet | null; loggedIn: boolean }) {
  const cfg = useConfig(); // nazwa programu i punktów od właściciela (0071)
  if (!w || !w.rules.enabled) return null;
  const now = w.campaigns.filter((c) => c.status === 'now');
  if (!loggedIn) {
    return (
      <Pressable accessibilityRole="button" accessibilityLabel="Program Dukaty — załóż konto" onPress={() => router.push('/portfel')}>
        <Card>
          <Text style={st.label}>Program {textOf(cfg, 'dukaty.program')}</Text>
          <Text style={st.h2}>Za każdą złotówkę — {textOf(cfg, 'dukaty.one')}</Text>
          <Text style={st.muted}>{dukaty(100)} = {zl(w.rules.valuePer100)} rabatu{w.rules.stampsEnabled ? ` · po ${paidVisits(w.rules.cardSize)}: ${w.rules.rewardTitle.toLowerCase()}` : ''}
            {w.rules.welcomeEnabled && w.rules.welcomePoints > 0 ? ` · na start ${dukaty(w.rules.welcomePoints)}` : ''}</Text>
          {now[0] ? <CampaignBanner c={now[0]} /> : null}
          <Text style={{ color: C.accent, fontWeight: '700' }}>Załóż konto i zbieraj →</Text>
        </Card>
      </Pressable>
    );
  }
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Mój portfel: ${dukaty(w.balance)}`} onPress={() => router.push('/portfel')}>
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 8 }}>
          <View style={{ gap: 2, flex: 1 }}>
            <Text style={st.label}>Mój portfel</Text>
            <Text style={{ color: C.text, fontSize: 26, fontWeight: '800' }}>{dukaty(w.balance)}</Text>
          </View>
          <Text style={{ color: C.accent, fontSize: 16, fontWeight: '800' }}>= {zl(w.value)}</Text>
        </View>
        {w.expiring ? <Text style={{ color: C.danger, fontSize: 13 }}>⏳ {dukaty(w.expiring.points)} traci ważność {w.expiring.date.slice(8, 10)}.{w.expiring.date.slice(5, 7)}</Text> : null}
        {w.rules.stampsEnabled ? (
          <>
            <StampDots count={w.card.count} size={w.card.size} />
            <Text style={st.muted}>{cardHint(w)}</Text>
          </>
        ) : null}
        {now[0] ? <CampaignBanner c={now[0]} /> : null}
      </Card>
    </Pressable>
  );
}
