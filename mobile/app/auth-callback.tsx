// Powrót do aplikacji po logowaniu Google/Facebook albo po kliknięciu linku z e-maila
// (saunazapiecek://auth-callback?code=…). Kończy logowanie i przechodzi do Konta.
import * as Linking from 'expo-linking';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { authReturnUrl, completeAuthFromUrl, getSession } from '@/src/backend';
import { C } from '@/src/theme';
import { Button, st } from '@/src/ui';

export default function AuthCallback() {
  const params = useLocalSearchParams<Record<string, string>>();
  const url = Linking.useURL();
  const [error, setError] = useState<string | null>(null);
  const target = authReturnUrl(params, url);

  useEffect(() => {
    let done = false;
    setError(null);
    (async () => {
      try {
        // Okno logowania mogło już dokończyć logowanie samo — wtedy kod jest zużyty i wystarczy przejść dalej.
        if (!(await getSession())) await completeAuthFromUrl(target ?? '');
      } catch (e) {
        if (!(await getSession())) { if (!done) setError((e as Error).message); return; }
      }
      if (!done) router.replace('/konto');
    })();
    return () => { done = true; };
  }, [target]);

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
