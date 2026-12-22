// Panel → Współwłaściciele (0079): who has the owner's panel, pending invitations, inviting and taking access back.
import { Stack } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { A, as, Btn, Card, Field, ModeBadge, OwnerGate } from '@/src/admin-ui';
import type { ApiError } from '@/src/backend';
import {
  cancelInvite, cleanEmail, EMAIL_RE, inviteNotice, inviteOwner, inviteStateText, lastSeenText, loadOwners, ownerName, revokeOwner, SAVED_NOT_RELOADED,
  type Owner, type OwnerInvite, type OwnersData,
} from '@/src/owners';
import { confirmAsk, notify } from '@/src/ui';

export default function AdminOwnersScreen() {
  return <OwnerGate title="Współwłaściciele"><AdminOwners /></OwnerGate>;
}

const divider = { borderTopWidth: 1, borderColor: A.line, paddingTop: 12 } as const;

function OwnerRow({ owner, first, busy, working, onRevoke }: { owner: Owner; first: boolean; busy: boolean; working: boolean; onRevoke: () => void }) {
  const name = ownerName(owner);
  return (
    <View style={[{ gap: 4 }, first ? null : divider]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Text style={[as.body, { flex: 1, fontWeight: '700' }]}>{name}</Text>
        {/* pill look only: nothing to press here */}
        {owner.isMe ? <View style={as.pill}><Text style={as.pillText}>Ty</Text></View> : null}
      </View>
      {owner.email && owner.email !== name ? <Text style={as.body}>{owner.email}</Text> : null}
      <Text style={as.hint}>{lastSeenText(owner.lastSeen)}</Text>
      {owner.therapist ? <Text style={as.hint}>także masażysta: {owner.therapist}</Text> : null}
      {owner.isMe ? null : (
        <Btn label={working ? 'Odbieram…' : 'Odbierz dostęp'} kind="danger" disabled={busy} onPress={onRevoke}
          accessibilityLabel={`Odbierz dostęp: ${name}`} style={{ alignSelf: 'flex-start', paddingHorizontal: 4 }} />
      )}
    </View>
  );
}

function InviteRow({ invite, first, busy, working, onCancel }: { invite: OwnerInvite; first: boolean; busy: boolean; working: boolean; onCancel: () => void }) {
  return (
    <View style={[{ gap: 4 }, first ? null : divider]}>
      <Text style={[as.body, { fontWeight: '700' }]}>{invite.email}</Text>
      <Text style={[as.hint, invite.state === 'blocked' && { color: A.danger }]}>{inviteStateText(invite.state)}</Text>
      <Btn label={working ? 'Cofam…' : 'Cofnij zaproszenie'} kind="link" disabled={busy} onPress={onCancel}
        accessibilityLabel={`Cofnij zaproszenie: ${invite.email}`} style={{ alignSelf: 'flex-start' }} />
    </View>
  );
}

function AdminOwners() {
  const [data, setData] = useState<OwnersData | null>(null);
  const [error, setError] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState<string | null>(null); // 'invite', owner id or invited e-mail
  const seq = useRef(0); // only the newest answer may replace the list

  const show = useCallback((d: OwnersData) => { seq.current++; setData(d); setError(''); }, []);
  const load = useCallback(async () => {
    const n = ++seq.current;
    setError('');
    try {
      const d = await loadOwners();
      if (n === seq.current) setData(d);
    } catch (e) {
      if (n === seq.current) setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    load();
    return () => { seq.current++; };
  }, [load]);

  const revoke = async (o: Owner) => {
    setBusy(o.id);
    try {
      show(await revokeOwner(o.id));
      notify('Gotowe', 'Dostęp odebrany.');
    } catch (e) {
      notify('Nie udało się odebrać dostępu', (e as Error).message);
      load(); // the list may be out of date, e.g. another owner was faster
    } finally {
      setBusy(null);
    }
  };
  const cancel = async (i: OwnerInvite) => {
    setBusy(i.email);
    try {
      show(await cancelInvite(i.email));
      notify('Gotowe', 'Zaproszenie cofnięte.');
    } catch (e) {
      notify('Nie udało się cofnąć zaproszenia', (e as Error).message);
      load();
    } finally {
      setBusy(null);
    }
  };
  // an existing Google / Facebook account becomes an owner at once, so ask before a typo lets a stranger in
  const askInvite = () => {
    const sent = cleanEmail(email);
    if (busy || !sent) return;
    if (!EMAIL_RE.test(sent)) return notify('Sprawdź adres e-mail.');
    confirmAsk('Dać dostęp właściciela?',
      `${sent} zobaczy i zmieni w Panelu wszystko, tak jak Ty. Jeśli ma już w aplikacji konto przez Google albo Facebooka, stanie się to od razu.`,
      'Zaproś', () => { invite(sent); });
  };
  const invite = async (sent: string) => {
    const clearField = () => setEmail((cur) => (cleanEmail(cur) === sent ? '' : cur));
    setBusy('invite');
    try {
      const r = await inviteOwner(sent);
      show(r.data);
      clearField();
      const { title, message } = inviteNotice(sent, r);
      notify(title, message);
    } catch (e) {
      const saved = (e as ApiError).code === SAVED_NOT_RELOADED;
      if (saved) { clearField(); load(); }
      notify(saved ? 'Zaproszenie zapisane' : 'Nie udało się zaprosić', (e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: 'Współwłaściciele', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Text style={as.body}>Współwłaściciel widzi i zmienia w Panelu to samo co Ty.</Text>

        {error ? (
          <Card>
            <Text style={[as.body, { color: A.danger }]}>{error}</Text>
            <Btn label="Spróbuj ponownie" kind="secondary" onPress={load} />
          </Card>
        ) : !data ? <Text style={as.hint}>Wczytuję…</Text> : null}

        {data ? (
          <>
            <Card>
              <Text style={as.h2} accessibilityRole="header">Właściciele</Text>
              {data.owners.map((o, i) => (
                <OwnerRow key={o.id} owner={o} first={i === 0} busy={!!busy} working={busy === o.id}
                  onRevoke={() => confirmAsk('Odebrać dostęp właściciela?',
                    `${ownerName(o)} od razu straci Panel właściciela. Konto, rezerwacje i grafik zostają.`, 'Odbierz dostęp', () => { revoke(o); })} />
              ))}
            </Card>

            {data.invites.length ? (
              <Card>
                <Text style={as.h2} accessibilityRole="header">Zaproszenia</Text>
                {data.invites.map((inv, i) => (
                  <InviteRow key={inv.email} invite={inv} first={i === 0} busy={!!busy} working={busy === inv.email}
                    onCancel={() => confirmAsk('Cofnąć zaproszenie?', inv.state === 'blocked'
                      ? `Zaproszenie dla ${inv.email} zniknie z listy.`
                      : `${inv.email} nie zostanie właścicielem po zalogowaniu.`, 'Cofnij zaproszenie', () => { cancel(inv); })} />
                ))}
              </Card>
            ) : null}

            <Card>
              <Text style={as.h2} accessibilityRole="header">Zaproś współwłaściciela</Text>
              <Field label="Adres e-mail konta Google albo Facebooka" value={email} onChangeText={setEmail} placeholder="np. anna@gmail.com"
                keyboardType="email-address" autoCapitalize="none" autoCorrect={false} returnKeyType="send" onSubmitEditing={askInvite} />
              <Btn label={busy === 'invite' ? 'Zapisuję…' : 'Zaproś'} disabled={!!busy || !email.trim()} onPress={askInvite} />
              <Text style={as.hint}>Aplikacja nie wysyła e-maila — daj tej osobie znać. Konto założone e-mailem i hasłem nie może zostać właścicielem.</Text>
            </Card>
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}
