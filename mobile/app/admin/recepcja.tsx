// Panel → Recepcja / Menedżer (0094): who helps at the desk, what each person may do, invitations, taking the role back.
import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { A, as, Btn, Card, Field, ModeBadge, OwnerGate, ToggleRow } from '@/src/admin-ui';
import type { ApiError } from '@/src/backend';
import {
  cancelDeskInvite, inviteDesk, invitedNotice, inviteText, loadDesk, NO_RIGHTS, personName, revokeDesk, RIGHTS, rightsText, saveDeskRight,
  type DeskData, type DeskInvite, type DeskPerson, type DeskRight, type DeskRights,
} from '@/src/desk';
import { cleanEmail, EMAIL_RE, lastSeenText, SAVED_NOT_RELOADED } from '@/src/owners';
import { confirmAsk, notify } from '@/src/ui';

export default function AdminDeskScreen() {
  return <OwnerGate title="Recepcja / Menedżer"><AdminDesk /></OwnerGate>;
}

const CAN = ['wpisać, przenieść i odwołać rezerwację', 'rozliczyć wizytę na miejscu', 'sprzedać i przyjąć bon albo karnet', 'znaleźć klienta i jego wizyty',
  'zobaczyć i dopisać gości wydarzenia', 'odpowiedzieć na zapytanie o wynajem i zablokować termin'];
const CANNOT = 'Cen, oferty, zwrotów, płatności online, wyglądu, powiadomień do klientów i ról ta osoba nie zmieni.';

/** Three switches of one person, one invitation or the form. `busy` = a change is being saved, so nothing can be switched meanwhile. */
function Rights({ value, busy, onChange }: { value: DeskRights; busy: boolean; onChange: (right: DeskRight, on: boolean) => void }) {
  return (
    <View pointerEvents={busy ? 'none' : 'auto'} style={{ gap: 10, opacity: busy ? 0.6 : 1 }} accessibilityState={{ busy }}>
      {RIGHTS.map((r) => <ToggleRow key={r.key} label={r.label} hint={r.hint} value={value[r.key]} onChange={(on) => onChange(r.key, on)} />)}
    </View>
  );
}

function PersonCard({ person, busy, working, onRight, onRevoke }: {
  person: DeskPerson; busy: boolean; working: boolean; onRight: (right: DeskRight, on: boolean) => void; onRevoke: () => void;
}) {
  const name = personName(person);
  return (
    <Card>
      <View style={{ gap: 2 }}>
        <Text style={as.h2} accessibilityRole="header">{name}</Text>
        {person.email && person.email !== name ? <Text style={as.body}>{person.email}</Text> : null}
        <Text style={as.hint}>{lastSeenText(person.lastSeen)}</Text>
        {person.therapist ? <Text style={as.hint}>także masażysta: {person.therapist}</Text> : null}
      </View>
      <Rights value={person} busy={busy} onChange={onRight} />
      <Btn label="Co zmieniała ta osoba ›" kind="link" style={{ alignSelf: 'flex-start' }} accessibilityLabel={`Historia zmian: ${name}`}
        onPress={() => router.push({ pathname: '/admin/historia', params: { actor: person.id, name } })} />
      <Btn label={working ? 'Odbieram…' : 'Odbierz dostęp'} kind="danger" disabled={busy} onPress={onRevoke}
        accessibilityLabel={`Odbierz dostęp: ${name}`} style={{ alignSelf: 'flex-start', paddingHorizontal: 4 }} />
    </Card>
  );
}

function InviteCard({ invite, busy, working, onRight, onCancel }: {
  invite: DeskInvite; busy: boolean; working: boolean; onRight: (right: DeskRight, on: boolean) => void; onCancel: () => void;
}) {
  return (
    <Card>
      <View style={{ gap: 2 }}>
        <Text style={as.h2} accessibilityRole="header">{invite.email}</Text>
        <Text style={[as.hint, invite.state === 'blocked' && { color: A.danger }]}>{inviteText(invite.state)}</Text>
      </View>
      {invite.state === 'waiting' ? <Rights value={invite} busy={busy} onChange={onRight} /> : null}
      <Btn label={working ? 'Cofam…' : 'Cofnij zaproszenie'} kind="link" disabled={busy} onPress={onCancel}
        accessibilityLabel={`Cofnij zaproszenie: ${invite.email}`} style={{ alignSelf: 'flex-start' }} />
    </Card>
  );
}

function AdminDesk() {
  const [data, setData] = useState<DeskData | null>(null);
  const [error, setError] = useState('');
  const [email, setEmail] = useState('');
  const [rights, setRights] = useState<DeskRights>(NO_RIGHTS);
  const [busy, setBusy] = useState<string | null>(null); // 'invite', person id or invited e-mail
  const seq = useRef(0); // only the newest answer may replace the list

  const load = useCallback(async () => {
    const n = ++seq.current;
    setError('');
    try {
      const d = await loadDesk();
      if (n === seq.current) setData(d);
    } catch (e) {
      if (n === seq.current) setError((e as Error).message);
    }
  }, []);
  useFocusEffect(useCallback(() => { load(); return () => { seq.current++; }; }, [load]));

  const run = async (key: string, fn: () => Promise<DeskData>, failed: string, ok?: string) => {
    setBusy(key);
    try {
      const d = await fn();
      seq.current++; setData(d); setError('');
      if (ok) notify('Gotowe', ok);
    } catch (e) {
      notify(failed, (e as Error).message);
      load(); // the list may be out of date, e.g. another owner was faster
    } finally {
      setBusy(null);
    }
  };

  // an existing Google account gets the role at once, so ask before a typo lets a stranger in
  const askInvite = () => {
    const sent = cleanEmail(email);
    if (busy || !sent) return;
    if (!EMAIL_RE.test(sent)) return notify('Sprawdź adres e-mail.');
    confirmAsk('Dać dostęp do recepcji?', `${sent}: ${rightsText(rights)}. Jeśli ta osoba ma już w aplikacji konto przez Google, dostęp dostanie od razu.`,
      'Zaproś', () => { invite(sent, rights); });
  };
  const invite = async (sent: string, chosen: DeskRights) => {
    const clear = () => { setEmail((cur) => (cleanEmail(cur) === sent ? '' : cur)); setRights(NO_RIGHTS); };
    setBusy('invite');
    try {
      const r = await inviteDesk(sent, chosen);
      seq.current++; setData(r.data); setError('');
      clear();
      const { title, message } = invitedNotice(sent, r);
      notify(title, message);
    } catch (e) {
      const saved = (e as ApiError).code === SAVED_NOT_RELOADED;
      if (saved) { clear(); load(); }
      notify(saved ? 'Zaproszenie zapisane' : 'Nie udało się zaprosić', (e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: 'Recepcja / Menedżer', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Card>
          <Text style={as.h2} accessibilityRole="header">Osoba z tą rolą może</Text>
          {CAN.map((x) => <Text key={x} style={as.body}>• {x}</Text>)}
          <Text style={as.hint}>{CANNOT}</Text>
        </Card>

        {error ? (
          <Card>
            <Text style={[as.body, { color: A.danger }]}>{error}</Text>
            <Btn label="Spróbuj ponownie" kind="secondary" onPress={load} />
          </Card>
        ) : !data ? <Text style={as.hint}>Wczytuję…</Text> : null}

        {data ? (
          <>
            {!data.people.length && !data.invites.length ? <Text style={as.hint}>Nikt nie ma jeszcze tej roli. Zaproś pierwszą osobę niżej.</Text> : null}
            {data.people.map((p) => (
              <PersonCard key={p.id} person={p} busy={!!busy} working={busy === `revoke-${p.id}`}
                onRight={(right, on) => run(p.id, () => saveDeskRight({ id: p.id }, right, on), 'Nie udało się zapisać')}
                onRevoke={() => confirmAsk('Odebrać dostęp?', `${personName(p)} od razu straci Panel recepcji. Konto, własne rezerwacje i historia zmian zostają.`,
                  'Odbierz dostęp', () => { run(`revoke-${p.id}`, () => revokeDesk(p.id), 'Nie udało się odebrać dostępu', 'Dostęp odebrany.'); })} />
            ))}
            {data.invites.map((i) => (
              <InviteCard key={i.email} invite={i} busy={!!busy} working={busy === `cancel-${i.email}`}
                onRight={(right, on) => run(i.email, () => saveDeskRight({ email: i.email }, right, on), 'Nie udało się zapisać')}
                onCancel={() => confirmAsk('Cofnąć zaproszenie?', i.state === 'blocked' ? `Zaproszenie dla ${i.email} zniknie z listy.` : `${i.email} nie dostanie dostępu po zalogowaniu.`,
                  'Cofnij zaproszenie', () => { run(`cancel-${i.email}`, () => cancelDeskInvite(i.email), 'Nie udało się cofnąć zaproszenia', 'Zaproszenie cofnięte.'); })} />
            ))}

            <Card>
              <Text style={as.h2} accessibilityRole="header">Zaproś osobę</Text>
              <Field label="Adres e-mail konta Google" value={email} onChangeText={setEmail} placeholder="np. kasia@gmail.com"
                keyboardType="email-address" autoCapitalize="none" autoCorrect={false} returnKeyType="send" onSubmitEditing={askInvite} />
              <Rights value={rights} busy={busy === 'invite'} onChange={(right, on) => setRights((cur) => ({ ...cur, [right]: on }))} />
              <Btn label={busy === 'invite' ? 'Zapisuję…' : 'Zaproś'} disabled={!!busy || !email.trim()} onPress={askInvite} />
              <Text style={as.hint}>Aplikacja nie wysyła e-maila, więc daj tej osobie znać. Musi zalogować się przez Google tym adresem.</Text>
            </Card>
          </>
        ) : null}

        <Btn label="Historia zmian ›" kind="link" onPress={() => router.push('/admin/historia')} style={{ alignSelf: 'flex-start' }} />
      </ScrollView>
    </View>
  );
}
