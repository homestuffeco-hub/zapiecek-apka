// Panel → Ławka (0029): zgłoszenia (ukryj / zostaw / zablokuj autora), zablokowane osoby, działy, zasady, słowa niedozwolone.
import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { A, as, Btn, Card, Field, Label, ModeBadge, OwnerGate, Pill, ToggleRow } from '@/src/admin-ui';
import { forumAdmin, STAFF_AUTHOR, type ForumBan, type ForumDecision, type ForumReport, type ForumSettings } from '@/src/forum';
import { plural } from '@/src/plural';
import { notify } from '@/src/ui';

export default function ForumAdminScreen() {
  return <OwnerGate title="Forum"><ForumAdmin /></OwnerGate>;
}

function ForumAdmin() {
  const [reports, setReports] = useState<ForumReport[] | null>(null);
  const [bans, setBans] = useState<ForumBan[]>([]);
  const [cfg, setCfg] = useState<ForumSettings | null>(null);
  const [words, setWords] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    forumAdmin.reports().then(setReports).catch((e) => notify('Nie udało się wczytać', (e as Error).message));
    forumAdmin.bans().then(setBans).catch(() => {});
    forumAdmin.settings().then((c) => { setCfg(c); setWords(c.bannedWords.join(', ')); }).catch(() => {});
  }, []);
  useFocusEffect(load);
  const act = async (fn: () => Promise<unknown>, ok?: string) => {
    try { await fn(); if (ok) notify(ok); load(); } catch (e) { notify('Nie udało się', (e as Error).message); }
  };
  const save = async () => {
    if (!cfg) return;
    setBusy(true);
    try {
      await forumAdmin.saveSettings({ ...cfg, bannedWords: words.split(',').map((w) => w.trim()).filter(Boolean) });
      notify('Zapisano', 'Działy i zasady widać od razu.'); load();
    } catch (e) { notify('Nie udało się zapisać', (e as Error).message); } finally { setBusy(false); }
  };
  const decide = (r: ForumReport, action: ForumDecision) => router.push({ pathname: '/admin/lawka-decyzja', params: { kind: r.kind, id: r.id, action, author: r.author, text: r.text.slice(0, 300) } });
  const setSec = (i: number, p: Partial<ForumSettings['sections'][number]>) => cfg && setCfg({ ...cfg, sections: cfg.sections.map((x, j) => (j === i ? { ...x, ...p } : x)) });

  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: 'Forum — moderacja', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Text style={as.hint}>Wpis zgłoszony przez 3 różne osoby ukrywa się sam i czeka na Twoją decyzję. Autor dostaje powód, a osoba, która zgłosiła wpis, odpowiedź. Filtr słów i blokada linków działają automatycznie.
          Na forum piszesz jako „Sauna Zapiecek” — przełącznik przy odpowiedzi.</Text>
        <Btn kind="secondary" label="Otwórz forum ›" onPress={() => router.push('/lawka')} />

        <Text style={as.h2}>Zgłoszenia{reports ? ` (${reports.length})` : ''}</Text>
        {reports?.map((r) => (
          <Card key={r.id} style={r.hidden ? { borderColor: A.danger } : undefined}>
            <Text style={[as.hint, { fontWeight: '800', color: r.hidden ? A.danger : A.accent }]}>
              {r.kind === 'topic' ? 'Temat' : 'Odpowiedź'} · {r.count} {plural(r.count, 'zgłoszenie', 'zgłoszenia', 'zgłoszeń')}{r.hidden ? ' · ukryte' : ''}
            </Text>
            <Text style={as.body}>{r.text}</Text>
            <Text style={as.hint}>Autor: {r.author}{r.reasons.length ? ` · powody: ${r.reasons.join(', ')}` : ''}</Text>
            <View style={as.wrap}>
              <Pill label="Ukryj" onPress={() => (r.author === STAFF_AUTHOR ? act(() => forumAdmin.moderate(r.kind, r.id, 'hide'), 'Wpis ukryty') : decide(r, 'hide'))} />
              <Pill label="Zostaw — w porządku" onPress={() => act(() => forumAdmin.moderate(r.kind, r.id, 'keep'), 'Zgłoszenie zamknięte')} />
              {r.author === STAFF_AUTHOR ? null : <Pill label="Zablokuj autora" tone="danger" onPress={() => decide(r, 'ban')} />}
              <Pill label="Zobacz temat" onPress={() => router.push({ pathname: '/lawka-temat', params: { id: r.topicId } })} />
            </View>
          </Card>
        ))}
        {reports && !reports.length ? <Text style={as.hint}>Brak zgłoszeń — na forum spokojnie. 🌿</Text> : null}

        {bans.length ? (
          <>
            <Text style={as.h2}>Zablokowani ({bans.length})</Text>
            {bans.map((b) => (
              <Card key={b.userId}>
                <Text style={as.body}>{b.nick}</Text>
                <Text style={as.hint}>{b.until ? `do ${new Date(b.until).toLocaleString('pl-PL')}` : 'na stałe'}{b.reason ? ` · ${b.reason}` : ''}</Text>
                <Btn kind="link" label="Odblokuj" onPress={() => act(() => forumAdmin.unban(b.userId), 'Odblokowano')} />
              </Card>
            ))}
          </>
        ) : null}

        {cfg ? (
          <>
            <Text style={as.h2}>Ustawienia</Text>
            <Card>
              <ToggleRow label="Forum otwarte" hint="Zamknięta: klienci nie piszą (czytać mogą)" value={cfg.enabled} onChange={(v) => setCfg({ ...cfg, enabled: v })} />
              <Field label="Zasady forum" value={cfg.rules} max={2000} multiline onChangeText={(v) => setCfg({ ...cfg, rules: v })} />
              <Field label="Słowa niedozwolone" hint="po przecinku; wulgaryzmy filtrujemy i tak" value={words} onChangeText={setWords} />
            </Card>
            <Label hint="Nazwy działów widzą klienci. Usunięty dział — jego tematy zostają w „Najnowszych”.">Działy</Label>
            {cfg.sections.map((x, i) => (
              <Card key={x.key || `n${i}`}>
                <Field label="Nazwa działu" value={x.name} max={40} onChangeText={(v) => setSec(i, { name: v })} />
                <Field label="Opis" value={x.description} max={120} onChangeText={(v) => setSec(i, { description: v })} />
                {cfg.sections.length > 1 ? <Btn kind="link" label="Usuń dział" onPress={() => setCfg({ ...cfg, sections: cfg.sections.filter((_, j) => j !== i) })} /> : null}
              </Card>
            ))}
            {cfg.sections.length < 12 ? <Btn kind="secondary" label="+ Dodaj dział" onPress={() => setCfg({ ...cfg, sections: [...cfg.sections, { key: '', name: '', description: '' }] })} /> : null}
            <Btn label={busy ? 'Zapisuję…' : 'Zapisz ustawienia forum'} disabled={busy} onPress={save} />
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}
