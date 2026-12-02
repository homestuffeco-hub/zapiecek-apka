// Powrót do aplikacji po logowaniu Google/Facebook albo po kliknięciu linku z e-maila
// (saunazapiecek://auth-callback?code=…). Kończy logowanie i przechodzi do Konta.
import * as Linking from 'expo-linking';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { completeAuthFromUrl, getSession } from '@/src/backend';
import { C } from '@/src/theme';
import { Button, st } from '@/src/ui';

export default function AuthCallback() {
  const params = useLocalSearchParams<Record<string, string>>();
  const url = Linking.useURL();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let done = false;
    (async () => {
      const q = new URLSearchParams(Object.entries(params).filter(([, v]) => typeof v === 'string') as [string, string][]).toString();
      try {
        // Okno logowania mogło już dokończyć logowanie samo — wtedy kod jest zużyty i wystarczy przejść dalej.
        if (!(await getSession())) await completeAuthFromUrl(url ?? `saunazapiecek://auth-callback?${q}`);
      } catch (e) {
        if (!(await getSession())) { if (!done) setError((e as Error).message); return; }
      }
      if (!done) router.replace('/konto');
    })();
    return () => { done = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  return (
    <View style={{ flex: 1, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 }}>
      {error ? (
        <>
          <Text style={st.label}>Nie udało się zalogować</Text>
          <Text style={[st.body, { textAlign: 'center' }]}>{error}</Text>
          <Button label="Wróć do Konta" onPress={() => router.replace('/konto')} />
        </>
      ) : (
        <>
          <ActivityIndicator color={C.accent} />
          <Text style={st.body}>Logowanie…</Text>
        </>
      )}
    </View>
  );
}
